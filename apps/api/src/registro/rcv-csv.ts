import { validarRut } from '@emite-dte/shared';

/**
 * Lector del detalle del Registro de Compras y Ventas (RCV) que se descarga a mano de sii.cl
 * («Descargar Detalles»: un CSV por mes separado por `;`; en compras, uno por estado). Generaliza
 * al lector de ADR-020 (`sin-xml/rcv.ts`): todas las columnas y todos los tipos de documento,
 * boletas y resúmenes incluidos. Las columnas se buscan por nombre normalizado, sin importar
 * mayúsculas, tildes ni el orden: el SII ha cambiado el archivo más de una vez.
 */

export type OperacionRcv = 'ventas' | 'compras';
export type EstadoRcv = 'REGISTRO' | 'PENDIENTE' | 'NO_INCLUIR' | 'RECLAMADO';

export const ESTADOS_RCV: EstadoRcv[] = ['REGISTRO', 'PENDIENTE', 'NO_INCLUIR', 'RECLAMADO'];

export interface OtroImpuestoRcv {
  codigo: string;
  valor: number;
  tasa: number | null;
}

export interface FilaRcvDetalle {
  /** Número de línea en el archivo (la cabecera es la 1). */
  linea: number;
  tipoDte: number;
  folio: number;
  /** AAAA-MM-DD. */
  fechaEmision: string;
  /** AAAA-MM-DDTHH:MM:SS en hora de Chile, como lo escribe el SII; null si no viene. */
  fechaRecepcionSii: string | null;
  fechaAcuse: string | null;
  fechaReclamo: string | null;
  /** Cliente (ventas) o proveedor (compras); vacío en boletas y resúmenes. */
  rutContraparte: string;
  razonSocial: string;
  /** «Del Giro», «Activo Fijo», «Supermercado»… */
  tipoTransaccion: string | null;
  montoExento: number;
  montoNeto: number;
  /** IVA; en compras, el recuperable. */
  iva: number;
  ivaNoRecuperable: number;
  codigoIvaNoRecuperable: string | null;
  ivaUsoComun: number;
  netoActivoFijo: number;
  ivaActivoFijo: number;
  ivaRetenido: number;
  otrosImpuestos: OtroImpuestoRcv[];
  montoTotal: number;
  refTipo: number | null;
  refFolio: number | null;
  /** La fila con los nombres de columna del archivo. */
  original: Record<string, string>;
}

export interface LecturaRcvDetalle {
  filas: FilaRcvDetalle[];
  /** Filas que no se pueden usar, con el motivo. */
  errores: Array<{ linea: number; motivo: string }>;
}

const normalizar = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/** Nombres posibles de cada columna, ya normalizados. */
const COLUMNAS = {
  tipo: ['tipodoc', 'tipodocumento', 'tipodte'],
  tipoTransaccion: ['tipoventa', 'tipocompra', 'tipotransaccion'],
  folio: ['folio', 'foliodocto', 'nrodoc'],
  fecha: ['fechadocto', 'fechadocumento', 'fechaemision', 'fecha'],
  fechaRecepcion: ['fecharecepcion', 'fecharecepcionsii'],
  fechaAcuse: ['fechaacuserecibo', 'fechaacuse'],
  fechaReclamo: ['fechareclamo'],
  rut: ['rutcliente', 'rutproveedor', 'rutreceptor', 'rutemisor', 'rut'],
  razonSocial: ['razonsocial', 'razonsocialcliente', 'razonsocialproveedor', 'nombre'],
  exento: ['montoexento'],
  neto: ['montoneto'],
  iva: ['montoiva', 'montoivarecuperable', 'iva'],
  ivaNoRecuperable: ['montoivanorecuperable', 'ivanorecuperable'],
  codigoIvaNoRecuperable: ['codigoivanorec', 'codigoivanorecuperable', 'codivanorec'],
  ivaUsoComun: ['ivausocomun', 'montoivausocomun'],
  netoActivoFijo: ['montonetoactivofijo', 'netoactivofijo'],
  ivaActivoFijo: ['ivaactivofijo', 'montoivaactivofijo'],
  ivaRetenido: ['ivaretenidototal', 'ivaretenido'],
  total: ['montototal', 'total'],
  refTipo: ['tipodoctoreferencia', 'tipodocreferencia', 'tipodocumentoreferencia'],
  refFolio: ['foliodoctoreferencia', 'foliodocreferencia', 'foliodocumentoreferencia'],
  otroCodigo: ['codigootroimp', 'codigootroimpuesto'],
  otroValor: ['valorotroimp', 'valorotroimpuesto'],
  otroTasa: ['tasaotroimp', 'tasaotroimpuesto'],
} as const;

type Columna = keyof typeof COLUMNAS;

/** Boletas y sus resúmenes: el SII no informa RUT del cliente. */
const SIN_RUT = [39, 41];

/** Separa una línea de CSV respetando comillas dobles. */
function partir(linea: string, separador: string): string[] {
  const campos: string[] = [];
  let actual = '';
  let comillas = false;
  for (let i = 0; i < linea.length; i++) {
    const c = linea[i]!;
    if (comillas) {
      if (c === '"' && linea[i + 1] === '"') {
        actual += '"';
        i++;
      } else if (c === '"') {
        comillas = false;
      } else {
        actual += c;
      }
    } else if (c === '"') {
      comillas = true;
    } else if (c === separador) {
      campos.push(actual);
      actual = '';
    } else {
      actual += c;
    }
  }
  campos.push(actual);
  return campos.map((x) => x.trim());
}

function entero(valor: string | undefined): number {
  if (!valor || valor === '-') return 0;
  // Montos enteros en CLP; el SII a veces escribe separador de miles.
  const limpio = valor.replace(/[.\s$]/g, '').replace(',', '.');
  const n = Number(limpio);
  return Number.isFinite(n) ? Math.round(n) : NaN;
}

function decimal(valor: string | undefined): number | null {
  if (!valor || valor === '-') return null;
  const n = Number(valor.replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

function fechaIso(valor: string): string | null {
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/.exec(valor);
  if (dmy) return `${dmy[3]}-${dmy[2]!.padStart(2, '0')}-${dmy[1]!.padStart(2, '0')}`;
  const ymd = /^(\d{4})-(\d{2})-(\d{2})/.exec(valor);
  return ymd ? `${ymd[1]}-${ymd[2]}-${ymd[3]}` : null;
}

/** «05/01/2026 08:48:11» → «2026-01-05T08:48:11»; sólo fecha → medianoche. */
function fechaHoraIso(valor: string | undefined): string | null {
  if (!valor) return null;
  const dia = fechaIso(valor);
  if (!dia) return null;
  const hora = /(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(valor.slice(10));
  const hh = hora ? hora[1]!.padStart(2, '0') : '00';
  const mm = hora ? hora[2] : '00';
  const ss = hora?.[3] ?? '00';
  return `${dia}T${hh}:${mm}:${ss}`;
}

export function leerRcvDetalle(texto: string, operacion: OperacionRcv): LecturaRcvDetalle {
  const lineas = texto
    .replace(/^﻿/, '')
    .split(/\r?\n/)
    .map((l, i) => ({ l, n: i + 1 }))
    .filter(({ l }) => l.trim() !== '');
  const resultado: LecturaRcvDetalle = { filas: [], errores: [] };
  const cabecera = lineas.shift();
  if (!cabecera) return resultado;
  const separador = cabecera.l.includes(';') ? ';' : ',';
  const nombres = partir(cabecera.l, separador);
  const claves = nombres.map(normalizar);
  const indice = (k: Columna): number => {
    for (const nombre of COLUMNAS[k]) {
      const i = claves.indexOf(nombre);
      if (i !== -1) return i;
    }
    return -1;
  };
  const col = Object.fromEntries(
    (Object.keys(COLUMNAS) as Columna[]).map((k) => [k, indice(k)]),
  ) as Record<Columna, number>;
  const faltan = (['tipo', 'folio', 'fecha', 'rut', 'total'] as const).filter((k) => col[k] === -1);
  if (faltan.length > 0) {
    resultado.errores.push({
      linea: cabecera.n,
      motivo: `No parece el detalle de ${operacion} del RCV: faltan las columnas ${faltan.join(', ')}`,
    });
    return resultado;
  }
  const esperado = operacion === 'ventas' ? 'rutcliente' : 'rutproveedor';
  if (claves.includes(esperado === 'rutcliente' ? 'rutproveedor' : 'rutcliente')) {
    resultado.errores.push({
      linea: cabecera.n,
      motivo: `El archivo parece el detalle de ${operacion === 'ventas' ? 'compras' : 'ventas'}, no de ${operacion}`,
    });
    return resultado;
  }

  for (const { l, n } of lineas) {
    const campos = partir(l, separador);
    const valor = (k: Columna) => (col[k] === -1 ? '' : (campos[col[k]] ?? ''));
    const tipoDte = entero(valor('tipo'));
    const folio = entero(valor('folio'));
    const fecha = fechaIso(valor('fecha'));
    const rut = valor('rut').replace(/\./g, '').toUpperCase();
    const sinRut = SIN_RUT.includes(tipoDte);
    const montos = {
      montoExento: entero(valor('exento')),
      montoNeto: entero(valor('neto')),
      iva: entero(valor('iva')),
      ivaNoRecuperable: entero(valor('ivaNoRecuperable')),
      ivaUsoComun: entero(valor('ivaUsoComun')),
      netoActivoFijo: entero(valor('netoActivoFijo')),
      ivaActivoFijo: entero(valor('ivaActivoFijo')),
      ivaRetenido: entero(valor('ivaRetenido')),
      montoTotal: entero(valor('total')),
    };
    const motivo =
      !Number.isInteger(tipoDte) || tipoDte <= 0
        ? `tipo de documento inválido «${valor('tipo')}»`
        : !Number.isInteger(folio) || folio < 0 || (folio === 0 && !sinRut)
          ? 'folio inválido'
          : !fecha
            ? `fecha inválida «${valor('fecha')}»`
            : !sinRut && !validarRut(rut)
              ? `RUT inválido «${valor('rut')}»`
              : Object.values(montos).some((m) => Number.isNaN(m))
                ? 'monto inválido'
                : null;
    if (motivo) {
      resultado.errores.push({ linea: n, motivo });
      continue;
    }
    const otroCodigo = valor('otroCodigo');
    const otrosImpuestos: OtroImpuestoRcv[] =
      otroCodigo && entero(valor('otroValor')) !== 0
        ? [
            {
              codigo: otroCodigo,
              valor: entero(valor('otroValor')),
              tasa: decimal(valor('otroTasa')),
            },
          ]
        : [];
    const refTipo = entero(valor('refTipo'));
    const refFolio = entero(valor('refFolio'));
    resultado.filas.push({
      linea: n,
      tipoDte,
      folio,
      fechaEmision: fecha!,
      fechaRecepcionSii: fechaHoraIso(valor('fechaRecepcion')),
      fechaAcuse: fechaHoraIso(valor('fechaAcuse')),
      fechaReclamo: fechaHoraIso(valor('fechaReclamo')),
      rutContraparte: sinRut && !validarRut(rut) ? '' : rut,
      razonSocial: valor('razonSocial').slice(0, 100),
      tipoTransaccion: valor('tipoTransaccion') || null,
      ...montos,
      codigoIvaNoRecuperable: valor('codigoIvaNoRecuperable') || null,
      otrosImpuestos,
      refTipo: refTipo > 0 ? refTipo : null,
      refFolio: refFolio > 0 ? refFolio : null,
      original: Object.fromEntries(nombres.map((nombre, i) => [nombre, campos[i] ?? ''])),
    });
  }
  return resultado;
}

export interface DatosNombreRcv {
  operacion: OperacionRcv;
  /** En ventas el SII no distingue estado: REGISTRO. */
  estado: EstadoRcv;
  /** Con guion y sin puntos, como lo escribe el SII en el nombre. */
  rut: string;
  /** AAAA-MM. */
  periodo: string;
}

/**
 * Lo que el nombre del archivo del SII dice de su contenido: `RCV_VENTA_<rut>_<AAAAMM>.csv` o
 * `RCV_COMPRA_<ESTADO>_<rut>_<AAAAMM>.csv`. `null` si no sigue ese patrón.
 */
export function datosDelNombre(nombre: string): DatosNombreRcv | null {
  const m =
    /RCV_(VENTA|COMPRA)S?(?:_(REGISTRO|PENDIENTES?|NO_INCLUIR|RECLAMADOS?))?_(\d{7,8}-[\dkK])_(\d{4})(\d{2})/i.exec(
      nombre,
    );
  if (!m) return null;
  const estadoCrudo = (m[2] ?? 'REGISTRO').toUpperCase().replace(/S$/, '');
  const estado = ESTADOS_RCV.find((e) => e === estadoCrudo || `${e}S` === estadoCrudo);
  if (!estado) return null;
  return {
    operacion: m[1]!.toUpperCase() === 'VENTA' ? 'ventas' : 'compras',
    estado,
    rut: m[3]!.toUpperCase(),
    periodo: `${m[4]}-${m[5]}`,
  };
}
