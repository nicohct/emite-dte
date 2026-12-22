import { describe, expect, it } from 'vitest';
import {
  CATEGORIAS_BASE,
  PLAN_BASE,
  asientoCobro,
  asientoCompra,
  asientoGasto,
  asientoPago,
  asientoTraspaso,
  asientoVenta,
  cuadra,
} from './reglas';

const venta = {
  tipoDte: 33,
  folio: 101,
  fecha: '2026-12-01',
  neto: 100000,
  exento: 0,
  iva: 19000,
  total: 119000,
  contraparte: 'Cliente Uno Ltda',
};

describe('plan base', () => {
  it('tiene códigos únicos, roles únicos y las categorías apuntan a cuentas imputables', () => {
    const codigos = PLAN_BASE.map((c) => c.codigo);
    expect(new Set(codigos).size).toBe(codigos.length);
    const roles = PLAN_BASE.flatMap((c) => (c.sistema ? [c.sistema] : []));
    expect(new Set(roles).size).toBe(roles.length);
    for (const codigo of Object.values(CATEGORIAS_BASE)) {
      expect(PLAN_BASE.find((c) => c.codigo === codigo)?.imputable).toBe(true);
    }
  });
});

describe('reglas de asiento', () => {
  it('venta: clientes al debe; ventas e IVA débito al haber', () => {
    const a = asientoVenta(venta);
    expect(a.glosa).toBe('Factura N° 101 a Cliente Uno Ltda');
    expect(a.lineas).toEqual([
      { cuenta: 'clientes', debe: 119000, haber: 0, glosa: 'Cliente Uno Ltda' },
      { cuenta: 'ventas', debe: 0, haber: 100000 },
      { cuenta: 'iva_debito', debe: 0, haber: 19000 },
    ]);
    expect(cuadra(a.lineas)).toBe(true);
  });

  it('nota de crédito: el asiento de la venta al revés', () => {
    const a = asientoVenta({ ...venta, tipoDte: 61, folio: 5 });
    expect(a.lineas.find((l) => l.cuenta === 'clientes')).toMatchObject({ debe: 0, haber: 119000 });
    expect(a.lineas.find((l) => l.cuenta === 'iva_debito')).toMatchObject({
      debe: 19000,
      haber: 0,
    });
    expect(cuadra(a.lineas)).toBe(true);
  });

  it('compra con categoría y factura de compra con retención', () => {
    const a = asientoCompra({ ...venta, contraparte: 'Proveedor SpA' }, 'codigo:5.2.01');
    expect(a.lineas).toEqual([
      { cuenta: 'codigo:5.2.01', debe: 100000, haber: 0 },
      { cuenta: 'iva_credito', debe: 19000, haber: 0 },
      { cuenta: 'proveedores', debe: 0, haber: 119000, glosa: 'Proveedor SpA' },
    ]);
    const fc = asientoCompra(
      { ...venta, tipoDte: 46, total: 100000, contraparte: 'Persona' },
      null,
    );
    expect(fc.lineas).toContainEqual({ cuenta: 'retenciones', debe: 0, haber: 19000 });
    expect(cuadra(fc.lineas)).toBe(true);
  });

  it('cobro y pago con anticipo por lo no asignado', () => {
    const c = asientoCobro({
      fecha: '2026-12-02',
      monto: 150000,
      asignado: 119000,
      tesoreria: 'bancos',
      contraparte: 'Cliente Uno Ltda',
      referencia: null,
    });
    expect(c.lineas).toEqual([
      { cuenta: 'bancos', debe: 150000, haber: 0 },
      { cuenta: 'clientes', debe: 0, haber: 119000 },
      { cuenta: 'anticipo_clientes', debe: 0, haber: 31000 },
    ]);
    const p = asientoPago({
      fecha: '2026-12-02',
      monto: 5000,
      asignado: 5000,
      tesoreria: 'caja',
      contraparte: null,
      referencia: 'tr 1',
    });
    expect(p.glosa).toBe('Pago · tr 1');
    expect(p.lineas).toEqual([
      { cuenta: 'proveedores', debe: 5000, haber: 0 },
      { cuenta: 'caja', debe: 0, haber: 5000 },
    ]);
  });

  it('gasto sin categoría va a otros gastos; traspaso en la misma cuenta contable no se asienta', () => {
    expect(
      asientoGasto({
        fecha: '2026-12-03',
        monto: 3490,
        descripcion: 'Comisión',
        cuenta: null,
        tesoreria: 'bancos',
      }).lineas[0],
    ).toEqual({ cuenta: 'gastos_generales', debe: 3490, haber: 0 });
    expect(
      asientoTraspaso({
        fecha: '2026-12-03',
        monto: 1,
        origen: 'bancos',
        destino: 'bancos',
        nota: null,
      }),
    ).toBeNull();
    expect(
      asientoTraspaso({
        fecha: '2026-12-03',
        monto: 1000,
        origen: 'bancos',
        destino: 'caja',
        nota: null,
      })!.lineas,
    ).toEqual([
      { cuenta: 'caja', debe: 1000, haber: 0 },
      { cuenta: 'bancos', debe: 0, haber: 1000 },
    ]);
  });
});
