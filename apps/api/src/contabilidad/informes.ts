import type { TipoCuenta } from './reglas';

/**
 * Informes contables: balance de 8 columnas, estado de resultados y libro mayor.
 * Puros: reciben las sumas o líneas por cuenta y devuelven las filas con sus totales.
 */

export interface SumaCuenta {
  id: string;
  codigo: string;
  nombre: string;
  tipo: TipoCuenta;
  debe: number;
  haber: number;
}

export interface FilaBalance extends SumaCuenta {
  deudor: number;
  acreedor: number;
  activo: number;
  pasivo: number;
  perdida: number;
  ganancia: number;
}

type Columnas = Omit<FilaBalance, 'id' | 'codigo' | 'nombre' | 'tipo'>;

const vacias = (): Columnas => ({
  debe: 0,
  haber: 0,
  deudor: 0,
  acreedor: 0,
  activo: 0,
  pasivo: 0,
  perdida: 0,
  ganancia: 0,
});

/**
 * Balance tributario de 8 columnas: sumas (debe, haber), saldos (deudor, acreedor), inventario
 * (activo, pasivo, con el patrimonio) y resultados (pérdida, ganancia). La fila «resultado del
 * ejercicio» lleva la utilidad al pasivo y a la pérdida (o la pérdida al activo y a la ganancia)
 * para que cada par de columnas cuadre.
 */
export function balanceOchoColumnas(cuentas: SumaCuenta[]): {
  filas: FilaBalance[];
  sumas: Columnas;
  resultado: { utilidad: number; perdida: number };
  totales: Columnas;
  cuadra: boolean;
} {
  const filas: FilaBalance[] = [];
  const sumas = vacias();
  for (const c of cuentas) {
    if (c.debe === 0 && c.haber === 0) continue;
    const saldo = c.debe - c.haber;
    const f: FilaBalance = {
      ...c,
      deudor: Math.max(saldo, 0),
      acreedor: Math.max(-saldo, 0),
      activo: 0,
      pasivo: 0,
      perdida: 0,
      ganancia: 0,
    };
    if (c.tipo === 'activo' || c.tipo === 'pasivo' || c.tipo === 'patrimonio') {
      f.activo = f.deudor;
      f.pasivo = f.acreedor;
    } else {
      f.perdida = f.deudor;
      f.ganancia = f.acreedor;
    }
    filas.push(f);
    for (const k of Object.keys(sumas) as Array<keyof Columnas>) sumas[k] += f[k];
  }
  const neto = sumas.ganancia - sumas.perdida;
  const resultado = { utilidad: Math.max(neto, 0), perdida: Math.max(-neto, 0) };
  const totales: Columnas = {
    ...sumas,
    pasivo: sumas.pasivo + resultado.utilidad,
    activo: sumas.activo + resultado.perdida,
    perdida: sumas.perdida + resultado.utilidad,
    ganancia: sumas.ganancia + resultado.perdida,
  };
  const cuadra =
    totales.debe === totales.haber &&
    totales.deudor === totales.acreedor &&
    totales.activo === totales.pasivo &&
    totales.perdida === totales.ganancia;
  return { filas, sumas, resultado, totales, cuadra };
}

export interface GrupoResultados {
  codigo: string;
  nombre: string;
  cuentas: Array<{ id: string; codigo: string; nombre: string; monto: number }>;
  total: number;
}

/**
 * Estado de resultados: ingresos (haber menos debe) y costos y gastos (debe menos haber),
 * agrupados por el título de dos niveles de su código («5.2 Gastos de administración»).
 */
export function estadoResultados(
  cuentas: SumaCuenta[],
  titulos: Array<{ codigo: string; nombre: string }>,
): {
  ingresos: GrupoResultados[];
  gastos: GrupoResultados[];
  totalIngresos: number;
  totalGastos: number;
  resultado: number;
} {
  const agrupar = (tipo: 'ingreso' | 'gasto') => {
    const grupos = new Map<string, GrupoResultados>();
    for (const c of cuentas) {
      if (c.tipo !== tipo) continue;
      const monto = tipo === 'ingreso' ? c.haber - c.debe : c.debe - c.haber;
      if (monto === 0) continue;
      const codigoGrupo = c.codigo.split('.').slice(0, 2).join('.');
      const titulo = titulos.find((t) => t.codigo === codigoGrupo);
      const g = grupos.get(codigoGrupo) ?? {
        codigo: codigoGrupo,
        nombre: titulo?.nombre ?? (tipo === 'ingreso' ? 'Ingresos' : 'Costos y gastos'),
        cuentas: [],
        total: 0,
      };
      g.cuentas.push({ id: c.id, codigo: c.codigo, nombre: c.nombre, monto });
      g.total += monto;
      grupos.set(codigoGrupo, g);
    }
    return [...grupos.values()];
  };
  const ingresos = agrupar('ingreso');
  const gastos = agrupar('gasto');
  const totalIngresos = ingresos.reduce((s, g) => s + g.total, 0);
  const totalGastos = gastos.reduce((s, g) => s + g.total, 0);
  return { ingresos, gastos, totalIngresos, totalGastos, resultado: totalIngresos - totalGastos };
}

export interface MovimientoMayor {
  fecha: string;
  numero: number;
  glosa: string;
  debe: number;
  haber: number;
}

/** Libro mayor de una cuenta: el saldo antes del periodo y el acumulado tras cada movimiento. */
export function mayorDeCuenta(
  tipo: TipoCuenta,
  saldoAnterior: number,
  movimientos: MovimientoMayor[],
): {
  saldoInicial: number;
  movimientos: Array<MovimientoMayor & { saldo: number }>;
  debe: number;
  haber: number;
  saldoFinal: number;
} {
  // Saldo en el sentido natural de la cuenta: deudor para activo y gasto, acreedor para el resto.
  const signo = tipo === 'activo' || tipo === 'gasto' ? 1 : -1;
  let saldo = saldoAnterior;
  const filas = movimientos.map((m) => {
    saldo += signo * (m.debe - m.haber);
    return { ...m, saldo };
  });
  return {
    saldoInicial: saldoAnterior,
    movimientos: filas,
    debe: movimientos.reduce((s, m) => s + m.debe, 0),
    haber: movimientos.reduce((s, m) => s + m.haber, 0),
    saldoFinal: saldo,
  };
}
