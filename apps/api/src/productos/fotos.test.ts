import { describe, expect, it } from 'vitest';
import { formatoImagen } from './fotos';

describe('formatoImagen', () => {
  it('reconoce JPEG, PNG y WebP por sus primeros bytes', () => {
    expect(formatoImagen(Buffer.from('ffd8ffe000104a46', 'hex'))).toBe('jpg');
    expect(formatoImagen(Buffer.from('89504e470d0a1a0a0000', 'hex'))).toBe('png');
    expect(formatoImagen(Buffer.from('RIFF\u0000\u0000\u0000\u0000WEBPVP8 ', 'latin1'))).toBe(
      'webp',
    );
  });

  it('rechaza lo que no es una imagen admitida, aunque se llame .jpg', () => {
    expect(formatoImagen(Buffer.from('%PDF-1.7'))).toBeNull();
    expect(formatoImagen(Buffer.from('<svg xmlns'))).toBeNull();
  });
});
