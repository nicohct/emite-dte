import { siguienteOrden } from './tabla-datos';
import { describe, expect, it } from 'vitest';
import { ESTADOS } from '../formato';
import type { EstadoDte } from '../tipos';
import { cn } from './cn';
import { tonoEstadoSii } from './insignia';

describe('componentes base', () => {
  it('cn deja ganar la última clase de Tailwind en conflicto', () => {
    expect(cn('px-2 text-sm', false && 'hidden', 'px-4')).toBe('text-sm px-4');
  });

  it('cada estado del SII tiene un tono con el color de siempre', () => {
    expect(tonoEstadoSii('aceptado')).toBe('exito');
    expect(tonoEstadoSii('rechazado')).toBe('peligro');
    expect(tonoEstadoSii('aceptado_reparos')).toBe('alerta');
    expect(tonoEstadoSii('enviado_sii')).toBe('info');
    for (const estado of Object.keys(ESTADOS) as EstadoDte[]) {
      expect(['neutro', 'info', 'exito', 'alerta', 'peligro']).toContain(tonoEstadoSii(estado));
    }
  });
});

describe('tabla de datos', () => {
  it('otra columna parte ascendente y la misma alterna', () => {
    expect(siguienteOrden({ orden: 'rut', direccion: 'desc' }, 'folio')).toEqual({
      orden: 'folio',
      direccion: 'asc',
    });
    expect(siguienteOrden({ orden: 'folio', direccion: 'asc' }, 'folio')).toEqual({
      orden: 'folio',
      direccion: 'desc',
    });
    expect(siguienteOrden({ orden: 'folio', direccion: 'desc' }, 'folio').direccion).toBe('asc');
  });
});
