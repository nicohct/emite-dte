import { TIPOS_DTE } from '@emite-dte/shared';
import { PLANTILLA_RECORDATORIO, aplicarPlantilla } from './calculos';

const PESOS = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP' });
const ddmmaaaa = (iso: string) => iso.split('-').reverse().join('-');

function escapar(v: string): string {
  return v
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface DocumentoCobranza {
  tipoDte: number;
  folio: number;
  fechaEmision: string;
  vencimiento: string;
  saldo: number;
  diasVencido: number;
}

export interface MensajeCobranza {
  asunto: string;
  texto: string;
  html: string;
}

/** Una línea por documento: «Factura electrónica N° 1042, emitida el 01-12-2026, vence el 31-12-2026: saldo $100.000». */
export function lineaDocumento(d: DocumentoCobranza): string {
  const tipo = (TIPOS_DTE as Record<number, string>)[d.tipoDte] ?? `DTE ${d.tipoDte}`;
  const atraso =
    d.diasVencido > 0
      ? ` (vencida hace ${d.diasVencido} ${d.diasVencido === 1 ? 'día' : 'días'})`
      : '';
  return `- ${tipo} N° ${d.folio}, emitida el ${ddmmaaaa(d.fechaEmision)}, vence el ${ddmmaaaa(d.vencimiento)}: saldo ${PESOS.format(d.saldo)}${atraso}`;
}

/**
 * Estado de cuenta o recordatorio de cobro. El recordatorio usa la plantilla
 * del emisor (o la de la aplicación); el estado de cuenta, un texto fijo con la fecha de corte.
 */
export function armarCobranza(
  tipo: 'estado_cuenta' | 'recordatorio',
  emisor: {
    razonSocial: string;
    email: string | null;
    telefono: string | null;
    plantillaRecordatorio: string | null;
  },
  cliente: string,
  documentos: DocumentoCobranza[],
  hoy: string,
): MensajeCobranza {
  const total = documentos.reduce((s, d) => s + d.saldo, 0);
  const vencido = documentos.reduce((s, d) => s + (d.diasVencido > 0 ? d.saldo : 0), 0);
  const listado = documentos.map(lineaDocumento).join('\n');
  const firma = [emisor.razonSocial, emisor.email, emisor.telefono].filter(Boolean).join('\n');
  const texto =
    tipo === 'recordatorio'
      ? aplicarPlantilla(emisor.plantillaRecordatorio?.trim() || PLANTILLA_RECORDATORIO, {
          cliente,
          empresa: firma,
          total: PESOS.format(total),
          vencido: PESOS.format(vencido),
          documentos: listado,
        })
      : [
          `Estimados ${cliente}:`,
          '',
          `Les enviamos su estado de cuenta con ${emisor.razonSocial} al ${ddmmaaaa(hoy)}.`,
          '',
          documentos.length ? listado : 'No registramos documentos con saldo pendiente.',
          '',
          `Total pendiente: ${PESOS.format(total)}${vencido ? ` (vencido: ${PESOS.format(vencido)})` : ''}.`,
          '',
          'Si encuentran alguna diferencia, les agradeceremos avisarnos respondiendo este correo.',
          '',
          'Saludos cordiales,',
          firma,
        ].join('\n');
  const asunto =
    tipo === 'recordatorio'
      ? `Recordatorio de pago - ${emisor.razonSocial}`
      : `Estado de cuenta al ${ddmmaaaa(hoy)} - ${emisor.razonSocial}`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1f2937">${texto
    .split('\n')
    .map((l) => (l ? `<p style="margin:0 0 4px">${escapar(l)}</p>` : '<br>'))
    .join('')}</div>`;
  return { asunto, texto, html };
}
