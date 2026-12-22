import { z } from 'zod';

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato AAAA-MM-DD');

const cantidad = z
  .number()
  .refine((n) => Number.isInteger(Math.round(n * 1e6)), 'Hasta 6 decimales')
  .refine((n) => Math.abs(n) < 1e12, 'Cantidad fuera de rango');

export const ESTADOS_STOCK = ['todos', 'con_stock', 'sin_stock', 'negativo'] as const;

export const ORDENES_INVENTARIO = ['nombre', 'codigo', 'stock', 'costo', 'valor'] as const;

export const esquemaFiltroInventario = z.object({
  emisorId: z.string().uuid(),
  q: z.string().trim().max(100).optional(),
  estado: z.enum(ESTADOS_STOCK).default('todos'),
  activo: z.enum(['true', 'false', 'todos']).default('true'),
  orden: z.enum(ORDENES_INVENTARIO).default('nombre'),
  direccion: z.enum(['asc', 'desc']).default('asc'),
});

export type FiltroInventario = z.infer<typeof esquemaFiltroInventario>;

/**
 * Stock inicial (una vez, antes de cualquier otro movimiento) o ajuste: por diferencia
 * (`cantidad`, positiva o negativa) o por conteo (`stockContado`, el sistema calcula la
 * diferencia).
 */
export const esquemaMovimiento = z
  .object({
    emisorId: z.string().uuid(),
    productoId: z.string().uuid(),
    tipo: z.enum(['stock_inicial', 'ajuste']),
    fecha: fecha.optional(),
    cantidad: cantidad.optional(),
    stockContado: cantidad.optional(),
    /** Pesos por unidad. Obligatorio en el stock inicial; en un ajuste que suma, el promedio. */
    costoUnitario: z.number().nonnegative().lt(1e12).optional(),
    /** Por qué: obligatoria en un ajuste. */
    nota: z.string().trim().min(1).max(500).optional(),
  })
  .refine((d) => (d.cantidad === undefined) !== (d.stockContado === undefined), {
    message: 'Indica cantidad o stockContado, uno de los dos',
    path: ['cantidad'],
  });

export type DatosMovimiento = z.infer<typeof esquemaMovimiento>;

export const esquemaConsultaEmisor = z.object({ emisorId: z.string().uuid() });

export const esquemaPreciosCompra = z.object({
  emisorId: z.string().uuid(),
  productoId: z.string().uuid(),
  proveedorId: z.string().uuid().optional(),
});

export type ConsultaPreciosCompra = z.infer<typeof esquemaPreciosCompra>;

/** Stock inicial desde un CSV: `codigo`, `cantidad` y `costo_unitario` por fila. */
export const esquemaImportacionStock = z.object({
  emisorId: z.string().uuid(),
  csvBase64: z.string().min(1).max(14_000_000),
  /** Fecha de los movimientos; sin ella, hoy. */
  fecha: fecha.optional(),
  /** true: valida y cuenta sin escribir. */
  simular: z.boolean().default(false),
});

export type DatosImportacionStock = z.infer<typeof esquemaImportacionStock>;
