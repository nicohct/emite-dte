import { describe, expect, it } from 'vitest';
import { aplicarMovimiento, aplicarValor, costosDeCompra, efectoDe, valorDe } from './calculos';

describe('aplicarMovimiento', () => {
  it('una entrada promedia su costo con el del stock', () => {
    expect(aplicarMovimiento({ stock: 10, costo: 100 }, 30, 140)).toEqual({
      stock: 40,
      costo: 130,
    });
  });

  it('una salida al costo vigente no cambia el promedio', () => {
    expect(aplicarMovimiento({ stock: 40, costo: 130 }, -15, 130)).toEqual({
      stock: 25,
      costo: 130,
    });
  });

  it('deshacer una entrada vuelve al costo anterior', () => {
    const despues = aplicarMovimiento({ stock: 10, costo: 100 }, 30, 140);
    expect(aplicarMovimiento(despues, -30, 140)).toEqual({ stock: 10, costo: 100 });
  });

  it('con stock negativo la entrada fija el costo', () => {
    expect(aplicarMovimiento({ stock: -2, costo: 90 }, 10, 120)).toEqual({ stock: 8, costo: 120 });
  });

  it('sin stock la salida deja el último costo', () => {
    expect(aplicarMovimiento({ stock: 1, costo: 50 }, -3, 50)).toEqual({ stock: -2, costo: 50 });
  });

  it('el costo nunca queda negativo', () => {
    expect(aplicarMovimiento({ stock: 5, costo: 10 }, -1, 100).costo).toBe(0);
  });

  it('redondea a seis decimales', () => {
    expect(aplicarMovimiento({ stock: 3, costo: 1 }, 3, 2).costo).toBe(1.5);
    expect(aplicarMovimiento({ stock: 1, costo: 1 }, 2, 1).costo).toBe(1);
    expect(aplicarMovimiento({ stock: 2, costo: 1 }, 1, 2).costo).toBe(1.333333);
  });
});

describe('aplicarValor', () => {
  it('reparte el valor entre las unidades en stock', () => {
    expect(aplicarValor({ stock: 40, costo: 1000 }, 20_000)).toEqual({ stock: 40, costo: 1500 });
    expect(aplicarValor({ stock: 40, costo: 1500 }, -20_000)).toEqual({ stock: 40, costo: 1000 });
  });

  it('sin stock no cambia el costo', () => {
    expect(aplicarValor({ stock: 0, costo: 1000 }, 5_000)).toEqual({ stock: 0, costo: 1000 });
  });
});

describe('valorDe', () => {
  it('multiplica y redondea al peso; el stock negativo vale cero', () => {
    expect(valorDe({ stock: 3, costo: 1.333333 })).toBe(4);
    expect(valorDe({ stock: -4, costo: 100 })).toBe(0);
  });
});

describe('efectoDe', () => {
  const doc = (tipoDte: number, extra: Partial<Parameters<typeof efectoDe>[0]> = {}) => ({
    tipoDte,
    indTraslado: null,
    referencias: [],
    ...extra,
  });

  it('la nota de crédito por devolución devuelve sus líneas; la que anula, todo', () => {
    const corrige = { tipoDocRef: '33', folioRef: '10', codigoRef: 3 };
    const anula = { tipoDocRef: '33', folioRef: '10', codigoRef: 1 };
    expect(efectoDe(doc(61, { referencias: [corrige], devuelveStock: true }))).toEqual({
      tipo: 'devolucion_parcial',
      documentos: [{ tipoDte: 33, folio: 10 }],
    });
    expect(efectoDe(doc(61, { referencias: [corrige] }))).toEqual({ tipo: 'ninguno' });
    expect(efectoDe(doc(61, { referencias: [anula], devuelveStock: true }))).toEqual({
      tipo: 'devolucion',
      documentos: [{ tipoDte: 33, folio: 10 }],
    });
  });

  it('la factura saca stock', () => {
    expect(efectoDe(doc(33))).toEqual({ tipo: 'salida' });
    expect(efectoDe(doc(34))).toEqual({ tipo: 'salida' });
  });

  it('la factura que cita una guía no saca otra vez', () => {
    const ref = { tipoDocRef: '52', folioRef: '10', codigoRef: null };
    expect(efectoDe(doc(33, { referencias: [ref] }))).toEqual({ tipo: 'ninguno' });
  });

  it('la factura que cita una OC sí saca', () => {
    const ref = { tipoDocRef: '801', folioRef: 'OC-55', codigoRef: null };
    expect(efectoDe(doc(33, { referencias: [ref] }))).toEqual({ tipo: 'salida' });
  });

  it('la guía saca según el indicador de traslado', () => {
    expect(efectoDe(doc(52, { indTraslado: 1 }))).toEqual({ tipo: 'salida' });
    expect(efectoDe(doc(52, { indTraslado: 3 }))).toEqual({ tipo: 'salida' });
    expect(efectoDe(doc(52, { indTraslado: 5 }))).toEqual({ tipo: 'ninguno' });
    expect(efectoDe(doc(52, { indTraslado: 7 }))).toEqual({ tipo: 'ninguno' });
    expect(efectoDe(doc(52))).toEqual({ tipo: 'ninguno' });
  });

  it('la nota de crédito que anula devuelve lo de cada documento citado', () => {
    const ref = { tipoDocRef: '33', folioRef: '120', codigoRef: 1 };
    expect(efectoDe(doc(61, { referencias: [ref] }))).toEqual({
      tipo: 'devolucion',
      documentos: [{ tipoDte: 33, folio: 120 }],
    });
  });

  it('la nota que corrige montos o textos no mueve stock', () => {
    const ref = { tipoDocRef: '33', folioRef: '120', codigoRef: 3 };
    expect(efectoDe(doc(61, { referencias: [ref] }))).toEqual({ tipo: 'ninguno' });
    expect(efectoDe(doc(56, { referencias: [{ ...ref, codigoRef: 1 }] }))).toEqual({
      tipo: 'ninguno',
    });
  });
});

describe('costosDeCompra', () => {
  it('reparte el descuento global sólo entre lo afecto', () => {
    const lineas = [
      { cantidad: 10, monto: 10_000, exento: false },
      { cantidad: 2, monto: 1_000, exento: true },
    ];
    expect(costosDeCompra(lineas, 1_000, 1)).toEqual([900, 500]);
  });

  it('convierte con el tipo de cambio una OC en otra moneda', () => {
    const lineas = [{ cantidad: 4, monto: 1_215.52, exento: false }];
    expect(costosDeCompra(lineas, 0, 950.5)).toEqual([288_837.94]);
  });

  it('una línea sin cantidad no tiene costo', () => {
    expect(costosDeCompra([{ cantidad: 0, monto: 0, exento: false }], 0, 1)).toEqual([0]);
  });
});
