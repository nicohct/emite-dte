import type { PrismaClient } from '@emite-dte/database';
import { fechaChile } from '@emite-dte/dte-core';
import { auditar } from '../comun/auditoria';

/** Nota que queda en la cotización al vencerla el barrido. */
export const NOTA_VENCIDA = 'Vencida automáticamente: pasó su fecha de validez sin aceptarse';

/**
 * Pasa a `vencida` las cotizaciones enviadas cuya fecha de validez ya pasó (en hora de Chile). Un
 * borrador no vence (nunca se envió) ni una aceptada (el cliente ya dijo que sí). Devuelve cuántas
 * venció. Cada cambio queda en la auditoría como hecho por el sistema.
 */
export async function vencerCotizaciones(
  prisma: Pick<PrismaClient, 'cotizacion' | '$transaction'>,
  hoy: string = fechaChile(),
): Promise<number> {
  const vencidas = await prisma.cotizacion.findMany({
    where: { estado: 'enviada', vigenteHasta: { lt: new Date(`${hoy}T00:00:00Z`) } },
    select: { id: true, estado: true, vigenteHasta: true, estadoEn: true, estadoNota: true },
    take: 500,
  });
  for (const c of vencidas) {
    await prisma.$transaction(async (tx) => {
      const r = await tx.cotizacion.updateMany({
        where: { id: c.id, estado: 'enviada' },
        data: { estado: 'vencida', estadoEn: new Date(), estadoNota: NOTA_VENCIDA },
      });
      if (r.count > 0) {
        await auditar(tx, 'cotizaciones', c.id, 'actualizar', c, {
          ...c,
          estado: 'vencida',
          estadoNota: NOTA_VENCIDA,
        });
      }
    });
  }
  return vencidas.length;
}
