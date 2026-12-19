import { describe, expect, it } from 'vitest';
import { numeroALetras } from './numero-a-letras';

describe('numeroALetras', () => {
  it.each([
    [0, 'Cero'],
    [1, 'Uno'],
    [16, 'Dieciséis'],
    [21, 'Veintiuno'],
    [30, 'Treinta'],
    [31, 'Treinta y uno'],
    [100, 'Cien'],
    [101, 'Ciento uno'],
    [999, 'Novecientos noventa y nueve'],
    [1000, 'Mil'],
    [1190, 'Mil ciento noventa'],
    [5000, 'Cinco mil'],
    [21000, 'Veintiún mil'],
    [31000, 'Treinta y un mil'],
    [100000, 'Cien mil'],
    [105780, 'Ciento cinco mil setecientos ochenta'],
    [1000000, 'Un millón'],
    [1000001, 'Un millón uno'],
    [2500000, 'Dos millones quinientos mil'],
    [21000000, 'Veintiún millones'],
    [
      1234567890,
      'Mil doscientos treinta y cuatro millones quinientos sesenta y siete mil ochocientos noventa',
    ],
  ])('%i → %s', (numero, esperado) => {
    expect(numeroALetras(numero)).toBe(esperado);
  });

  it('rechaza decimales y negativos', () => {
    expect(() => numeroALetras(1.5)).toThrow(RangeError);
    expect(() => numeroALetras(-1)).toThrow(RangeError);
  });
});
