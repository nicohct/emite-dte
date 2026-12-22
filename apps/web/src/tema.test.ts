import { describe, expect, it } from 'vitest';
import { aplicarTema } from './tema';

function raiz() {
  const clases = new Set<string>();
  return {
    clases,
    elemento: {
      classList: { toggle: (c: string, si: boolean) => (si ? clases.add(c) : clases.delete(c)) },
    } as unknown as HTMLElement,
  };
}

describe('aplicarTema', () => {
  it('pone dark, light o ninguna clase según el tema', () => {
    const r = raiz();
    aplicarTema('oscuro', r.elemento);
    expect([...r.clases]).toEqual(['dark']);
    aplicarTema('claro', r.elemento);
    expect([...r.clases]).toEqual(['light']);
    aplicarTema('sistema', r.elemento);
    expect([...r.clases]).toEqual([]);
  });
});
