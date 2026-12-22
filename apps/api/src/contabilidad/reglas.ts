import { createHash } from 'node:crypto';

/**
 * Contabilidad (ADR-034): plan de cuentas base y una regla de asiento por tipo de
 * movimiento. Puro: las reglas devuelven líneas con la clave de la cuenta (su rol de sistema o
 * `codigo:…`) y el servicio las resuelve contra el plan de la empresa.
 */

export type TipoCuenta = 'activo' | 'pasivo' | 'patrimonio' | 'ingreso' | 'gasto';

export interface CuentaBase {
  codigo: string;
  nombre: string;
  tipo: TipoCuenta;
  imputable: boolean;
  sistema?: string;
  /**
   * Código del clasificador SII de las DJ 1847 y 1926 (`clasificador.ts`). En el plan base queda
   * fijo: la empresa cambia el nombre visible, no el código. null sólo en «Resultado del ejercicio»,
   * que el balance calcula y no se declara como cuenta.
   */
  codigoSii: string | null;
  /** Código de concepto de la DJ 1847, obligatorio en las cuentas de resultado imputables. */
  conceptoSii?: number;
  /** Versión del plan global que la agregó (sin valor, la 1). */
  desde?: number;
}

const t = (
  codigo: string,
  nombre: string,
  tipo: TipoCuenta,
  codigoSii: string,
  desde?: number,
  concepto?: number,
): CuentaBase => ({
  codigo,
  nombre,
  tipo,
  imputable: false,
  codigoSii,
  ...(concepto ? { conceptoSii: concepto } : {}),
  ...(desde ? { desde } : {}),
});
const c = (
  codigo: string,
  nombre: string,
  tipo: TipoCuenta,
  codigoSii: string | null,
  opciones: { sistema?: string; concepto?: number; desde?: number } = {},
): CuentaBase => ({
  codigo,
  nombre,
  tipo,
  imputable: true,
  codigoSii,
  ...(opciones.sistema ? { sistema: opciones.sistema } : {}),
  ...(opciones.concepto ? { conceptoSii: opciones.concepto } : {}),
  ...(opciones.desde ? { desde: opciones.desde } : {}),
});

/** Conceptos de la DJ 1847 que usa el plan base (lista completa en `clasificador.ts`). */
const INGRESO_GIRO = 1657;
const OTROS_INGRESOS = 1660;
const COSTO_DIRECTO = 1661;
const REMUNERACIONES = 1662;
const ARRIENDOS = 1140;
const OTROS_GASTOS_FINANCIEROS = 1666;
const OTROS_GASTOS = 1671;
const INTERESES_GANADOS = 1659;
const DEPRECIACION = 1663;
const INTERESES_PAGADOS = 1664;
const DONACIONES = 1665;
const IMPUESTO_RENTA = 1670;

/**
 * Versión vigente del plan global. Subirla con cada cambio de PLAN_BASE y anotar el cambio en
 * CAMBIOS_PLAN: las empresas la aplican desde el plan de cuentas, sin perder nombres propios,
 * subcuentas ni asientos (ADR-035).
 */
export const PLAN_VERSION = 3;

/** Qué trae cada versión del plan global, para mostrarlo antes de aplicarla. */
export const CAMBIOS_PLAN: Record<number, string[]> = {
  1: ['Código del clasificador SII y concepto de la DJ 1847 en cada cuenta del plan base.'],
  2: [
    'Títulos que faltaban: capital y resultados (3.1), ingresos de explotación (4.1).',
    'Cuentas típicas: documentos por cobrar, deudores varios, equipos computacionales y depreciación acumulada.',
    'Pasivos: impuesto a la renta por pagar, provisiones, documentos por pagar y préstamos de corto plazo.',
    'Resultados: intereses ganados y pagados, depreciación del ejercicio, multas fiscales, donaciones e impuesto a la renta.',
  ],
  3: [
    'Los títulos de ingresos, costos y gastos traen el concepto de la DJ 1847 que heredan las cuentas nuevas que se agreguen bajo ellos.',
  ],
};

/**
 * Plan base para una pyme (ADR-034, núcleo legal de ADR-035). Cada cuenta lleva su código del
 * clasificador SII, que la empresa no cambia; el nombre visible sí. Se agregan subcuentas y se
 * desactivan las que no se usen; las de sistema (las que usan las reglas) no se borran.
 */
export const PLAN_BASE: CuentaBase[] = [
  t('1', 'Activo', 'activo', '1.00.00.00'),
  t('1.1', 'Activo circulante', 'activo', '1.01.00.00'),
  c('1.1.01', 'Caja', 'activo', '1.01.01.00', { sistema: 'caja' }),
  c('1.1.02', 'Bancos', 'activo', '1.01.01.00', { sistema: 'bancos' }),
  c('1.1.03', 'Clientes', 'activo', '1.01.20.00', { sistema: 'clientes' }),
  c('1.1.04', 'IVA crédito fiscal', 'activo', '1.01.59.00', { sistema: 'iva_credito' }),
  c('1.1.05', 'PPM por recuperar', 'activo', '1.01.60.00', { sistema: 'ppm' }),
  c('1.1.06', 'Existencias', 'activo', '1.01.50.00', { sistema: 'existencias' }),
  c('1.1.07', 'Anticipos a proveedores', 'activo', '1.01.99.00', {
    sistema: 'anticipo_proveedores',
  }),
  c('1.1.08', 'Documentos por cobrar', 'activo', '1.01.25.00', { desde: 2 }),
  c('1.1.09', 'Deudores varios', 'activo', '1.01.30.00', { desde: 2 }),
  t('1.2', 'Activo fijo', 'activo', '1.02.00.00'),
  c('1.2.01', 'Maquinarias y equipos', 'activo', '1.02.13.00'),
  c('1.2.02', 'Muebles y útiles', 'activo', '1.02.14.00'),
  c('1.2.03', 'Vehículos', 'activo', '1.02.17.00'),
  c('1.2.04', 'Equipos computacionales', 'activo', '1.02.15.00', { desde: 2 }),
  c('1.2.90', 'Depreciación acumulada', 'activo', '1.02.90.00', { desde: 2 }),
  t('2', 'Pasivo', 'pasivo', '2.00.00.00'),
  t('2.1', 'Pasivo circulante', 'pasivo', '2.01.00.00'),
  c('2.1.01', 'Proveedores', 'pasivo', '2.01.11.00', { sistema: 'proveedores' }),
  c('2.1.02', 'IVA débito fiscal', 'pasivo', '2.01.59.00', { sistema: 'iva_debito' }),
  c('2.1.03', 'Retenciones por pagar', 'pasivo', '2.01.55.00', { sistema: 'retenciones' }),
  c('2.1.04', 'Otros impuestos por pagar', 'pasivo', '2.01.61.00', {
    sistema: 'impuestos_por_pagar',
  }),
  c('2.1.05', 'Anticipos de clientes', 'pasivo', '2.01.70.00', { sistema: 'anticipo_clientes' }),
  c('2.1.06', 'Remuneraciones por pagar', 'pasivo', '2.01.10.00'),
  c('2.1.07', 'Impuesto a la renta por pagar', 'pasivo', '2.01.60.00', { desde: 2 }),
  c('2.1.08', 'Provisión de vacaciones', 'pasivo', '2.01.51.00', { desde: 2 }),
  c('2.1.09', 'Otras provisiones', 'pasivo', '2.01.54.00', { desde: 2 }),
  c('2.1.10', 'Documentos por pagar', 'pasivo', '2.01.14.00', { desde: 2 }),
  c('2.1.11', 'Préstamos bancarios de corto plazo', 'pasivo', '2.01.01.00', { desde: 2 }),
  t('2.2', 'Pasivo de largo plazo', 'pasivo', '2.02.00.00'),
  c('2.2.01', 'Préstamos bancarios', 'pasivo', '2.02.01.00'),
  t('3', 'Patrimonio', 'patrimonio', '2.03.00.00'),
  t('3.1', 'Capital y resultados', 'patrimonio', '2.03.00.00', 2),
  c('3.1.01', 'Capital', 'patrimonio', '2.03.01.00', { sistema: 'capital' }),
  c('3.1.02', 'Resultados acumulados', 'patrimonio', '2.03.06.00', {
    sistema: 'resultados_acumulados',
  }),
  c('3.1.03', 'Resultado del ejercicio', 'patrimonio', null, { sistema: 'resultado_ejercicio' }),
  t('4', 'Ingresos', 'ingreso', '3.01.00.00', undefined, OTROS_INGRESOS),
  t('4.1', 'Ingresos de explotación', 'ingreso', '3.01.01.00', 2, INGRESO_GIRO),
  c('4.1.01', 'Ventas', 'ingreso', '3.01.01.00', { sistema: 'ventas', concepto: INGRESO_GIRO }),
  c('4.1.02', 'Ventas exentas', 'ingreso', '3.01.01.00', {
    sistema: 'ventas_exentas',
    concepto: INGRESO_GIRO,
  }),
  c('4.1.03', 'Otros ingresos', 'ingreso', '3.02.03.00', {
    sistema: 'otros_ingresos',
    concepto: OTROS_INGRESOS,
  }),
  t('4.2', 'Ingresos fuera de explotación', 'ingreso', '3.02.00.00', 2, OTROS_INGRESOS),
  c('4.2.01', 'Intereses ganados', 'ingreso', '3.02.01.00', {
    concepto: INTERESES_GANADOS,
    desde: 2,
  }),
  t('5', 'Costos y gastos', 'gasto', '3.01.00.00', undefined, OTROS_GASTOS),
  t('5.1', 'Costo de ventas', 'gasto', '3.01.02.00', undefined, COSTO_DIRECTO),
  c('5.1.01', 'Compras', 'gasto', '3.01.02.00', { sistema: 'compras', concepto: COSTO_DIRECTO }),
  c('5.1.02', 'Compras exentas', 'gasto', '3.01.02.00', {
    sistema: 'compras_exentas',
    concepto: COSTO_DIRECTO,
  }),
  t('5.2', 'Gastos de administración y ventas', 'gasto', '3.01.03.00', undefined, OTROS_GASTOS),
  c('5.2.01', 'Arriendos', 'gasto', '3.01.03.00', { concepto: ARRIENDOS }),
  c('5.2.02', 'Remuneraciones', 'gasto', '3.01.03.00', { concepto: REMUNERACIONES }),
  c('5.2.03', 'Honorarios', 'gasto', '3.01.03.00', { concepto: OTROS_GASTOS }),
  c('5.2.04', 'Servicios básicos', 'gasto', '3.01.03.00', { concepto: OTROS_GASTOS }),
  c('5.2.05', 'Internet y telefonía', 'gasto', '3.01.03.00', { concepto: OTROS_GASTOS }),
  c('5.2.06', 'Transporte y fletes', 'gasto', '3.01.03.00', { concepto: OTROS_GASTOS }),
  c('5.2.07', 'Combustible', 'gasto', '3.01.03.00', { concepto: OTROS_GASTOS }),
  c('5.2.08', 'Mantención', 'gasto', '3.01.03.00', { concepto: OTROS_GASTOS }),
  c('5.2.09', 'Comisiones bancarias', 'gasto', '3.02.07.00', {
    concepto: OTROS_GASTOS_FINANCIEROS,
  }),
  c('5.2.10', 'Impuestos y patentes', 'gasto', '3.05.16.00', { concepto: OTROS_GASTOS }),
  c('5.2.11', 'Seguros', 'gasto', '3.01.03.00', { concepto: OTROS_GASTOS }),
  c('5.2.99', 'Otros gastos', 'gasto', '3.01.03.00', {
    sistema: 'gastos_generales',
    concepto: OTROS_GASTOS,
  }),
  t('5.3', 'Otros gastos y resultados', 'gasto', '3.02.00.00', 2, OTROS_GASTOS),
  c('5.3.01', 'Intereses pagados', 'gasto', '3.02.07.00', {
    concepto: INTERESES_PAGADOS,
    desde: 2,
  }),
  c('5.3.02', 'Depreciación del ejercicio', 'gasto', '3.03.01.00', {
    concepto: DEPRECIACION,
    desde: 2,
  }),
  c('5.3.03', 'Multas e intereses fiscales', 'gasto', '3.05.15.00', {
    concepto: OTROS_GASTOS,
    desde: 2,
  }),
  c('5.3.04', 'Donaciones', 'gasto', '3.05.13.00', { concepto: DONACIONES, desde: 2 }),
  c('5.3.05', 'Impuesto a la renta', 'gasto', '3.06.01.00', {
    concepto: IMPUESTO_RENTA,
    desde: 2,
  }),
];

/**
 * Asociaciones del plan base con más de una lectura posible en el clasificador; se pueden afinar en
 * una versión nueva del plan global (ADR-035).
 */
export const CODIGOS_POR_CONFIRMAR: Record<string, string> = {
  '1.1.07': 'El clasificador sólo trae «Anticipo a proveedores» como no corriente (1.03.25.00).',
  '2.1.06': 'Sin cuenta propia en el clasificador: va a «Cuentas por pagar».',
  '3.1.02': 'Con saldo deudor corresponde 2.03.07.00 (pérdidas acumuladas).',
  '5.2.03': 'Honorarios no tiene concepto propio: va a «otros gastos» (1671).',
  '5.2.10': 'Mezcla patentes (3.05.16.00) y otros impuestos (3.05.17.00).',
  '5.3.03': 'Multas e intereses fiscales no son gasto aceptado: se agregan en la DJ 1926.',
};

/** «Servicios básicos» → «servicios basicos». */
export const normalizarCategoria = (c: string) =>
  c
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/** Cuenta base de cada categoría sugerida de gasto. */
export const CATEGORIAS_BASE: Record<string, string> = {
  arriendo: '5.2.01',
  remuneraciones: '5.2.02',
  honorarios: '5.2.03',
  'servicios basicos': '5.2.04',
  'internet y telefonia': '5.2.05',
  'transporte y fletes': '5.2.06',
  combustible: '5.2.07',
  mantencion: '5.2.08',
  'comisiones bancarias': '5.2.09',
  'impuestos y patentes': '5.2.10',
  seguros: '5.2.11',
  otros: '5.2.99',
};

/** Clave de cuenta: un rol de sistema (`bancos`) o un código (`codigo:5.2.01`). */
export type ClaveCuenta = string;

export interface LineaRegla {
  cuenta: ClaveCuenta;
  debe: number;
  haber: number;
  glosa?: string;
}

export interface AsientoRegla {
  fecha: string;
  glosa: string;
  lineas: LineaRegla[];
}

const linea = (cuenta: ClaveCuenta, debe: number, haber: number, glosa?: string): LineaRegla => ({
  cuenta,
  debe: Math.max(0, Math.round(debe)),
  haber: Math.max(0, Math.round(haber)),
  ...(glosa ? { glosa } : {}),
});

/** Quita líneas en cero y junta las de una misma cuenta y lado. */
function limpiar(lineas: LineaRegla[]): LineaRegla[] {
  const juntas = new Map<string, LineaRegla>();
  for (const l of lineas) {
    if (l.debe === 0 && l.haber === 0) continue;
    const clave = `${l.cuenta}|${l.debe > 0 ? 'd' : 'h'}`;
    const previa = juntas.get(clave);
    if (previa) {
      previa.debe += l.debe;
      previa.haber += l.haber;
    } else juntas.set(clave, { ...l });
  }
  return [...juntas.values()];
}

export const sumaDebe = (l: Array<{ debe: number }>) => l.reduce((s, x) => s + x.debe, 0);
export const sumaHaber = (l: Array<{ haber: number }>) => l.reduce((s, x) => s + x.haber, 0);
export const cuadra = (l: Array<{ debe: number; haber: number }>) =>
  l.length >= 2 && sumaDebe(l) === sumaHaber(l) && sumaDebe(l) > 0;

/** Un documento de venta o compra con sus montos. Las notas de crédito (61) se asientan al revés. */
export interface DocumentoContable {
  tipoDte: number;
  folio: number;
  fecha: string;
  neto: number;
  exento: number;
  iva: number;
  total: number;
  contraparte: string;
}

const NOMBRE: Record<number, string> = {
  33: 'Factura',
  34: 'Factura exenta',
  39: 'Boleta',
  41: 'Boleta exenta',
  46: 'Factura de compra',
  56: 'Nota de débito',
  61: 'Nota de crédito',
};
const nombreDoc = (d: { tipoDte: number; folio: number }) =>
  `${NOMBRE[d.tipoDte] ?? `DTE ${d.tipoDte}`} N° ${d.folio}`;

/** Invierte debe y haber (notas de crédito). */
const invertir = (l: LineaRegla[]) => l.map((x) => ({ ...x, debe: x.haber, haber: x.debe }));

/**
 * Venta: clientes al debe por el total; ventas (neto), ventas exentas e IVA débito al haber. Lo que
 * sobra del total (impuestos adicionales) va a otros impuestos por pagar.
 */
export function asientoVenta(d: DocumentoContable): AsientoRegla {
  const otros = d.total - d.neto - d.exento - d.iva;
  let lineas = [
    linea('clientes', d.total, 0, d.contraparte),
    linea('ventas', 0, d.neto),
    linea('ventas_exentas', 0, d.exento),
    linea('iva_debito', 0, d.iva),
    ...(otros > 0 ? [linea('impuestos_por_pagar', 0, otros)] : []),
    ...(otros < 0 ? [linea('ventas', -otros, 0, 'Ajuste de redondeo')] : []),
  ];
  if (d.tipoDte === 61) lineas = invertir(lineas);
  return { fecha: d.fecha, glosa: `${nombreDoc(d)} a ${d.contraparte}`, lineas: limpiar(lineas) };
}

/**
 * Compra: la cuenta de su categoría (o compras) por el neto, compras exentas, IVA crédito al debe;
 * proveedores al haber por el total. Una diferencia positiva (impuestos adicionales) va al costo;
 * una negativa (retención, como en la factura de compra), a retenciones por pagar.
 */
export function asientoCompra(d: DocumentoContable, cuentaGasto: ClaveCuenta | null): AsientoRegla {
  const otros = d.total - d.neto - d.exento - d.iva;
  const neto = cuentaGasto ?? 'compras';
  let lineas = [
    linea(neto, d.neto + (otros > 0 ? otros : 0), 0),
    linea(cuentaGasto ?? 'compras_exentas', d.exento, 0),
    linea('iva_credito', d.iva, 0),
    ...(otros < 0 ? [linea('retenciones', 0, -otros)] : []),
    linea('proveedores', 0, d.total, d.contraparte),
  ];
  if (d.tipoDte === 61) lineas = invertir(lineas);
  return { fecha: d.fecha, glosa: `${nombreDoc(d)} de ${d.contraparte}`, lineas: limpiar(lineas) };
}

/** Caja o banco según el tipo de la cuenta de tesorería (sin cuenta, banco). */
export const cuentaTesoreria = (tipo: 'banco' | 'caja' | 'otra' | null): ClaveCuenta =>
  tipo === 'caja' ? 'caja' : 'bancos';

/** Cobro: banco o caja al debe; clientes por lo asignado y anticipos de clientes por el resto. */
export function asientoCobro(p: {
  fecha: string;
  monto: number;
  asignado: number;
  tesoreria: ClaveCuenta;
  contraparte: string | null;
  referencia: string | null;
}): AsientoRegla {
  return {
    fecha: p.fecha,
    glosa: `Cobro${p.contraparte ? ` de ${p.contraparte}` : ''}${p.referencia ? ` · ${p.referencia}` : ''}`,
    lineas: limpiar([
      linea(p.tesoreria, p.monto, 0),
      linea('clientes', 0, Math.min(p.asignado, p.monto)),
      linea('anticipo_clientes', 0, p.monto - Math.min(p.asignado, p.monto)),
    ]),
  };
}

/** Pago: proveedores por lo asignado y anticipos por el resto al debe; banco o caja al haber. */
export function asientoPago(p: {
  fecha: string;
  monto: number;
  asignado: number;
  tesoreria: ClaveCuenta;
  contraparte: string | null;
  referencia: string | null;
}): AsientoRegla {
  return {
    fecha: p.fecha,
    glosa: `Pago${p.contraparte ? ` a ${p.contraparte}` : ''}${p.referencia ? ` · ${p.referencia}` : ''}`,
    lineas: limpiar([
      linea('proveedores', Math.min(p.asignado, p.monto), 0),
      linea('anticipo_proveedores', p.monto - Math.min(p.asignado, p.monto), 0),
      linea(p.tesoreria, 0, p.monto),
    ]),
  };
}

/** Gasto sin DTE: la cuenta de su categoría (u otros gastos) al debe; banco o caja al haber. */
export function asientoGasto(g: {
  fecha: string;
  monto: number;
  descripcion: string;
  cuenta: ClaveCuenta | null;
  tesoreria: ClaveCuenta;
}): AsientoRegla {
  return {
    fecha: g.fecha,
    glosa: g.descripcion,
    lineas: limpiar([
      linea(g.cuenta ?? 'gastos_generales', g.monto, 0),
      linea(g.tesoreria, 0, g.monto),
    ]),
  };
}

/** Traspaso: la cuenta de destino al debe, la de origen al haber (null si es la misma cuenta contable). */
export function asientoTraspaso(t: {
  fecha: string;
  monto: number;
  origen: ClaveCuenta;
  destino: ClaveCuenta;
  nota: string | null;
}): AsientoRegla | null {
  if (t.origen === t.destino) return null;
  return {
    fecha: t.fecha,
    glosa: `Traspaso entre cuentas${t.nota ? ` · ${t.nota}` : ''}`,
    lineas: [linea(t.destino, t.monto, 0), linea(t.origen, 0, t.monto)],
  };
}

/** Huella del asiento calculado: si cambia, el asiento guardado se rehace. */
export function firmaAsiento(a: AsientoRegla): string {
  return createHash('sha256').update(JSON.stringify(a)).digest('hex');
}
