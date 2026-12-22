import { z } from 'zod';

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato AAAA-MM-DD');
const pesos = z.number().int().positive().lt(1e13);

export const esquemaCuenta = z.object({
  emisorId: z.string().uuid(),
  nombre: z.string().trim().min(1).max(60),
  tipo: z.enum(['banco', 'caja', 'otra']).default('banco'),
  banco: z.string().trim().max(60).optional(),
  numero: z.string().trim().max(30).optional(),
  saldoInicial: z.number().int().gt(-1e13).lt(1e13).default(0),
  saldoInicialFecha: fecha,
});

export type DatosCuenta = z.infer<typeof esquemaCuenta>;

export const esquemaEdicionCuenta = z
  .object({
    nombre: z.string().trim().min(1).max(60).optional(),
    tipo: z.enum(['banco', 'caja', 'otra']).optional(),
    banco: z.string().trim().max(60).nullable().optional(),
    numero: z.string().trim().max(30).nullable().optional(),
    saldoInicial: z.number().int().gt(-1e13).lt(1e13).optional(),
    saldoInicialFecha: fecha.optional(),
    activa: z.boolean().optional(),
  })
  .strict();

export type DatosEdicionCuenta = z.infer<typeof esquemaEdicionCuenta>;

export const esquemaConfigPagos = z.object({
  emisorId: z.string().uuid(),
  /** Los documentos emitidos o recibidos antes de esta fecha se dan por pagados; null: ninguno. */
  pagosDesde: fecha.nullable().optional(),
  /** Texto del recordatorio de cobro con `{cliente}`, `{documentos}`, `{total}`, `{vencido}`, `{empresa}`; null: el de la aplicación. */
  plantillaRecordatorio: z.string().trim().max(4000).nullable().optional(),
});

export type DatosConfigPagos = z.infer<typeof esquemaConfigPagos>;

export const esquemaAntiguedad = z.object({
  emisorId: z.string().uuid(),
  sentido: z.enum(['cobro', 'pago']),
});

export const esquemaEstadoCuenta = z.object({
  emisorId: z.string().uuid(),
  empresaId: z.string().uuid(),
  sentido: z.enum(['cobro', 'pago']).default('cobro'),
});

export const esquemaEnviarEstadoCuenta = z.object({
  emisorId: z.string().uuid(),
  empresaId: z.string().uuid(),
  /** Sin ellos, los correos DTE activos del cliente o, sin ellos, sus contactos. */
  para: z.array(z.string().trim().email()).min(1).max(10).optional(),
});

export const esquemaRecordatorios = z.object({
  emisorId: z.string().uuid(),
  /** Sin ellos, todos los clientes con algo vencido. */
  empresaIds: z.array(z.string().uuid()).min(1).max(200).optional(),
  /** true (por omisión): sólo arma los correos para revisarlos; false: los encola. */
  simular: z.boolean().default(true),
});

const asignacion = z
  .object({
    dteId: z.string().uuid().optional(),
    recibidoId: z.string().uuid().optional(),
    monto: pesos,
  })
  .refine((a) => !!a.dteId !== !!a.recibidoId, 'Cada asignación lleva dteId o recibidoId, uno');

export const esquemaPago = z
  .object({
    emisorId: z.string().uuid(),
    sentido: z.enum(['cobro', 'pago']),
    fecha,
    monto: pesos,
    medio: z
      .enum(['transferencia', 'efectivo', 'cheque', 'tarjeta', 'deposito', 'otro'])
      .default('transferencia'),
    referencia: z.string().trim().max(100).optional(),
    cuentaId: z.string().uuid().optional(),
    empresaId: z.string().uuid().optional(),
    notas: z.string().max(1000).optional(),
    asignaciones: z.array(asignacion).max(200).default([]),
  })
  .refine((p) => p.asignaciones.reduce((s, a) => s + a.monto, 0) <= p.monto, {
    message: 'Lo asignado a documentos no puede superar el monto del pago',
    path: ['asignaciones'],
  });

export type DatosPago = z.infer<typeof esquemaPago>;

export const esquemaAnulacion = z.object({ motivo: z.string().trim().min(1).max(500) });

/** Registra el saldo completo de varios documentos como pagado, un pago por documento. */
export const esquemaMarcarPagadas = z.object({
  emisorId: z.string().uuid(),
  sentido: z.enum(['cobro', 'pago']),
  fecha,
  medio: z
    .enum(['transferencia', 'efectivo', 'cheque', 'tarjeta', 'deposito', 'otro'])
    .default('transferencia'),
  cuentaId: z.string().uuid().optional(),
  referencia: z.string().trim().max(100).optional(),
  documentos: z.array(z.string().uuid()).min(1).max(200),
});

export type DatosMarcarPagadas = z.infer<typeof esquemaMarcarPagadas>;

export const esquemaFiltroDocumentos = z.object({
  emisorId: z.string().uuid(),
  sentido: z.enum(['cobro', 'pago']),
  estado: z
    .enum(['abiertos', 'pendiente', 'parcial', 'vencida', 'pagada', 'todos'])
    .default('abiertos'),
  /** Cliente o proveedor del catálogo. */
  empresaId: z.string().uuid().optional(),
  /** RUT o parte de la razón social. */
  q: z.string().trim().max(100).optional(),
  desde: fecha.optional(),
  hasta: fecha.optional(),
});

export type FiltroDocumentos = z.infer<typeof esquemaFiltroDocumentos>;

export const esquemaFiltroPagos = z.object({
  emisorId: z.string().uuid(),
  sentido: z.enum(['cobro', 'pago']).optional(),
  cuentaId: z.string().uuid().optional(),
  empresaId: z.string().uuid().optional(),
  desde: fecha.optional(),
  hasta: fecha.optional(),
  anulados: z.enum(['si', 'no']).default('no'),
});

export type FiltroPagos = z.infer<typeof esquemaFiltroPagos>;

export const esquemaEmisorQuery = z.object({ emisorId: z.string().uuid() });

/** Vencimiento y categoría de una factura recibida. */
export const esquemaVencimientoRecibido = z
  .object({
    fechaVencimiento: fecha.nullable().optional(),
    categoriaGasto: z.string().trim().max(60).nullable().optional(),
  })
  .strict();
