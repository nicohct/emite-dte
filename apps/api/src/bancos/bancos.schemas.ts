import { z } from 'zod';

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const columna = z.number().int().min(0).max(59).optional();

/** Columnas elegidas a mano para un banco sin lector propio. Índices desde 0. */
export const esquemaMapeoCartola = z
  .object({
    /** Fila con los títulos; los movimientos empiezan en la siguiente. -1 si no hay títulos. */
    filaEncabezado: z.number().int().min(-1).max(200),
    columnas: z.object({
      fecha: z.number().int().min(0).max(59),
      glosa: columna,
      documento: columna,
      cargo: columna,
      abono: columna,
      monto: columna,
      saldo: columna,
    }),
    fechas: z.enum(['dma', 'mda']).default('dma'),
    centavos: z.boolean().default(false),
    invertirSigno: z.boolean().default(false),
  })
  .refine(
    (m) =>
      m.columnas.monto !== undefined ||
      m.columnas.cargo !== undefined ||
      m.columnas.abono !== undefined,
    { message: 'Elija la columna de monto, o la de cargos y la de abonos', path: ['columnas'] },
  )
  .refine(
    (m) => {
      const usadas = Object.values(m.columnas).filter((c) => c !== undefined);
      return new Set(usadas).size === usadas.length;
    },
    { message: 'Cada columna puede tener un solo dato', path: ['columnas'] },
  );

export type DatosMapeoCartola = z.infer<typeof esquemaMapeoCartola>;

export const esquemaImportarCartola = z.object({
  emisorId: z.string().uuid(),
  cuentaId: z.string().uuid(),
  nombre: z.string().trim().min(1).max(200),
  /** El archivo tal cual lo descargó del banco: CSV, Excel (.xlsx) o MT940. Hasta 5 MB. */
  archivoBase64: z.string().min(1).max(7_000_000),
  /** true: lee y cuenta sin guardar. */
  simular: z.boolean().default(false),
  /** Columnas elegidas a mano; al importar de verdad se guardan para la cuenta. */
  mapeo: esquemaMapeoCartola.optional(),
  /** Clave de un Excel protegido. Se usa en memoria; si `recordarClave`, se guarda cifrada. */
  clave: z.string().min(1).max(64).optional(),
  recordarClave: z.boolean().default(true),
});

export type DatosImportarCartola = z.infer<typeof esquemaImportarCartola>;

export const esquemaFiltroCartolas = z.object({
  emisorId: z.string().uuid(),
  cuentaId: z.string().uuid().optional(),
});

export const esquemaFiltroMovimientos = z.object({
  emisorId: z.string().uuid(),
  cuentaId: z.string().uuid().optional(),
  cartolaId: z.string().uuid().optional(),
  estado: z.enum(['pendiente', 'conciliado', 'ignorado']).optional(),
  desde: fecha.optional(),
  hasta: fecha.optional(),
  /** Glosa o documento. */
  q: z.string().trim().max(100).optional(),
});

export type FiltroMovimientos = z.infer<typeof esquemaFiltroMovimientos>;

export const esquemaFiltroSugerencias = z.object({
  emisorId: z.string().uuid(),
  cuentaId: z.string().uuid().optional(),
});

export const esquemaConciliar = z.discriminatedUnion('tipo', [
  z.object({
    tipo: z.literal('documentos'),
    /** Crea el cobro o pago por el monto del movimiento, repartido entre estos documentos. */
    asignaciones: z
      .array(
        z.object({
          dteId: z.string().uuid().optional(),
          recibidoId: z.string().uuid().optional(),
          monto: z.number().int().positive(),
        }),
      )
      .min(1)
      .max(50),
    empresaId: z.string().uuid().optional(),
  }),
  z.object({
    tipo: z.literal('pago'),
    /** Un cobro o pago que ya estaba registrado, por el mismo monto. */
    pagoId: z.string().uuid(),
  }),
]);

export type DatosConciliar = z.infer<typeof esquemaConciliar>;

export const esquemaClasificar = z.discriminatedUnion('tipo', [
  z.object({
    tipo: z.literal('gasto'),
    descripcion: z.string().trim().min(1).max(200).optional(),
    categoria: z.string().trim().max(60).optional(),
    /** Guarda una regla para los movimientos con una glosa parecida. */
    recordar: z.boolean().default(false),
  }),
  z.object({
    tipo: z.literal('traspaso'),
    /** La otra cuenta de tesorería (de donde vino o adonde fue la plata). */
    cuentaId: z.string().uuid(),
    recordar: z.boolean().default(false),
  }),
  z.object({
    tipo: z.literal('ignorar'),
    nota: z.string().trim().max(300).optional(),
    recordar: z.boolean().default(false),
  }),
]);

export type DatosClasificar = z.infer<typeof esquemaClasificar>;

export const esquemaAplicarReglas = z.object({
  emisorId: z.string().uuid(),
  cuentaId: z.string().uuid().optional(),
});

export const esquemaCuadratura = z.object({
  emisorId: z.string().uuid(),
  cuentaId: z.string().uuid(),
});

export const esquemaConectarFintoc = z.object({
  emisorId: z.string().uuid(),
  /** El id de la cuenta en Fintoc (`acc_…`). */
  accountId: z.string().trim().min(3).max(60),
  /** El link token que entrega Fintoc al conectar el banco; se guarda cifrado. */
  linkToken: z.string().trim().min(8).max(200),
});

export const esquemaEmisorBancos = z.object({ emisorId: z.string().uuid() });

export const esquemaSincronizarFintoc = z.object({
  emisorId: z.string().uuid(),
  desde: fecha.optional(),
  hasta: fecha.optional(),
  simular: z.boolean().default(false),
});

export const esquemaVistaPreviaCartola = z.object({
  emisorId: z.string().uuid(),
  cuentaId: z.string().uuid(),
  nombre: z.string().trim().min(1).max(200),
  archivoBase64: z.string().min(1).max(7_000_000),
  clave: z.string().min(1).max(64).optional(),
});

export type DatosVistaPreviaCartola = z.infer<typeof esquemaVistaPreviaCartola>;
