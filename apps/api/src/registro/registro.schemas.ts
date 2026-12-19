import { z } from 'zod';
import { esquemaPaginacion } from '../comun/paginacion';

/** Período tributario: AAAA-MM. */
export const esquemaPeriodo = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Formato AAAA-MM');
export const esquemaOperacionRcv = z.enum(['ventas', 'compras']);
export const esquemaEstadoRcv = z.enum(['REGISTRO', 'PENDIENTE', 'NO_INCLUIR', 'RECLAMADO']);

const uuid = z.string().uuid();

export const esquemaEmisorQuery = z.object({ emisorId: uuid });

/** Subir uno o más CSV de «Descargar Detalles» del RCV. */
export const esquemaCargaRcv = z
  .object({
    emisorId: uuid,
    archivos: z
      .array(
        z.object({
          nombre: z.string().trim().min(1).max(255),
          contenido: z.string().min(1).max(5_000_000),
        }),
      )
      .min(1)
      .max(12),
    /** Si el nombre del archivo no lo dice (o para corregirlo): sólo con un archivo. */
    periodo: esquemaPeriodo.optional(),
    operacion: esquemaOperacionRcv.optional(),
    estado: esquemaEstadoRcv.optional(),
    /** true: lee, cuadra y cuenta sin guardar nada. */
    simular: z.boolean().default(false),
  })
  .refine(
    (d) => d.archivos.length === 1 || (!d.periodo && !d.operacion && !d.estado),
    'Período, operación y estado a mano sólo con un archivo',
  );

export const esquemaFiltroRcvDocumentos = esquemaPaginacion.extend({
  emisorId: uuid,
  periodo: esquemaPeriodo,
  operacion: esquemaOperacionRcv,
  estado: esquemaEstadoRcv.optional(),
  cuadratura: z.enum(['coincide', 'monto_distinto', 'solo_sii']).optional(),
  tipoDte: z.coerce.number().int().optional(),
  q: z.string().trim().max(100).optional(),
});

const monto = z.number().int().min(-1_000_000_000_000).max(1_000_000_000_000);

/** La propuesta del SII y lo declarado, escritos a mano para comparar y encadenar el remanente. */
export const esquemaF29 = z.object({
  emisorId: uuid,
  propuestaSii: z
    .object({
      debito: monto.nullable().optional(),
      credito: monto.nullable().optional(),
      remanenteAnterior: monto.nullable().optional(),
      ivaDeterminado: monto.nullable().optional(),
      ppm: monto.nullable().optional(),
      total: monto.nullable().optional(),
    })
    .nullable()
    .optional(),
  declarado: z
    .object({
      total: monto.nullable().optional(),
      remanenteSiguiente: monto.min(0).nullable().optional(),
      fecha: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato AAAA-MM-DD')
        .nullable()
        .optional(),
    })
    .nullable()
    .optional(),
  nota: z.string().trim().max(500).nullable().optional(),
});

export const esquemaConfigIva = z.object({
  emisorId: uuid,
  /** 12 por regla general; 20 si se declara por internet y se paga en línea. */
  diaPago: z.union([z.literal(12), z.literal(20)]),
  /** Porcentaje de PPM sobre los ingresos brutos del mes; null: no se calcula. */
  ppmTasa: z.number().min(0).max(100).nullable(),
  /** Remanente de crédito fiscal que quedó de `periodo` para el mes siguiente, en pesos. */
  remanenteInicial: z.object({ periodo: esquemaPeriodo, monto: monto.min(0) }).nullable(),
});

export const esquemaExportarRcv = z.object({
  emisorId: uuid,
  formato: z.enum(['csv', 'xlsx']).default('csv'),
  operacion: esquemaOperacionRcv.optional(),
});

/** Tarea del worker: totales oficiales del RCV de un rango de meses. */
export const esquemaTareaRegistro = z
  .object({ desde: esquemaPeriodo, hasta: esquemaPeriodo })
  .strict()
  .refine((d) => d.desde <= d.hasta, {
    message: '`desde` debe ser anterior a `hasta`',
    path: ['desde'],
  })
  .refine((d) => mesesEntre(d.desde, d.hasta).length <= 12, {
    message: 'Como máximo 12 meses por tarea (una sesión corta con el SII)',
    path: ['hasta'],
  });

export type CargaRcv = z.infer<typeof esquemaCargaRcv>;
export type FiltroRcvDocumentos = z.infer<typeof esquemaFiltroRcvDocumentos>;
export type DatosF29 = z.infer<typeof esquemaF29>;
export type ConfigIvaEntrada = z.infer<typeof esquemaConfigIva>;
export type ParametrosRegistro = z.output<typeof esquemaTareaRegistro>;

/** Meses AAAA-MM entre dos períodos, ambos incluidos. */
export function mesesEntre(desde: string, hasta: string): string[] {
  const salida: string[] = [];
  let [a, m] = desde.split('-').map(Number) as [number, number];
  const [ah, mh] = hasta.split('-').map(Number) as [number, number];
  while ((a < ah || (a === ah && m <= mh)) && salida.length < 240) {
    salida.push(`${a}-${String(m).padStart(2, '0')}`);
    m++;
    if (m === 13) {
      a++;
      m = 1;
    }
  }
  return salida;
}
