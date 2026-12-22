import { z } from 'zod';

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const esquemaEmisorContable = z.object({ emisorId: z.string().uuid() });

/** Código del clasificador SII de las DJ 1847 y 1926; null hereda el de la cuenta madre. */
const codigoSii = z
  .string()
  .trim()
  .regex(/^\d\.\d{2}\.\d{2}\.\d{2}$/, 'Use el formato del clasificador del SII, como 1.01.01.00')
  .nullable();
/** Código de concepto de la DJ 1847 (sólo cuentas de resultado). */
const conceptoSii = z.number().int().min(1).max(9999).nullable();

export const esquemaCuentaContable = z
  .object({
    emisorId: z.string().uuid(),
    codigo: z
      .string()
      .trim()
      .regex(/^\d+(\.\d+)*$/, 'Use números separados por punto, como 5.2.12')
      .optional(),
    /** Modo simple: código de la cuenta madre; el código nuevo y la clase salen de ella. */
    madre: z
      .string()
      .trim()
      .regex(/^\d+(\.\d+)*$/)
      .optional(),
    nombre: z.string().trim().min(1).max(120),
    tipo: z.enum(['activo', 'pasivo', 'patrimonio', 'ingreso', 'gasto']).optional(),
    imputable: z.boolean().default(true),
    codigoSii: codigoSii.optional(),
    conceptoSii: conceptoSii.optional(),
  })
  .refine((d) => !!d.codigo !== !!d.madre, {
    message: 'Indique el código de la cuenta o el de su cuenta madre, no ambos',
    path: ['codigo'],
  })
  .refine((d) => !!d.madre || !!d.tipo, { message: 'Indique la clase', path: ['tipo'] });

export type DatosCuentaContable = z.infer<typeof esquemaCuentaContable>;

export const esquemaEdicionCuentaContable = z
  .object({
    nombre: z.string().trim().min(1).max(120),
    imputable: z.boolean(),
    activa: z.boolean(),
    /** Sólo en cuentas propias: las del plan base tienen el código fijo. */
    codigoSii,
    conceptoSii,
  })
  .partial()
  .strict();

export type DatosEdicionCuentaContable = z.infer<typeof esquemaEdicionCuentaContable>;

export const esquemaCategoriaContable = z.object({
  emisorId: z.string().uuid(),
  categoria: z.string().trim().min(1).max(60),
  /** null quita la asignación: la categoría vuelve a «Otros gastos». */
  cuentaId: z.string().uuid().nullable(),
});

export const esquemaContabilizar = z
  .object({ emisorId: z.string().uuid(), desde: fecha, hasta: fecha })
  .refine((d) => d.desde <= d.hasta, {
    message: 'desde debe ser anterior a hasta',
    path: ['hasta'],
  })
  .refine((d) => Date.parse(d.hasta) - Date.parse(d.desde) <= 400 * 86_400_000, {
    message: 'Contabilice de a un año como máximo',
    path: ['hasta'],
  });

export const esquemaFiltroAsientos = z.object({
  emisorId: z.string().uuid(),
  desde: fecha.optional(),
  hasta: fecha.optional(),
  origen: z.enum(['venta', 'compra', 'cobro', 'pago', 'gasto', 'traspaso', 'manual']).optional(),
  cuentaId: z.string().uuid().optional(),
  anulados: z.enum(['si', 'no']).default('no'),
});

export type FiltroAsientos = z.infer<typeof esquemaFiltroAsientos>;

export const esquemaAsientoManual = z.object({
  emisorId: z.string().uuid(),
  fecha,
  glosa: z.string().trim().min(1).max(300),
  lineas: z
    .array(
      z
        .object({
          cuentaId: z.string().uuid(),
          debe: z.number().int().min(0).lt(1e13).default(0),
          haber: z.number().int().min(0).lt(1e13).default(0),
          glosa: z.string().trim().max(300).optional(),
        })
        .refine((l) => l.debe > 0 !== l.haber > 0, {
          message: 'Cada línea va al debe o al haber, no a ambos ni a ninguno',
        }),
    )
    .min(2)
    .max(100),
  /** Saldos iniciales: el asiento queda como apertura. */
  apertura: z.boolean().default(false),
});

export type DatosAsientoManual = z.infer<typeof esquemaAsientoManual>;

export const esquemaAnulacionAsiento = z.object({ motivo: z.string().trim().min(1).max(300) });

export const esquemaPeriodoContable = z
  .object({ emisorId: z.string().uuid(), desde: fecha, hasta: fecha })
  .refine((d) => d.desde <= d.hasta, {
    message: 'desde debe ser anterior a hasta',
    path: ['hasta'],
  });

export const esquemaMayor = z
  .object({
    emisorId: z.string().uuid(),
    desde: fecha,
    hasta: fecha,
    cuentaId: z.string().uuid().optional(),
  })
  .refine((d) => d.desde <= d.hasta, {
    message: 'desde debe ser anterior a hasta',
    path: ['hasta'],
  });

export const esquemaExportarInforme = z
  .object({
    emisorId: z.string().uuid(),
    informe: z.enum(['diario', 'mayor', 'balance', 'resultados']),
    desde: fecha,
    hasta: fecha,
  })
  .refine((d) => d.desde <= d.hasta, {
    message: 'desde debe ser anterior a hasta',
    path: ['hasta'],
  });

export const esquemaCerrarPeriodo = z.object({ emisorId: z.string().uuid(), hasta: fecha });

export const esquemaCierreAnual = z.object({
  emisorId: z.string().uuid(),
  anio: z.number().int().min(2000).max(2100),
});

export const esquemaConfigContable = z.object({
  emisorId: z.string().uuid(),
  regimen: z.enum(['semi_integrado', 'pro_pyme', 'pro_pyme_transparente']).nullable(),
});

export const esquemaCuentaProveedor = z.object({
  emisorId: z.string().uuid(),
  rut: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^\d{1,8}-[\dK]$/, 'RUT con guion y dígito verificador, como 76000000-K'),
  /** null quita la regla: las compras sin categoría vuelven a «Compras». */
  cuentaId: z.string().uuid().nullable(),
});

/** Año comercial del reporte de la DJ 1847 (se declara en el año tributario siguiente). */
export const esquemaDj1847 = z.object({
  emisorId: z.string().uuid(),
  anio: z.coerce.number().int().min(2000).max(2100),
});
