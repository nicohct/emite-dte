import { TIPOS_DTE, formatearRut } from '@emite-dte/shared';
import type { EstadoCotizacion, EstadoDte, EstadoOrdenCompra } from './tipos';

const PESOS = new Intl.NumberFormat('es-CL', {
  style: 'currency',
  currency: 'CLP',
  maximumFractionDigits: 0,
});
const NUMERO = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 6 });

const DOLARES = new Intl.NumberFormat('es-CL', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 3,
});

export const pesos = (n: number | null | undefined): string => PESOS.format(Number(n ?? 0));
/** Dólares con hasta tres decimales: lo que cuesta una llamada a la IA («US$0,026»). */
export const dolares = (n: number | null | undefined): string => DOLARES.format(Number(n ?? 0));
export const numero = (n: number | null | undefined): string => NUMERO.format(Number(n ?? 0));
export const rut = (r: string | null | undefined): string => (r ? formatearRut(r, true) : '');

/** "2026-10-20T00:00:00.000Z" o "2026-10-20" → "20-10-2026" (fechas tributarias, sin zona). */
export function fecha(valor: string | null | undefined): string {
  if (!valor) return '';
  const [a, m, d] = valor.slice(0, 10).split('-');
  return `${d}-${m}-${a}`;
}

/** Instante con hora en la zona de Chile. */
export function fechaHora(valor: string | null | undefined): string {
  if (!valor) return '';
  return new Intl.DateTimeFormat('es-CL', {
    timeZone: 'America/Santiago',
    dateStyle: 'short',
    timeStyle: 'medium',
  }).format(new Date(valor));
}

/** Fecha de hoy en Chile (AAAA-MM-DD), que es la que vale para la emisión. */
export function hoyChile(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(new Date());
}

export function sumarDias(fechaIso: string, dias: number): string {
  const d = new Date(`${fechaIso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

export function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(hasta) - Date.parse(desde)) / 86_400_000);
}

export function nombreTipo(tipo: number): string {
  return (TIPOS_DTE as Record<number, string>)[tipo] ?? `Tipo ${tipo}`;
}

/** Nombres cortos para tablas. */
export const TIPO_CORTO: Record<number, string> = {
  33: 'Factura',
  34: 'Factura exenta',
  39: 'Boleta',
  41: 'Boleta exenta',
  52: 'Guía',
  56: 'Nota de débito',
  61: 'Nota de crédito',
  914: 'Importación (DIN)',
};

/** Nombre para guardar un documento: «Factura 1250 - Cliente» (sin extensión). */
export function nombreArchivoDte(
  tipo: number,
  folio: number | null,
  razonSocial?: string | null,
): string {
  const partes = [`${TIPO_CORTO[tipo] ?? nombreTipo(tipo)} ${folio ?? 'borrador'}`];
  if (razonSocial?.trim()) partes.push(razonSocial.trim());
  return partes
    .join(' - ')
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .slice(0, 120)
    .replace(/[ .]+$/, '');
}

export const ESTADOS: Record<EstadoDte, { texto: string; clase: string }> = {
  borrador: { texto: 'Borrador', clase: 'gris' },
  emitido: { texto: 'Emitido, por enviar', clase: 'azul' },
  enviado_sii: { texto: 'En el SII', clase: 'azul' },
  aceptado: { texto: 'Aceptado', clase: 'verde' },
  aceptado_reparos: { texto: 'Aceptado con reparos', clase: 'amarillo' },
  rechazado: { texto: 'Rechazado', clase: 'rojo' },
  folio_anulado: { texto: 'Folio anulado', clase: 'gris' },
  anulado: { texto: 'Anulado', clase: 'gris' },
  importado: { texto: 'Importado', clase: 'gris' },
  descartado: { texto: 'Descartado', clase: 'gris' },
};

export const EN_PROCESO: EstadoDte[] = ['emitido', 'enviado_sii'];

/** Tipos de documento de referencia más usados (TpoDocRef). Se admite cualquier código de 3 caracteres. */
export const TIPOS_REFERENCIA: Array<{ codigo: string; nombre: string }> = [
  { codigo: '33', nombre: 'Factura electrónica' },
  { codigo: '34', nombre: 'Factura exenta electrónica' },
  { codigo: '52', nombre: 'Guía de despacho electrónica' },
  { codigo: '56', nombre: 'Nota de débito electrónica' },
  { codigo: '61', nombre: 'Nota de crédito electrónica' },
  { codigo: '801', nombre: 'Orden de compra' },
  { codigo: '802', nombre: 'Nota de pedido' },
  { codigo: '803', nombre: 'Contrato' },
  { codigo: 'HES', nombre: 'Hoja de entrada de servicios' },
  { codigo: 'COT', nombre: 'Cotización' },
];

export const INDICADORES_TRASLADO: Record<number, string> = {
  1: 'Operación constituye venta',
  2: 'Ventas por efectuar',
  3: 'Consignaciones',
  4: 'Entrega gratuita',
  5: 'Traslados internos',
  6: 'Otros traslados no venta',
  7: 'Devolución de mercaderías',
  8: 'Traslado para exportación',
  9: 'Venta para exportación',
};

export const TIPOS_DESPACHO: Record<number, string> = {
  1: 'Por cuenta del receptor (retira)',
  2: 'Por cuenta del emisor a instalaciones del cliente',
  3: 'Por cuenta del emisor a otras instalaciones',
};

export const TIPOS_EVENTO: Record<string, string> = {
  creado: 'Creado',
  editado: 'Editado',
  emitido: 'Emitido (folio, timbre y firma)',
  encolado: 'Encolado para envío',
  enviado_sii: 'Enviado al SII',
  error_envio: 'Error al enviar',
  estado_sii: 'Respuesta del SII',
  aviso_pendiente: 'Aviso por correo: más de 24 h sin respuesta del SII',
  pdf_generado: 'PDF generado',
  correo_enviado: 'Correo enviado al receptor',
  correo_error: 'Error al enviar el correo',
  correo_omitido: 'Correo no enviado',
  importado: 'Importado de otro sistema',
  sobre_agregado: 'Sobre agregado',
  descartado: 'Borrador descartado',
  nota: 'Nota',
};

export const ESTADOS_ORDEN_COMPRA: Record<EstadoOrdenCompra, { texto: string; clase: string }> = {
  borrador: { texto: 'Borrador', clase: 'gris' },
  enviada: { texto: 'Enviada', clase: 'azul' },
  confirmada: { texto: 'Confirmada', clase: 'azul' },
  recibida_parcial: { texto: 'Recibida en parte', clase: 'amarillo' },
  recibida: { texto: 'Recibida', clase: 'verde' },
  cerrada: { texto: 'Cerrada', clase: 'gris' },
  anulada: { texto: 'Anulada', clase: 'gris' },
};

/** «$ 13.800» en pesos; «USD 1.234,50» en otra moneda. */
export const monto = (n: number | null | undefined, moneda: string): string =>
  moneda === 'CLP'
    ? pesos(n)
    : `${moneda} ${Number(n ?? 0).toLocaleString('es-CL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const ESTADOS_COTIZACION: Record<EstadoCotizacion, { texto: string; clase: string }> = {
  borrador: { texto: 'Borrador', clase: 'gris' },
  enviada: { texto: 'Enviada', clase: 'azul' },
  aceptada: { texto: 'Aceptada', clase: 'verde' },
  rechazada: { texto: 'Rechazada', clase: 'rojo' },
  vencida: { texto: 'Vencida', clase: 'amarillo' },
  facturada: { texto: 'Facturada', clase: 'verde' },
  anulada: { texto: 'Anulada', clase: 'gris' },
};
