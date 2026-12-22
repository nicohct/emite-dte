import { SetMetadata } from '@nestjs/common';
import type { Permiso as NombrePermiso } from '@emite-dte/shared';
import type { Alcance as NombreAlcance } from './contexto';

export const CLAVE_PUBLICO = 'publico';
export const CLAVE_ALCANCE = 'alcance';
export const CLAVE_PERMISO = 'permiso';

/** Ruta accesible sin credencial (salud e inicio de sesión). */
export const Publico = () => SetMetadata(CLAVE_PUBLICO, true);

/**
 * Alcances que exige la ruta (todos). Una ruta sin `@Alcance` exige `admin`: si alguien olvida
 * declararlo, la ruta queda cerrada, no abierta.
 */
export const Alcance = (...alcances: NombreAlcance[]) => SetMetadata(CLAVE_ALCANCE, alcances);

/**
 * Área y acción que exige la ruta (ADR-033): basta con uno de los permisos listados. Lo aplica el
 * guard a los usuarios y a las API keys con permisos de la matriz. Toda ruta que no sea pública ni
 * `@Alcance('sesion')` debe declararlo (`auth/rutas.test.ts`); sin él sólo pasa quien tiene «todo».
 * `@Alcance` se mantiene para las API keys anteriores, con alcances antiguos.
 */
export const Permiso = (...permisos: [NombrePermiso, ...NombrePermiso[]]) =>
  SetMetadata(CLAVE_PERMISO, permisos);
