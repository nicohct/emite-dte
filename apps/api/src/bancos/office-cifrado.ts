import { createDecipheriv, createHash } from 'node:crypto';
import CFB from 'cfb';
import { XMLParser } from 'fast-xml-parser';

/**
 * Abre un Excel (.xlsx) protegido con clave, en memoria. Excel 2010 en adelante cifra con
 * el esquema «agile» de MS-OFFCRYPTO: un contenedor CFB con `EncryptionInfo` (XML con sales y
 * algoritmos) y `EncryptedPackage` (el .xlsx cifrado con AES en bloques de 4096 bytes). La clave
 * se deriva de la contraseña con el hash y las vueltas que indica el archivo.
 */

export class ClaveIncorrecta extends Error {}
export class CifradoNoSoportado extends Error {}

const BLOQUE_CLAVE = Buffer.from([0x14, 0x6e, 0x0b, 0xe7, 0xab, 0xac, 0xd0, 0xd6]);
const SEGMENTO = 4096;

const HASHES: Record<string, string> = {
  SHA1: 'sha1',
  SHA256: 'sha256',
  SHA384: 'sha384',
  SHA512: 'sha512',
};

/** ¿Es un contenedor de Office cifrado (y no un .xls antiguo)? */
export function esOfficeCifrado(bytes: Buffer): boolean {
  if (bytes[0] !== 0xd0 || bytes[1] !== 0xcf) return false;
  try {
    const cfb = CFB.read(bytes, { type: 'buffer' });
    return !!CFB.find(cfb, 'EncryptionInfo') && !!CFB.find(cfb, 'EncryptedPackage');
  } catch {
    return false;
  }
}

interface ParamsCifrado {
  hash: string;
  bits: number;
  bloque: number;
  sal: Buffer;
}

function params(a: Record<string, string>): ParamsCifrado {
  const hash = HASHES[a.hashAlgorithm ?? ''];
  if (!hash || a.cipherAlgorithm !== 'AES' || a.cipherChaining !== 'ChainingModeCBC') {
    throw new CifradoNoSoportado(`Cifrado no soportado: ${a.cipherAlgorithm} ${a.hashAlgorithm}`);
  }
  const bits = Number(a.keyBits);
  const bloque = Number(a.blockSize);
  const sal = Buffer.from(a.saltValue ?? '', 'base64');
  // Los parámetros vienen del propio archivo: sólo los valores que Office usa.
  if (![128, 192, 256].includes(bits) || bloque !== 16 || sal.length < 8 || sal.length > 64) {
    throw new CifradoNoSoportado(
      `Parámetros de cifrado no soportados: ${bits} bits, bloque ${bloque}`,
    );
  }
  return { hash, bits, bloque, sal };
}

/**
 * Vueltas de hash que se aceptan. Office usa 100.000; un archivo con miles de millones colgaría el
 * proceso (el bucle es síncrono y se repite por cada clave candidata).
 */
export const MAX_VUELTAS = 1_000_000;

const h = (algoritmo: string, ...partes: Buffer[]) => {
  const x = createHash(algoritmo);
  for (const p of partes) x.update(p);
  return x.digest();
};

/** Ajusta a `largo` bytes: corta, o rellena con 0x36 como pide la especificación. */
function ajustar(b: Buffer, largo: number): Buffer {
  if (b.length >= largo) return b.subarray(0, largo);
  return Buffer.concat([b, Buffer.alloc(largo - b.length, 0x36)]);
}

function aesCbc(bits: number, clave: Buffer, iv: Buffer, datos: Buffer): Buffer {
  const d = createDecipheriv(`aes-${bits}-cbc`, clave, iv);
  d.setAutoPadding(false);
  return Buffer.concat([d.update(datos), d.final()]);
}

function campo(cfb: CFB.CFB$Container, nombre: string): Buffer {
  const f = CFB.find(cfb, nombre);
  if (!f?.content) throw new CifradoNoSoportado(`Falta ${nombre} en el archivo cifrado`);
  return Buffer.from(f.content as Uint8Array);
}

/**
 * Descifra con una contraseña. Devuelve los bytes del .xlsx, o lanza `ClaveIncorrecta` si no
 * abre, o `CifradoNoSoportado` si el archivo usa el cifrado antiguo de Excel 2007.
 */
export function descifrarOffice(bytes: Buffer, clave: string): Buffer {
  const cfb = CFB.read(bytes, { type: 'buffer' });
  const info = campo(cfb, 'EncryptionInfo');
  const version = `${info.readUInt16LE(0)}.${info.readUInt16LE(2)}`;
  if (version !== '4.4') {
    throw new CifradoNoSoportado(`Cifrado de Office ${version} (Excel 2007): no soportado`);
  }
  const xml = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '',
    removeNSPrefix: true,
  }).parse(info.subarray(8).toString('utf8')) as {
    encryption?: {
      keyData?: Record<string, string>;
      keyEncryptors?: { keyEncryptor?: { encryptedKey?: Record<string, string> } };
    };
  };
  const datosClave = xml.encryption?.keyData;
  const encriptada = xml.encryption?.keyEncryptors?.keyEncryptor?.encryptedKey;
  if (!datosClave || !encriptada) throw new CifradoNoSoportado('EncryptionInfo incompleto');
  const pk = params(datosClave);
  const pc = params(encriptada);

  // Clave derivada de la contraseña: hash de sal + contraseña, y luego `spinCount` vueltas.
  let hash = h(pc.hash, pc.sal, Buffer.from(clave, 'utf16le'));
  const vueltas = Number(encriptada.spinCount ?? 100000);
  if (!Number.isInteger(vueltas) || vueltas < 0 || vueltas > MAX_VUELTAS) {
    throw new CifradoNoSoportado(`Cantidad de vueltas no soportada: ${encriptada.spinCount}`);
  }
  const contador = Buffer.alloc(4);
  for (let i = 0; i < vueltas; i++) {
    contador.writeUInt32LE(i, 0);
    hash = h(pc.hash, contador, hash);
  }
  const claveDerivada = ajustar(h(pc.hash, hash, BLOQUE_CLAVE), pc.bits / 8);
  const secreta = aesCbc(
    pc.bits,
    claveDerivada,
    ajustar(pc.sal, pc.bloque),
    Buffer.from(encriptada.encryptedKeyValue ?? '', 'base64'),
  ).subarray(0, pk.bits / 8);

  // El paquete: 8 bytes con el largo real y luego segmentos de 4096 bytes, cada uno con su IV.
  const paquete = campo(cfb, 'EncryptedPackage');
  const largo = Number(paquete.readBigUInt64LE(0));
  const partes: Buffer[] = [];
  for (let i = 0, off = 8; off < paquete.length; i++, off += SEGMENTO) {
    const indice = Buffer.alloc(4);
    indice.writeUInt32LE(i, 0);
    const iv = ajustar(h(pk.hash, pk.sal, indice), pk.bloque);
    let trozo = paquete.subarray(off, Math.min(off + SEGMENTO, paquete.length));
    // AES-CBC trabaja en bloques completos: el último trozo puede venir sin relleno.
    if (trozo.length % pk.bloque) {
      trozo = Buffer.concat([trozo, Buffer.alloc(pk.bloque - (trozo.length % pk.bloque))]);
    }
    partes.push(aesCbc(pk.bits, secreta, iv, trozo));
  }
  const xlsx = Buffer.concat(partes).subarray(0, largo);
  // Con la clave equivocada sale basura: un .xlsx real es un zip y empieza con «PK».
  if (xlsx[0] !== 0x50 || xlsx[1] !== 0x4b) throw new ClaveIncorrecta('Clave incorrecta');
  return xlsx;
}

/**
 * Claves que suelen poner los bancos a sus cartolas, a partir del RUT del titular: los últimos
 * cuatro dígitos antes del verificador, los primeros cuatro, el RUT sin verificador y con él.
 */
export function clavesDelRut(rut: string): string[] {
  const limpio = rut.replace(/[.\s]/g, '').toUpperCase();
  const m = /^(\d+)-?([\dK])$/.exec(limpio);
  if (!m) return [];
  const [cuerpo, dv] = [m[1]!, m[2]!];
  return [
    ...new Set([cuerpo.slice(-4), cuerpo.slice(0, 4), cuerpo, `${cuerpo}${dv}`, `${cuerpo}-${dv}`]),
  ];
}
