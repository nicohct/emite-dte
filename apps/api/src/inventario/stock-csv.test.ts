import { describe, expect, it } from 'vitest';
import type { PrismaService } from '../comun/comun.module';
import { InventarioService } from './inventario.service';

interface P {
  id: string;
  emisorId: string;
  codigo: string;
  tipo: 'bien' | 'servicio';
  controlaStock: boolean;
  fusionadoEnId: string | null;
  stock: number;
  costoPromedio: number;
}

/**
 * Catálogo en memoria: A lleva inventario sin movimientos, B es un bien sin inventario, S es un
 * servicio, M ya tiene un movimiento y F fue fusionado en A.
 */
function escenario() {
  const base = { emisorId: 'e', fusionadoEnId: null, stock: 0, costoPromedio: 0 };
  const productos: P[] = [
    { ...base, id: 'a', codigo: 'A', tipo: 'bien', controlaStock: true },
    { ...base, id: 'b', codigo: 'B', tipo: 'bien', controlaStock: false },
    { ...base, id: 's', codigo: 'S', tipo: 'servicio', controlaStock: false },
    { ...base, id: 'm', codigo: 'M', tipo: 'bien', controlaStock: true, stock: 2 },
    { ...base, id: 'f', codigo: 'F', tipo: 'bien', controlaStock: false, fusionadoEnId: 'a' },
  ];
  const movimientos: Array<{ productoId: string; tipo: string; cantidad: number }> = [
    { productoId: 'm', tipo: 'ajuste', cantidad: 2 },
  ];
  const auditoria: unknown[] = [];
  const tx = {
    $queryRaw: async () => [],
    producto: {
      findUnique: async ({
        where,
      }: {
        where: { id?: string; emisorId_codigo?: { emisorId: string; codigo: string } };
      }) =>
        productos.find((p) =>
          where.id
            ? p.id === where.id
            : p.emisorId === where.emisorId_codigo!.emisorId &&
              p.codigo === where.emisorId_codigo!.codigo,
        ) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: Partial<P> }) => {
        const p = productos.find((x) => x.id === where.id)!;
        Object.assign(p, data);
        return { ...p };
      },
    },
    movimientoInventario: {
      count: async ({ where }: { where: { productoId: string } }) =>
        movimientos.filter((m) => m.productoId === where.productoId).length,
      create: async ({
        data,
      }: {
        data: { productoId: string; tipo: string; cantidad: number };
      }) => {
        movimientos.push(data);
        return data;
      },
    },
    auditoria: { create: async ({ data }: { data: unknown }) => auditoria.push(data) },
  };
  const prisma = {
    cliente: { $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx) },
  } as unknown as PrismaService;
  return { servicio: new InventarioService(prisma), productos, movimientos, auditoria };
}

const csv = (texto: string) => Buffer.from(texto, 'utf8').toString('base64');

const ARCHIVO = [
  'codigo;cantidad;costo_unitario',
  'A;10;1.500',
  'B;3,5;200',
  'S;1;100',
  'M;5;100',
  'F;1;100',
  'X;1;100',
  'A;1;1',
  'Z;0;1',
].join('\n');

describe('stock inicial desde CSV', () => {
  it('carga lo válido, activa el inventario de un bien y explica cada rechazo', async () => {
    const { servicio, productos, movimientos, auditoria } = escenario();
    const r = await servicio.importarStockInicial({
      emisorId: 'e',
      csvBase64: csv(ARCHIVO),
      simular: false,
    });
    expect(r.creadas).toBe(2);
    expect(r.actualizadas).toBe(1);
    expect(r.errores.map((e) => e.fila)).toEqual([4, 5, 6, 7, 8, 9]);
    expect(r.errores[0]!.mensaje).toContain('servicio');
    expect(r.errores[1]!.mensaje).toContain('ya tiene movimientos');
    expect(r.errores[2]!.mensaje).toContain('fusionado');
    expect(r.errores[3]!.mensaje).toContain('No existe');
    expect(r.errores[4]!.mensaje).toContain('repetido');
    expect(productos.find((p) => p.id === 'a')).toMatchObject({ stock: 10, costoPromedio: 1500 });
    expect(productos.find((p) => p.id === 'b')).toMatchObject({
      controlaStock: true,
      stock: 3.5,
      costoPromedio: 200,
    });
    expect(movimientos.filter((m) => m.tipo === 'stock_inicial')).toHaveLength(2);
    expect(auditoria).toHaveLength(1);
  });

  it('la simulación cuenta lo mismo sin escribir nada', async () => {
    const { servicio, productos, movimientos } = escenario();
    const r = await servicio.importarStockInicial({
      emisorId: 'e',
      csvBase64: csv(ARCHIVO),
      simular: true,
    });
    expect(r).toMatchObject({ creadas: 2, actualizadas: 1, simulado: true });
    expect(movimientos).toHaveLength(1);
    expect(productos.find((p) => p.id === 'b')!.controlaStock).toBe(false);
  });

  it('exige las tres columnas', async () => {
    const { servicio } = escenario();
    await expect(
      servicio.importarStockInicial({
        emisorId: 'e',
        csvBase64: csv('codigo;cantidad\nA;1'),
        simular: true,
      }),
    ).rejects.toThrow();
  });
});
