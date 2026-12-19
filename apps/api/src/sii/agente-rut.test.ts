import { describe, expect, it } from 'vitest';
import { esPersonaNatural, parteDesdeAgente, rutConPuntos, type EntregaAgente } from './agente-rut';
import { combinarFuentes } from './contribuyentes';

// Datos sintéticos: nunca contribuyentes reales.
function entrega(extra: Partial<EntregaAgente> = {}): EntregaAgente {
  return {
    razonSocial: 'Empresa de Prueba SpA',
    giro: 'Venta al por mayor de insumos',
    direccion: 'Calle Falsa 123',
    comuna: 'Santiago',
    ciudad: null,
    fuentes: [
      { campo: 'razonSocial', url: 'https://prueba.test/ficha' },
      { campo: 'direccion', url: 'https://prueba.test/ficha' },
      { campo: 'giro', url: 'https://otra.test/giro' },
      { campo: 'comuna', url: 'no es una url' },
    ],
    confianza: 'alta',
    ...extra,
  };
}

describe('agente de autocompletado', () => {
  it('no busca personas naturales', () => {
    expect(esPersonaNatural('12345678-5')).toBe(true);
    expect(esPersonaNatural('76000000-K')).toBe(false);
  });

  it('escribe el RUT con puntos para buscarlo', () => {
    expect(rutConPuntos('76000000-K')).toBe('76.000.000-K');
  });

  it('agrupa las fuentes por página y descarta lo que no es una URL', () => {
    const parte = parteDesdeAgente(entrega(), 'claude-haiku-5-5');
    expect(parte?.fuente).toBe('agente');
    expect(parte?.referencia).toContain('Haiku');
    expect(parte?.enlaces).toEqual([
      { url: 'https://prueba.test/ficha', campos: ['razonSocial', 'direccion'] },
      { url: 'https://otra.test/giro', campos: ['giro'] },
    ]);
  });

  it('sin razón social no hay nada que sugerir (pasa a Sonnet)', () => {
    expect(parteDesdeAgente(entrega({ razonSocial: null }), 'claude-haiku-5-5')).toBeNull();
    expect(parteDesdeAgente(entrega({ razonSocial: 'null' }), 'claude-haiku-5-5')).toBeNull();
  });

  it('la razón social del SII gana; giro y domicilio vienen del agente con sus enlaces', () => {
    const r = combinarFuentes('76000000-K', [
      {
        fuente: 'sii',
        referencia: 'Ficha del SII',
        datos: { razonSocial: 'EMPRESA DE PRUEBA SPA', correoIntercambio: 'dte@prueba.test' },
      },
      parteDesdeAgente(entrega(), 'claude-sonnet-5-5')!,
    ]);
    expect(r.razonSocial).toBe('EMPRESA DE PRUEBA SPA');
    expect(r.direccion).toBe('Calle Falsa 123');
    expect(r.ciudad).toBe('Santiago');
    expect(r.fuentes[1]).toMatchObject({ fuente: 'agente', enlaces: expect.any(Array) });
  });
});
