import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { Cifrador } from './cifrado';

describe('Cifrador', () => {
  const cifrador = new Cifrador(randomBytes(32));

  it('cifra y descifra bytes y texto', () => {
    const datos = randomBytes(1000);
    expect(cifrador.descifrar(cifrador.cifrar(datos)).equals(datos)).toBe(true);
    expect(cifrador.descifrarTexto(cifrador.cifrarTexto('<CAF>á</CAF>'))).toBe('<CAF>á</CAF>');
  });

  it('usa un IV distinto en cada cifrado', () => {
    const a = cifrador.cifrar(Buffer.from('x'));
    const b = cifrador.cifrar(Buffer.from('x'));
    expect(a.equals(b)).toBe(false);
  });

  it('rechaza blobs alterados y claves distintas', () => {
    const blob = cifrador.cifrar(Buffer.from('secreto'));
    const alterado = Buffer.from(blob);
    const ultimo = alterado.length - 1;
    alterado[ultimo] = (alterado[ultimo] ?? 0) ^ 0xff;
    expect(() => cifrador.descifrar(alterado)).toThrow();
    expect(() => new Cifrador(randomBytes(32)).descifrar(blob)).toThrow();
  });

  it('exige una clave de 32 bytes', () => {
    expect(() => new Cifrador(randomBytes(16))).toThrow(/32 bytes/);
    expect(() => Cifrador.desdeBase64(randomBytes(32).toString('base64'))).not.toThrow();
  });
});
