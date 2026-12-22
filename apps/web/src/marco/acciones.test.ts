import { describe, expect, it } from 'vitest';
import { ACCIONES_NUEVAS, accionesVisibles, destinos, esAtajoPaleta } from './acciones';
import type { Acceso } from './navegacion';

const permisos = (lista: string[]): Acceso => ({
  tiene: (...p) => p.some((x) => lista.includes(x)),
  conector: false,
});
const admin: Acceso = { tiene: () => true, conector: true };

describe('«+ Nuevo» y la paleta', () => {
  it('el administrador puede crear todo', () => {
    expect(accionesVisibles(admin)).toHaveLength(ACCIONES_NUEVAS.length);
  });

  it('cada rol ve sólo lo que puede crear', () => {
    const vendedor = accionesVisibles(permisos(['ventas:ver', 'ventas:crear']));
    expect(vendedor.map((a) => a.clave)).toEqual(['documento', 'cotizacion', 'cliente']);
    const bodega = accionesVisibles(permisos(['inventario:crear', 'compras:crear']));
    expect(bodega.map((a) => a.clave)).toEqual(['orden-compra', 'proveedor', 'producto']);
    expect(accionesVisibles(permisos(['ventas:ver']))).toEqual([]);
  });

  it('«Ir a» junta el menú y Configuración sin repetir y según permisos', () => {
    const todos = destinos(admin);
    expect(new Set(todos.map((d) => d.a)).size).toBe(todos.length);
    expect(todos.some((d) => d.a === '/folios')).toBe(true);
    const ventas = destinos(permisos(['ventas:ver']));
    expect(ventas.some((d) => d.a === '/documentos')).toBe(true);
    expect(ventas.some((d) => d.a === '/folios')).toBe(false);
  });

  it('se abre con Ctrl+K o ⌘K', () => {
    expect(esAtajoPaleta({ key: 'k', ctrlKey: true, metaKey: false })).toBe(true);
    expect(esAtajoPaleta({ key: 'K', ctrlKey: false, metaKey: true })).toBe(true);
    expect(esAtajoPaleta({ key: 'k', ctrlKey: false, metaKey: false })).toBe(false);
  });
});
