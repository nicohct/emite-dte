import type { Prisma } from '@emite-dte/database';
import { actorActual } from '../auth/contexto';

type Tx = Prisma.TransactionClient;

/**
 * Campos que nunca se copian a la auditoría, aunque vengan cifrados: secretos (`…Cifrado`,
 * `…Cifrada`), hashes de contraseñas y claves.
 */
const SECRETO = /(cifrad[oa]|hash)$/i;

/** Convierte una fila de Prisma (BigInt, Decimal, Date) en JSON plano para la auditoría. */
export function aJson(valor: unknown): Prisma.InputJsonValue {
  return JSON.parse(
    JSON.stringify(valor, (clave, v: unknown) => {
      if (clave && SECRETO.test(clave)) return undefined;
      return typeof v === 'bigint' ? v.toString() : v;
    }),
  ) as Prisma.InputJsonValue;
}

/**
 * Registra un cambio de catálogo o configuración en la tabla append-only `auditoria`, dentro de
 * la transacción del cambio. El actor es el usuario o la API key de la petición (o el sistema).
 */
export async function auditar(
  tx: Tx,
  tabla: string,
  registroId: string,
  accion: 'crear' | 'actualizar' | 'eliminar' | 'importar' | 'fusionar',
  antes: unknown,
  despues: unknown,
): Promise<void> {
  await tx.auditoria.create({
    data: {
      tabla,
      registroId,
      accion,
      antes: antes === null || antes === undefined ? undefined : aJson(antes),
      despues: despues === null || despues === undefined ? undefined : aJson(despues),
      ...actorActual(),
    },
  });
}
