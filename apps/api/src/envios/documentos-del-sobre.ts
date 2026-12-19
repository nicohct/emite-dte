import type { EstadisticaEnvio, EstadoEnvioSii } from '@emite-dte/dte-core';

/**
 * Qué hacer con los documentos de un sobre que el SII ya procesó (EPR o RPR). El estado del sobre
 * no es el de los documentos: el 30-10-2026 un sobre «EPR - Envío Procesado» traía su única
 * factura rechazada por CAF vencido y el sistema la dio por aceptada.
 *
 * - `todos_aceptados`: la estadística dice que no hubo rechazos: cada documento toma el estado
 *   del sobre (aceptado, o aceptado con reparos).
 * - `todos_rechazados`: todos los informados fueron rechazados.
 * - `consultar_cada_uno`: la estadística no alcanza para repartir (mezcla de aceptados y
 *   rechazados, o no vino): hay que preguntar documento por documento (QueryEstDte).
 */
export type DecisionSobre = 'todos_aceptados' | 'todos_rechazados' | 'consultar_cada_uno';

export function decidirPorEstadisticas(
  estado: EstadoEnvioSii,
  estadisticas: EstadisticaEnvio[] | undefined,
  documentos: number,
): DecisionSobre {
  if (estado !== 'EPR' && estado !== 'RPR') return 'todos_rechazados';
  if (!estadisticas || estadisticas.length === 0) return 'consultar_cada_uno';
  const total = (f: (e: EstadisticaEnvio) => number) => estadisticas.reduce((s, e) => s + f(e), 0);
  const informados = total((e) => e.informados);
  const rechazados = total((e) => e.rechazados);
  if (informados !== documentos) return 'consultar_cada_uno';
  if (rechazados === 0) return 'todos_aceptados';
  if (rechazados === informados) return 'todos_rechazados';
  return 'consultar_cada_uno';
}

/** Texto que ve el usuario cuando el sobre fue procesado pero el SII no tomó el documento. */
export function detalleRechazoEnSobre(
  glosaSobre: string,
  documento?: { estado: string; glosa: string },
): string {
  const base = `Sobre ${glosaSobre.toLowerCase()}, pero el SII rechazó este documento`;
  const motivo = documento ? ` (${documento.estado}: ${documento.glosa})` : '';
  return `${base}${motivo}. El detalle del rechazo (CAF vencido, firma, esquema) llega por correo a la casilla de contacto registrada en el SII.`;
}
