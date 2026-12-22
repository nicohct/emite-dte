import { describe, expect, it } from 'vitest';
import { balanceOchoColumnas, estadoResultados, mayorDeCuenta, type SumaCuenta } from './informes';

// Un mes sintético: venta de 119.000, compra de 59.500, cobro de 119.000, gasto de 10.000.
const cuentas: SumaCuenta[] = [
  { id: 'b', codigo: '1.1.02', nombre: 'Bancos', tipo: 'activo', debe: 119000, haber: 10000 },
  { id: 'c', codigo: '1.1.03', nombre: 'Clientes', tipo: 'activo', debe: 119000, haber: 119000 },
  { id: 'ic', codigo: '1.1.04', nombre: 'IVA crédito', tipo: 'activo', debe: 9500, haber: 0 },
  { id: 'p', codigo: '2.1.01', nombre: 'Proveedores', tipo: 'pasivo', debe: 0, haber: 59500 },
  { id: 'id', codigo: '2.1.02', nombre: 'IVA débito', tipo: 'pasivo', debe: 0, haber: 19000 },
  { id: 'v', codigo: '4.1.01', nombre: 'Ventas', tipo: 'ingreso', debe: 0, haber: 100000 },
  { id: 'co', codigo: '5.1.01', nombre: 'Compras', tipo: 'gasto', debe: 50000, haber: 0 },
  { id: 'ar', codigo: '5.2.01', nombre: 'Arriendos', tipo: 'gasto', debe: 10000, haber: 0 },
  { id: 'x', codigo: '3.1.01', nombre: 'Capital', tipo: 'patrimonio', debe: 0, haber: 0 },
];

describe('balanceOchoColumnas', () => {
  it('cuadra las cuatro parejas con la utilidad del ejercicio', () => {
    const r = balanceOchoColumnas(cuentas);
    expect(r.filas).toHaveLength(8);
    expect(r.sumas.debe).toBe(r.sumas.haber);
    expect(r.resultado).toEqual({ utilidad: 40000, perdida: 0 });
    expect(r.totales.activo).toBe(118500);
    expect(r.totales.pasivo).toBe(118500);
    expect(r.totales.perdida).toBe(100000);
    expect(r.totales.ganancia).toBe(100000);
    expect(r.cuadra).toBe(true);
    expect(r.filas.find((f) => f.id === 'c')).toMatchObject({ deudor: 0, acreedor: 0 });
  });
});

describe('estadoResultados', () => {
  it('agrupa por título y calcula el resultado', () => {
    const r = estadoResultados(cuentas, [
      { codigo: '4.1', nombre: 'Ingresos de explotación' },
      { codigo: '5.1', nombre: 'Costo de ventas' },
      { codigo: '5.2', nombre: 'Gastos de administración' },
    ]);
    expect(r.ingresos).toEqual([
      {
        codigo: '4.1',
        nombre: 'Ingresos de explotación',
        cuentas: [{ id: 'v', codigo: '4.1.01', nombre: 'Ventas', monto: 100000 }],
        total: 100000,
      },
    ]);
    expect(r.gastos.map((g) => [g.nombre, g.total])).toEqual([
      ['Costo de ventas', 50000],
      ['Gastos de administración', 10000],
    ]);
    expect(r.resultado).toBe(40000);
  });
});

describe('mayorDeCuenta', () => {
  it('acumula en el sentido natural de la cuenta', () => {
    const r = mayorDeCuenta('pasivo', 1000, [
      { fecha: '2026-12-01', numero: 1, glosa: 'Compra', debe: 0, haber: 500 },
      { fecha: '2026-12-02', numero: 2, glosa: 'Pago', debe: 300, haber: 0 },
    ]);
    expect(r.movimientos.map((m) => m.saldo)).toEqual([1500, 1200]);
    expect(r.saldoFinal).toBe(1200);
    expect(
      mayorDeCuenta('activo', 0, [{ fecha: 'x', numero: 1, glosa: '', debe: 10, haber: 4 }])
        .saldoFinal,
    ).toBe(6);
  });
});
