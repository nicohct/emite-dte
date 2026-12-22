import { describe, expect, it } from 'vitest';
import { lineasApertura, lineasCierreAnual } from './cierre';
import type { SumaCuenta } from './informes';

const s = (id: string, tipo: SumaCuenta['tipo'], debe: number, haber: number): SumaCuenta => ({
  id,
  codigo: id,
  nombre: id,
  tipo,
  debe,
  haber,
});

const suma = (l: { debe: number; haber: number }[]) =>
  l.reduce((a, x) => ({ debe: a.debe + x.debe, haber: a.haber + x.haber }), { debe: 0, haber: 0 });

describe('cierre anual', () => {
  const año = [
    s('banco', 'activo', 1_290_000, 300_000),
    s('iva-debito', 'pasivo', 0, 190_000),
    s('capital', 'patrimonio', 0, 100_000),
    s('ventas', 'ingreso', 0, 1_000_000),
    s('arriendo', 'gasto', 300_000, 0),
    s('vacia', 'gasto', 50_000, 50_000),
  ];

  it('deja en cero ingresos y gastos y lleva la utilidad al haber del resultado', () => {
    const { lineas, resultado } = lineasCierreAnual(año, 'resultado');
    expect(resultado).toBe(700_000);
    expect(lineas).toEqual([
      { cuentaId: 'ventas', debe: 1_000_000, haber: 0 },
      { cuentaId: 'arriendo', debe: 0, haber: 300_000 },
      { cuentaId: 'resultado', debe: 0, haber: 700_000 },
    ]);
    const t = suma(lineas);
    expect(t.debe).toBe(t.haber);
  });

  it('con pérdida, el resultado va al debe', () => {
    const { lineas, resultado } = lineasCierreAnual(
      [s('ventas', 'ingreso', 0, 100_000), s('arriendo', 'gasto', 250_000, 0)],
      'resultado',
    );
    expect(resultado).toBe(-150_000);
    expect(lineas.at(-1)).toEqual({ cuentaId: 'resultado', debe: 150_000, haber: 0 });
  });

  it('la apertura repone los saldos de balance después del cierre y cuadra', () => {
    const { lineas: cierre } = lineasCierreAnual(año, 'resultado');
    const despues = [...año, s('resultado', 'patrimonio', 0, 0)].map((x) => {
      const mov = cierre.filter((l) => l.cuentaId === x.id);
      return { ...x, debe: x.debe + suma(mov).debe, haber: x.haber + suma(mov).haber };
    });
    const apertura = lineasApertura(despues);
    expect(apertura).toEqual([
      { cuentaId: 'banco', debe: 990_000, haber: 0 },
      { cuentaId: 'iva-debito', debe: 0, haber: 190_000 },
      { cuentaId: 'capital', debe: 0, haber: 100_000 },
      { cuentaId: 'resultado', debe: 0, haber: 700_000 },
    ]);
    const t = suma(apertura);
    expect(t.debe).toBe(t.haber);
  });

  it('un año sin movimientos de resultado no genera líneas', () => {
    expect(lineasCierreAnual([s('banco', 'activo', 10, 0)], 'resultado').lineas).toEqual([]);
  });
});
