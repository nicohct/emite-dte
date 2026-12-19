import { z } from 'zod';

/** Paginación por cursor (docs/05): `?limit=50&cursor=<id>` → `{ data, next_cursor }`. */
export const esquemaPaginacion = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z.string().uuid().optional(),
});

export type Paginacion = z.infer<typeof esquemaPaginacion>;

export interface Pagina<T> {
  data: T[];
  next_cursor: string | null;
}

/** Argumentos de Prisma para pedir una fila de más y saber si hay página siguiente. */
export function argsPagina(p: Paginacion): {
  take: number;
  skip?: number;
  cursor?: { id: string };
} {
  return p.cursor
    ? { take: p.limit + 1, skip: 1, cursor: { id: p.cursor } }
    : { take: p.limit + 1 };
}

export function pagina<T extends { id: string }>(filas: T[], p: Paginacion): Pagina<T> {
  const hayMas = filas.length > p.limit;
  const data = hayMas ? filas.slice(0, p.limit) : filas;
  return { data, next_cursor: hayMas ? (data[data.length - 1]?.id ?? null) : null };
}
