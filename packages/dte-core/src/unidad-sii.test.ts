import { describe, expect, it } from 'vitest';
import { normalizarComuna, unidadSiiDeComuna } from './unidad-sii';

describe('unidadSiiDeComuna', () => {
  it('da la unidad sin el prefijo, con o sin tildes y mayúsculas', () => {
    expect(unidadSiiDeComuna('Providencia')).toBe('PROVIDENCIA');
    expect(unidadSiiDeComuna('  PROVIDENCIA ')).toBe('PROVIDENCIA');
    expect(unidadSiiDeComuna('Maipú')).toBe('MAIPÚ');
    expect(unidadSiiDeComuna('MAIPU')).toBe('MAIPÚ');
    expect(unidadSiiDeComuna('Estación  Central')).toBe('SANTIAGO PONIENTE');
  });

  it('una comuna desconocida o vacía no tiene unidad', () => {
    expect(unidadSiiDeComuna('Comuna Inventada')).toBeNull();
    expect(unidadSiiDeComuna('')).toBeNull();
    expect(unidadSiiDeComuna(null)).toBeNull();
  });

  it('normaliza comunas para compararlas', () => {
    expect(normalizarComuna(' Maipú ')).toBe(normalizarComuna('MAIPU'));
  });
});
