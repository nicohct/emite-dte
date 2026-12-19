import { z } from 'zod';
import { LIMITE_GLOBAL, NOMBRES_FUNCIONES_IA, NOMBRES_PROVEEDORES_IA } from './funciones';

export const esquemaProveedorIa = z.enum(
  NOMBRES_PROVEEDORES_IA as [ProveedorNombre, ...ProveedorNombre[]],
);
type ProveedorNombre = (typeof NOMBRES_PROVEEDORES_IA)[number];

export const esquemaFuncionIa = z.enum(NOMBRES_FUNCIONES_IA as [FuncionNombre, ...FuncionNombre[]]);
type FuncionNombre = (typeof NOMBRES_FUNCIONES_IA)[number];

/** Guardar (o reemplazar) la clave de un proveedor. Se cifra con MASTER_KEY y no se vuelve a mostrar. */
export const esquemaClaveIa = z
  .object({
    clave: z.string().trim().min(20).max(400),
    /** Anthropic: sólo con una key de usuario (`sk-ant-usr-…`), el workspace al que se cobra. */
    workspaceId: z.string().trim().min(1).max(120).nullable().optional(),
    /** Probarla con el proveedor antes de guardarla (listar modelos; no gasta tokens). */
    verificar: z.boolean().default(true),
  })
  .strict();

export const esquemaLimiteIa = z
  .object({
    activo: z.boolean().default(true),
    /** Tope de gasto del mes calendario (Chile); null: sin tope. */
    presupuestoMensualUsd: z.number().min(0).max(1_000_000).nullable().default(null),
    limiteDiarioUsd: z.number().min(0).max(1_000_000).nullable().default(null),
    maxUsosDia: z.number().int().min(1).max(1_000_000).nullable().default(null),
    /** Desde qué porcentaje del presupuesto mensual se avisa en la pantalla. */
    avisoPorcentaje: z.number().int().min(1).max(100).default(80),
  })
  .strict();

/** `{ "*": {…}, "autocompletado_rut": {…} }`: la instalación entera y cada función. */
export const esquemaLimitesIa = z
  .record(z.string(), esquemaLimiteIa)
  .refine(
    (r) =>
      Object.keys(r).every(
        (k) => k === LIMITE_GLOBAL || (NOMBRES_FUNCIONES_IA as string[]).includes(k),
      ),
    { message: `Las claves deben ser «${LIMITE_GLOBAL}» o una función conocida` },
  );

const mes = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Formato AAAA-MM');

/** `?mes=AAAA-MM` del consumo; sin él, el mes en curso. */
export const esquemaConsultaConsumoIa = z.object({ mes: mes.optional() });

/** Filtros del listado de usos. */
export const esquemaFiltroUsosIa = z.object({
  funcion: esquemaFuncionIa.optional(),
  emisorId: z.string().uuid().optional(),
  mes: mes.optional(),
});

export type DatosClaveIa = z.output<typeof esquemaClaveIa>;
export type DatosLimiteIa = z.output<typeof esquemaLimiteIa>;
export type DatosLimitesIa = z.output<typeof esquemaLimitesIa>;
export type FiltroUsosIa = z.output<typeof esquemaFiltroUsosIa>;
