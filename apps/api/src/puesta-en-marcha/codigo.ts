import { randomBytes } from 'node:crypto';
import { hashToken, igualesSinFugaDeTiempo } from '../auth/claves';

/** Sin 0/O/1/I: el código se copia de un log a mano. 32 símbolos, 5 bits cada uno. */
const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LARGO = 20;

/** Código de un solo uso para crear el primer administrador: 100 bits en cuatro grupos de cinco. */
export function nuevoCodigo(): string {
  const bytes = randomBytes(LARGO);
  let codigo = '';
  for (const b of bytes) codigo += ALFABETO[b % ALFABETO.length];
  return codigo.replace(/(.{5})(?=.)/g, '$1-');
}

/** Lo que escribió la persona, sin guiones, espacios ni minúsculas. */
export function normalizarCodigo(codigo: string): string {
  return codigo.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/**
 * Guarda sólo el hash del código vigente y lo consume en el primer uso correcto. Vive en la memoria
 * del proceso: si la API se reinicia antes de usarlo, se escribe uno nuevo en el log y el anterior
 * deja de servir.
 */
export class CodigoUnSoloUso {
  private hash: string | null = null;

  /** Genera un código nuevo (invalida el anterior) y lo devuelve para escribirlo en el log. */
  emitir(): string {
    const codigo = nuevoCodigo();
    this.hash = hashToken(normalizarCodigo(codigo));
    return codigo;
  }

  get vigente(): boolean {
    return this.hash !== null;
  }

  /**
   * Verifica y consume en el mismo paso (sin `await` entre ambos): dos peticiones simultáneas con
   * el código correcto no pueden usarlo las dos.
   */
  consumir(codigo: string): boolean {
    if (!this.hash) return false;
    const ok = igualesSinFugaDeTiempo(hashToken(normalizarCodigo(codigo)), this.hash);
    if (ok) this.hash = null;
    return ok;
  }

  anular(): void {
    this.hash = null;
  }
}
