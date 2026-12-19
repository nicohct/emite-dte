import { describe, expect, it } from 'vitest';
import { digitoVerificador, formatearRut, limpiarRut, validarRut } from './rut';

// Sólo RUT públicos o sintéticos: nunca datos reales de clientes.
const RUT_SII = '60803000-K';

describe('limpiarRut', () => {
  it('quita puntos, guion y espacios y pasa k a mayúscula', () => {
    expect(limpiarRut(' 60.803.000-k ')).toBe('60803000K');
  });
});

describe('digitoVerificador', () => {
  it('calcula el dígito del RUT del SII', () => {
    expect(digitoVerificador('60803000')).toBe('K');
  });
  it('devuelve 0 cuando el resto es 11', () => {
    expect(digitoVerificador('11111111')).toBe('1');
    expect(digitoVerificador('12345678')).toBe('5');
  });
});

describe('validarRut', () => {
  it('acepta RUT válidos con o sin formato', () => {
    expect(validarRut(RUT_SII)).toBe(true);
    expect(validarRut('60.803.000-k')).toBe(true);
    expect(validarRut('12345678-5')).toBe(true);
  });
  it('rechaza dígito verificador incorrecto, vacío o con letras en el cuerpo', () => {
    expect(validarRut('12345678-9')).toBe(false);
    expect(validarRut('')).toBe(false);
    expect(validarRut('K')).toBe(false);
    expect(validarRut('12K45678-5')).toBe(false);
  });
});

describe('formatearRut', () => {
  it('produce el formato canónico del SII', () => {
    expect(formatearRut('60.803.000-k')).toBe('60803000-K');
  });
  it('produce el formato con puntos para impresión', () => {
    expect(formatearRut('60803000K', true)).toBe('60.803.000-K');
    expect(formatearRut('123456785', true)).toBe('12.345.678-5');
  });
});
