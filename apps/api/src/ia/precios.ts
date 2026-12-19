/**
 * Precios de lista de los modelos (ADR-029), en dólares por millón de tokens, para estimar el
 * costo de cada uso en el momento en que ocurre. El costo queda guardado con el uso: si el
 * proveedor cambia la lista, lo histórico no se recalcula. Fuente: la página de precios de cada
 * proveedor (docs/fuentes.md); revisada el 28-10-2026.
 */

export interface PrecioModelo {
  /** Nombre para mostrar. */
  nombre: string;
  entrada: number;
  salida: number;
  /** Lectura de caché de prompt (por millón de tokens). */
  cacheLectura: number;
  /** Escritura de caché de prompt (por millón de tokens). */
  cacheEscritura: number;
}

/** Costo de una búsqueda web del proveedor (Anthropic: US$10 por 1.000 búsquedas). */
export const BUSQUEDA_WEB_USD = 0.01;

export const PRECIOS: Record<string, PrecioModelo> = {
  'claude-haiku-5-5': {
    nombre: 'Claude Haiku 5.5',
    entrada: 0.1,
    salida: 0.5,
    cacheLectura: 0.01,
    cacheEscritura: 0.125,
  },
  'claude-sonnet-5-5': {
    nombre: 'Claude Sonnet 5.5',
    entrada: 2,
    salida: 10,
    cacheLectura: 0.2,
    cacheEscritura: 2.5,
  },
  'claude-opus-5-5': {
    nombre: 'Claude Opus 5.5',
    entrada: 4,
    salida: 20,
    cacheLectura: 0.2,
    cacheEscritura: 5,
  },
};

/** Tokens y búsquedas de una vuelta completa con un modelo. */
export interface ConsumoModelo {
  modelo: string;
  entrada: number;
  salida: number;
  cacheLectura: number;
  cacheEscritura: number;
  busquedas: number;
}

/** El precio del modelo exacto o, si el proveedor devolvió un alias con sufijo, el de su familia. */
export function precioDe(modelo: string): PrecioModelo | null {
  if (PRECIOS[modelo]) return PRECIOS[modelo]!;
  const familia = Object.keys(PRECIOS).find((m) => modelo.startsWith(`${m}-`));
  return familia ? PRECIOS[familia]! : null;
}

/**
 * Costo estimado en dólares, redondeado a millonésimas. Un modelo sin precio conocido no cobra
 * tokens (queda avisado en el log; mejor un cero visible que una llamada sin registrar), pero las
 * búsquedas web se cobran igual: su precio no depende del modelo.
 */
export function costoUsd(c: ConsumoModelo): number {
  const p = precioDe(c.modelo);
  const tokens = p
    ? (c.entrada * p.entrada +
        c.salida * p.salida +
        c.cacheLectura * p.cacheLectura +
        c.cacheEscritura * p.cacheEscritura) /
      1_000_000
    : 0;
  return Math.round((tokens + c.busquedas * BUSQUEDA_WEB_USD) * 1_000_000) / 1_000_000;
}
