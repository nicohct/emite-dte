import { Prisma, type Emisor, type OrdenCompra, type OrdenCompraItem } from '@emite-dte/database';
import { describe, expect, it, vi } from 'vitest';
import { avanceRecepcion, estadoPorRecepcion } from './ordenes-compra.service';
import { monto, vistaDesdeOrdenCompra } from './vista';
import { numeroDeFolioRef, vincularPorReferencia } from './vinculo';

const D = (v: number | string) => new Prisma.Decimal(v);

describe('recepciones', () => {
  it('el estado sale de lo que falta de cada línea', () => {
    expect(estadoPorRecepcion([{ cantidad: D(3), cantidadRecibida: D(0) }])).toBe('confirmada');
    expect(
      estadoPorRecepcion([
        { cantidad: D(3), cantidadRecibida: D(3) },
        { cantidad: D(2), cantidadRecibida: D(1) },
      ]),
    ).toBe('recibida_parcial');
    expect(
      estadoPorRecepcion([
        { cantidad: D(3), cantidadRecibida: D(3) },
        { cantidad: D('0.5'), cantidadRecibida: D('0.5') },
      ]),
    ).toBe('recibida');
  });

  it('el avance suma cantidades y no pasa de lo pedido', () => {
    expect(
      avanceRecepcion([
        { cantidad: D(3), cantidadRecibida: D(3) },
        { cantidad: D(1), cantidadRecibida: D(0) },
      ]),
    ).toBe(0.75);
    expect(avanceRecepcion([])).toBe(0);
  });
});

describe('vínculo por referencia 801', () => {
  it('lee el número de la orden en el folio de la referencia', () => {
    expect(numeroDeFolioRef('42')).toBe(42);
    expect(numeroDeFolioRef('OC 0042')).toBe(42);
    expect(numeroDeFolioRef('N° 7')).toBe(7);
    expect(numeroDeFolioRef('S/N')).toBeNull();
    expect(numeroDeFolioRef('0')).toBeNull();
  });

  const recibido = { id: 'r1', emisorId: 'e1', rutEmisor: '76000000-K' };

  it('sin referencia 801 no consulta nada', async () => {
    const tx = { ordenCompra: { findFirst: vi.fn() }, dteRecibido: { updateMany: vi.fn() } };
    const r = await vincularPorReferencia(tx as never, recibido, [
      { tipoDocRef: '52', folioRef: '10' },
    ]);
    expect(r).toBeNull();
    expect(tx.ordenCompra.findFirst).not.toHaveBeenCalled();
  });

  it('vincula con la orden del mismo RUT y no pisa un vínculo existente', async () => {
    const tx = {
      ordenCompra: { findFirst: vi.fn().mockResolvedValue({ id: 'oc7' }) },
      dteRecibido: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    };
    const r = await vincularPorReferencia(tx as never, recibido, [
      { tipoDocRef: '801', folioRef: 'OC-7' },
    ]);
    expect(r).toBe('oc7');
    expect(tx.ordenCompra.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          emisorId: 'e1',
          numero: { in: [7] },
          proveedor: { rut: '76000000-K' },
        }),
      }),
    );
    expect(tx.dteRecibido.updateMany).toHaveBeenCalledWith({
      where: { id: 'r1', ordenCompraId: null },
      data: { ordenCompraId: 'oc7' },
    });
  });
});

// Datos sintéticos: nunca proveedores reales.
const emisor = {
  rut: '76000000-K',
  razonSocial: 'Empresa de Prueba SpA',
  giro: 'Servicios',
  direccion: 'Calle Falsa 123',
  comuna: 'Santiago',
  ciudad: 'Santiago',
  telefono: null,
  email: null,
} as unknown as Emisor;

function orden(extra: Partial<OrdenCompra> = {}): OrdenCompra & { items: OrdenCompraItem[] } {
  return {
    id: 'o1',
    numero: 12,
    fechaEmision: new Date('2026-10-26T00:00:00Z'),
    fechaEntrega: new Date('2026-11-15T00:00:00Z'),
    lugarEntrega: 'Bodega central',
    proveedorSnapshot: {
      idExtranjero: 'US-12-3456789',
      codigoPais: 'US',
      razonSocial: 'Proveedor de Prueba Inc.',
    },
    moneda: 'USD',
    tipoCambio: null,
    incoterm: 'FOB',
    formaPago: 2,
    montoNeto: D('1234.5'),
    montoExento: D(0),
    tasaIva: D(0),
    iva: D(0),
    montoTotal: D('1234.5'),
    descuentoGlobalPct: null,
    condiciones: null,
    items: [
      {
        nroLinea: 1,
        codigo: 'P-1',
        nombre: 'Repuesto',
        descripcion: null,
        cantidad: D(100),
        unidad: 'UN',
        precioUnitario: D('12.345'),
        descuentoPct: null,
        descuentoMonto: null,
        monto: D('1234.5'),
        exento: false,
      } as unknown as OrdenCompraItem,
    ],
    ...extra,
  } as unknown as OrdenCompra & { items: OrdenCompraItem[] };
}

describe('vista de la orden de compra', () => {
  it('formatea montos en pesos y en moneda extranjera', () => {
    expect(monto(13800, 'CLP')).toBe('$ 13.800');
    expect(monto(1234.5, 'USD')).toBe('USD 1.234,50');
  });

  it('el proveedor extranjero va con su identificación y sin IVA', () => {
    const { vista, comercial } = vistaDesdeOrdenCompra(orden(), emisor);
    expect(vista.tipo).toBe(801);
    expect(vista.titulo).toBe('ORDEN DE COMPRA');
    expect(vista.receptor.rutConPuntos).toBe('US-12-3456789');
    expect(vista.items[0]!.precioUnitario).toBe('USD 12,345');
    expect(vista.totales.iva).toBeUndefined();
    expect(vista.totales.total).toBe('USD 1.234,50');
    expect(vista.totales.totalEnLetras).toContain('USD con 50/100');
    expect(comercial.etiquetas).toEqual({
      receptor: 'Proveedor',
      rut: 'Id. tributario',
      vencimiento: 'Entrega',
    });
    expect(comercial.recuadro).toBe('Entrega: 15-11-2026');
    expect(comercial.datos).toEqual([
      { etiqueta: 'Moneda', valor: 'USD' },
      { etiqueta: 'Incoterm', valor: 'FOB' },
      { etiqueta: 'Lugar de entrega', valor: 'Bodega central' },
    ]);
    expect(comercial.leyenda).toContain('sin IVA');
  });
});
