import { describe, expect, it } from 'vitest';
import { periodoMas, proyectar, proyectarRecurrentes, semanasDesde, sumarMeses } from './calculos';

describe('semanasDesde', () => {
  it('parte el lunes de la semana de hoy', () => {
    // 2026-12-21 es lunes; 2026-12-24, jueves.
    expect(semanasDesde('2026-12-21', 2)).toEqual([
      { desde: '2026-12-21', hasta: '2026-12-27' },
      { desde: '2026-12-28', hasta: '2027-01-03' },
    ]);
    expect(semanasDesde('2026-12-24', 1)[0]!.desde).toBe('2026-12-21');
    expect(semanasDesde('2026-12-27', 1)[0]!.desde).toBe('2026-12-21');
  });
});

describe('proyectar', () => {
  it('reparte por semana, lleva lo atrasado a la primera y acumula el saldo', () => {
    const r = proyectar('2026-12-23', 3, 100_000, [
      { fecha: '2026-11-30', monto: 50_000, categoria: 'cobro', concepto: 'atrasado' },
      { fecha: '2026-12-29', monto: 30_000, categoria: 'pago', concepto: 'proveedor' },
      { fecha: '2027-01-05', monto: 10_000, categoria: 'iva', concepto: 'F29' },
      { fecha: '2027-01-06', monto: 5_000, categoria: 'gasto', concepto: 'arriendo' },
      { fecha: '2027-03-01', monto: 7_000, categoria: 'cobro', concepto: 'lejano' },
    ]);
    expect(r.semanas.map((s) => s.saldo)).toEqual([150_000, 120_000, 105_000]);
    expect(r.semanas[2]!.salidas).toEqual({ pagos: 0, iva: 10_000, gastos: 5_000, total: 15_000 });
    expect(r.fuera).toEqual({ entradas: 7_000, salidas: 0 });
  });
});

describe('sumarMeses', () => {
  it('ajusta al último día de un mes corto', () => {
    expect(sumarMeses('2026-01-31', 1)).toBe('2026-02-28');
    expect(sumarMeses('2026-12-15', 2)).toBe('2027-02-15');
    expect(periodoMas('2026-12', 1)).toBe('2027-01');
    expect(periodoMas('2026-01', -1)).toBe('2025-12');
  });
});

describe('proyectarRecurrentes', () => {
  it('repite el último de cada gasto cada mes dentro del horizonte', () => {
    const r = proyectarRecurrentes(
      [
        { descripcion: 'Arriendo', categoria: 'Arriendo', fecha: '2026-11-05', monto: 400_000 },
        { descripcion: 'arriendo ', categoria: 'Arriendo', fecha: '2026-12-05', monto: 450_000 },
        { descripcion: 'Internet', categoria: null, fecha: '2026-12-28', monto: 30_000 },
      ],
      '2026-12-21',
      '2027-02-10',
    );
    expect(r.map((m) => [m.fecha, m.monto])).toEqual([
      ['2027-01-05', 450_000],
      ['2027-02-05', 450_000],
      ['2027-01-28', 30_000],
    ]);
    expect(r.every((m) => m.estimado && m.categoria === 'gasto')).toBe(true);
  });
});
