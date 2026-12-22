import { describe, expect, it } from 'vitest';
import {
  MENU,
  MENU_CONFIGURACION,
  activa,
  esConfiguracion,
  visibles,
  type Acceso,
} from './navegacion';

const permisos = (lista: string[]): Acceso => ({
  tiene: (...p) => p.some((x) => lista.includes(x)),
  conector: false,
});
const consulta = permisos([
  'ventas:ver',
  'compras:ver',
  'inventario:ver',
  'finanzas:ver',
  'configuracion:ver',
]);
const admin: Acceso = { tiene: () => true, conector: true };

describe('menú por áreas', () => {
  it('distingue Clientes de Proveedores aunque compartan ruta', () => {
    expect(activa('/', '/', '')).toBe(true);
    expect(activa('/', '/documentos', '')).toBe(false);
    expect(activa('/clientes', '/clientes', '')).toBe(true);
    expect(activa('/clientes', '/clientes', '?tipo=proveedores')).toBe(false);
    expect(activa('/clientes?tipo=proveedores', '/clientes', '?tipo=proveedores')).toBe(true);
    expect(activa('/clientes', '/clientes/123', '')).toBe(true);
    expect(activa('/documentos', '/documentos-x', '')).toBe(false);
  });

  it('oculta la administración a quien no es administrador y deja grupos sin vacíos', () => {
    const config = visibles(MENU_CONFIGURACION, consulta);
    expect(config.map((g) => g.titulo)).toEqual(['Empresa']);
    expect(config[0]!.entradas.map((e) => e.a)).toEqual(['/emisor', '/folios', '/plantilla']);
    expect(visibles(MENU_CONFIGURACION, admin).flatMap((g) => g.entradas)).toHaveLength(14);
    const vendedor = visibles(MENU, permisos(['ventas:ver', 'ventas:crear', 'inventario:ver']));
    expect(vendedor.map((g) => g.titulo)).toEqual([undefined, 'Ventas', 'Inventario']);
  });

  it('reconoce las páginas de Configuración', () => {
    expect(esConfiguracion('/folios')).toBe(true);
    expect(esConfiguracion('/emisores/nuevo')).toBe(true);
    expect(esConfiguracion('/documentos')).toBe(false);
  });
});
