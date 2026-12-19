import bwipjs from 'bwip-js';

/**
 * Timbre electrónico como PDF417 en SVG. Entrada: el bloque <TED> tal cual (ISO-8859-1).
 *
 * Reglas del SII: nivel de corrección 5, módulo (X) de 6,7 mils o más (0,17 mm), filas de 3 X
 * (instructivo técnico, A.2.5: el código no se estira, conserva su proporción), entre 2 × 5 y
 * 4 × 9 cm (manual de muestras impresas, 1.5) y como recomendación hasta 3 cm de alto. Un TED real
 * (con el CAF) ocupa unos 700 bytes: con 12 columnas a 72 mm mediría 42 mm de alto, así que se
 * eligen las columnas que dejan el código cerca del ancho objetivo y dentro de esos límites.
 */
export const TIMBRE = {
  anchoObjetivoMm: 72,
  anchoMinMm: 50,
  anchoMaxMm: 90,
  altoMinMm: 20,
  /** El máximo recomendado; el permitido es 40. */
  altoMaxMm: 30,
  moduloMinMm: 0.17,
} as const;

export interface TimbreImpreso {
  svg: string;
  anchoMm: number;
  altoMm: number;
}

function pdf417(ted: string, columnas: number): { svg: string; ancho: number; alto: number } {
  const svg = bwipjs.toSVG({
    bcid: 'pdf417',
    text: ted,
    columns: columnas,
    eclevel: 5,
    scale: 1,
    paddingwidth: 0,
    paddingheight: 0,
  } as Parameters<typeof bwipjs.toSVG>[0]);
  const [, , ancho, alto] = (/viewBox="([^"]+)"/.exec(svg)?.[1] ?? '0 0 1 1')
    .split(' ')
    .map(Number);
  return { svg, ancho: ancho!, alto: alto! };
}

export function timbrePdf417(ted: string): TimbreImpreso {
  let mejor: (TimbreImpreso & { distancia: number }) | undefined;
  for (let columnas = 8; columnas <= 20; columnas++) {
    const { svg, ancho, alto } = pdf417(ted, columnas);
    const proporcion = alto / ancho;
    const min = Math.max(
      TIMBRE.anchoMinMm,
      TIMBRE.moduloMinMm * ancho,
      TIMBRE.altoMinMm / proporcion,
    );
    const max = Math.min(TIMBRE.anchoMaxMm, TIMBRE.altoMaxMm / proporcion);
    if (min > max) continue;
    const anchoMm = Math.min(max, Math.max(min, TIMBRE.anchoObjetivoMm));
    const distancia = Math.abs(anchoMm - TIMBRE.anchoObjetivoMm);
    // Con la misma distancia gana la de menos columnas: módulos más anchos, más fácil de leer.
    if (!mejor || distancia < mejor.distancia - 0.01) {
      mejor = { svg, anchoMm, altoMm: anchoMm * proporcion, distancia };
    }
    if (mejor?.distancia === 0) break;
  }
  if (!mejor) {
    // No pasa con un TED normal; uno enorme queda al ancho máximo aunque supere el alto.
    const { svg, ancho, alto } = pdf417(ted, 20);
    mejor = {
      svg,
      anchoMm: TIMBRE.anchoMaxMm,
      altoMm: (TIMBRE.anchoMaxMm * alto) / ancho,
      distancia: 0,
    };
  }
  const { svg, anchoMm, altoMm } = mejor;
  return {
    svg: svg.replace(
      '<svg ',
      `<svg width="${anchoMm.toFixed(2)}mm" height="${altoMm.toFixed(2)}mm" `,
    ),
    anchoMm,
    altoMm,
  };
}

/**
 * Ancho de Arial (Liberation Sans en Gotenberg, de las mismas medidas) en milésimas de la letra,
 * desde el espacio (32) hasta «~» (126). Las letras con tilde miden lo mismo que sin ella.
 */
const ANCHOS_ARIAL = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556,
  556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667,
  611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667,
  667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500,
  222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];

/** Ancho de un texto en Arial, en múltiplos del tamaño de la letra. */
export function anchoArial(texto: string): number {
  let total = 0;
  for (const c of texto.normalize('NFD').replace(/[̀-ͯ]/g, '')) {
    const codigo = c.charCodeAt(0);
    total += c === '°' ? 400 : (ANCHOS_ARIAL[codigo - 32] ?? 556);
  }
  return total / 1000;
}

const MM_POR_PT = 25.4 / 72;

/**
 * Tamaño de letra (pt) para que el texto mida el ancho dado, entre 6 pt (el mínimo del SII para
 * las leyendas del timbre) y `maximo`.
 */
export function letraParaAncho(texto: string, anchoMm: number, maximo = 9): number {
  // 2 % de holgura por el redondeo de las medidas de la letra al imprimir.
  const pt = (anchoMm * 0.98) / (anchoArial(texto) * MM_POR_PT);
  return Math.round(Math.min(maximo, Math.max(6, pt)) * 10) / 10;
}
