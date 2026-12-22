import { z } from 'zod';
import { camposGasto } from '../importaciones/importaciones.schemas';

export const esquemaGasto = z.object({ emisorId: z.string().uuid(), ...camposGasto });

export type DatosGasto = z.infer<typeof esquemaGasto>;

export const esquemaEdicionGasto = z
  .object(camposGasto)
  .partial()
  .extend({ cuentaId: z.string().uuid().nullable().optional() });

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
  categoria: z.string().trim().max(60).optional(),
  cuentaId: z.string().uuid().optional(),
  recurrente: z.enum(['si', 'no']).optional(),
});

export const esquemaImportacionGastos = z.object({
  emisorId: z.string().uuid(),
  csvBase64: z.string().min(1).max(14_000_000),
  simular: z.boolean().default(false),
});

export type DatosImportacionGastos = z.infer<typeof esquemaImportacionGastos>;

/** Categorías que se ofrecen aunque todavía no se usen. */
export const CATEGORIAS_SUGERIDAS = [
  'Arriendo',
  'Remuneraciones',
  'Honorarios',
  'Servicios básicos',
  'Internet y telefonía',
  'Transporte y fletes',
  'Combustible',
  'Mantención',
  'Comisiones bancarias',
  'Impuestos y patentes',
  'Seguros',
  'Otros',
];

export type FiltroGastos = z.infer<typeof esquemaFiltroGastos>;
