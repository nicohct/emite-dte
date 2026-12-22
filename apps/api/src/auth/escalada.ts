import { ForbiddenException } from '@nestjs/common';
import type { Concesion } from '@emite-dte/shared';
import { principalActual } from './contexto';

/**
 * Regla de no escalar: quien administra usuarios, roles o API
 * keys sin ser Administrador («todo») sólo puede entregar lo que él mismo tiene. No puede crear ni
 * tocar a un Administrador, dar permisos que no tiene ni empresas que no ve, ni administrar a quien
 * tiene más que él (restablecerle la contraseña sería tomar su cuenta).
 */
export interface Administrador {
  concesion: Concesion;
  /** Empresas que ve; null = todas. */
  emisores: readonly string[] | null;
}

/** Quién administra en esta petición. Fuera de una petición (scripts) o con API_KEY_ADMIN: todo. */
export function administradorActual(): Administrador {
  const p = principalActual();
  if (p?.tipo === 'usuario') return { concesion: p.concesion, emisores: p.emisores };
  if (p?.tipo === 'api_key') {
    return { concesion: { todo: false, permisos: p.permisos }, emisores: [p.emisorId] };
  }
  return { concesion: { todo: true, permisos: [] }, emisores: null };
}

/** ¿`a` incluye todo lo que concede `b`? */
export function cubreConcesion(a: Concesion, b: Concesion): boolean {
  if (a.todo) return true;
  if (b.todo) return false;
  return b.permisos.every((p) => a.permisos.includes(p));
}

/** ¿`a` ve todas las empresas que ve `b`? (null = todas) */
export function cubreEmpresas(a: readonly string[] | null, b: readonly string[] | null): boolean {
  if (a === null) return true;
  if (b === null) return false;
  return b.every((e) => a.includes(e));
}

function rechazar(message: string): never {
  throw new ForbiddenException({ error: { code: 'SIN_PERMISO_PARA_DAR', message } });
}

/** Lo que se va a entregar (rol de un usuario, permisos de un rol o de una API key) cabe en lo propio. */
export function exigirPuedeDar(yo: Administrador, concesion: Concesion): void {
  if (cubreConcesion(yo.concesion, concesion)) return;
  rechazar(
    concesion.todo
      ? 'Sólo un Administrador puede crear o asignar el rol Administrador'
      : 'No puede entregar permisos que usted no tiene',
  );
}

/** Empresas que se van a asignar: dentro de las propias. Vacío o null = todas. */
export function exigirPuedeDarEmpresas(
  yo: Administrador,
  emisorIds: readonly string[] | null,
): void {
  const pedidas = emisorIds && emisorIds.length ? emisorIds : null;
  if (cubreEmpresas(yo.emisores, pedidas)) return;
  rechazar(
    pedidas === null
      ? 'Usted no ve todas las empresas: elija las empresas del usuario'
      : 'No puede asignar empresas a las que usted no tiene acceso',
  );
}

/** Puede administrar a un usuario existente: tiene a lo menos sus permisos y sus empresas. */
export function exigirPuedeAdministrar(
  yo: Administrador,
  objetivo: { concesion: Concesion; emisores: readonly string[] | null },
): void {
  if (!cubreConcesion(yo.concesion, objetivo.concesion)) {
    rechazar(
      objetivo.concesion.todo
        ? 'Sólo un Administrador puede modificar a otro Administrador'
        : 'No puede modificar a un usuario con permisos que usted no tiene',
    );
  }
  if (!cubreEmpresas(yo.emisores, objetivo.emisores)) {
    rechazar('No puede modificar a un usuario que ve empresas a las que usted no tiene acceso');
  }
}

/**
 * Editar un rol cambia lo que pueden todos los usuarios que lo tienen: quien no ve todas las
 * empresas sólo edita un rol cuyos usuarios ven, cada uno, empresas que él también ve.
 */
export function exigirCubreUsuariosDelRol(
  yo: Administrador,
  empresasDeCadaUsuario: readonly (readonly string[] | null)[],
): void {
  if (empresasDeCadaUsuario.every((e) => cubreEmpresas(yo.emisores, e))) return;
  rechazar(
    'No puede modificar un rol que tienen usuarios de empresas a las que usted no tiene acceso',
  );
}

/** Acciones de toda la instalación (auditoría completa, conector): Administrador que ve todas las empresas. */
export function exigirTodo(): void {
  const yo = administradorActual();
  if (!yo.concesion.todo || yo.emisores !== null) {
    throw new ForbiddenException({
      error: { code: 'SIN_PERMISO', message: 'Esta acción es sólo para administradores' },
    });
  }
}
