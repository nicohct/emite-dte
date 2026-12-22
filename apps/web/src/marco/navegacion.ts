import {
  BookOpen,
  CalendarCheck,
  HandCoins,
  BookOpenCheck,
  Building,
  ChartLine,
  PiggyBank,
  Receipt,
  Landmark,
  Boxes,
  Building2,
  ClipboardList,
  Database,
  FileSignature,
  FileText,
  CircleHelp,
  Home,
  Inbox,
  LayoutDashboard,
  Mail,
  Package,
  Plug,
  ScrollText,
  Settings,
  Ship,
  Truck,
  Users,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import type { ContextoSesion } from '../hooks';

/** Lo que el marco necesita saber del usuario para mostrar u ocultar entradas. */
export interface Acceso {
  tiene: ContextoSesion['tiene'];
  conector: boolean;
}

export interface EntradaMenu {
  /** Ruta, con query si hace falta («/clientes?tipo=proveedores»). */
  a: string;
  texto: string;
  icono: LucideIcon;
  visible?: (acceso: Acceso) => boolean;
}

export interface GrupoMenu {
  titulo?: string;
  entradas: EntradaMenu[];
}

const ver =
  (...permisos: Parameters<Acceso['tiene']>) =>
  (a: Acceso) =>
    a.tiene(...permisos);

/**
 * Menú principal por áreas, con «Inicio» arriba. Configuración es
 * una sola entrada que abre su propio menú (`MENU_CONFIGURACION`). Cada entrada se ve con el
 * permiso de ver su área (ADR-033).
 */
export const MENU: GrupoMenu[] = [
  {
    entradas: [
      {
        a: '/',
        texto: 'Inicio',
        icono: Home,
        visible: ver('ventas:ver', 'compras:ver', 'finanzas:ver', 'configuracion:ver'),
      },
      { a: '/panel', texto: 'Panel de ventas', icono: LayoutDashboard, visible: ver('ventas:ver') },
    ],
  },
  {
    titulo: 'Ventas',
    entradas: [
      {
        a: '/documentos',
        texto: 'Documentos emitidos',
        icono: FileText,
        visible: ver('ventas:ver'),
      },
      {
        a: '/cotizaciones',
        texto: 'Cotizaciones',
        icono: FileSignature,
        visible: ver('ventas:ver'),
      },
      { a: '/clientes', texto: 'Clientes', icono: Users, visible: ver('ventas:ver') },
    ],
  },
  {
    titulo: 'Compras',
    entradas: [
      { a: '/recibidos', texto: 'Documentos recibidos', icono: Inbox, visible: ver('compras:ver') },
      {
        a: '/ordenes-compra',
        texto: 'Órdenes de compra',
        icono: ClipboardList,
        visible: ver('compras:ver'),
      },
      { a: '/importaciones', texto: 'Importaciones', icono: Ship, visible: ver('compras:ver') },
      {
        a: '/clientes?tipo=proveedores',
        texto: 'Proveedores',
        icono: Truck,
        visible: ver('compras:ver'),
      },
    ],
  },
  {
    titulo: 'Inventario',
    entradas: [
      { a: '/productos', texto: 'Productos', icono: Package, visible: ver('inventario:ver') },
      { a: '/inventario', texto: 'Stock y kardex', icono: Boxes, visible: ver('inventario:ver') },
    ],
  },
  {
    titulo: 'Finanzas',
    entradas: [
      { a: '/esto-tienes', texto: 'Esto tienes', icono: PiggyBank, visible: ver('finanzas:ver') },
      { a: '/flujo-caja', texto: 'Flujo de caja', icono: ChartLine, visible: ver('finanzas:ver') },
      {
        a: '/registro',
        texto: 'Registro de compras y ventas',
        icono: BookOpen,
        visible: ver('finanzas:ver'),
      },
      {
        a: '/cobros-pagos',
        texto: 'Cobros y pagos',
        icono: HandCoins,
        visible: ver('finanzas:ver'),
      },
      { a: '/gastos', texto: 'Gastos', icono: Receipt, visible: ver('finanzas:ver') },
      { a: '/tesoreria', texto: 'Cuentas', icono: Landmark, visible: ver('finanzas:ver') },
      { a: '/bancos', texto: 'Bancos', icono: Building, visible: ver('finanzas:ver') },
      { a: '/cerrar-mes', texto: 'Cerrar mes', icono: CalendarCheck, visible: ver('finanzas:ver') },
    ],
  },
  {
    titulo: 'Contabilidad',
    entradas: [
      {
        a: '/contabilidad',
        texto: 'Contabilidad',
        icono: BookOpenCheck,
        visible: ver('contabilidad:ver'),
      },
    ],
  },
];

export const ENTRADA_CONFIGURACION: EntradaMenu = {
  a: '/emisor',
  texto: 'Configuración',
  icono: Settings,
};

/** Ayuda: la guía de usuario dentro de la aplicación; la ve todo usuario con sesión. */
export const ENTRADA_AYUDA: EntradaMenu = {
  a: '/ayuda',
  texto: 'Ayuda',
  icono: CircleHelp,
};

/** Menú propio de Configuración: Empresa, Equipo, Integraciones y Datos. */
export const MENU_CONFIGURACION: (GrupoMenu & { icono: LucideIcon })[] = [
  {
    titulo: 'Empresa',
    icono: Building2,
    entradas: [
      {
        a: '/emisor',
        texto: 'Datos del emisor',
        icono: Building2,
        visible: ver('configuracion:ver'),
      },
      {
        a: '/folios',
        texto: 'Folios y certificado',
        icono: FileText,
        visible: ver('configuracion:ver'),
      },
      {
        a: '/plantilla',
        texto: 'Plantillas del PDF',
        icono: FileSignature,
        visible: ver('configuracion:ver'),
      },
      {
        a: '/emisores/nuevo',
        texto: 'Nueva empresa',
        icono: Building2,
        visible: ver('administracion:crear'),
      },
    ],
  },
  {
    titulo: 'Equipo',
    icono: UsersRound,
    entradas: [
      {
        a: '/usuarios',
        texto: 'Usuarios y roles',
        icono: UsersRound,
        visible: ver('administracion:ver'),
      },
      {
        a: '/auditoria',
        texto: 'Registro de cambios',
        icono: ScrollText,
        visible: ver('administracion:ver'),
      },
    ],
  },
  {
    titulo: 'Integraciones',
    icono: Plug,
    entradas: [
      { a: '/integraciones', texto: 'API keys', icono: Plug, visible: ver('administracion:ver') },
      { a: '/webhooks', texto: 'Webhooks', icono: Plug, visible: ver('administracion:ver') },
      {
        a: '/conector',
        texto: 'Conector',
        icono: Plug,
        visible: (a) => a.tiene('administracion:ver') && a.conector,
      },
      {
        a: '/ia',
        texto: 'Inteligencia artificial',
        icono: Plug,
        visible: ver('administracion:ver'),
      },
      {
        a: '/correo',
        texto: 'Correo de salida',
        icono: Mail,
        visible: ver('administracion:ver'),
      },
    ],
  },
  {
    titulo: 'Datos',
    icono: Database,
    entradas: [
      {
        a: '/puesta-en-marcha',
        texto: 'Puesta en marcha',
        icono: Database,
        visible: ver('administracion:ver'),
      },
      {
        a: '/importar-historial',
        texto: 'Importar historial',
        icono: Database,
        visible: ver('administracion:modificar'),
      },
      {
        a: '/traer-sii',
        texto: 'Traer desde el SII',
        icono: Database,
        visible: ver('administracion:modificar', 'finanzas:sensible'),
      },
    ],
  },
];

/** Rutas que abren con el menú de Configuración. */
export const RUTAS_CONFIGURACION = MENU_CONFIGURACION.flatMap((g) => g.entradas.map((e) => e.a));

export function esConfiguracion(pathname: string): boolean {
  return RUTAS_CONFIGURACION.some((r) => pathname === r || pathname.startsWith(`${r}/`));
}

/** Grupos con sólo las entradas visibles; un grupo vacío desaparece. */
export function visibles<G extends GrupoMenu>(grupos: G[], acceso: Acceso): G[] {
  return grupos
    .map((g) => ({ ...g, entradas: g.entradas.filter((e) => e.visible?.(acceso) ?? true) }))
    .filter((g) => g.entradas.length > 0);
}

/**
 * ¿Está activa la entrada? Coincide la ruta (o una ficha bajo ella) y, si la entrada tiene query,
 * también el query: «Proveedores» y «Clientes» comparten ruta.
 */
export function activa(entrada: string, pathname: string, search: string): boolean {
  const [ruta, query = ''] = entrada.split('?');
  const enRuta = pathname === ruta || pathname.startsWith(`${ruta}/`);
  if (!enRuta) return false;
  const pedidos = new URLSearchParams(query);
  const actuales = new URLSearchParams(search);
  if ([...pedidos.keys()].length === 0) return !actuales.has('tipo');
  return [...pedidos.entries()].every(([k, v]) => actuales.get(k) === v);
}
