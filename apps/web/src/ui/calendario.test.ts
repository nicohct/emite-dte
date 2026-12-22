import { describe, expect, it } from 'vitest';
import { aIso, deIso } from './calendario';

describe('fechas del calendario', () => {
  it('ida y vuelta sin pasar por UTC', () => {
    expect(aIso(new Date(2026, 11, 31))).toBe('2026-12-31');
    expect(aIso(deIso('2026-03-01')!)).toBe('2026-03-01');
  });

  it('rechaza lo que no es una fecha', () => {
    expect(deIso('2026-02-30')).toBeUndefined();
    expect(deIso('31-12-2026')).toBeUndefined();
    expect(deIso(null)).toBeUndefined();
  });
});
