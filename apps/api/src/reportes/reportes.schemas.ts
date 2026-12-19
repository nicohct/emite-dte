import { z } from 'zod';

const uuid = z.string().uuid();

/** Emisor y año del reporte; sin año, el año en curso. */
export const esquemaConsultaReporte = z.object({
  emisorId: uuid,
  anio: z.coerce.number().int().min(2000).max(2100).optional(),
});

export type ConsultaReporte = z.infer<typeof esquemaConsultaReporte>;
