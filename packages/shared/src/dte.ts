/** Tipos de DTE que maneja el sistema (código SII → nombre). */
export const TIPOS_DTE = {
  33: 'Factura electrónica',
  34: 'Factura no afecta o exenta electrónica',
  39: 'Boleta electrónica',
  41: 'Boleta exenta electrónica',
  52: 'Guía de despacho electrónica',
  56: 'Nota de débito electrónica',
  61: 'Nota de crédito electrónica',
} as const;

export type TipoDte = keyof typeof TIPOS_DTE;

export const TIPOS_BOLETA: readonly TipoDte[] = [39, 41];

/** Tipos que exigen al menos una referencia al documento que modifican. */
export const TIPOS_CON_REFERENCIA_OBLIGATORIA: readonly TipoDte[] = [56, 61];

/** RUT del SII como receptor de los sobres de envío. */
export const RUT_SII = '60803000-K';

/** Tasa de IVA vigente en Chile (por ciento). */
export const TASA_IVA = 19;

/** Código de referencia en NC/ND: 1 anula, 2 corrige texto, 3 corrige montos. */
export const CODIGOS_REFERENCIA = {
  1: 'Anula documento de referencia',
  2: 'Corrige texto del documento de referencia',
  3: 'Corrige montos',
} as const;

export type CodigoReferencia = keyof typeof CODIGOS_REFERENCIA;

/** Forma de pago del encabezado: 1 contado, 2 crédito, 3 sin costo. */
export const FORMAS_PAGO = {
  1: 'Contado',
  2: 'Crédito',
  3: 'Sin costo',
} as const;

export type FormaPago = keyof typeof FORMAS_PAGO;

export function esTipoDte(valor: number): valor is TipoDte {
  return Object.prototype.hasOwnProperty.call(TIPOS_DTE, valor);
}
