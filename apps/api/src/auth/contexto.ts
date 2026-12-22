import { AsyncLocalStorage } from 'node:async_hooks';
import { NotFoundException } from '@nestjs/common';
import type { ActorTipo, RolUsuario } from '@emite-dte/database';
import type { Concesion, Permiso } from '@emite-dte/shared';
import { PERMISO_DE_ALCANCE, alcancesDeConcesion } from './permisos';

/** Alcances de las API keys (docs/05). `admin` sólo lo tienen los usuarios admin y API_KEY_ADMIN. */
export const ALCANCES_API_KEY = [
  'dte:leer',
  'dte:emitir',
  'cotizaciones:escribir',
  'catalogo:leer',
  'catalogo:escribir',
] as const;
export type AlcanceApiKey = (typeof ALCANCES_API_KEY)[number];
/** `sesion`: cualquier credencial válida, incluso con contraseña temporal pendiente de cambio. */
export type Alcance = AlcanceApiKey | 'admin' | 'sesion';

export type Principal =
  | {
      tipo: 'usuario';
      id: string;
      email: string;
      nombre: string;
      rol: RolUsuario;
      sesionId: string;
      debeCambiarClave: boolean;
      /** Permisos de su rol (ADR-033). */
      concesion: Concesion;
      /** Nombre del rol de la matriz, para mostrarlo. */
      rolNombre?: string;
      /** Empresas que puede ver; null = todas. */
      emisores: string[] | null;
    }
  | {
      tipo: 'api_key';
      id: string;
      emisorId: string;
      /** Alcances antiguos (claves creadas antes de ADR-033): se comparan con `@Alcance`. */
      alcances: AlcanceApiKey[];
      /** Permisos de la matriz: se comparan con `@Permiso`. */
      permisos: Permiso[];
      nombre: string;
    }
  /** API_KEY_ADMIN del entorno: scripts de operación (cargar-emisor). */
  | { tipo: 'admin' };

export interface ContextoPeticion {
  principal?: Principal;
  ip?: string;
}

const almacen = new AsyncLocalStorage<ContextoPeticion>();

/** Envuelve cada petición HTTP (middleware en main.ts); el guard completa el principal. */
export function conContexto<T>(contexto: ContextoPeticion, fn: () => T): T {
  return almacen.run(contexto, fn);
}

export function contextoActual(): ContextoPeticion | undefined {
  return almacen.getStore();
}

export function principalActual(): Principal | undefined {
  return almacen.getStore()?.principal;
}

export function alcancesDe(principal: Principal): readonly Alcance[] {
  if (principal.tipo === 'admin') return ['admin', ...ALCANCES_API_KEY];
  if (principal.tipo === 'usuario') return alcancesDeConcesion(principal.concesion);
  return principal.alcances;
}

/**
 * ¿Puede la credencial usar una ruta? `requeridos` son los alcances antiguos de la ruta (`@Alcance`,
 * admin si no se declaró) y `permisos` su área y acción (`@Permiso`, basta uno). Un usuario se mide
 * sólo con la matriz; una API key, con sus alcances antiguos o con sus permisos de la matriz.
 */
export function autorizado(
  principal: Principal,
  requeridos: readonly Alcance[],
  permisos: readonly Permiso[] | undefined,
): boolean {
  if (requeridos.includes('sesion') || principal.tipo === 'admin') return true;
  if (principal.tipo === 'usuario') {
    const { todo, permisos: propios } = principal.concesion;
    return todo || (permisos ?? []).some((p) => propios.includes(p));
  }
  return (
    tieneAlcance(principal, requeridos) ||
    (permisos ?? []).some((p) => principal.permisos.includes(p))
  );
}

/**
 * ¿La credencial de la petición tiene alguno de estos permisos? Para armar respuestas que juntan
 * varias áreas (Inicio). Fuera de una petición, sí.
 */
export function concedido(...permisos: Permiso[]): boolean {
  const p = principalActual();
  if (!p || p.tipo === 'admin') return true;
  if (p.tipo === 'usuario') {
    return p.concesion.todo || permisos.some((x) => p.concesion.permisos.includes(x));
  }
  return permisos.some(
    (x) => p.permisos.includes(x) || p.alcances.some((a) => PERMISO_DE_ALCANCE[a] === x),
  );
}

export function tieneAlcance(principal: Principal, requeridos: readonly Alcance[]): boolean {
  if (requeridos.includes('sesion')) return true;
  const propios = alcancesDe(principal);
  return propios.includes('admin') || requeridos.every((a) => propios.includes(a));
}

/** Emisor al que está acotada una API key, o undefined si la credencial no es una API key. */
export function emisorAcotado(): string | undefined {
  const p = principalActual();
  return p?.tipo === 'api_key' ? p.emisorId : undefined;
}

/**
 * Emisores que la credencial puede ver, o undefined si ve todos: el de una API key, las empresas
 * permitidas de un usuario limitado (ADR-033) y, fuera de una petición, todos.
 */
export function emisoresPermitidos(): readonly string[] | undefined {
  const p = principalActual();
  if (p?.tipo === 'api_key') return [p.emisorId];
  if (p?.tipo === 'usuario' && p.emisores) return p.emisores;
  return undefined;
}

/**
 * Condición de Prisma sobre `emisorId` para un listado: el emisor pedido (verificado) o, si no se
 * pidió, los permitidos. undefined = sin restricción.
 */
export function condicionEmisor(emisorId?: string): string | { in: string[] } | undefined {
  if (emisorId) {
    exigirEmisor(emisorId);
    return emisorId;
  }
  const permitidos = emisoresPermitidos();
  if (!permitidos) return undefined;
  return permitidos.length === 1 ? permitidos[0] : { in: [...permitidos] };
}

/**
 * Verifica que el recurso pertenezca a un emisor permitido. Responde 404 (no 403) para no revelar
 * que existe. Fuera de una petición (worker, scripts) no restringe.
 */
export function exigirEmisor(emisorId: string): void {
  const permitidos = emisoresPermitidos();
  if (permitidos && !permitidos.includes(emisorId)) {
    throw new NotFoundException({
      error: {
        code: 'NO_ENCONTRADO',
        message: 'El recurso no existe o no pertenece a este emisor',
      },
    });
  }
}

/** Quién hace el cambio, para eventos de DTE y auditoría. */
export function actorActual(): { actorTipo: ActorTipo; actorId: string | null } {
  const p = principalActual();
  if (!p) return { actorTipo: 'sistema', actorId: null };
  if (p.tipo === 'usuario') return { actorTipo: 'usuario', actorId: p.id };
  if (p.tipo === 'api_key') return { actorTipo: 'api_key', actorId: p.id };
  return { actorTipo: 'api_key', actorId: 'admin' };
}
