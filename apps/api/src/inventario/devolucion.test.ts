import { describe, expect, it } from 'vitest';
import type { PrismaService } from '../comun/comun.module';
import { InventarioService } from './inventario.service';

type Mov = {
  id: string;
  emisorId: string;
  productoId: string;
  tipo: string;
  cantidad: number;
  costoUnitario: number;
  valor: number;
  dteId: string | null;
  reversoDeId?: string | null;
  importacionId?: string | null;
  ordenCompraItemId?: string | null;
  recepcionId?: string | null;
};

/**
 * Base en memoria con lo justo para `alEmitir`: una factura N° 10 vendió 10 unidades del producto
 * P a $100 y una nota por devolución anterior ya devolvió 3.
 */
function escenario() {
  const productos = new Map([['P', { id: 'P', stock: 0, costoPromedio: 100 }]]);
  let n = 0;
  const movimientos: Mov[] = [
    {
      id: 'm1',
      emisorId: 'e',
      productoId: 'P',
      tipo: 'salida_venta',
      cantidad: -10,
      costoUnitario: 100,
      valor: 0,
      dteId: 'factura',
    },
    {
      id: 'm2',
      emisorId: 'e',
      productoId: 'P',
      tipo: 'devolucion_venta',
      cantidad: 3,
      costoUnitario: 100,
      valor: 0,
      dteId: 'nota-anterior',
    },
  ];
  const revertidos = () => new Set(movimientos.map((m) => m.reversoDeId).filter(Boolean));
  const tx = {
    $queryRaw: async () => [],
    producto: {
      findUnique: async ({ where }: { where: { id: string } }) => productos.get(where.id) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: { stock: number } }) => {
        const p = productos.get(where.id)!;
        Object.assign(p, { stock: data.stock });
        return p;
      },
    },
    dte: {
      findMany: async () => [{ id: 'factura', tipoDte: 33, folio: 10 }],
    },
    dteReferencia: {
      findMany: async () => [{ dteId: 'nota-anterior' }],
    },
    movimientoInventario: {
      findMany: async ({
        where,
      }: {
        where: { dteId: { in: string[] }; tipo: string; reversadoPor: null };
      }) =>
        movimientos.filter(
          (m) =>
            where.dteId.in.includes(m.dteId ?? '') &&
            m.tipo === where.tipo &&
            !revertidos().has(m.id),
        ),
      create: async ({ data }: { data: Omit<Mov, 'id'> }) => {
        const m = { ...data, id: `n${++n}` } as Mov;
        movimientos.push(m);
        return m;
      },
    },
  };
  const servicio = new InventarioService({} as PrismaService);
  return { servicio, tx, movimientos, productos };
}

const nota = (extra: Record<string, unknown>) => ({
  id: 'nota',
  emisorId: 'e',
  tipoDte: 61,
  indTraslado: null,
  fechaEmision: new Date('2026-12-21'),
  devuelveStock: true,
  items: [{ productoId: 'P', cantidad: 5 }],
  referencias: [{ tipoDocRef: '33', folioRef: '10', codigoRef: 3 }],
  ...extra,
});

describe('nota de crédito por devolución', () => {
  it('devuelve lo pedido al costo de la venta, sin pasar de lo vendido menos lo ya devuelto', async () => {
    const { servicio, tx, movimientos } = escenario();
    await servicio.alEmitir(
      tx as never,
      nota({ items: [{ productoId: 'P', cantidad: 9 }] }) as never,
    );
    const nuevos = movimientos.filter((m) => m.dteId === 'nota');
    expect(nuevos).toHaveLength(1);
    // Se vendieron 10 y ya volvieron 3: sólo quedan 7 por devolver aunque la nota pida 9.
    expect(nuevos[0]).toMatchObject({ tipo: 'devolucion_venta', cantidad: 7, costoUnitario: 100 });
  });

  it('sin la marca de devolución, una nota que corrige montos no mueve stock', async () => {
    const { servicio, tx, movimientos } = escenario();
    await servicio.alEmitir(tx as never, nota({ devuelveStock: false }) as never);
    expect(movimientos.filter((m) => m.dteId === 'nota')).toHaveLength(0);
  });

  it('la nota que anula deshace también lo ya devuelto: no se devuelve dos veces', async () => {
    const { servicio, tx, movimientos } = escenario();
    await servicio.alEmitir(
      tx as never,
      nota({
        devuelveStock: false,
        referencias: [{ tipoDocRef: '33', folioRef: '10', codigoRef: 1 }],
      }) as never,
    );
    const nuevos = movimientos.filter((m) => m.dteId === 'nota');
    // +10 por la venta revertida y −3 por la devolución anterior: vuelven 7 en total.
    expect(nuevos.reduce((a, m) => a + m.cantidad, 0)).toBe(7);
  });
});
