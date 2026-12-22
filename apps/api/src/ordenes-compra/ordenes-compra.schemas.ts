import { z } from 'zod';

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato AAAA-MM-DD');

export const ESTADOS_ORDEN_COMPRA = [
  'borrador',
  'enviada',
  'confirmada',
  'recibida_parcial',
  'recibida',
  'cerrada',
  'anulada',
] as const;

export type EstadoOrdenCompra = (typeof ESTADOS_ORDEN_COMPRA)[number];

/** Términos de entrega de la Cámara de Comercio Internacional (Incoterms 2020). */
export const INCOTERMS = [
  'EXW',
  'FCA',
  'CPT',
  'CIP',
  'DAP',
  'DPU',
  'DDP',
  'FAS',
  'FOB',
  'CFR',
  'CIF',
] as const;

/**
 * Línea de una orden de compra. Con `productoId` o `productoCodigo` toma nombre, código y unidad
 * del catálogo, pero no el precio: el del catálogo es de venta, y el de compra va siempre en la
 * línea.
 */
export const esquemaItemCompra = z
  .object({
    productoId: z.string().uuid().optional(),
    productoCodigo: z.string().max(35).optional(),
    codigo: z.string().max(35).optional(),
    nombre: z.string().min(1).max(80).optional(),
    descripcion: z.string().max(1000).optional(),
    cantidad: z.number().positive(),
    unidad: z.string().max(4).optional(),
    precioUnitario: z.number().nonnegative(),
    descuentoPorcentaje: z.number().min(0).max(100).optional(),
    exento: z.boolean().optional(),
  })
  .refine(
    (i) => i.productoId || i.productoCodigo || i.nombre,
    'Sin producto del catálogo, la línea necesita nombre',
  );

export type ItemCompra = z.infer<typeof esquemaItemCompra>;

const moneda = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, 'Código ISO 4217 de tres letras');

/** Orden de compra nueva a un proveedor del catálogo. */
export const esquemaOrdenCompra = z.object({
  emisorId: z.string().uuid(),
  /** Empresa del catálogo; se marca como proveedor si no lo estaba. */
  proveedorId: z.string().uuid(),
  /** Contacto del proveedor al que va dirigida (nombre); sin él, el primero de la empresa. */
  contacto: z.string().trim().max(80).optional(),
  fechaEmision: fecha.optional(),
  fechaEntrega: fecha.optional(),
  lugarEntrega: z.string().trim().max(200).optional(),
  /** CLP por omisión; en otra moneda no hay IVA y los montos llevan dos decimales. */
  moneda: moneda.default('CLP'),
  /** Pesos por unidad de la moneda; informativo. */
  tipoCambio: z.number().positive().optional(),
  incoterm: z.enum(INCOTERMS).optional(),
  formaPago: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  items: z.array(esquemaItemCompra).min(1).max(200),
  descuentoGlobalPorcentaje: z.number().min(0).max(100).optional(),
  /** Para el proveedor: condiciones, despacho, documentos. Va al PDF. */
  condiciones: z.string().max(2000).optional(),
  /** Internas: no van al PDF. */
  observaciones: z.string().max(2000).optional(),
});

export type DatosOrdenCompra = z.infer<typeof esquemaOrdenCompra>;

/** Edición (PATCH): lo que viene reemplaza; `null` limpia; `items` reemplaza la lista. */
export const esquemaEdicionOrdenCompra = z
  .object({
    proveedorId: z.string().uuid().optional(),
    contacto: z.string().trim().max(80).nullable().optional(),
    fechaEmision: fecha.optional(),
    fechaEntrega: fecha.nullable().optional(),
    lugarEntrega: z.string().trim().max(200).nullable().optional(),
    moneda: moneda.optional(),
    tipoCambio: z.number().positive().nullable().optional(),
    incoterm: z.enum(INCOTERMS).nullable().optional(),
    formaPago: z
      .union([z.literal(1), z.literal(2), z.literal(3)])
      .nullable()
      .optional(),
    items: z.array(esquemaItemCompra).min(1).max(200).optional(),
    descuentoGlobalPorcentaje: z.number().min(0).max(100).nullable().optional(),
    condiciones: z.string().max(2000).nullable().optional(),
    observaciones: z.string().max(2000).nullable().optional(),
  })
  .strict();

export type DatosEdicionOrdenCompra = z.infer<typeof esquemaEdicionOrdenCompra>;

/** Estados que se ponen a mano; recibida y recibida parcial las ponen las recepciones. */
export const esquemaEstadoOrdenCompra = z.object({
  estado: z.enum(['borrador', 'enviada', 'confirmada', 'cerrada', 'anulada']),
  /** Por qué (anulación, cierre con algo pendiente); queda con el estado. */
  nota: z.string().trim().max(500).optional(),
});

export type DatosEstadoOrdenCompra = z.infer<typeof esquemaEstadoOrdenCompra>;

/** Lo que llegó del proveedor; sin `lineas`, todo lo pendiente de cada línea. */
export const esquemaRecepcion = z.object({
  fecha: fecha.optional(),
  lineas: z
    .array(z.object({ nroLinea: z.number().int().positive(), cantidad: z.number().positive() }))
    .min(1)
    .max(200)
    .optional(),
  /** Guía de despacho o documento con que llegó, y lo que haya que anotar. */
  nota: z.string().trim().max(500).optional(),
  /**
   * Pesos por unidad de la moneda para valorizar la entrada al inventario de una OC en otra
   * moneda; si falta, el de la orden. Provisional hasta el costeo de la importación.
   */
  tipoCambio: z.number().positive().lt(1e9).optional(),
});

export type DatosRecepcion = z.infer<typeof esquemaRecepcion>;

export const esquemaVincularRecibido = z.object({ recibidoId: z.string().uuid() });

/**
 * Orden de compra a partir de una factura recibida que llegó sin orden previa: una línea por cada
 * línea del documento, vinculada con él y, si se pide, recibida de inmediato (entra al stock).
 */
export const esquemaDesdeRecibido = z.object({
  recibidoId: z.string().uuid(),
  /** true: devuelve la propuesta (proveedor y líneas con el producto sugerido) sin escribir. */
  simular: z.boolean().default(false),
  /** Registra también la recepción de todo, con la fecha de la factura o `fecha`. */
  recibir: z.boolean().default(false),
  fecha: fecha.optional(),
  /** Por línea del documento: otro producto del catálogo, ninguno (`null`) u omitirla. */
  lineas: z
    .array(
      z.object({
        nroLinea: z.number().int().positive(),
        productoId: z.string().uuid().nullable().optional(),
        omitir: z.boolean().optional(),
      }),
    )
    .max(200)
    .optional(),
});

export type DatosDesdeRecibido = z.infer<typeof esquemaDesdeRecibido>;

export const esquemaCorreoOrdenCompra = z.object({
  para: z.array(z.string().trim().email().max(80)).min(1).max(10).optional(),
});

export const esquemaFiltroOrdenesCompra = z.object({
  emisorId: z.string().uuid(),
  estado: z
    .string()
    .regex(/^[a-z_]+(,[a-z_]+)*$/)
    .optional(),
  proveedor_id: z.string().uuid().optional(),
  moneda: moneda.optional(),
  /** Número, RUT o parte de la razón social del proveedor. */
  q: z.string().trim().max(100).optional(),
  desde: fecha.optional(),
  hasta: fecha.optional(),
  orden: z.enum(['fecha', 'numero', 'total', 'proveedor', 'entrega']).default('fecha'),
  direccion: z.enum(['asc', 'desc']).default('desc'),
});

export type FiltroOrdenesCompra = z.infer<typeof esquemaFiltroOrdenesCompra>;
