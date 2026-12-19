import { z } from 'zod';
import { camposGasto } from '../importaciones/importaciones.schemas';

export const esquemaGasto = z.object({ emisorId: z.string().uuid(), ...camposGasto });

export type DatosGasto = z.infer<typeof esquemaGasto>;

export const esquemaEdicionGasto = z.object(camposGasto).partial();

export type DatosEdicionGasto = z.infer<typeof esquemaEdicionGasto>;

export const esquemaFiltroGastos = z.object({
  emisorId: z.string().uuid(),
  desde: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  hasta: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  /** Descripción, proveedor o documento. */
  q: z.string().trim().max(100).optional(),
});

export type FiltroGastos = z.infer<typeof esquemaFiltroGastos>;
