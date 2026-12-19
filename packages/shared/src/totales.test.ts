import { describe, expect, it } from 'vitest';
import { calcularTotales, calcularTotalesCompra, netoDesdeBruto, redondearPesos } from './totales';

describe('redondearPesos', () => {
  it('redondea mitades hacia arriba y no deja decimales', () => {
    expect(redondearPesos(4201.68)).toBe(4202);
    expect(redondearPesos(10.5)).toBe(11);
    expect(redondearPesos(10.49)).toBe(10);
  });
});

describe('calcularTotales', () => {
  it('replica una factura real: 1 x 4201.68 → neto 4202, IVA 798, total 5000', () => {
    const r = calcularTotales([{ nombre: 'Envio', cantidad: 1, precioUnitario: 4201.68 }]);
    expect(r.totales).toEqual({ neto: 4202, exento: 0, iva: 798, total: 5000 });
  });

  it('calcula el IVA sobre el neto total, no por línea', () => {
    const r = calcularTotales([
      { nombre: 'A', cantidad: 3, precioUnitario: 333.33 },
      { nombre: 'B', cantidad: 1, precioUnitario: 1 },
    ]);
    // líneas: 1000 y 1 → neto 1001 → iva round(190.19) = 190
    expect(r.lineas.map((l) => l.monto)).toEqual([1000, 1]);
    expect(r.totales).toEqual({ neto: 1001, exento: 0, iva: 190, total: 1191 });
  });

  it('separa ítems exentos y no les aplica IVA', () => {
    const r = calcularTotales([
      { nombre: 'Afecto', cantidad: 1, precioUnitario: 10000 },
      { nombre: 'Exento', cantidad: 2, precioUnitario: 500, exento: true },
    ]);
    expect(r.totales).toEqual({ neto: 10000, exento: 1000, iva: 1900, total: 12900 });
  });

  it('aplica descuento por línea en porcentaje y en monto', () => {
    const r = calcularTotales([
      { nombre: 'A', cantidad: 2, precioUnitario: 1000, descuentoPorcentaje: 10 },
      { nombre: 'B', cantidad: 1, precioUnitario: 1000, descuentoMonto: 250 },
    ]);
    expect(r.lineas[0]).toMatchObject({ montoBruto: 2000, descuentoMonto: 200, monto: 1800 });
    expect(r.lineas[1]).toMatchObject({ montoBruto: 1000, descuentoMonto: 250, monto: 750 });
    expect(r.totales.neto).toBe(2550);
  });

  it('aplica el descuento global sólo a la parte afecta', () => {
    const r = calcularTotales(
      [
        { nombre: 'Afecto', cantidad: 1, precioUnitario: 10000 },
        { nombre: 'Exento', cantidad: 1, precioUnitario: 1000, exento: true },
      ],
      { descuentoGlobalPorcentaje: 10 },
    );
    expect(r.descuentoGlobalMonto).toBe(1000);
    expect(r.totales).toEqual({ neto: 9000, exento: 1000, iva: 1710, total: 11710 });
  });

  it('documento completamente exento: neto 0, IVA 0', () => {
    const r = calcularTotales([
      { nombre: 'Exento', cantidad: 1, precioUnitario: 5000, exento: true },
    ]);
    expect(r.totales).toEqual({ neto: 0, exento: 5000, iva: 0, total: 5000 });
  });
});

describe('netoDesdeBruto', () => {
  it('lleva un precio con IVA a neto con dos decimales que cuadra al facturar', () => {
    expect(netoDesdeBruto(5000)).toBe(4201.68);
    expect(
      calcularTotales([{ cantidad: 1, precioUnitario: netoDesdeBruto(5000) }]).totales.total,
    ).toBe(5000);
    expect(netoDesdeBruto(119)).toBe(100);
  });
});

describe('calcularTotalesCompra', () => {
  it('en CLP aplica las reglas de la factura', () => {
    const items = [{ cantidad: 3, precioUnitario: 4201.68 }];
    expect(calcularTotalesCompra(items, { moneda: 'CLP' })).toEqual(calcularTotales(items));
  });

  it('en moneda extranjera redondea a centavos y no calcula IVA', () => {
    const r = calcularTotalesCompra(
      [
        { cantidad: 3, precioUnitario: 12.345 },
        { cantidad: 1, precioUnitario: 10, descuentoPorcentaje: 15 },
        { cantidad: 2, precioUnitario: 0.5, exento: true },
      ],
      { moneda: 'USD', descuentoGlobalPorcentaje: 10 },
    );
    expect(r.lineas.map((l) => l.monto)).toEqual([37.04, 8.5, 1]);
    expect(r.descuentoGlobalMonto).toBe(4.55);
    expect(r.totales).toEqual({ neto: 40.99, exento: 1, iva: 0, total: 41.99 });
  });
});
