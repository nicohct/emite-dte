import type { PlantillaConfig } from './plantilla-config';

/**
 * El SII exige que el documento quepa en una hoja (formato DTE v2.5, sección Detalle: «sólo la
 * cantidad de ítems que se pueda imprimir en una hoja»). La capacidad de una plantilla se mide en
 * líneas simples (un ítem sin descripción, sin referencias); aquí se estima cuántas de esas líneas
 * ocupa un documento real.
 */

/** Caracteres por renglón de la columna «Detalle», con la letra por omisión. */
const CARACTERES_POR_RENGLON = 70;

const MM_POR_PT = 25.4 / 72;
/** Interlineado del CSS (`line-height: 1.3`). */
const INTERLINEA = 1.3;
/** Una línea de 1 px, en mm. */
const LINEA_MM = 0.26;

export interface ContenidoDocumento {
  items: Array<{ nombre: string; descripcion?: string | null; descuento?: boolean }>;
  referencias: number;
  descuentoGlobal: boolean;
}

/** Alto (mm) de un renglón con letra de `pt` puntos y `relleno` mm arriba y abajo. */
function renglon(pt: number, relleno = 0): number {
  return pt * INTERLINEA * MM_POR_PT + 2 * relleno;
}

/** Alto (mm) de una línea simple del detalle: lo que mide la capacidad. */
function lineaDetalleMm(config: PlantillaConfig): number {
  const { detalle } = config;
  const relleno = config.base === 'compacta' ? 0.8 : 1.5;
  const linea = detalle.bordes === 'horizontales' || detalle.bordes === 'todos' ? LINEA_MM : 0;
  return renglon(detalle.tamanoLetra, relleno) + linea;
}

/** Alto (mm) de la tabla de referencias con su título, o 0 si no hay. */
function referenciasMm(config: PlantillaConfig, cantidad: number): number {
  if (cantidad === 0) return 0;
  const { referencias, pagina } = config;
  const titulo = referencias.titulo?.trim() ? renglon(pagina.tamanoBase) + 1 : 0;
  const lineas = referencias.bordes === 'ninguno' ? 0 : LINEA_MM;
  const contorno = referencias.contorno === 'ninguno' ? 0 : 2 * LINEA_MM;
  return titulo + (cantidad + 1) * (renglon(referencias.tamanoLetra, 1) + lineas) + contorno;
}

/**
 * Alto (mm) de los textos junto a los totales, todos los tipos (como se mide la capacidad): van en
 * la misma columna que las referencias.
 */
function textosJuntoTotalesMm(config: PlantillaConfig): number {
  const { pagina, totales } = config;
  const anchoColumna = 190 - totales.anchoMm - 8;
  const letra = pagina.tamanoBase * 0.92;
  const porRenglon = Math.max(10, Math.floor(anchoColumna / (letra * 0.5 * MM_POR_PT)));
  let alto = 0;
  for (const b of config.textos.bloques) {
    if (b.ubicacion !== 'junto-totales' || !(b.contenido.trim() || b.titulo?.trim())) continue;
    const renglones = b.contenido.trim()
      ? b.contenido
          .split('\n')
          .reduce((n, l) => n + Math.max(1, Math.ceil(l.length / porRenglon)), 0)
      : 0;
    alto +=
      3 +
      (b.titulo?.trim() ? renglon(pagina.tamanoBase) + 0.8 : 0) +
      renglones * renglon(letra) +
      (b.borde !== 'ninguno' || b.fondo ? 4 : 0);
  }
  return alto;
}

/**
 * Líneas de detalle que se pierden por las referencias. A todo el ancho (bajo o sobre el detalle)
 * restan su alto completo; junto a los totales, sólo lo que la columna de la izquierda (referencias,
 * total en letras y textos) pasa del alto de los totales o de esa misma columna sin referencias.
 */
function lineasDeReferencias(config: PlantillaConfig, cantidad: number): number {
  const tabla = referenciasMm(config, cantidad);
  if (tabla === 0) return 0;
  const linea = lineaDetalleMm(config);
  if (config.referencias.ubicacion !== 'junto-totales') return Math.ceil((tabla + 4) / linea);
  const base = config.pagina.tamanoBase;
  // Neto, IVA y total (este con letra 1,15 veces mayor), como en el documento con que se mide.
  const totales = 2 * renglon(base, 1) + renglon(base * 1.15, 1);
  const enLetras = config.totales.mostrarEnLetras ? renglon(base) : 0;
  const izquierdaSin = enLetras + textosJuntoTotalesMm(config);
  const izquierdaCon = tabla + (enLetras ? 2 : 0) + izquierdaSin;
  return Math.max(0, Math.ceil((izquierdaCon - Math.max(totales, izquierdaSin)) / linea));
}

export function lineasQueOcupa(doc: ContenidoDocumento, config: PlantillaConfig): number {
  // Con letra más chica caben más caracteres por renglón.
  const porRenglon = Math.round((CARACTERES_POR_RENGLON * 9.5) / config.detalle.tamanoLetra);
  let lineas = 0;
  for (const item of doc.items) {
    lineas += Math.max(1, Math.ceil(item.nombre.length / porRenglon));
    if (config.detalle.mostrarDescripcion && item.descripcion) {
      lineas += Math.ceil(item.descripcion.length / porRenglon);
    }
  }
  lineas += lineasDeReferencias(config, doc.referencias);
  if (doc.descuentoGlobal) lineas += 1;
  return lineas;
}
