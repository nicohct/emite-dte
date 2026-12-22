import { describe, expect, it } from 'vitest';
import { MONTOS_CERO, mesesDelAnio, rangosDelAnio, rangosDelPeriodo, signo } from './calculos';

describe('signo', () => {
  it('resta las notas de crédito y suma lo demás', () => {
    expect(signo(61)).toBe(-1);
    expect(signo(112)).toBe(-1);
    expect(signo(33)).toBe(1);
    expect(signo(56)).toBe(1);
  });
});

describe('rangosDelAnio', () => {
  it('en el año en curso compara de enero a hoy con el mismo tramo del año anterior', () => {
    expect(rangosDelAnio(2026, '2026-10-26')).toEqual({
      actual: { desde: '2026-01-01', hasta: '2026-10-26' },
      anterior: { desde: '2025-01-01', hasta: '2025-10-26' },
    });
  });

  it('un año cerrado se compara completo', () => {
    expect(rangosDelAnio(2025, '2026-10-26')).toEqual({
      actual: { desde: '2025-01-01', hasta: '2025-12-31' },
      anterior: { desde: '2024-01-01', hasta: '2024-12-31' },
    });
  });

  it('el 29 de febrero cae en el 28 del año anterior', () => {
    expect(rangosDelAnio(2028, '2028-02-29').anterior.hasta).toBe('2027-02-28');
  });
});

describe('mesesDelAnio', () => {
  it('rellena los doce meses y pone al lado el mismo mes del año anterior', () => {
    const meses = mesesDelAnio(2026, [
      {
        mes: '2026-03',
        documentos: 2,
        montoNeto: 1000,
        montoExento: 0,
        iva: 190,
        montoTotal: 1190,
      },
      { mes: '2025-03', documentos: 1, montoNeto: 500, montoExento: 0, iva: 95, montoTotal: 595 },
      { mes: '2025-12', documentos: 1, montoNeto: 10, montoExento: 0, iva: 2, montoTotal: 12 },
    ]);
    expect(meses).toHaveLength(12);
    expect(meses[0]).toEqual({ mes: '2026-01', ...MONTOS_CERO, anterior: MONTOS_CERO });
    expect(meses[2]).toMatchObject({
      mes: '2026-03',
      montoNeto: 1000,
      anterior: { montoNeto: 500 },
    });
    expect(meses[11]).toMatchObject({
      mes: '2026-12',
      montoTotal: 0,
      anterior: { montoTotal: 12 },
    });
  });
});

describe('rangosDelPeriodo', () => {
  it('un mes cerrado completo frente al mismo mes del año anterior', () => {
    expect(rangosDelPeriodo('2026-02', '2026-12-21')).toEqual({
      anio: 2026,
      actual: { desde: '2026-02-01', hasta: '2026-02-28' },
      anterior: { desde: '2025-02-01', hasta: '2025-02-28' },
    });
  });

  it('el trimestre en curso termina hoy', () => {
    expect(rangosDelPeriodo('2026-T4', '2026-12-21')).toEqual({
      anio: 2026,
      actual: { desde: '2026-10-01', hasta: '2026-12-21' },
      anterior: { desde: '2025-10-01', hasta: '2025-12-21' },
    });
  });

  it('rechaza lo que no es un período', () => {
    expect(rangosDelPeriodo('2026-13', '2026-12-21')).toBeNull();
    expect(rangosDelPeriodo('2026-T5', '2026-12-21')).toBeNull();
  });
});
