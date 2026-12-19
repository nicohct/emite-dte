import { describe, expect, it } from 'vitest';
import {
  calcularContinuidad,
  foliosSinCaf,
  inicioEsperado,
  resumirFolios,
  tramosLibres,
  unirTramos,
  type AnulacionFolio,
} from './continuidad';

const LOTE: AnulacionFolio = { loteId: 'l1', fechaAnulacionSii: '2026-10-26', motivo: 'Rechazado' };

function usados(...folios: number[]): Map<number, string | null> {
  return new Map(folios.map((f) => [f, `2026-01-${String(f).padStart(2, '0')}`]));
}

describe('calcularContinuidad', () => {
  it('sin folios no hay rango ni huecos', () => {
    const c = calcularContinuidad({
      desde: 1,
      usados: new Map(),
      anulados: new Map(),
      asignadosSinDocumento: new Set(),
    });
    expect(c).toMatchObject({ hasta: null, usados: 0, sinExplicar: 0, huecos: [] });
  });

  it('agrupa los faltantes en rangos con los documentos vecinos', () => {
    const c = calcularContinuidad({
      desde: 1,
      usados: usados(3, 4, 8),
      anulados: new Map(),
      asignadosSinDocumento: new Set(),
    });
    expect(c.hasta).toBe(8);
    expect(c.sinExplicar).toBe(5);
    expect(c.huecos).toEqual([
      expect.objectContaining({
        desde: 1,
        hasta: 2,
        cantidad: 2,
        estado: 'sin_explicar',
        anterior: null,
        siguiente: { folio: 3, fecha: '2026-01-03' },
      }),
      expect.objectContaining({
        desde: 5,
        hasta: 7,
        anterior: { folio: 4, fecha: '2026-01-04' },
        siguiente: { folio: 8, fecha: '2026-01-08' },
      }),
    ]);
  });

  it('separa lo anulado de lo que falta explicar y comparte los vecinos', () => {
    const c = calcularContinuidad({
      desde: 1,
      usados: usados(1, 6),
      anulados: new Map([
        [2, LOTE],
        [3, LOTE],
      ]),
      asignadosSinDocumento: new Set([5]),
    });
    expect(c.anulados).toBe(2);
    expect(c.sinExplicar).toBe(2);
    expect(c.huecos.map((h) => [h.desde, h.hasta, h.estado])).toEqual([
      [2, 3, 'anulado'],
      [4, 4, 'sin_explicar'],
      [5, 5, 'asignado_sin_documento'],
    ]);
    for (const h of c.huecos) {
      expect(h.anterior?.folio).toBe(1);
      expect(h.siguiente?.folio).toBe(6);
    }
    expect(c.huecos[0]!.anulacion).toEqual(LOTE);
  });

  it('no junta anulaciones de lotes distintos', () => {
    const otro = { ...LOTE, loteId: 'l2' };
    const c = calcularContinuidad({
      desde: 1,
      usados: usados(1, 4),
      anulados: new Map([
        [2, LOTE],
        [3, otro],
      ]),
      asignadosSinDocumento: new Set(),
    });
    expect(c.huecos.map((h) => h.anulacion?.loteId)).toEqual(['l1', 'l2']);
  });

  it('un rango anulado después del último documento extiende el final', () => {
    const c = calcularContinuidad({
      desde: 1,
      usados: usados(1, 2),
      anulados: new Map([
        [3, LOTE],
        [4, LOTE],
      ]),
      asignadosSinDocumento: new Set(),
    });
    expect(c.hasta).toBe(4);
    expect(c.huecos).toEqual([
      expect.objectContaining({ desde: 3, hasta: 4, estado: 'anulado', siguiente: null }),
    ]);
  });

  it('respeta un inicio distinto de 1', () => {
    const c = calcularContinuidad({
      desde: 10,
      usados: usados(5, 10, 12),
      anulados: new Map(),
      asignadosSinDocumento: new Set(),
    });
    expect(c.usados).toBe(2);
    expect(c.huecos.map((h) => h.desde)).toEqual([11]);
  });
});

describe('calcularContinuidad con folios muy altos', () => {
  it('no recorre la distancia entre números', () => {
    const t0 = performance.now();
    const c = calcularContinuidad({
      desde: 1,
      usados: usados(1),
      anulados: new Map([[2_000_000_000, LOTE]]),
      asignadosSinDocumento: new Set(),
    });
    expect(performance.now() - t0).toBeLessThan(50);
    expect(c.huecos.map((h) => [h.desde, h.hasta, h.estado])).toEqual([
      [2, 1_999_999_999, 'sin_explicar'],
      [2_000_000_000, 2_000_000_000, 'anulado'],
    ]);
    expect(c.sinExplicar).toBe(1_999_999_998);
  });
});

describe('inicioEsperado', () => {
  const t = (...folios: number[]) => ({
    usados: new Map(folios.map((f) => [f, null])),
    anulados: new Map(),
    asignadosSinDocumento: new Set<number>(),
  });
  it('sin CAF parte en 1', () => expect(inicioEsperado(undefined, t(8))).toBe(1));
  it('un CAF que parte en 101 sin nada antes parte en 101', () =>
    expect(inicioEsperado(101, t(102))).toBe(101));
  it('con historial anterior al CAF parte en 1', () =>
    expect(inicioEsperado(2049, t(8, 2100))).toBe(1));
});

describe('resumirFolios', () => {
  it('junta los consecutivos', () =>
    expect(resumirFolios([1, 2, 3, 7, 15, 16, 70])).toBe('1–3, 7, 15–16, 70'));
});

describe('tramosLibres', () => {
  it('parte el tramo en los folios excluidos', () => {
    expect(tramosLibres(1, 10, new Set([1, 4, 5, 10]))).toEqual([
      { desde: 2, hasta: 3 },
      { desde: 6, hasta: 9 },
    ]);
  });

  it('sin excluidos es el tramo entero, y todo excluido no deja nada', () => {
    expect(tramosLibres(5, 7, new Set())).toEqual([{ desde: 5, hasta: 7 }]);
    expect(tramosLibres(5, 6, new Set([5, 6]))).toEqual([]);
  });
});

describe('unirTramos', () => {
  it('junta los contiguos y los solapados', () => {
    expect(
      unirTramos([
        { desde: 7, hasta: 7 },
        { desde: 1, hasta: 3 },
        { desde: 4, hasta: 5 },
        { desde: 9, hasta: 12 },
        { desde: 10, hasta: 11 },
      ]),
    ).toEqual([
      { desde: 1, hasta: 5 },
      { desde: 7, hasta: 7 },
      { desde: 9, hasta: 12 },
    ]);
  });
});

describe('foliosSinCaf', () => {
  it('cuenta los folios que ningún CAF cargado cubre', () => {
    expect(foliosSinCaf(2017, 2048, [])).toBe(32);
    expect(foliosSinCaf(2017, 2048, [{ folioDesde: 2049, folioHasta: 2058 }])).toBe(32);
    expect(foliosSinCaf(2049, 2058, [{ folioDesde: 2049, folioHasta: 2058 }])).toBe(0);
    expect(foliosSinCaf(2044, 2052, [{ folioDesde: 2049, folioHasta: 2058 }])).toBe(5);
  });

  it('no cuenta dos veces los CAF que se solapan o se tocan', () => {
    const cafs = [
      { folioDesde: 1, folioHasta: 60 },
      { folioDesde: 50, folioHasta: 100 },
      { folioDesde: 101, folioHasta: 110 },
    ];
    expect(foliosSinCaf(1, 110, cafs)).toBe(0);
    expect(foliosSinCaf(95, 120, cafs)).toBe(10);
  });
});
