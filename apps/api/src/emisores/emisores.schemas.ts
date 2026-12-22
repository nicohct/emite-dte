import { validarRut } from '@emite-dte/shared';
import { z } from 'zod';

const rut = z.string().refine(validarRut, 'RUT inválido');
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato AAAA-MM-DD');

export const esquemaEmisor = z.object({
  rut,
  razonSocial: z.string().min(1).max(100),
  giro: z.string().min(1).max(80),
  actecos: z.array(z.number().int().positive()).min(1).max(4),
  direccion: z.string().min(1).max(60),
  comuna: z.string().min(1).max(20),
  ciudad: z.string().min(1).max(20),
  telefono: z.string().max(20).optional(),
  email: z.string().email().max(80).optional(),
  oficinaSii: z.string().max(40).optional(),
  nroResolucion: z.number().int().nonnegative().default(0),
  fechaResolucion: fecha.optional(),
  casillaIntercambio: z.string().email().optional(),
  ambiente: z.enum(['certificacion', 'produccion']).default('certificacion'),
  /** Condiciones que una cotización nueva propone por omisión. */
  condicionesCotizacion: z.string().max(2000).optional(),
  /** Días de vigencia que una cotización nueva propone por omisión (sin esto, 30). */
  vigenciaCotizacionDias: z.number().int().min(1).max(365).optional(),
});

export type DatosEmisor = z.infer<typeof esquemaEmisor>;

/** Edición: lo opcional se borra con `null`; lo omitido no cambia. El RUT no se edita. */
export const esquemaEmisorParcial = esquemaEmisor
  .partial()
  .omit({ rut: true })
  .extend({
    telefono: z.string().max(20).nullable().optional(),
    email: z.string().email().max(80).nullable().optional(),
    oficinaSii: z.string().max(40).nullable().optional(),
    fechaResolucion: fecha.nullable().optional(),
    casillaIntercambio: z.string().email().nullable().optional(),
    condicionesCotizacion: z.string().max(2000).nullable().optional(),
    vigenciaCotizacionDias: z.number().int().min(1).max(365).nullable().optional(),
  });

export type DatosEmisorParcial = z.infer<typeof esquemaEmisorParcial>;

export const esquemaUnidadSii = z.object({ comuna: z.string().trim().min(1).max(40) });

export const esquemaCertificado = z.object({
  /** Contenido del PFX/P12 en base64. */
  pfxBase64: z.string().min(1),
  clave: z.string().min(1),
});

export const esquemaCaf = z.object({
  /** XML del CAF tal como lo entrega el SII. */
  xml: z.string().min(1),
  /** Primer folio a usar si parte del rango ya se consumió en otro sistema. */
  folioInicial: z.number().int().positive().optional(),
});
