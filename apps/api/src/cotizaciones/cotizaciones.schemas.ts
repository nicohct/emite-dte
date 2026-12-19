import { z } from 'zod';
import { esquemaItem, esquemaReceptor, esquemaReceptorPorRut } from '../dtes/dtes.schemas';

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato AAAA-MM-DD');

export const ESTADOS_COTIZACION = [
  'borrador',
  'enviada',
  'aceptada',
  'rechazada',
  'vencida',
  'facturada',
  'anulada',
] as const;

export type EstadoCotizacion = (typeof ESTADOS_COTIZACION)[number];

export const esquemaOrdenCompraCliente = z.object({
  numero: z.string().trim().min(1).max(18),
  fecha: fecha.optional(),
});

/** Cotización nueva. Las líneas y el receptor se escriben igual que en `POST /dtes`. */
export const esquemaCotizacion = z.object({
  emisorId: z.string().uuid(),
  fechaEmision: fecha.optional(),
  /** Última fecha de validez; sin ella, `diasVigencia` desde la emisión (30 por omisión). */
  vigenteHasta: fecha.optional(),
  diasVigencia: z.number().int().min(0).max(365).optional(),
  formaPago: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  receptor: z.union([esquemaReceptor, esquemaReceptorPorRut]),
  items: z.array(esquemaItem).min(1).max(200),
  descuentoGlobalPorcentaje: z.number().min(0).max(100).optional(),
  /** Para el cliente: condiciones, plazos de entrega. Va al PDF. */
  condiciones: z.string().max(2000).optional(),
  /** Internas: no van al PDF. */
  observaciones: z.string().max(2000).optional(),
  /** Orden de compra del cliente: al facturar se cita como referencia 801 (sin fecha, la de la cotización). */
  ordenCompra: esquemaOrdenCompraCliente.optional(),
  /** Creada por otro sistema (un CRM, por ejemplo): queda marcada y no se repite si se reenvía. */
  origen: z
    .object({
      nombre: z.string().trim().min(1).max(40),
      idExterno: z.string().trim().min(1).max(80),
      /** Número con que ese sistema la identifica («C-3008»): se muestra y se cita en vez del correlativo. */
      numero: z.string().trim().min(1).max(30).optional(),
    })
    .optional(),
  /** Estado inicial: una externa suele llegar ya `enviada` o `aceptada`. */
  estado: z.enum(['borrador', 'enviada', 'aceptada']).optional(),
});

export type DatosCotizacion = z.infer<typeof esquemaCotizacion>;

/** Edición (PATCH): lo que viene reemplaza; `null` limpia; `items` reemplaza la lista. */
export const esquemaEdicionCotizacion = z
  .object({
    fechaEmision: fecha.optional(),
    vigenteHasta: fecha.nullable().optional(),
    formaPago: z
      .union([z.literal(1), z.literal(2), z.literal(3)])
      .nullable()
      .optional(),
    receptor: esquemaCotizacion.shape.receptor.optional(),
    items: z.array(esquemaItem).min(1).max(200).optional(),
    descuentoGlobalPorcentaje: z.number().min(0).max(100).nullable().optional(),
    condiciones: z.string().max(2000).nullable().optional(),
    observaciones: z.string().max(2000).nullable().optional(),
    ordenCompra: esquemaOrdenCompraCliente.nullable().optional(),
  })
  .strict();

export type DatosEdicionCotizacion = z.infer<typeof esquemaEdicionCotizacion>;

export const esquemaEstadoCotizacion = z.object({
  estado: z.enum(['borrador', 'enviada', 'aceptada', 'rechazada', 'vencida', 'anulada']),
  /** Por qué (rechazo, anulación); queda con el estado. */
  nota: z.string().trim().max(500).optional(),
});

export type DatosEstadoCotizacion = z.infer<typeof esquemaEstadoCotizacion>;

/** Facturar: crea un borrador de DTE con las líneas (todas o parte) y la referencia COT. */
export const esquemaFacturar = z.object({
  tipoDte: z.union([z.literal(33), z.literal(34), z.literal(52)]).default(33),
  /** Líneas y cantidades a facturar; sin esto, lo que falte de cada línea. */
  lineas: z
    .array(z.object({ nroLinea: z.number().int().positive(), cantidad: z.number().positive() }))
    .min(1)
    .max(200)
    .optional(),
  /** Guía: indicador de traslado (1 venta por omisión). */
  indTraslado: z.number().int().min(1).max(9).optional(),
});

export type DatosFacturar = z.infer<typeof esquemaFacturar>;

export const esquemaCorreoCotizacion = z.object({
  para: z.array(z.string().trim().email().max(80)).min(1).max(10).optional(),
});

export const esquemaFiltroCotizaciones = z.object({
  emisorId: z.string().uuid(),
  estado: z
    .string()
    .regex(/^[a-z_]+(,[a-z_]+)*$/)
    .optional(),
  receptor_id: z.string().uuid().optional(),
  origen: z.enum(['propia', 'externa']).optional(),
  /** Número, RUT o parte de la razón social del cliente. */
  q: z.string().trim().max(100).optional(),
  desde: fecha.optional(),
  hasta: fecha.optional(),
  orden: z.enum(['fecha', 'numero', 'total', 'cliente', 'vigencia']).default('fecha'),
  direccion: z.enum(['asc', 'desc']).default('desc'),
});

export type FiltroCotizaciones = z.infer<typeof esquemaFiltroCotizaciones>;
