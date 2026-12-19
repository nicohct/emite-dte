import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITMO = 'aes-256-gcm';
const VERSION = 1;
const LARGO_IV = 12;
const LARGO_TAG = 16;

/**
 * Cifrado en reposo de PFX, claves y CAF: AES-256-GCM con la MASTER_KEY.
 * Formato del blob: [versión 1 byte][iv 12][tag 16][cifrado]. Cada cifrado usa un IV nuevo.
 */
export class Cifrador {
  constructor(private readonly clave: Buffer) {
    if (clave.length !== 32)
      throw new Error('MASTER_KEY debe tener 32 bytes (base64 de 44 caracteres)');
  }

  static desdeBase64(claveBase64: string): Cifrador {
    return new Cifrador(Buffer.from(claveBase64, 'base64'));
  }

  cifrar(datos: Buffer): Buffer {
    const iv = randomBytes(LARGO_IV);
    const cipher = createCipheriv(ALGORITMO, this.clave, iv);
    const cifrado = Buffer.concat([cipher.update(datos), cipher.final()]);
    return Buffer.concat([Buffer.from([VERSION]), iv, cipher.getAuthTag(), cifrado]);
  }

  descifrar(blob: Buffer): Buffer {
    if (blob[0] !== VERSION) throw new Error(`Versión de cifrado desconocida: ${blob[0]}`);
    const iv = blob.subarray(1, 1 + LARGO_IV);
    const tag = blob.subarray(1 + LARGO_IV, 1 + LARGO_IV + LARGO_TAG);
    const cifrado = blob.subarray(1 + LARGO_IV + LARGO_TAG);
    const decipher = createDecipheriv(ALGORITMO, this.clave, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(cifrado), decipher.final()]);
  }

  cifrarTexto(texto: string): Buffer {
    return this.cifrar(Buffer.from(texto, 'utf8'));
  }

  descifrarTexto(blob: Buffer): string {
    return this.descifrar(blob).toString('utf8');
  }
}

export function cifradorDesdeEnv(masterKey: string | undefined): Cifrador {
  if (!masterKey) {
    throw new Error('Falta MASTER_KEY en el entorno (openssl rand -base64 32)');
  }
  return Cifrador.desdeBase64(masterKey);
}
