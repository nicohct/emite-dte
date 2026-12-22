import { Prisma } from '@emite-dte/database';
import { describe, expect, it } from 'vitest';
import type { PrismaService } from '../comun/comun.module';
import { OrdenesCompraService } from './ordenes-compra.service';

const D = (v: number | string) => new Prisma.Decimal(v);

/** Una factura con tres líneas: una por código interno, una por código de barras y un flete. */
function escenario(cambios: Record<string, unknown> = {}) {
  const recibido = {
    id: 'r1',
    emisorId: 'e',
    tipoDte: 33,
    folio: 77,
    estado: 'pendiente',
    ordenCompraId: null,
    proveedorId: null,
    rutEmisor: '11111111-1',
    razonSocialEmisor: 'Proveedor de prueba',
    fechaEmision: new Date('2026-12-15T00:00:00Z'),
    montoTotal: BigInt(11900),
    items: [
      {
        nroLinea: 1,
        codigo: 'A-1',
        nombre: 'Producto A',
        cantidad: D(2),
        unidad: 'UNIDAD',
        precioUnitario: D(1000),
        descuentoPct: D(10),
        descuentoMonto: null,
        monto: BigInt(1800),
        exento: false,
      },
      {
        nroLinea: 2,
        codigo: '4006381333931',
        nombre: 'Producto B',
        cantidad: D(4),
        unidad: null,
        precioUnitario: D(2000),
        descuentoPct: null,
        descuentoMonto: BigInt(400),
        monto: BigInt(7600),
        exento: false,
      },
      {
        nroLinea: 3,
        codigo: null,
        nombre: 'Flete',
        cantidad: null,
        unidad: null,
        precioUnitario: null,
        descuentoPct: null,
        descuentoMonto: null,
        monto: BigInt(600),
        exento: false,
      },
    ],
    ...cambios,
  };
  const productos = [
    { id: 'pa', codigo: 'A-1', codigoBarras: null, nombre: 'A', controlaStock: true },
    { id: 'pb', codigo: 'B-9', codigoBarras: '4006381333931', nombre: 'B', controlaStock: true },
    { id: 'pc', codigo: 'C', codigoBarras: null, nombre: 'C', controlaStock: false },
  ];
  const prisma = {
    cliente: {
      dteRecibido: { findUnique: async () => recibido },
      producto: {
        findMany: async ({ where }: { where: { id?: { in: string[] } } }) =>
          where.id ? productos.filter((p) => where.id!.in.includes(p.id)) : productos,
      },
      empresa: { findFirst: async () => null },
    },
  } as unknown as PrismaService;
  const servicio = new OrdenesCompraService(
    prisma,
    undefined as never,
    undefined as never,
    undefined as never,
    undefined as never,
  );
  return { servicio };
}

describe('orden de compra desde una factura recibida', () => {
  it('propone una línea por línea, con el producto por código o código de barras', async () => {
    const { servicio } = escenario();
    const r = await servicio.desdeRecibido({ recibidoId: 'r1', simular: true, recibir: false });
    if (!('simulado' in r)) throw new Error('esperaba la propuesta');
    expect(r.proveedor).toEqual({
      id: null,
      rut: '11111111-1',
      razonSocial: 'Proveedor de prueba',
    });
    expect(r.lineas.map((l) => l.productoId)).toEqual(['pa', 'pb', null]);
    expect(r.lineas[0]).toMatchObject({
      precioUnitario: 1000,
      descuentoPorcentaje: 10,
      unidad: 'UNID',
    });
    // Con descuento en pesos, el precio reparte el monto: la orden suma lo mismo que la factura.
    expect(r.lineas[1]).toMatchObject({ precioUnitario: 1900, descuentoPorcentaje: null });
    // Sin cantidad ni precio, una unidad por el monto.
    expect(r.lineas[2]).toMatchObject({ cantidad: 1, precioUnitario: 600 });
  });

  it('respeta los cambios por línea: otro producto, ninguno u omitirla', async () => {
    const { servicio } = escenario();
    const r = await servicio.desdeRecibido({
      recibidoId: 'r1',
      simular: true,
      recibir: false,
      lineas: [
        { nroLinea: 1, productoId: 'pc' },
        { nroLinea: 2, productoId: null },
        { nroLinea: 3, omitir: true },
      ],
    });
    if (!('simulado' in r)) throw new Error('esperaba la propuesta');
    expect(r.lineas.map((l) => [l.nroLinea, l.productoId])).toEqual([
      [1, 'pc'],
      [2, null],
    ]);
  });

  it('rechaza un documento ya vinculado, una boleta o una línea que no existe', async () => {
    await expect(
      escenario({ ordenCompraId: 'oc' }).servicio.desdeRecibido({
        recibidoId: 'r1',
        simular: true,
        recibir: false,
      }),
    ).rejects.toMatchObject({ response: { error: { code: 'RECIBIDO_YA_VINCULADO' } } });
    await expect(
      escenario({ tipoDte: 61 }).servicio.desdeRecibido({
        recibidoId: 'r1',
        simular: true,
        recibir: false,
      }),
    ).rejects.toMatchObject({ response: { error: { code: 'TIPO_NO_COMPRA' } } });
    await expect(
      escenario().servicio.desdeRecibido({
        recibidoId: 'r1',
        simular: true,
        recibir: false,
        lineas: [{ nroLinea: 9, omitir: true }],
      }),
    ).rejects.toMatchObject({ response: { error: { code: 'LINEA_NO_EXISTE' } } });
  });
});
