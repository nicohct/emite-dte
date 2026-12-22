import { RequestMethod, SetMetadata, type Type } from '@nestjs/common';
import { HTTP_CODE_METADATA } from '@nestjs/common/constants';
import type { Permiso } from '@emite-dte/shared';
import { CLAVE_ALCANCE, CLAVE_PERMISO, CLAVE_PUBLICO } from '../auth/decoradores';
import type { Alcance } from '../auth/contexto';

const CLAVE_FUERA_DE_OPENAPI = 'fueraDeOpenApi';

/**
 * Controlador que no es API sino un reenvío (la sección «Conector»): sigue en el inventario de
 * permisos, pero no en el documento OpenAPI.
 */
export const FueraDeOpenApi = () => SetMetadata(CLAVE_FUERA_DE_OPENAPI, true);

export interface Ruta {
  /** "POST /dtes/:id/emitir", sin el prefijo global `api/v1`. */
  clave: string;
  metodo: string;
  ruta: string;
  /** `null`: pública. Sin `@Alcance` la ruta exige `admin` (como el guard). */
  alcances: Alcance[] | null;
  /** Permisos de la matriz (ADR-033), basta uno; `null` si la ruta no declara `@Permiso`. */
  permisos: Permiso[] | null;
  /** Código de éxito: el de `@HttpCode` o el de Nest por omisión (POST 201, el resto 200). */
  status: number;
  /** `false` con `@FueraDeOpenApi`: no va al documento. */
  documentada: boolean;
}

/**
 * Rutas de los controladores leídas de los decoradores de Nest, con el permiso que aplica el
 * guard. La fuente es el código: `rutas.test.ts` fija esta tabla y el documento OpenAPI la usa.
 */
export function inventario(controladores: Type[]): Ruta[] {
  const rutas: Ruta[] = [];
  for (const ctrl of controladores) {
    const base = String(Reflect.getMetadata('path', ctrl) ?? '').replace(/^\/|\/$/g, '');
    for (const nombre of Object.getOwnPropertyNames(ctrl.prototype)) {
      const handler = (ctrl.prototype as Record<string, unknown>)[nombre];
      if (typeof handler !== 'function' || nombre === 'constructor') continue;
      const sub = Reflect.getMetadata('path', handler) as string | undefined;
      if (sub === undefined) continue;
      const metodo = RequestMethod[Reflect.getMetadata('method', handler) as number] ?? 'GET';
      const ruta = '/' + [base, sub.replace(/^\/|\/$/g, '')].filter(Boolean).join('/');
      const publico =
        Reflect.getMetadata(CLAVE_PUBLICO, handler) ?? Reflect.getMetadata(CLAVE_PUBLICO, ctrl);
      const alcances = (Reflect.getMetadata(CLAVE_ALCANCE, handler) ??
        Reflect.getMetadata(CLAVE_ALCANCE, ctrl)) as Alcance[] | undefined;
      const permisos = (Reflect.getMetadata(CLAVE_PERMISO, handler) ??
        Reflect.getMetadata(CLAVE_PERMISO, ctrl)) as Permiso[] | undefined;
      rutas.push({
        clave: `${metodo} ${ruta}`,
        metodo,
        ruta,
        alcances: publico ? null : (alcances ?? ['admin']),
        permisos: permisos ?? null,
        status:
          (Reflect.getMetadata(HTTP_CODE_METADATA, handler) as number | undefined) ??
          (metodo === 'POST' ? 201 : 200),
        documentada: !Reflect.getMetadata(CLAVE_FUERA_DE_OPENAPI, ctrl),
      });
    }
  }
  return rutas;
}

/** Controladores de un módulo y de todo lo que importa (metadatos de `@Module`). */
export function controladoresDe(modulo: Type, vistos = new Set<Type>()): Type[] {
  if (vistos.has(modulo)) return [];
  vistos.add(modulo);
  const propios = (Reflect.getMetadata('controllers', modulo) ?? []) as Type[];
  const importados = (Reflect.getMetadata('imports', modulo) ?? []) as Type[];
  return [...propios, ...importados.flatMap((m) => controladoresDe(m, vistos))];
}
