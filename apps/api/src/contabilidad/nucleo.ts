import { codigoSii, conceptoSii, esCodigoDeGrupo } from './clasificador';
import type { CuentaBase, TipoCuenta } from './reglas';

/**
 * Núcleo legal del plan de cuentas (ADR-035). Puro: valida la ubicación de una cuenta nueva
 * en el árbol y sus códigos SII, y calcula el código que vale para cada cuenta (el suyo o el que
 * hereda de su cuenta madre).
 */

/** «5.2.01» → «5.2»; una cuenta de primer nivel no tiene madre. */
export function codigoMadre(codigo: string): string | null {
  const i = codigo.lastIndexOf('.');
  return i < 0 ? null : codigo.slice(0, i);
}

/** Prefijo del clasificador que corresponde a cada clase de cuenta. */
const PREFIJOS: Record<TipoCuenta, string[]> = {
  activo: ['1.'],
  pasivo: ['2.00.', '2.01.', '2.02.'],
  patrimonio: ['2.00.', '2.03.'],
  ingreso: ['3.'],
  gasto: ['3.'],
};

const GRUPOS_CONCEPTO: Record<'ingreso' | 'gasto', string[]> = {
  ingreso: ['ingresos'],
  gasto: ['costo_directo', 'gastos'],
};

export interface CodigosCuenta {
  tipo: TipoCuenta;
  imputable: boolean;
  codigoSii?: string | null;
  conceptoSii?: number | null;
}

/** null si los códigos sirven para la cuenta; si no, el motivo para mostrar. */
export function errorCodigoSii(c: CodigosCuenta): string | null {
  if (c.codigoSii) {
    const fila = codigoSii(c.codigoSii);
    if (!fila) return `${c.codigoSii} no está en el clasificador del SII`;
    if (!PREFIJOS[c.tipo].some((p) => c.codigoSii!.startsWith(p))) {
      return `${c.codigoSii} (${fila.nombre}) no corresponde a una cuenta de ${c.tipo}`;
    }
    if (c.imputable && esCodigoDeGrupo(c.codigoSii)) {
      return `${c.codigoSii} agrupa cuentas: una cuenta que recibe asientos va a un código de detalle`;
    }
  }
  if (c.conceptoSii) {
    const concepto = conceptoSii(c.conceptoSii);
    if (!concepto) return `${c.conceptoSii} no es un código de concepto de la DJ 1847`;
    if (c.tipo !== 'ingreso' && c.tipo !== 'gasto') {
      return 'El código de concepto es sólo para cuentas de resultado';
    }
    if (!GRUPOS_CONCEPTO[c.tipo].includes(concepto.grupo)) {
      return `${c.conceptoSii} (${concepto.nombre}) no corresponde a una cuenta de ${c.tipo}`;
    }
  }
  return null;
}

interface CuentaArbol {
  codigo: string;
  tipo: TipoCuenta;
  codigoSii: string | null;
  conceptoSii: number | null;
  /** Las cuentas del plan base no heredan: su código lo fija el plan global. */
  baseCodigo?: string | null;
}

/**
 * Error de ubicación de una cuenta nueva: su madre debe existir y ser de la misma clase. Las de
 * primer nivel no tienen madre.
 */
export function errorUbicacion(
  nueva: { codigo: string; tipo: TipoCuenta },
  cuentas: Array<Pick<CuentaArbol, 'codigo' | 'tipo'>>,
): string | null {
  const madre = codigoMadre(nueva.codigo);
  if (!madre) return null;
  const cuentaMadre = cuentas.find((c) => c.codigo === madre);
  if (!cuentaMadre) return `Primero cree la cuenta ${madre}, que agrupa a ${nueva.codigo}`;
  if (cuentaMadre.tipo !== nueva.tipo) {
    return `${nueva.codigo} debe ser de la misma clase que ${madre} (${cuentaMadre.tipo})`;
  }
  return null;
}

export interface CodigosEfectivos {
  /** El código SII propio o el de la cuenta madre más cercana que tenga uno. */
  codigoSiiEfectivo: string | null;
  conceptoSiiEfectivo: number | null;
  /** true si el código efectivo viene de una cuenta madre. */
  heredado: boolean;
}

/** Códigos que valen para cada cuenta, por código de cuenta. */
export function codigosEfectivos<T extends CuentaArbol>(
  cuentas: T[],
): Map<string, CodigosEfectivos> {
  const porCodigo = new Map(cuentas.map((c) => [c.codigo, c]));
  const resultado = new Map<string, CodigosEfectivos>();
  for (const c of cuentas) {
    let codigo: string | null = c.codigoSii;
    let concepto: number | null = c.conceptoSii;
    let heredado = false;
    const hereda = !c.baseCodigo;
    for (let m = codigoMadre(c.codigo); hereda && m && (!codigo || !concepto); m = codigoMadre(m)) {
      const madre = porCodigo.get(m);
      // Sólo se hereda de una madre de la misma clase (una cuenta antigua puede no calzar).
      if (!madre || madre.tipo !== c.tipo) continue;
      if (!codigo && madre.codigoSii) {
        codigo = madre.codigoSii;
        heredado = true;
      }
      if (!concepto && madre.conceptoSii) concepto = madre.conceptoSii;
    }
    resultado.set(c.codigo, {
      codigoSiiEfectivo: codigo,
      conceptoSiiEfectivo: c.tipo === 'ingreso' || c.tipo === 'gasto' ? concepto : null,
      heredado,
    });
  }
  return resultado;
}

// --- Versión del plan global ---

export interface CuentaExistente {
  id: string;
  codigo: string;
  nombre: string;
  tipo: TipoCuenta;
  sistema: string | null;
  baseCodigo: string | null;
  codigoSii: string | null;
  conceptoSii: number | null;
  nombreOficial: string | null;
}

export interface ConflictoPlan {
  codigo: string;
  nombre: string;
  motivo: string;
}

export interface PlanSincronizacion {
  /** Cuentas del plan global que la empresa no tiene. */
  crear: CuentaBase[];
  /** Cuentas que vienen del plan global y deben tomar sus códigos y nombre oficial. */
  actualizar: Array<{ id: string; base: CuentaBase }>;
  /** Cuentas del plan global que no se pueden agregar porque el código lo ocupa una cuenta propia. */
  conflictos: ConflictoPlan[];
}

/**
 * Qué hace falta para llevar el plan de una empresa a la versión vigente del plan global. Nunca
 * toca el nombre visible, las subcuentas propias ni los asientos: sólo agrega cuentas y corrige el
 * código SII, el concepto y el nombre oficial de las que vienen del plan base. Una cuenta antigua
 * (versión 1) con el mismo código y clase se asocia; una cuenta nueva del plan global cuyo código ya
 * usa una cuenta propia queda como conflicto, y con ella sus subcuentas.
 */
export function planSincronizacion(
  existentes: CuentaExistente[],
  base: readonly CuentaBase[],
): PlanSincronizacion {
  const plan: PlanSincronizacion = { crear: [], actualizar: [], conflictos: [] };
  const bloqueados = new Set<string>();
  const presentes = new Set(existentes.map((e) => e.codigo));
  const conRol = new Set(existentes.flatMap((e) => (e.sistema ? [e.sistema] : [])));
  for (const b of base) {
    const enlazada = existentes.find((e) => e.baseCodigo === b.codigo);
    const conCodigo = enlazada ?? existentes.find((e) => e.codigo === b.codigo);
    if (conCodigo) {
      const asociable =
        conCodigo.baseCodigo === b.codigo ||
        (!conCodigo.baseCodigo &&
          conCodigo.tipo === b.tipo &&
          ((b.desde ?? 1) === 1 || (!!b.sistema && conCodigo.sistema === b.sistema)));
      if (!asociable) {
        bloqueados.add(b.codigo);
        plan.conflictos.push({
          codigo: b.codigo,
          nombre: b.nombre,
          motivo: `El código ${b.codigo} ya lo usa «${conCodigo.nombre}», una cuenta propia`,
        });
        continue;
      }
      const distinta =
        conCodigo.baseCodigo !== b.codigo ||
        conCodigo.codigoSii !== b.codigoSii ||
        conCodigo.conceptoSii !== (b.conceptoSii ?? null) ||
        conCodigo.nombreOficial !== b.nombre;
      if (distinta) plan.actualizar.push({ id: conCodigo.id, base: b });
      continue;
    }
    if (b.sistema && conRol.has(b.sistema)) continue;
    const madre = codigoMadre(b.codigo);
    if (madre && (bloqueados.has(madre) || !presentes.has(madre))) {
      bloqueados.add(b.codigo);
      plan.conflictos.push({
        codigo: b.codigo,
        nombre: b.nombre,
        motivo: `Su cuenta madre ${madre} no es la del plan base`,
      });
      continue;
    }
    plan.crear.push(b);
    presentes.add(b.codigo);
  }
  return plan;
}

// --- Capa simple ---

/**
 * Próximo código libre bajo una cuenta madre, para que quien no sabe contabilidad no tenga que
 * inventar códigos: bajo «5» va «5.4»; bajo «5.2», «5.2.12». Los finales 90 a 99 quedan para el
 * plan base (otros, depreciación acumulada) mientras haya espacio antes.
 */
export function siguienteCodigo(madre: string, codigos: string[]): string {
  const hijos = codigos
    .filter((c) => codigoMadre(c) === madre)
    .map((c) => Number(c.slice(madre.length + 1)))
    .filter((n) => Number.isInteger(n));
  const ancho = madre.includes('.') ? 2 : 1;
  const bajos = hijos.filter((n) => n < 90);
  let n = (bajos.length ? Math.max(...bajos) : 0) + 1;
  if (n >= 90) n = Math.max(...hijos) + 1;
  while (hijos.includes(n)) n++;
  return `${madre}.${String(n).padStart(ancho, '0')}`;
}
