import type { Permiso } from '@emite-dte/shared';
import type { Yo } from './tipos';

/**
 * ¿Tiene `yo` alguno de los permisos? Una API anterior a ADR-033 no manda `permisos`: entonces
 * se deduce de los alcances (admin lo puede todo; el resto, según el alcance equivalente).
 */
export function tienePermiso(yo: Pick<Yo, 'permisos' | 'alcances'>, permisos: Permiso[]): boolean {
  if (yo.permisos) return yo.permisos.todo || permisos.some((p) => yo.permisos!.lista.includes(p));
  if (yo.alcances.includes('admin')) return true;
  const equivalente: Partial<Record<Permiso, string>> = {
    'ventas:ver': 'dte:leer',
    'compras:ver': 'dte:leer',
    'finanzas:ver': 'dte:leer',
    'configuracion:ver': 'dte:leer',
    'ventas:crear': 'cotizaciones:escribir',
    'ventas:modificar': 'dte:emitir',
    'ventas:sensible': 'dte:emitir',
    'compras:crear': 'dte:emitir',
    'compras:modificar': 'dte:emitir',
    'compras:sensible': 'dte:emitir',
    'finanzas:crear': 'dte:emitir',
    'finanzas:modificar': 'dte:emitir',
    'inventario:ver': 'catalogo:leer',
    'inventario:crear': 'catalogo:escribir',
    'inventario:modificar': 'catalogo:escribir',
    'inventario:sensible': 'catalogo:escribir',
  };
  return permisos.some((p) => {
    const a = equivalente[p];
    return a !== undefined && yo.alcances.includes(a);
  });
}
