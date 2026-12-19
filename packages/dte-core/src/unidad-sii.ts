/**
 * Unidad del SII que corresponde a una comuna: la que va en el recuadro rojo del documento impreso
 * («S.I.I. - SANTIAGO CENTRO»). Depende del domicilio de la empresa, así que cambia si la
 * empresa se muda.
 *
 * La tabla viene de @devlas/dte-sii (`cert/comunaOficina`, armada con el directorio de oficinas de
 * sii.cl). Es una sugerencia: el emisor confirma su unidad en sii.cl y la guarda en sus datos.
 */

interface TablaComunas {
  getOficinaForComuna(comuna: string): string | null;
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const tabla = require('@devlas/dte-sii/cert/comunaOficina') as TablaComunas;

function sinTildes(texto: string): string {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/** Para comparar comunas: minúsculas, sin tildes y con un espacio entre palabras. */
export function normalizarComuna(comuna: string): string {
  return sinTildes(comuna).toLowerCase().replace(/\s+/g, ' ').trim();
}

/** «MAIPU» → «MAIPÚ»; null si la comuna no está en la tabla. */
export function unidadSiiDeComuna(comuna: string | null | undefined): string | null {
  if (!comuna?.trim()) return null;
  const oficina =
    tabla.getOficinaForComuna(comuna.trim().toLowerCase().replace(/\s+/g, ' ')) ??
    tabla.getOficinaForComuna(normalizarComuna(comuna));
  return oficina ? oficina.replace(/^S\.I\.I\.\s*-\s*/, '').trim() : null;
}
