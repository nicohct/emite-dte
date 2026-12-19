import { AsyncLocalStorage } from 'node:async_hooks';
import { NotFoundException } from '@nestjs/common';
import type { ActorTipo, RolUsuario } from '@emite-dte/database';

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

export const ALCANCES_POR_ROL: Record<RolUsuario, readonly Alcance[]> = {
  admin: ['admin', ...ALCANCES_API_KEY],
  emisor: ['dte:leer', 'dte:emitir', 'cotizaciones:escribir', 'catalogo:leer', 'catalogo:escribir'],
  consulta: ['dte:leer', 'catalogo:leer'],
};

export type Principal =
  | {
      tipo: 'usuario';
      id: string;
      email: string;
      nombre: string;
      rol: RolUsuario;
      sesionId: string;
      debeCambiarClave: boolean;
    }
  | { tipo: 'api_key'; id: string; emisorId: string; alcances: AlcanceApiKey[]; nombre: string }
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
  if (principal.tipo === 'usuario') return ALCANCES_POR_ROL[principal.rol];
  return principal.alcances;
}

export function tieneAlcance(principal: Principal, requeridos: readonly Alcance[]): boolean {
  if (requeridos.includes('sesion')) return true;
  const propios = alcancesDe(principal);
  return propios.includes('admin') || requeridos.every((a) => propios.includes(a));
}

/** Emisor al que está acotada la credencial, o undefined si ve todos (usuarios y admin). */
export function emisorAcotado(): string | undefined {
  const p = principalActual();
  return p?.tipo === 'api_key' ? p.emisorId : undefined;
}

/**
 * Verifica que el recurso pertenezca a un emisor permitido. Responde 404 (no 403) para no revelar
 * que existe. Fuera de una petición (worker, scripts) no restringe.
 */
export function exigirEmisor(emisorId: string): void {
  const acotado = emisorAcotado();
  if (acotado && acotado !== emisorId) {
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
