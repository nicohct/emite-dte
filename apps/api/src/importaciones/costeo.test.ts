import { describe, expect, it } from 'vitest';
import { costear, ErrorCosteo, repartir } from './costeo';

describe('repartir', () => {
  it('la suma de las partes es el monto exacto', () => {
    expect(repartir(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(repartir(10, [3, 7])).toEqual([3, 7]);
  });

  it('el mayor resto se lleva el peso que sobra', () => {
    expect(repartir(10, [1, 2])).toEqual([3, 7]);
  });

  it('sin base no reparte', () => {
    expect(() => repartir(10, [0, 0])).toThrow(ErrorCosteo);
  });
});

describe('costear', () => {
  const lineas = [
    { id: 'a', cantidad: 100, valorMoneda: 1_000, pesoKg: 50 },
    { id: 'b', cantidad: 10, valorMoneda: 3_000, pesoKg: 150 },
  ];

  it('suma al FOB en pesos los gastos según su método', () => {
    const r = costear(
      lineas,
      [
        { id: 'flete', monto: 200_000, metodo: 'peso' },
        { id: 'derechos', monto: 240_000, metodo: 'fob' },
        { id: 'etiquetas', monto: 11_000, metodo: 'cantidad' },
        { id: 'certificado', monto: 5_000, metodo: 'directo', lineaId: 'b' },
      ],
      950,
    );
    expect(r).toEqual([
      {
        id: 'a',
        cantidad: 100,
        fob: 950_000,
        gastos: 50_000 + 60_000 + 10_000,
        total: 1_070_000,
        costoUnitario: 10_700,
      },
      {
        id: 'b',
        cantidad: 10,
        fob: 2_850_000,
        gastos: 150_000 + 180_000 + 1_000 + 5_000,
        total: 3_186_000,
        costoUnitario: 318_600,
      },
    ]);
  });

  it('todo el gasto queda en alguna línea', () => {
    const r = costear(lineas, [{ id: 'g', monto: 99_999, metodo: 'fob' }], 1);
    expect(r.reduce((s, l) => s + l.gastos, 0)).toBe(99_999);
  });

  it('por peso exige el peso de todas las líneas', () => {
    const sinPeso = [lineas[0]!, { ...lineas[1]!, pesoKg: null }];
    expect(() => costear(sinPeso, [{ id: 'g', monto: 1, metodo: 'peso' }], 1)).toThrow('peso');
  });

  it('un gasto directo a una línea ajena falla', () => {
    expect(() =>
      costear(lineas, [{ id: 'g', monto: 1, metodo: 'directo', lineaId: 'x' }], 1),
    ).toThrow(ErrorCosteo);
  });

  it('sin líneas no hay costeo', () => {
    expect(() => costear([], [], 1)).toThrow(ErrorCosteo);
  });
});
