import { describe, expect, it } from 'vitest';
import { NOTA_VENCIDA, vencerCotizaciones } from './vencimiento';

describe('vencerCotizaciones', () => {
  it('vence las enviadas cuya validez pasó y lo deja en la auditoría', async () => {
    const consultas: unknown[] = [];
    const cambios: unknown[] = [];
    const auditoria: unknown[] = [];
    const tx = {
      cotizacion: {
        updateMany: async (args: unknown) => {
          cambios.push(args);
          return { count: 1 };
        },
      },
      auditoria: { create: async (args: unknown) => auditoria.push(args) },
    };
    const prisma = {
      cotizacion: {
        findMany: async (args: unknown) => {
          consultas.push(args);
          return [{ id: 'c1', estado: 'enviada', vigenteHasta: new Date('2026-12-01') }];
        },
      },
      $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
    };
    const n = await vencerCotizaciones(prisma as never, '2026-12-21');
    expect(n).toBe(1);
    expect(consultas[0]).toMatchObject({
      where: { estado: 'enviada', vigenteHasta: { lt: new Date('2026-12-21T00:00:00Z') } },
    });
    expect(cambios[0]).toMatchObject({
      where: { id: 'c1', estado: 'enviada' },
      data: { estado: 'vencida', estadoNota: NOTA_VENCIDA },
    });
    expect(auditoria).toHaveLength(1);
  });
});
