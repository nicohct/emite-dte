import { describe, expect, it } from 'vitest';
import { tienePermiso } from './permisos';

describe('tienePermiso', () => {
  it('usa la matriz cuando la API la manda', () => {
    const vendedor = {
      alcances: [],
      permisos: { todo: false, lista: ['ventas:ver', 'ventas:crear'] },
    };
    expect(tienePermiso(vendedor, ['ventas:crear'])).toBe(true);
    expect(tienePermiso(vendedor, ['ventas:sensible'])).toBe(false);
    expect(tienePermiso(vendedor, ['compras:ver', 'ventas:ver'])).toBe(true);
    expect(
      tienePermiso({ alcances: [], permisos: { todo: true, lista: [] } }, ['administracion:ver']),
    ).toBe(true);
  });

  it('sin matriz, la deduce de los alcances antiguos', () => {
    expect(tienePermiso({ alcances: ['dte:leer', 'catalogo:leer'] }, ['compras:ver'])).toBe(true);
    expect(tienePermiso({ alcances: ['dte:leer', 'catalogo:leer'] }, ['ventas:sensible'])).toBe(
      false,
    );
    expect(tienePermiso({ alcances: ['admin'] }, ['administracion:crear'])).toBe(true);
  });
});
