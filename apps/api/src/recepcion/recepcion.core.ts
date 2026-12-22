import {
  ACCIONES_RECLAMO,
  fechaChile,
  type AccionRecibido,
  type Ambiente,
} from '@emite-dte/dte-core';

/** Días corridos para reclamar el contenido de una factura recibida (Ley 19.983, art. 4). */
export const DIAS_RECLAMO = 8;

/** Mensajes con más días que el plazo de reclamo no reciben acuse automático: llegaría tarde. */
export const DIAS_MAXIMOS_ACUSE = DIAS_RECLAMO;

/**
 * Último día para reclamar: 8 días corridos desde la recepción, contados en hora de Chile. El SII
 * cuenta desde que él recibió el documento; la fecha del correo es la mejor aproximación que tiene
 * la casilla y suele ser el mismo día (limitación conocida).
 */
export function plazoReclamo(recibidoEn: Date): string {
  const base = new Date(`${fechaChile(recibidoEn)}T00:00:00Z`);
  base.setUTCDate(base.getUTCDate() + DIAS_RECLAMO);
  return base.toISOString().slice(0, 10);
}

/** Días que quedan para reclamar (0 = vence hoy; negativo = vencido). */
export function diasParaReclamar(plazo: Date | string, ahora: Date = new Date()): number {
  const fin = typeof plazo === 'string' ? plazo : plazo.toISOString().slice(0, 10);
  const hoy = Date.parse(`${fechaChile(ahora)}T00:00:00Z`);
  return Math.round((Date.parse(`${fin}T00:00:00Z`) - hoy) / 86_400_000);
}

/** ¿Corresponde enviar el acuse automático de un mensaje recibido en esta fecha? */
export function correspondeAcuse(recibidoEn: Date, ahora: Date = new Date()): boolean {
  return ahora.getTime() - recibidoEn.getTime() <= DIAS_MAXIMOS_ACUSE * 86_400_000;
}

/** Dirección de respuesta: `Reply-To` si viene, si no `From`. Sólo una dirección simple. */
export function direccionRespuesta(
  replyTo: string | undefined,
  from: string | undefined,
): string | null {
  for (const candidato of [replyTo, from]) {
    // Sólo el final: la expresión no está anclada al inicio y con textos largos retrocede mucho.
    const texto = (candidato?.trim() ?? '').slice(-320);
    const m = /<?([^\s<>@"]+@[^\s<>@"]+\.[^\s<>@"]+)>?\s*$/.exec(texto);
    if (m) return m[1]!.toLowerCase();
  }
  return null;
}

/** Estado de la bandeja que deja una acción registrada en el SII. */
export function estadoPorAccion(accion: AccionRecibido): 'aceptado' | 'reclamado' {
  return ACCIONES_RECLAMO.includes(accion) ? 'reclamado' : 'aceptado';
}

/**
 * ¿Se puede tramitar en el SII un recibido de este ambiente desde esta instalación? Consultar se
 * puede siempre (sólo lee). Registrar una acción es definitivo: sólo en el ambiente propio de la
 * instalación, y desarrollo sólo en certificación, aunque su base tenga recibidos reales.
 */
export function motivoSinTramite(
  ambiente: Ambiente,
  instalacion: 'dev' | 'certificacion' | 'produccion',
): string | null {
  if (instalacion === 'dev' && ambiente === 'produccion') {
    return 'Desarrollo no acepta ni reclama documentos de producción ante el SII';
  }
  if (instalacion !== 'dev' && ambiente !== instalacion) {
    return `Esta instalación es de ${instalacion}: no tramita documentos de ${ambiente}`;
  }
  return null;
}
