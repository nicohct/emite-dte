import {
  PERMISOS,
  ROL_BASE_DE_ROL_ANTIGUO,
  ROLES_BASE,
  concede,
  esPermiso,
  type Concesion,
  type Permiso,
} from '@emite-dte/shared';
import type { RolUsuario } from '@emite-dte/database';
import type { AlcanceApiKey } from './contexto';

/**
 * Concesión de un usuario: la de su rol asignado o, sin rol asignado (`rolId` null, todos los
 * usuarios anteriores a ADR-033), la del rol base que corresponde a su rol fijo anterior.
 */
export function concesionDeUsuario(
  rol: RolUsuario,
  asignado: { todo: boolean; permisos: string[] } | null,
): Concesion {
  if (asignado) return { todo: asignado.todo, permisos: asignado.permisos.filter(esPermiso) };
  const base = ROLES_BASE[ROL_BASE_DE_ROL_ANTIGUO[rol]];
  return { todo: base.todo, permisos: base.permisos };
}

/**
 * Alcance antiguo que la web actual muestra según los permisos (`GET /auth/yo`, `puede()` de la
 * web) hasta que lea la matriz. La API ya no lo usa para autorizar: cada ruta declara
 * `@Permiso`. Con los roles base equivalentes el resultado es el de antes.
 */
export const PERMISO_DE_ALCANCE: Record<AlcanceApiKey, Permiso> = {
  'dte:leer': 'ventas:ver',
  'dte:emitir': 'ventas:sensible',
  'cotizaciones:escribir': 'ventas:crear',
  'catalogo:leer': 'inventario:ver',
  'catalogo:escribir': 'inventario:crear',
};

/** Alcances antiguos que equivalen a una concesión (para `GET /auth/yo` y la web actual). */
export function alcancesDeConcesion(concesion: Concesion): (AlcanceApiKey | 'admin')[] {
  const alcances = (Object.keys(PERMISO_DE_ALCANCE) as AlcanceApiKey[]).filter((a) =>
    concede(concesion, PERMISO_DE_ALCANCE[a]),
  );
  return concesion.todo ? ['admin', ...alcances] : alcances;
}

/**
 * Permisos de la matriz que puede llevar una API key: todos menos los de administración (una
 * integración no administra usuarios, roles ni otras claves).
 */
export const PERMISOS_API_KEY: readonly Permiso[] = PERMISOS.filter(
  (p) => !p.startsWith('administracion:'),
);

export function esPermisoDeApiKey(valor: string): valor is Permiso {
  return esPermiso(valor) && (PERMISOS_API_KEY as readonly string[]).includes(valor);
}
