/**
 * Permisos por área y acción (ADR-033). Un rol es una lista
 * de permisos `área:acción` o «todo»; a cada usuario se le asigna un rol y, si el administrador lo
 * limita, las empresas (emisores) que puede ver. Lo comparten la API y la web.
 */

export const ACCIONES = ['ver', 'crear', 'modificar', 'sensible'] as const;
export type Accion = (typeof ACCIONES)[number];

export interface DefinicionArea {
  nombre: string;
  /** Qué pantallas y datos cubre, para la matriz de roles. */
  cubre: string;
  acciones: readonly Accion[];
  /** Qué es «sensible» en esta área: no se puede deshacer ante el SII o mueve plata. */
  sensible: string;
}

export const AREAS = {
  ventas: {
    nombre: 'Ventas',
    cubre: 'Documentos emitidos, cotizaciones, clientes',
    acciones: ACCIONES,
    sensible: 'Emitir al SII, anular, nota de crédito',
  },
  compras: {
    nombre: 'Compras',
    cubre: 'Recibidos, órdenes de compra, importaciones, proveedores',
    acciones: ACCIONES,
    sensible: 'Aceptar o reclamar ante el SII, cerrar costeo',
  },
  inventario: {
    nombre: 'Inventario',
    cubre: 'Productos, stock, ajustes',
    acciones: ACCIONES,
    sensible: 'Ajuste de stock',
  },
  finanzas: {
    nombre: 'Finanzas',
    cubre: 'Registro de compras y ventas, cobros y pagos, bancos, flujo de caja',
    acciones: ACCIONES,
    sensible: 'Registrar pagos, conciliar',
  },
  contabilidad: {
    nombre: 'Contabilidad',
    cubre: 'Plan de cuentas, asientos, libros',
    acciones: ACCIONES,
    sensible: 'Cerrar período',
  },
  configuracion: {
    nombre: 'Configuración',
    cubre: 'Datos del emisor, folios y certificado, plantillas',
    acciones: ['ver', 'modificar', 'sensible'],
    sensible: 'Pedir o anular folios',
  },
  administracion: {
    nombre: 'Administración',
    cubre: 'Usuarios, roles, API keys, webhooks, IA',
    acciones: ACCIONES,
    sensible: 'Todo',
  },
} as const satisfies Record<string, DefinicionArea>;

export type Area = keyof typeof AREAS;
export type Permiso = `${Area}:${Accion}`;

/** Todos los permisos válidos, en el orden de la matriz. */
export const PERMISOS: readonly Permiso[] = (Object.keys(AREAS) as Area[]).flatMap((area) =>
  AREAS[area].acciones.map((accion) => `${area}:${accion}` as Permiso),
);

export function esPermiso(valor: string): valor is Permiso {
  return (PERMISOS as readonly string[]).includes(valor);
}

export interface RolBase {
  nombre: string;
  descripcion: string;
  /** Todos los permisos, también los de áreas que se agreguen después. */
  todo: boolean;
  permisos: readonly Permiso[];
}

const todas = (area: Area): Permiso[] =>
  AREAS[area].acciones.map((accion) => `${area}:${accion}` as Permiso);

/**
 * Roles que trae toda instalación. No se editan (se pueden duplicar). Administrador, Emisor y
 * Consulta equivalen a los tres roles fijos anteriores: un usuario existente conserva lo que podía
 * hacer (ver `ROL_BASE_DE_ROL_ANTIGUO` y `apps/api/src/auth/permisos.ts`).
 */
export const ROLES_BASE = {
  administrador: {
    nombre: 'Administrador',
    descripcion: 'Todo, incluidos usuarios, roles, integraciones y configuración',
    todo: true,
    permisos: [],
  },
  emisor: {
    nombre: 'Emisor',
    descripcion: 'Emite y gestiona documentos, cotizaciones, compras y catálogo',
    todo: false,
    permisos: [
      ...todas('ventas'),
      ...todas('compras'),
      ...todas('inventario'),
      'finanzas:ver',
      'finanzas:crear',
      'finanzas:modificar',
      'configuracion:ver',
    ],
  },
  consulta: {
    nombre: 'Consulta',
    descripcion: 'Sólo lectura',
    todo: false,
    permisos: ['ventas:ver', 'compras:ver', 'inventario:ver', 'finanzas:ver', 'configuracion:ver'],
  },
  vendedor: {
    nombre: 'Vendedor',
    descripcion: 'Arma cotizaciones, borradores y clientes, sin emitir al SII',
    todo: false,
    permisos: ['ventas:ver', 'ventas:crear', 'ventas:modificar', 'inventario:ver'],
  },
  bodega: {
    nombre: 'Bodega',
    descripcion: 'Productos, stock y recepción de compras',
    todo: false,
    permisos: [...todas('inventario'), 'compras:ver', 'compras:crear', 'compras:modificar'],
  },
  contador: {
    nombre: 'Contador',
    descripcion: 'Lee ventas y compras; registro, finanzas y contabilidad completos',
    todo: false,
    permisos: [
      'ventas:ver',
      'compras:ver',
      'inventario:ver',
      ...todas('finanzas'),
      ...todas('contabilidad'),
      'configuracion:ver',
    ],
  },
} as const satisfies Record<string, RolBase>;

export type ClaveRolBase = keyof typeof ROLES_BASE;

/** Rol base que corresponde a cada uno de los tres roles fijos anteriores (columna `rol`). */
export const ROL_BASE_DE_ROL_ANTIGUO = {
  admin: 'administrador',
  emisor: 'emisor',
  consulta: 'consulta',
} as const satisfies Record<'admin' | 'emisor' | 'consulta', ClaveRolBase>;

/** Lo que un rol concede, resuelto: «todo» o un conjunto de permisos. */
export interface Concesion {
  todo: boolean;
  permisos: readonly string[];
}

/** ¿La concesión incluye todos los permisos pedidos? */
export function concede(concesion: Concesion, ...requeridos: Permiso[]): boolean {
  return concesion.todo || requeridos.every((p) => concesion.permisos.includes(p));
}
