import { describe, expect, it } from 'vitest';
import { repararUtf8, verificarAmbiente } from './emisores.service';

describe('repararUtf8', () => {
  it('recupera un nombre UTF-8 que se leyó como latin1', () => {
    const mal = Buffer.from('JOSÉ PEÑA MUÑOZ', 'utf8').toString('latin1');
    expect(mal).not.toBe('JOSÉ PEÑA MUÑOZ');
    expect(repararUtf8(mal)).toBe('JOSÉ PEÑA MUÑOZ');
  });

  it('deja igual lo que ya está bien', () => {
    expect(repararUtf8('JOSÉ PEÑA')).toBe('JOSÉ PEÑA');
    expect(repararUtf8('ANA PRUEBA')).toBe('ANA PRUEBA');
  });
});

describe('verificarAmbiente', () => {
  it('cada instalación sólo admite emisores de su ambiente; dev, ambos', () => {
    expect(() => verificarAmbiente('produccion', 'produccion')).not.toThrow();
    expect(() => verificarAmbiente('certificacion', 'produccion')).toThrow();
    expect(() => verificarAmbiente('produccion', 'certificacion')).toThrow();
    expect(() => verificarAmbiente('certificacion', 'dev')).not.toThrow();
    expect(() => verificarAmbiente('produccion', 'dev')).not.toThrow();
  });
});
