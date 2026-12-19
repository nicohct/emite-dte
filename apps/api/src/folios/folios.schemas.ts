import { esTipoDte } from '@emite-dte/shared';
import { z } from 'zod';

const tipoDte = z.number().int().refine(esTipoDte, 'Tipo de DTE desconocido');
const folio = z.number().int().positive();

/** Rango anulado en sii.cl; hasta 10.000 folios por registro. */
export const esquemaAnulacion = z
  .object({
    tipoDte,
    desde: folio,
    hasta: folio,
    /** Fecha de la anulación en el SII (AAAA-MM-DD), si se conoce. */
    fechaAnulacionSii: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato AAAA-MM-DD')
      .optional(),
    motivo: z.string().trim().min(1).max(500),
  })
  .refine((d) => d.hasta >= d.desde, { message: 'hasta debe ser mayor o igual a desde' })
  .refine((d) => d.hasta - d.desde < 10_000, { message: 'A lo más 10.000 folios por registro' });

export const esquemaContinuidadQuery = z.object({
  tipoDte: z.coerce.number().int().refine(esTipoDte, 'Tipo de DTE desconocido').optional(),
  /** Primer folio esperado; 1 por omisión. */
  desde: z.coerce.number().int().positive().optional(),
});

export type DatosAnulacion = z.infer<typeof esquemaAnulacion>;
