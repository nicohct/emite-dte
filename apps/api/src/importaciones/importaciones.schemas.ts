import { z } from 'zod';

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato AAAA-MM-DD');
const tipoCambio = z.number().positive().lt(1e9);
const pesos = z.number().int().nonnegative().lt(1e13);

export const METODOS_PRORRATEO = ['fob', 'peso', 'cantidad', 'directo'] as const;

const datosCarpeta = {
  nombre: z.string().trim().max(120).nullable().optional(),
  /** Pesos por unidad de la moneda según la DIN. */
  tipoCambio: tipoCambio.nullable().optional(),
  dinNumero: z.string().trim().max(30).nullable().optional(),
  dinFecha: fecha.nullable().optional(),
  /** IVA pagado con la DIN, en pesos: crédito fiscal, no costo. */
  dinIva: pesos.nullable().optional(),
  notas: z.string().trim().max(2000).nullable().optional(),
};

export const esquemaImportacion = z.object({
  emisorId: z.string().uuid(),
  ...datosCarpeta,
  ordenCompraIds: z.array(z.string().uuid()).max(50).optional(),
});

export type DatosImportacion = z.infer<typeof esquemaImportacion>;

export const esquemaEdicionImportacion = z.object(datosCarpeta);

export type DatosEdicionImportacion = z.infer<typeof esquemaEdicionImportacion>;

export const esquemaFiltroImportaciones = z.object({
  emisorId: z.string().uuid(),
  estado: z.enum(['abierta', 'cerrada']).optional(),
  /** Número de carpeta, nombre o número de DIN. */
  q: z.string().trim().max(100).optional(),
});

export type FiltroImportaciones = z.infer<typeof esquemaFiltroImportaciones>;

export const esquemaAgregarOrden = z.object({ ordenCompraId: z.string().uuid() });

export const esquemaPesos = z.object({
  lineas: z
    .array(
      z.object({
        ordenCompraItemId: z.string().uuid(),
        pesoKg: z.number().positive().lt(1e12).nullable(),
      }),
    )
    .min(1)
    .max(500),
});

export type DatosPesos = z.infer<typeof esquemaPesos>;

/** Gasto sin DTE: el mismo cuerpo que `POST /gastos`, sin el emisor. */
export const camposGasto = {
  fecha,
  descripcion: z.string().trim().min(1).max(200),
  proveedorId: z.string().uuid().optional(),
  proveedor: z.string().trim().max(120).optional(),
  documento: z.string().trim().max(60).optional(),
  categoria: z.string().trim().max(60).optional(),
  moneda: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/)
    .default('CLP'),
  montoMoneda: z.number().positive().lt(1e13),
  /** Obligatorio si la moneda no es CLP. */
  tipoCambio: tipoCambio.optional(),
  notas: z.string().trim().max(1000).optional(),
  /** Cuenta de tesorería de donde salió. */
  cuentaId: z.string().uuid().optional(),
  /** Se repite cada mes: entra en la proyección de caja. */
  recurrente: z.boolean().optional(),
};

export const esquemaGastoImportacion = z
  .object({
    origen: z.enum(['recibido', 'gasto', 'din']),
    concepto: z.string().trim().min(1).max(120).optional(),
    /** Pesos al costo; sin él, lo que queda por asignar del recibido o del gasto. */
    monto: pesos.positive().optional(),
    metodo: z.enum(METODOS_PRORRATEO).default('fob'),
    ordenCompraItemId: z.string().uuid().optional(),
    recibidoId: z.string().uuid().optional(),
    gastoId: z.string().uuid().optional(),
    /** Gasto sin DTE nuevo, creado junto con su asignación. */
    gasto: z.object(camposGasto).optional(),
  })
  .refine((d) => d.origen !== 'recibido' || d.recibidoId, {
    message: 'Un gasto de Recibidos lleva recibidoId',
    path: ['recibidoId'],
  })
  .refine((d) => d.origen !== 'gasto' || (d.gastoId === undefined) !== (d.gasto === undefined), {
    message: 'Indica gastoId o gasto, uno de los dos',
    path: ['gastoId'],
  })
  .refine((d) => d.origen !== 'din' || (d.concepto && d.monto), {
    message: 'Un cargo de la DIN lleva concepto y monto',
    path: ['monto'],
  })
  .refine((d) => d.metodo !== 'directo' || d.ordenCompraItemId, {
    message: 'El método directo lleva la línea que lo absorbe',
    path: ['ordenCompraItemId'],
  });

export type DatosGastoImportacion = z.infer<typeof esquemaGastoImportacion>;
