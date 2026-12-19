import { describe, expect, it } from 'vitest';
import { lineasQueOcupa } from './capacidad';
import { configDeBase } from './plantilla-config';

const clasica = configDeBase('clasica');
const item = (nombre = 'Producto', descripcion?: string) => ({ nombre, descripcion });

describe('lineasQueOcupa', () => {
  it('un ítem simple es una línea; las descripciones y los nombres largos suman', () => {
    expect(
      lineasQueOcupa({ items: [item(), item()], referencias: 0, descuentoGlobal: false }, clasica),
    ).toBe(2);
    expect(
      lineasQueOcupa(
        { items: [item('x'.repeat(100), 'y'.repeat(150))], referencias: 0, descuentoGlobal: false },
        clasica,
      ),
    ).toBe(2 + 3);
  });

  it('sin mostrar descripciones no cuentan; con letra chica caben más caracteres', () => {
    const sinDescripcion = {
      ...clasica,
      detalle: { ...clasica.detalle, mostrarDescripcion: false },
    };
    expect(
      lineasQueOcupa(
        { items: [item('a', 'y'.repeat(150))], referencias: 0, descuentoGlobal: false },
        sinDescripcion,
      ),
    ).toBe(1);
    const chica = { ...clasica, detalle: { ...clasica.detalle, tamanoLetra: 7 } };
    expect(
      lineasQueOcupa(
        { items: [item('x'.repeat(90))], referencias: 0, descuentoGlobal: false },
        chica,
      ),
    ).toBe(1);
  });

  it('pocas referencias caben junto a los totales; muchas suman', () => {
    const base = { items: [item()], descuentoGlobal: false };
    expect(lineasQueOcupa({ ...base, referencias: 1 }, clasica)).toBe(1);
    expect(lineasQueOcupa({ ...base, referencias: 10 }, clasica)).toBeGreaterThan(1 + 6);
  });

  it('a todo el ancho las referencias ocupan su alto completo, y más con título', () => {
    const base = { items: [item()], descuentoGlobal: false, referencias: 2 };
    const ancho = (ubicacion: 'bajo-detalle' | 'sobre-detalle', titulo?: string) => ({
      ...clasica,
      referencias: { ...clasica.referencias, ubicacion, titulo },
    });
    const junto = lineasQueOcupa(base, clasica);
    const bajo = lineasQueOcupa(base, ancho('bajo-detalle'));
    expect(bajo).toBeGreaterThan(junto);
    expect(lineasQueOcupa(base, ancho('sobre-detalle'))).toBe(bajo);
    expect(lineasQueOcupa(base, ancho('bajo-detalle', 'Referencias'))).toBeGreaterThanOrEqual(bajo);
    // Medido con Gotenberg en la clásica: 2 referencias a todo el ancho restan 3 líneas.
    expect(bajo - 1).toBeGreaterThanOrEqual(3);
    expect(bajo - 1).toBeLessThanOrEqual(4);
  });

  it('los textos junto a los totales dejan menos espacio libre para las referencias', () => {
    const base = { items: [item()], descuentoGlobal: false, referencias: 2 };
    const conTexto = {
      ...clasica,
      textos: {
        bloques: [
          {
            ubicacion: 'junto-totales' as const,
            tipos: [],
            contenido: 'Pago a 30 días.\nGarantía de 6 meses.\nDespacho sin costo.',
            borde: 'fino' as const,
            fondo: false,
          },
        ],
      },
    };
    expect(lineasQueOcupa(base, conTexto)).toBeGreaterThan(lineasQueOcupa(base, clasica));
  });
});
