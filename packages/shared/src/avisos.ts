/**
 * Umbrales de aviso que comparten la pantalla «Folios y certificado» y el correo del worker: lo
 * que se ve en amarillo en la pantalla es lo que llega por correo.
 */
export const UMBRALES_AVISO = {
  /** Con menos folios disponibles que esto en un tipo, «quedan pocos». */
  pocosFolios: 20,
  /** Días antes de que el SII deje de aceptar un CAF (6 meses desde su autorización). */
  diasCaf: 30,
  /** Días antes del vencimiento del certificado digital. */
  diasCertificado: 60,
} as const;
