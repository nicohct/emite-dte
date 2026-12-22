import { formatearRut, validarRut } from '@emite-dte/shared';
import { z } from 'zod';

/** RUT validado y llevado al formato canónico del SII (sin puntos, guion, K mayúscula). */
export const rutCanonico = z
  .string()
  .refine(validarRut, 'RUT inválido')
  .transform((r) => formatearRut(r));

// Largos máximos del XSD del DTE (<Receptor>): DirRecep 70, CmnaRecep 20, CiudadRecep 20.
export const esquemaDireccion = z.object({
  id: z.string().uuid().optional(),
  direccion: z.string().trim().min(1).max(70),
  comuna: z.string().trim().min(1).max(20),
  ciudad: z.string().trim().max(20).optional(),
  esPrincipal: z.boolean().optional(),
});

export const esquemaContacto = z.object({
  id: z.string().uuid().optional(),
  nombre: z.string().trim().min(1).max(80),
  email: z.string().trim().email().max(80).optional(),
  telefono: z.string().trim().max(20).optional(),
  cargo: z.string().trim().max(40).optional(),
});

/** Un correo DTE de la empresa. Sin `id` se agrega; `activo: false` lo guarda sin enviarle. */
export const esquemaCorreoDte = z.object({
  id: z.string().uuid().optional(),
  email: z.string().trim().toLowerCase().email().max(80),
  activo: z.boolean().default(true),
  origen: z.enum(['manual', 'csv', 'importacion', 'sii', 'documento']).optional(),
});

const campos = {
  razonSocial: z.string().trim().min(1).max(100),
  /** Proveedor extranjero sin RUT: su identificación tributaria (Tax ID, VAT, NIF). */
  idExtranjero: z.string().trim().max(40).nullable().optional(),
  /** Se guarda completo; en el DTE va truncado a 40 caracteres (GiroRecep). */
  giro: z.string().trim().max(80).optional(),
  esCliente: z.boolean().default(true),
  esProveedor: z.boolean().default(false),
  /** Campo del RCV 2026: empresa o consumidor final. */
  tipoCliente: z.enum(['empresa', 'consumidor_final']).default('empresa'),
  /** ISO 3166-1 alfa-2. */
  codigoPais: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, 'Código de país ISO de dos letras')
    .default('CL'),
  /**
   * Atajo de un solo correo (integraciones, CSV): se agrega a los correos DTE de la empresa, activo,
   * sin reemplazar a los demás. Al leer, `emailDte` es el primer correo activo.
   */
  emailDte: z.string().trim().email().max(80).optional(),
  /** Correos a los que se envían los DTE: su casilla de intercambio y otros. Si viene, reemplaza la lista. */
  correosDte: z.array(esquemaCorreoDte).max(20).optional(),
  condicionPago: z.enum(['contado', 'credito']).default('contado'),
  diasCredito: z.number().int().min(0).max(365).default(0),
  notas: z.string().max(2000).optional(),
  activo: z.boolean().default(true),
  direcciones: z.array(esquemaDireccion).max(20).default([]),
  contactos: z.array(esquemaContacto).max(20).default([]),
};

export const esquemaEmpresa = z.object({
  emisorId: z.string().uuid(),
  /** Obligatorio salvo en un proveedor extranjero (`codigoPais` distinto de CL y `esCliente: false`). */
  rut: rutCanonico.optional(),
  ...campos,
});

export type DatosEmpresa = z.infer<typeof esquemaEmpresa>;

/** PATCH: sólo lo que viene se cambia. `direcciones` y `contactos`, si vienen, reemplazan la lista
 * (los elementos con `id` se actualizan, los sin `id` se crean y los ausentes se eliminan). */
export const esquemaEmpresaParcial = z.object(campos).partial();

export type DatosEmpresaParcial = z.infer<typeof esquemaEmpresaParcial>;

export const esquemaFiltroEmpresas = z.object({
  emisorId: z.string().uuid(),
  q: z.string().trim().max(100).optional(),
  rut: z.string().optional(),
  es_cliente: z.enum(['true', 'false']).optional(),
  es_proveedor: z.enum(['true', 'false']).optional(),
  activo: z.enum(['true', 'false', 'todos']).default('true'),
  /**
   * `frecuentes`: a quienes más documentos se les emitió en los últimos 12 meses primero y luego el
   * resto por razón social; sólo una página (sin `next_cursor`), pensado para el buscador vacío.
   */
  orden: z.enum(['razon_social', 'rut', 'reciente', 'frecuentes']).default('razon_social'),
  direccion: z.enum(['asc', 'desc']).default('asc'),
});

/** Importación: el CSV viene en base64 para detectar la codificación (UTF-8 o Windows-1252). */
export const esquemaImportacion = z.object({
  emisorId: z.string().uuid(),
  csvBase64: z.string().min(1).max(14_000_000),
  /** true: valida y cuenta sin escribir. */
  simular: z.boolean().default(false),
});

export type DatosImportacion = z.infer<typeof esquemaImportacion>;
