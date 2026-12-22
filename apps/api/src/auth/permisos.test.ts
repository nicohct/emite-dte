import { PERMISOS, ROLES_BASE, concede } from '@emite-dte/shared';
import { describe, expect, it } from 'vitest';
import { alcancesDeConcesion, concesionDeUsuario } from './permisos';

describe('permisos por área y acción (ADR-033)', () => {
  it('un usuario sin rol asignado conserva exactamente los alcances de su rol fijo', () => {
    // Tabla ALCANCES_POR_ROL anterior a ADR-033: no debe cambiar para los usuarios existentes.
    const antes = {
      admin: [
        'admin',
        'dte:leer',
        'dte:emitir',
        'cotizaciones:escribir',
        'catalogo:leer',
        'catalogo:escribir',
      ],
      emisor: [
        'dte:leer',
        'dte:emitir',
        'cotizaciones:escribir',
        'catalogo:leer',
        'catalogo:escribir',
      ],
      consulta: ['dte:leer', 'catalogo:leer'],
    };
    for (const rol of ['admin', 'emisor', 'consulta'] as const) {
      expect([...alcancesDeConcesion(concesionDeUsuario(rol, null))].sort()).toEqual(
        [...antes[rol]].sort(),
      );
    }
  });

  it('un rol asignado manda sobre el rol fijo y descarta permisos desconocidos', () => {
    const c = concesionDeUsuario('admin', {
      todo: false,
      permisos: ['ventas:ver', 'ventas:crear', 'otra:cosa'],
    });
    expect(c).toEqual({ todo: false, permisos: ['ventas:ver', 'ventas:crear'] });
    expect(alcancesDeConcesion(c)).toEqual(['dte:leer', 'cotizaciones:escribir']);
  });

  it('los roles base sólo usan permisos válidos y Administrador concede todo', () => {
    for (const rol of Object.values(ROLES_BASE)) {
      for (const p of rol.permisos) expect(PERMISOS).toContain(p);
    }
    expect(concede(ROLES_BASE.administrador, 'contabilidad:sensible')).toBe(true);
    expect(concede(ROLES_BASE.vendedor, 'ventas:sensible')).toBe(false);
    expect(concede(ROLES_BASE.vendedor, 'ventas:crear', 'inventario:ver')).toBe(true);
  });
});
