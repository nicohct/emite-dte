/**
 * Continuidad de folios de un tipo: qué números entre el primero y el último conocido no tienen
 * documento, y si cada hueco está explicado (anulado en el SII) o no. Cálculo puro; el servicio
 * reúne los folios usados (con y sin XML), los anulados y los asignados sin documento.
 */

export type EstadoHueco = 'sin_explicar' | 'anulado' | 'asignado_sin_documento';

export interface AnulacionFolio {
  loteId: string;
  /** AAAA-MM-DD, o null si no se anotó. */
  fechaAnulacionSii: string | null;
  motivo: string;
}

export interface VecinoFolio {
  folio: number;
  /** AAAA-MM-DD de emisión. */
  fecha: string | null;
}

export interface Hueco {
  desde: number;
  hasta: number;
  cantidad: number;
  estado: EstadoHueco;
  anulacion: AnulacionFolio | null;
  /** Documento inmediatamente antes y después: su fecha ubica el mes del hueco. */
  anterior: VecinoFolio | null;
  siguiente: VecinoFolio | null;
}

export interface EntradaContinuidad {
  /** Primer folio esperado (1 salvo que se indique otro). */
  desde: number;
  /** Folio → fecha de emisión de los documentos que existen (con o sin XML). */
  usados: Map<number, string | null>;
  anulados: Map<number, AnulacionFolio>;
  /** Folios que la emisión tomó de un CAF pero cuyo documento no existe. */
  asignadosSinDocumento: Set<number>;
}

export interface Continuidad {
  desde: number;
  /** Último folio usado o anulado; null si no hay ninguno. */
  hasta: number | null;
  usados: number;
  anulados: number;
  sinExplicar: number;
  huecos: Hueco[];
}

/**
 * Agrupa los folios faltantes en rangos del mismo estado (y del mismo lote si están anulados).
 * Recorre sólo los folios conocidos, ordenados, y salta de uno a otro: el costo depende de las
 * filas, no de la distancia entre números (un folio anulado muy alto no alarga el cálculo).
 */
export function calcularContinuidad(e: EntradaContinuidad): Continuidad {
  const desde = e.desde;
  const conocidos = [
    ...new Set([...e.usados.keys(), ...e.anulados.keys(), ...e.asignadosSinDocumento]),
  ].sort((a, b) => a - b);
  const hasta = conocidos.length ? conocidos[conocidos.length - 1]! : null;
  const huecos: Hueco[] = [];
  let anterior: VecinoFolio | null = null;

  const agregar = (d: number, h: number, estado: EstadoHueco, anulacion: AnulacionFolio | null) => {
    const ultimo = huecos.at(-1);
    const pegado = ultimo !== undefined && ultimo.hasta === d - 1;
    if (pegado && ultimo.estado === estado && ultimo.anulacion?.loteId === anulacion?.loteId) {
      ultimo.hasta = h;
      ultimo.cantidad += h - d + 1;
      return;
    }
    // Un hueco pegado a otro de distinto estado comparte con él el documento anterior.
    huecos.push({
      desde: d,
      hasta: h,
      cantidad: h - d + 1,
      estado,
      anulacion,
      anterior: pegado ? ultimo.anterior : anterior,
      siguiente: null,
    });
  };

  let previo = desde - 1;
  for (const folio of conocidos) {
    if (folio < desde) continue;
    if (folio > previo + 1) agregar(previo + 1, folio - 1, 'sin_explicar', null);
    previo = folio;
    if (e.usados.has(folio)) {
      const ultimo = huecos.at(-1);
      const pegado = ultimo !== undefined && ultimo.hasta === folio - 1;
      anterior = { folio, fecha: e.usados.get(folio) ?? null };
      // El documento cierra el hueco que venía y los contiguos de otro estado.
      for (let i = huecos.length - 1; pegado && i >= 0 && huecos[i]!.siguiente === null; i -= 1)
        huecos[i]!.siguiente = anterior;
      continue;
    }
    const anulacion = e.anulados.get(folio) ?? null;
    agregar(folio, folio, anulacion ? 'anulado' : 'asignado_sin_documento', anulacion);
  }

  return {
    desde,
    hasta,
    usados: [...e.usados.keys()].filter((f) => f >= desde).length,
    anulados: huecos.filter((h) => h.estado === 'anulado').reduce((s, h) => s + h.cantidad, 0),
    sinExplicar: huecos.filter((h) => h.estado !== 'anulado').reduce((s, h) => s + h.cantidad, 0),
    huecos,
  };
}

/**
 * Primer folio esperado de un tipo: el inicio del CAF más bajo cargado (un CAF de Maullin puede
 * partir en 101), salvo que haya folios anteriores a él (el historial de otro sistema): entonces 1.
 */
export function inicioEsperado(
  primerCaf: number | undefined,
  t: {
    usados: Map<number, unknown>;
    anulados: Map<number, unknown>;
    asignadosSinDocumento: Set<number>;
  },
): number {
  if (primerCaf === undefined) return 1;
  const conocidos = [...t.usados.keys(), ...t.anulados.keys(), ...t.asignadosSinDocumento];
  return conocidos.some((f) => f < primerCaf) ? 1 : primerCaf;
}

/** «1–7, 15, 70» para un mensaje. */
export function resumirFolios(folios: number[]): string {
  const partes: string[] = [];
  for (let i = 0; i < folios.length;) {
    let j = i;
    while (j + 1 < folios.length && folios[j + 1] === folios[j]! + 1) j += 1;
    partes.push(i === j ? `${folios[i]}` : `${folios[i]}–${folios[j]}`);
    i = j + 1;
  }
  return partes.join(', ');
}

/**
 * Folios de `desde`–`hasta` que no pertenecen a ningún CAF cargado: se timbraron con otro sistema
 * y la base sólo conoce de ellos lo que se importó, así que «sin documento» no significa «sin
 * usar» (17-12-2026: «Anular 1217–1248» con 27 folios ya recibidos por el SII).
 */
export function foliosSinCaf(
  desde: number,
  hasta: number,
  cafs: ReadonlyArray<{ folioDesde: number; folioHasta: number }>,
): number {
  const cubiertos = unirTramos(
    cafs
      .map((c) => ({ desde: Math.max(c.folioDesde, desde), hasta: Math.min(c.folioHasta, hasta) }))
      .filter((t) => t.desde <= t.hasta),
  ).reduce((s, t) => s + t.hasta - t.desde + 1, 0);
  return hasta - desde + 1 - cubiertos;
}

/** Tramos contiguos de `desde`–`hasta` sin ningún folio de `excluidos` (ADR-028). */
export function tramosLibres(
  desde: number,
  hasta: number,
  excluidos: ReadonlySet<number>,
): Array<{ desde: number; hasta: number }> {
  const tramos: Array<{ desde: number; hasta: number }> = [];
  let inicio: number | null = null;
  for (let f = desde; f <= hasta; f++) {
    if (excluidos.has(f)) {
      if (inicio !== null) tramos.push({ desde: inicio, hasta: f - 1 });
      inicio = null;
    } else if (inicio === null) {
      inicio = f;
    }
  }
  if (inicio !== null) tramos.push({ desde: inicio, hasta });
  return tramos;
}

/** Junta tramos que se tocan o se solapan, ordenados. */
export function unirTramos(
  tramos: ReadonlyArray<{ desde: number; hasta: number }>,
): Array<{ desde: number; hasta: number }> {
  const orden = [...tramos].sort((a, b) => a.desde - b.desde);
  const salida: Array<{ desde: number; hasta: number }> = [];
  for (const t of orden) {
    const ultimo = salida[salida.length - 1];
    if (ultimo && t.desde <= ultimo.hasta + 1) ultimo.hasta = Math.max(ultimo.hasta, t.hasta);
    else salida.push({ ...t });
  }
  return salida;
}
