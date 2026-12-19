import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

/**
 * Contraseñas con scrypt (en el núcleo de Node, sin dependencias nativas). Formato guardado:
 * `scrypt$N$r$p$sal$hash` en base64url, para poder subir el costo sin invalidar las existentes.
 */
const N = 2 ** 15;
const R = 8;
const P = 1;
const LARGO = 32;
const MEMORIA = 64 * 1024 * 1024;

function derivar(clave: string, sal: Buffer, n: number, r: number, p: number): Promise<Buffer> {
  return new Promise((resolver, rechazar) =>
    scrypt(clave.normalize('NFC'), sal, LARGO, { N: n, r, p, maxmem: MEMORIA }, (e, k) =>
      e ? rechazar(e) : resolver(k),
    ),
  );
}

export async function hashClave(clave: string): Promise<string> {
  const sal = randomBytes(16);
  const hash = await derivar(clave, sal, N, R, P);
  return ['scrypt', N, R, P, sal.toString('base64url'), hash.toString('base64url')].join('$');
}

export async function verificarClave(clave: string, guardado: string): Promise<boolean> {
  const [algoritmo, n, r, p, sal, hash] = guardado.split('$');
  if (algoritmo !== 'scrypt' || !sal || !hash) return false;
  const esperado = Buffer.from(hash, 'base64url');
  const obtenido = await derivar(
    clave,
    Buffer.from(sal, 'base64url'),
    Number(n),
    Number(r),
    Number(p),
  );
  return obtenido.length === esperado.length && timingSafeEqual(obtenido, esperado);
}

/** Hash de una contraseña que no existe: se verifica contra él cuando el correo no está registrado,
 * para que la respuesta tarde lo mismo y no revele qué correos tienen cuenta. */
let hashFicticio: Promise<string> | undefined;
export function hashParaComparacionFicticia(): Promise<string> {
  hashFicticio ??= hashClave(randomBytes(24).toString('base64url'));
  return hashFicticio;
}

/** Reglas mínimas de una contraseña elegida por la persona. */
export function problemaDeClave(clave: string): string | null {
  if (clave.length < 12) return 'La contraseña debe tener al menos 12 caracteres';
  if (clave.length > 200) return 'La contraseña es demasiado larga';
  if (/^(.)\1+$/.test(clave)) return 'La contraseña no puede repetir un solo carácter';
  return null;
}

/** Contraseña temporal legible (sin 0/O/1/l) para altas y restablecimientos. */
export function claveTemporal(): string {
  const alfabeto = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = randomBytes(18);
  let clave = '';
  for (const b of bytes) clave += alfabeto[b % alfabeto.length];
  return clave.replace(/(.{6})(?=.)/g, '$1-');
}

/** SHA-256 en hex de un token o API key de alta entropía (no necesita un KDF lento). */
export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function tokenSesion(): string {
  return randomBytes(32).toString('base64url');
}

export const PREFIJO_API_KEY = 'edte_';

/** API key nueva: `edte_` + 256 bits en base64url. Se entrega una sola vez; se guarda su hash. */
export function nuevaApiKey(): { clave: string; prefijo: string; hash: string } {
  const clave = PREFIJO_API_KEY + randomBytes(32).toString('base64url');
  return { clave, prefijo: clave.slice(0, 12), hash: hashToken(clave) };
}

/** Lee una cookie del header `Cookie` sin dependencias. */
export function leerCookie(header: string | undefined, nombre: string): string | undefined {
  if (!header) return undefined;
  for (const parte of header.split(';')) {
    const i = parte.indexOf('=');
    if (i === -1) continue;
    if (parte.slice(0, i).trim() === nombre) {
      try {
        return decodeURIComponent(parte.slice(i + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

/** Comparación de secretos en tiempo constante (también con largos distintos). */
export function igualesSinFugaDeTiempo(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}
