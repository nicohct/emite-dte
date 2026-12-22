import { describe, expect, it } from 'vitest';
import { tipoGtin, validarGtin } from './gtin';

describe('validarGtin', () => {
  it('acepta códigos con dígito verificador correcto', () => {
    expect(validarGtin('4006381333931')).toBe(true); // EAN-13
    expect(validarGtin('96385074')).toBe(true); // EAN-8
    expect(validarGtin('036000291452')).toBe(true); // UPC-A
    expect(validarGtin('4006 3813 3393-1')).toBe(true);
  });

  it('rechaza un verificador errado, letras o largos que no son GTIN', () => {
    expect(validarGtin('4006381333932')).toBe(false);
    expect(validarGtin('40063813339A1')).toBe(false);
    expect(validarGtin('123456789')).toBe(false);
  });

  it('nombra el tipo por el largo', () => {
    expect(tipoGtin('4006381333931')).toBe('EAN13');
    expect(tipoGtin('96385074')).toBe('EAN8');
  });
});
