import { describe, expect, it } from 'vitest';
import { esFeriado, esInhabil, feriadosChile, solsticioJunio } from './feriados';

describe('feriadosChile', () => {
  it('2026 completo', () => {
    expect([...feriadosChile(2026)].sort()).toEqual([
      '2026-01-01',
      '2026-04-03',
      '2026-04-04',
      '2026-05-01',
      '2026-05-21',
      '2026-06-21',
      '2026-06-29',
      '2026-07-16',
      '2026-08-15',
      '2026-09-18',
      '2026-09-19',
      '2026-10-12',
      '2026-10-31',
      '2026-11-01',
      '2026-12-08',
      '2026-12-25',
    ]);
  });

  it('traslados a lunes, evangélicas y Fiestas Patrias de años pasados', () => {
    // 2023: 29 de junio jueves → lunes 26; 12 de octubre jueves → lunes 9; 31 de octubre martes → viernes 27.
    expect(esFeriado('2023-06-26')).toBe(true);
    expect(esFeriado('2023-06-29')).toBe(false);
    expect(esFeriado('2023-10-09')).toBe(true);
    expect(esFeriado('2023-10-27')).toBe(true);
    // 2024: el 19 de septiembre es jueves → también el viernes 20.
    expect(esFeriado('2024-09-20')).toBe(true);
    // 2018: el 18 de septiembre es martes → también el lunes 17.
    expect(esFeriado('2018-09-17')).toBe(true);
  });

  it('solsticio de junio en hora de Chile', () => {
    expect(solsticioJunio(2023)).toBe('2023-06-21');
    expect(solsticioJunio(2024)).toBe('2024-06-20');
    expect(solsticioJunio(2025)).toBe('2025-06-20');
    expect(solsticioJunio(2026)).toBe('2026-06-21');
  });

  it('fin de semana y feriado son inhábiles', () => {
    expect(esInhabil('2026-10-12')).toBe(true);
    expect(esInhabil('2026-10-13')).toBe(false);
    expect(esInhabil('2026-10-17')).toBe(true);
  });
});
