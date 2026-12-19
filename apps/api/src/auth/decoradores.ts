import { SetMetadata } from '@nestjs/common';
import type { Alcance as NombreAlcance } from './contexto';

export const CLAVE_PUBLICO = 'publico';
export const CLAVE_ALCANCE = 'alcance';

/** Ruta accesible sin credencial (salud e inicio de sesión). */
export const Publico = () => SetMetadata(CLAVE_PUBLICO, true);

/**
 * Alcances que exige la ruta (todos). Una ruta sin `@Alcance` exige `admin`: si alguien olvida
 * declararlo, la ruta queda cerrada, no abierta.
 */
export const Alcance = (...alcances: NombreAlcance[]) => SetMetadata(CLAVE_ALCANCE, alcances);
