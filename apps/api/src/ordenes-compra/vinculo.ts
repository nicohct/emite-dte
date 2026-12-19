import type { Prisma } from '@emite-dte/database';

type Tx = Prisma.TransactionClient;

/** Estados de una orden de compra a la que todavía puede llegar una factura. */
export const VINCULABLES = [
  'enviada',
  'confirmada',
  'recibida_parcial',
  'recibida',
  'cerrada',
] as const;

/** «OC 0042», «N° 42», «42»: el número de nuestra orden en el folio de la referencia. */
export function numeroDeFolioRef(folio: string): number | null {
  const digitos = folio.replace(/\D/g, '');
  if (!digitos || digitos.length > 9) return null;
  const numero = Number(digitos);
  return numero > 0 ? numero : null;
}

/**
 * Vínculo automático de un recibido con una orden de compra nuestra (ADR-026): si su XML trae una
 * referencia 801 cuyo folio es el número de una OC emitida al mismo RUT, y el recibido no está
 * vinculado con otra. Se llama después de guardar el recibido con sus referencias. Devuelve la OC
 * vinculada o null.
 */
export async function vincularPorReferencia(
  tx: Tx,
  recibido: { id: string; emisorId: string; rutEmisor: string },
  referencias: Array<{ tipoDocRef: string; folioRef: string }>,
): Promise<string | null> {
  const numeros = referencias
    .filter((r) => r.tipoDocRef === '801')
    .map((r) => numeroDeFolioRef(r.folioRef))
    .filter((n): n is number => n !== null);
  if (numeros.length === 0) return null;
  const orden = await tx.ordenCompra.findFirst({
    where: {
      emisorId: recibido.emisorId,
      numero: { in: numeros },
      estado: { in: [...VINCULABLES] },
      proveedor: { rut: recibido.rutEmisor },
    },
    orderBy: { numero: 'asc' },
    select: { id: true },
  });
  if (!orden) return null;
  const { count } = await tx.dteRecibido.updateMany({
    where: { id: recibido.id, ordenCompraId: null },
    data: { ordenCompraId: orden.id },
  });
  return count > 0 ? orden.id : null;
}
