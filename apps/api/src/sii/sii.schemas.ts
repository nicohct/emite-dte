import { esTipoDte, validarRut } from '@emite-dte/shared';
import { z } from 'zod';

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato AAAA-MM-DD');

/** Consulta al SII con un certificado todavía no cargado, para crear el emisor desde la interfaz. */
export const esquemaConsultaEmisorSii = z.object({
  /** RUT de la empresa (no el del titular del certificado). */
  rut: z.string().refine(validarRut, 'RUT inválido'),
  pfxBase64: z.string().min(1).max(200_000),
  clave: z.string().min(1).max(200),
  /** De qué ambiente leer la resolución: Maullin y Palena tienen números y fechas distintos. */
  ambiente: z.enum(['certificacion', 'produccion']),
});

/** `?sii=true|false&externo=true|false` del autocompletado por RUT (ADR-027). */
export const esquemaAutocompletar = z.object({
  emisorId: z.string().uuid(),
  rut: z.string().refine(validarRut, 'RUT inválido'),
  /** Ficha pública del SII si lo propio no trae razón social o casilla (unos segundos). */
  sii: z.enum(['true', 'false']).default('true'),
  /** Si falta giro o domicilio: búsqueda web del agente (empresas) y luego SimpleAPI. Segundos. */
  externo: z.enum(['true', 'false']).default('false'),
});

export const esquemaTareaRespaldo = z
  .object({
    desde: fecha,
    hasta: fecha,
    /** Documentos emitidos en el sistema gratuito: al historial (importador, ADR-016). */
    emitidos: z.boolean().default(true),
    /** Documentos recibidos de proveedores: a la bandeja de recibidos (ADR-018). */
    recibidos: z.boolean().default(true),
    crearProductos: z.boolean().default(true),
    /** Al terminar, consultar la casilla de intercambio de los clientes de lo descargado. */
    casillas: z.boolean().default(true),
  })
  .strict()
  .refine((d) => d.desde <= d.hasta, {
    message: '`desde` debe ser anterior a `hasta`',
    path: ['desde'],
  })
  .refine((d) => d.emitidos || d.recibidos, { message: 'Elija emitidos, recibidos o ambos' });

export const esquemaTareaCasillas = z
  .object({
    /** Sin lista: todos los clientes activos con RUT de empresa. */
    empresaIds: z.array(z.string().uuid()).min(1).max(5000).optional(),
  })
  .strict();

const tipoDte = z.number().int().refine(esTipoDte, 'Tipo de DTE desconocido');

/** `?tipoDte=33` de la consulta de folios en el SII (ADR-028). */
export const esquemaConsultaFoliosSii = z.object({
  tipoDte: z.coerce.number().int().refine(esTipoDte, 'Tipo de DTE desconocido'),
});

/**
 * Pedir un CAF al SII, o recuperar el que autorizó una solicitud que falló (ADR-028). Recuperar no
 * gasta cupo: vuelve a bajar un rango ya autorizado.
 */
export const esquemaTareaTimbraje = z.discriminatedUnion('modo', [
  z
    .object({
      modo: z.literal('solicitar'),
      tipoDte,
      cantidad: z.number().int().min(1).max(10_000),
      /** Si el SII autoriza menos que `cantidad`, aceptar desde este mínimo (no más que `cantidad`). */
      minCantidad: z.number().int().min(1).optional(),
    })
    .strict(),
  z.object({ modo: z.literal('recuperar'), tipoDte }).strict(),
]);

/** Anular en el SII un tramo de folios sin usar (ADR-028); hasta 10.000 folios. */
export const esquemaTareaAnulacion = z
  .object({
    tipoDte,
    desde: z.number().int().positive(),
    hasta: z.number().int().positive(),
    motivo: z.string().trim().min(1).max(200),
    /**
     * Obligatorio en `true` si el tramo tiene folios que no son de un CAF cargado aquí: quien lo
     * pide declara que ya importó todo lo emitido con el otro sistema.
     */
    confirmaOtroSistema: z.boolean().optional(),
  })
  .strict()
  .refine((d) => d.hasta >= d.desde, { message: 'hasta debe ser mayor o igual a desde' })
  .refine((d) => d.hasta - d.desde < 10_000, { message: 'A lo más 10.000 folios por anulación' });

export { esquemaTareaRegistro, type ParametrosRegistro } from '../registro/registro.schemas';

export type ParametrosRespaldo = z.output<typeof esquemaTareaRespaldo>;
export type ParametrosCasillas = z.output<typeof esquemaTareaCasillas>;
export type ParametrosTimbraje = z.output<typeof esquemaTareaTimbraje>;
export type ParametrosAnulacion = z.output<typeof esquemaTareaAnulacion>;
