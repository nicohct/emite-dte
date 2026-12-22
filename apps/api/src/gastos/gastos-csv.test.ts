import { describe, expect, it } from 'vitest';
import { fechaDesdeCsv } from '../comun/csv';
import type { PrismaService } from '../comun/comun.module';
import { GastosService } from './gastos.service';

const E = '33333333-3333-4333-8333-333333333333';

/** Dos cuentas de tesorería, una inactiva, y los gastos creados en memoria. */
function escenario() {
  const cuentas = [
    { id: '11111111-1111-4111-8111-111111111111', emisorId: E, nombre: 'Banco', activa: true },
    { id: '22222222-2222-4222-8222-222222222222', emisorId: E, nombre: 'Vieja', activa: false },
  ];
  const gastos: Array<Record<string, unknown>> = [];
  const tx = {
    cuentaTesoreria: {
      findFirst: async ({ where }: { where: { id: string; emisorId: string } }) =>
        cuentas.find((c) => c.id === where.id && c.emisorId === where.emisorId) ?? null,
    },
    gasto: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const g = { id: `g${gastos.length}`, ...data };
        gastos.push(g);
        return g;
      },
    },
    auditoria: { create: async () => ({}) },
  };
  const prisma = {
    cliente: {
      ...tx,
      cuentaTesoreria: {
        ...tx.cuentaTesoreria,
        findMany: async () =>
          cuentas.filter((c) => c.activa).map((c) => ({ id: c.id, nombre: c.nombre })),
      },
      $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
    },
  } as unknown as PrismaService;
  return { servicio: new GastosService(prisma), gastos, cuentas };
}

const csv = (texto: string) => Buffer.from(texto, 'utf8').toString('base64');

const ARCHIVO = [
  'fecha;descripcion;monto;categoria;cuenta;recurrente',
  '05-12-2026;Arriendo bodega;450.000;Arriendo;banco;si',
  '2026-12-10;Comisión mantención;3.490;Comisiones bancarias;;no',
  '31/02/2026;Fecha imposible;1000;;;',
  '06-12-2026;Cuenta inactiva;1000;;Vieja;',
  '07-12-2026;;1000;;;',
  '08-12-2026;Monto cero;0;;;',
].join('\n');

describe('gastos desde CSV', () => {
  it('crea las filas válidas con su cuenta y explica cada rechazo', async () => {
    const { servicio, gastos, cuentas } = escenario();
    const r = await servicio.importarCsv({
      emisorId: E,
      csvBase64: csv(ARCHIVO),
      simular: false,
    });
    expect(r.creadas).toBe(2);
    expect(r.errores.map((e) => e.fila)).toEqual([4, 5, 6, 7]);
    expect(r.errores[0]!.mensaje).toContain('Fecha inválida');
    expect(r.errores[1]!.mensaje).toContain('Vieja');
    expect(gastos[0]).toMatchObject({
      descripcion: 'Arriendo bodega',
      monto: 450000n,
      categoria: 'Arriendo',
      cuentaId: cuentas[0]!.id,
      recurrente: true,
    });
    expect(gastos[1]).toMatchObject({ monto: 3490n, recurrente: false });
    expect(gastos[1]!.cuentaId).toBeUndefined();
  });

  it('en simulación cuenta sin escribir', async () => {
    const { servicio, gastos } = escenario();
    const r = await servicio.importarCsv({ emisorId: E, csvBase64: csv(ARCHIVO), simular: true });
    expect(r.creadas).toBe(2);
    expect(r.simulado).toBe(true);
    expect(gastos).toHaveLength(0);
  });

  it('pide las columnas mínimas', async () => {
    const { servicio } = escenario();
    await expect(
      servicio.importarCsv({
        emisorId: E,
        csvBase64: csv('fecha;monto\n01-12-2026;5'),
        simular: false,
      }),
    ).rejects.toMatchObject({ response: { error: { code: 'CSV_COLUMNAS' } } });
  });

  it('rechaza una cuenta inactiva al registrar a mano', async () => {
    const { servicio, cuentas } = escenario();
    await expect(
      servicio.crear({
        emisorId: E,
        fecha: '2026-12-01',
        descripcion: 'Luz',
        moneda: 'CLP',
        montoMoneda: 1000,
        cuentaId: cuentas[1]!.id,
      } as Parameters<GastosService['crear']>[0]),
    ).rejects.toMatchObject({ response: { error: { code: 'CUENTA_INACTIVA' } } });
  });
});

describe('fechaDesdeCsv', () => {
  it('acepta día-mes-año y ISO, y rechaza fechas que no existen', () => {
    expect(fechaDesdeCsv('5/12/2026')).toBe('2026-12-05');
    expect(fechaDesdeCsv('05-12-2026')).toBe('2026-12-05');
    expect(fechaDesdeCsv('2026-12-05')).toBe('2026-12-05');
    expect(fechaDesdeCsv('31/02/2026')).toBeUndefined();
    expect(fechaDesdeCsv('2026-13-01')).toBeUndefined();
    expect(fechaDesdeCsv('ayer')).toBeUndefined();
  });
});
