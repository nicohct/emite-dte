import type { ProveedorIa } from '@emite-dte/database';

/**
 * Registro de todo lo que usa IA en Emite DTE (ADR-029). Cada función declara su proveedor, los
 * modelos que puede llamar y lo que suele costar; con eso el servicio central decide si hay clave,
 * si el límite da para una llamada más y cómo mostrarla en la pantalla de consumo. Una función
 * nueva se agrega aquí y llama a `IaService.ejecutar`: nada más la ve.
 */
export const FUNCIONES_IA = {
  autocompletado_rut: {
    nombre: 'Autocompletado por RUT',
    descripcion:
      'Busca en la web el giro y el domicilio de una empresa nueva a partir de su RUT (ADR-027).',
    proveedor: 'anthropic' as ProveedorIa,
    modelos: ['claude-haiku-5-5', 'claude-sonnet-5-5'],
    /** Lo que suele costar una ejecución; se usa para no pasar del presupuesto con la última. */
    costoTipicoUsd: 0.03,
  },
} as const;

export type FuncionIa = keyof typeof FUNCIONES_IA;

export const NOMBRES_FUNCIONES_IA = Object.keys(FUNCIONES_IA) as FuncionIa[];

export function esFuncionIa(valor: string): valor is FuncionIa {
  return valor in FUNCIONES_IA;
}

/** Clave de la fila de límites que vale para toda la instalación. */
export const LIMITE_GLOBAL = '*';

export const PROVEEDORES_IA: Record<
  ProveedorIa,
  { nombre: string; consola: string; formatoClave: RegExp; ejemplo: string }
> = {
  anthropic: {
    nombre: 'Anthropic (Claude)',
    consola: 'https://console.anthropic.com/settings/keys',
    formatoClave: /^sk-ant-[A-Za-z0-9_-]{20,}$/,
    ejemplo: 'sk-ant-api03-…',
  },
  openai: {
    nombre: 'OpenAI',
    consola: 'https://platform.openai.com/api-keys',
    formatoClave: /^sk-[A-Za-z0-9_-]{20,}$/,
    ejemplo: 'sk-proj-…',
  },
  google: {
    nombre: 'Google (Gemini)',
    consola: 'https://aistudio.google.com/apikey',
    formatoClave: /^AIza[A-Za-z0-9_-]{20,}$/,
    ejemplo: 'AIza…',
  },
};

export const NOMBRES_PROVEEDORES_IA = Object.keys(PROVEEDORES_IA) as ProveedorIa[];

/**
 * Inicio visible de una clave, para reconocerla sin exponerla: el prefijo del proveedor y cuatro
 * caracteres más (`sk-ant-api03-Ab1x…`). Nunca se guarda ni se muestra más que esto.
 */
export function prefijoClave(clave: string): string {
  const m = /^(sk-ant-[a-z0-9]+-|sk-proj-|sk-|AIza)/.exec(clave);
  const base = m ? m[0] : '';
  return `${base}${clave.slice(base.length, base.length + 4)}…`;
}
