import { PrismaClient } from '@prisma/client';

export * from '@prisma/client';

let cliente: PrismaClient | undefined;

/** Cliente Prisma compartido por proceso. */
export function obtenerPrisma(): PrismaClient {
  if (!cliente) {
    cliente = new PrismaClient();
  }
  return cliente;
}
