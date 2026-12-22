import { z } from 'zod';

const uuid = z.string().uuid();

/** Emisor y año del reporte; sin año, el año en curso. */
export const esquemaConsultaReporte = z.object({
  emisorId: uuid,
  anio: z.coerce.number().int().min(2000).max(2100).optional(),
  /**
   * Sólo el panel: un mes (`AAAA-MM`) o trimestre (`AAAA-T1`…`AAAA-T4`) en vez del año. Los totales,
   * clientes, productos y margen son del período; el gráfico por mes sigue siendo del año.
   */
  periodo: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2]|T[1-4])$/, 'AAAA-MM o AAAA-T1 a AAAA-T4')
    .optional(),
});

export type ConsultaReporte = z.infer<typeof esquemaConsultaReporte>;
