import { limpiarGtin, validarGtin } from '@emite-dte/shared';
import { z } from 'zod';

const precio = z
  .number()
  .nonnegative()
  .refine((n) => Number.isInteger(Math.round(n * 1e6)), 'Hasta 6 decimales')
  .refine((n) => n < 1e12, 'Precio fuera de rango');

const campos = {
  /** Va en CdgItem/VlrCodigo (35 caracteres). */
  codigo: z.string().trim().min(1).max(35),
  /** NmbItem (80 caracteres). */
  nombre: z.string().trim().min(1).max(80),
  /** DscItem: el SII cuestiona las glosas genéricas, mejor específica. */
  descripcion: z.string().max(1000).optional(),
  /** Campo del RCV 2026. */
  tipo: z.enum(['bien', 'servicio']).default('bien'),
  /** UnmdItem (4 caracteres): UN, HRS, KG, MT... */
  unidad: z.string().trim().toUpperCase().max(4).default('UN'),
  /** Precio unitario neto (sin IVA); admite decimales como PrcItem. */
  precioNeto: precio,
  exento: z.boolean().default(false),
  impuestoAdicionalCodigo: z.number().int().positive().optional(),
  categoria: z.string().trim().max(60).optional(),
  activo: z.boolean().default(true),
  /** Lleva inventario a costo promedio (sólo bienes). */
  controlaStock: z.boolean().default(false),
  marca: z.string().trim().max(60).optional(),
  /** GTIN (EAN-8, UPC-A, EAN-13 o DUN-14) con dígito verificador; va al SII junto al código. */
  codigoBarras: z
    .string()
    .trim()
    .transform(limpiarGtin)
    .refine(validarGtin, 'Código de barras inválido: debe ser un EAN-8, UPC, EAN-13 o DUN-14')
    .optional(),
  /** Bajo este stock aparece en «Por reponer». */
  stockMinimo: z.number().nonnegative().lt(1e12).optional(),
  proveedorPreferidoId: z.string().uuid().optional(),
};

export const esquemaProducto = z.object({ emisorId: z.string().uuid(), ...campos });

export type DatosProducto = z.infer<typeof esquemaProducto>;

export const esquemaProductoParcial = z
  .object({
    ...campos,
    /** `null` quita la categoría. */
    categoria: campos.categoria.nullable(),
    /** `null` quita el impuesto adicional. */
    impuestoAdicionalCodigo: campos.impuestoAdicionalCodigo.nullable(),
    marca: campos.marca.nullable(),
    codigoBarras: campos.codigoBarras.nullable(),
    stockMinimo: campos.stockMinimo.nullable(),
    proveedorPreferidoId: campos.proveedorPreferidoId.nullable(),
    /**
     * Sólo `manual`: adopta como catálogo vigente un producto que vino del historial o de un CSV,
     * que deja de contarse entre los históricos. No se vuelve atrás.
     */
    origen: z.literal('manual'),
  })
  .partial();

export type DatosProductoParcial = z.infer<typeof esquemaProductoParcial>;

export const ORDENES_PRODUCTOS = ['nombre', 'codigo', 'precio', 'reciente'] as const;

export const esquemaFiltroProductos = z.object({
  emisorId: z.string().uuid(),
  q: z.string().trim().max(100).optional(),
  categoria: z.string().optional(),
  activo: z.enum(['true', 'false', 'todos']).default('true'),
  origen: z.enum(['manual', 'csv', 'historial']).optional(),
  /** Columna de orden; `reciente` es el último cambio primero. */
  orden: z.enum(ORDENES_PRODUCTOS).default('nombre'),
  direccion: z.enum(['asc', 'desc']).default('asc'),
});

export const esquemaConsultaEmisor = z.object({ emisorId: z.string().uuid() });

/** Fusionar varios productos en uno: los absorbidos quedan inactivos y como alias del destino. */
export const esquemaFusion = z.object({
  emisorId: z.string().uuid(),
  destinoId: z.string().uuid(),
  origenIds: z.array(z.string().uuid()).min(1).max(200),
});

export type DatosFusion = z.infer<typeof esquemaFusion>;

export const esquemaActivarVarios = z.object({
  emisorId: z.string().uuid(),
  ids: z.array(z.string().uuid()).min(1).max(500),
  activo: z.boolean(),
});

export type DatosActivarVarios = z.infer<typeof esquemaActivarVarios>;

/** Foto del producto en base64 (JPEG, PNG o WebP, hasta 2 MB). */
export const esquemaFoto = z.object({
  imagenBase64: z.string().min(1).max(2_800_000),
});
