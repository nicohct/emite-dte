import {
  FileSignature,
  FileText,
  Package,
  ShoppingCart,
  Truck,
  UserPlus,
  type LucideIcon,
} from 'lucide-react';
import type { Permiso } from '@emite-dte/shared';
import { MENU, MENU_CONFIGURACION, visibles, type Acceso } from './navegacion';

/** Algo que se crea desde «+ Nuevo» o la paleta (Ctrl+K). */
export interface AccionNueva {
  clave: string;
  texto: string;
  a: string;
  icono: LucideIcon;
  /** Basta con uno (ADR-033). */
  permisos: Permiso[];
}

/** «+ Nuevo»: lo que se crea más seguido primero. */
export const ACCIONES_NUEVAS: AccionNueva[] = [
  {
    clave: 'documento',
    texto: 'Documento (factura, guía, nota…)',
    a: '/emitir',
    icono: FileText,
    permisos: ['ventas:crear'],
  },
  {
    clave: 'cotizacion',
    texto: 'Cotización',
    a: '/cotizaciones/nueva',
    icono: FileSignature,
    permisos: ['ventas:crear'],
  },
  {
    clave: 'cliente',
    texto: 'Cliente',
    a: '/clientes?nuevo=1',
    icono: UserPlus,
    permisos: ['ventas:crear'],
  },
  {
    clave: 'orden-compra',
    texto: 'Orden de compra',
    a: '/ordenes-compra/nueva',
    icono: ShoppingCart,
    permisos: ['compras:crear'],
  },
  {
    clave: 'proveedor',
    texto: 'Proveedor',
    a: '/clientes?tipo=proveedores&nuevo=1',
    icono: Truck,
    permisos: ['compras:crear'],
  },
  {
    clave: 'producto',
    texto: 'Producto o servicio',
    a: '/productos?nuevo=1',
    icono: Package,
    permisos: ['inventario:crear'],
  },
];

export function accionesVisibles(acceso: Acceso): AccionNueva[] {
  return ACCIONES_NUEVAS.filter((a) => acceso.tiene(...a.permisos));
}

/** Destinos de «Ir a» en la paleta: el menú principal y el de Configuración, según permisos. */
export function destinos(acceso: Acceso): { a: string; texto: string; grupo: string }[] {
  const lista: { a: string; texto: string; grupo: string }[] = [];
  for (const g of [...visibles(MENU, acceso), ...visibles(MENU_CONFIGURACION, acceso)]) {
    for (const e of g.entradas) {
      if (!lista.some((x) => x.a === e.a)) {
        lista.push({ a: e.a, texto: e.texto, grupo: g.titulo ?? 'General' });
      }
    }
  }
  return lista;
}

/** Ctrl+K en Windows y Linux, ⌘K en Mac. */
export function esAtajoPaleta(e: { key: string; ctrlKey: boolean; metaKey: boolean }): boolean {
  return e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey);
}
