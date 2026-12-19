import { describe, expect, it } from 'vitest';
import { cafVigente, vencimientoCaf } from './caf';

describe('vigencia del CAF (6 meses desde la autorización)', () => {
  it('vence exactamente seis meses después', () => {
    expect(vencimientoCaf('2025-12-10').toISOString().slice(0, 10)).toBe('2026-06-10');
    expect(vencimientoCaf(new Date('2026-10-20T00:00:00Z')).toISOString().slice(0, 10)).toBe(
      '2027-04-20',
    );
  });

  it('un mes de destino más corto se queda en su último día', () => {
    expect(vencimientoCaf('2026-08-31').toISOString().slice(0, 10)).toBe('2027-02-28');
  });

  it('el CAF de certificación del 10-12-2025 ya no servía el 20-10-2026 (lo que rechazó el SII)', () => {
    expect(cafVigente('2025-12-10', '2026-10-20')).toBe(false);
    expect(cafVigente('2025-12-10', '2026-06-10')).toBe(true);
    expect(cafVigente('2025-12-10', '2026-06-11')).toBe(false);
  });

  it('un CAF reciente está vigente', () => {
    expect(cafVigente('2026-10-20', '2026-10-30')).toBe(true);
  });
});
