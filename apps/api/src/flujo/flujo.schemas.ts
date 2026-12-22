import { z } from 'zod';

export const esquemaReal = z.object({
  emisorId: z.string().uuid(),
  meses: z.coerce.number().int().min(1).max(24).default(12),
});

export const esquemaProyeccion = z.object({
  emisorId: z.string().uuid(),
  semanas: z.coerce.number().int().min(4).max(26).default(12),
});

export const esquemaResumen = z.object({ emisorId: z.string().uuid() });

export const esquemaExportarContador = z.object({
  emisorId: z.string().uuid(),
  periodo: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
});
