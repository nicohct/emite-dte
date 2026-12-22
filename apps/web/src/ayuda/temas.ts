/**
 * Qué parte de la guía abre el botón «?» en cada pantalla. Se busca la ruta más larga que
 * coincide; `ayuda/temas.test.ts` revisa que cada sección y subsección exista en la guía.
 */

export interface Tema {
  seccion: string;
  sub?: string;
}

const VENTAS = 'ventas-emitir-documentos-tributarios';
const PRIMEROS = 'primeros-pasos';
const COMPRAS = 'compras';
const INVENTARIO = 'inventario';
const COBROS = 'cuentas-cobros-y-pagos';
const REGISTRO = 'registro-de-compras-y-ventas-iva-y-cierre-de-mes';
const HERRAMIENTAS = 'herramientas-de-datos-e-integraciones';

export const TEMAS: Record<string, Tema> = {
  '/': { seccion: PRIMEROS, sub: 'la-pantalla-inicio' },
  '/panel': { seccion: VENTAS, sub: 'clientes' },
  '/emitir': { seccion: VENTAS, sub: 'emitir-una-factura' },
  '/documentos': { seccion: VENTAS, sub: 'documentos-emitidos' },
  '/envios': { seccion: VENTAS, sub: 'documentos-emitidos' },
  '/cotizaciones': { seccion: VENTAS, sub: 'cotizaciones' },
  '/clientes': { seccion: VENTAS, sub: 'clientes' },
  '/clientes?tipo=proveedores': { seccion: COMPRAS, sub: 'proveedores' },
  '/recibidos': { seccion: COMPRAS, sub: 'revisar-aceptar-o-reclamar' },
  '/ordenes-compra': { seccion: COMPRAS, sub: 'ordenes-de-compra' },
  '/importaciones': { seccion: COMPRAS, sub: 'importaciones' },
  '/productos': { seccion: INVENTARIO, sub: 'productos' },
  '/inventario': { seccion: INVENTARIO, sub: 'stock-y-kardex' },
  '/inventario/por-reponer': { seccion: INVENTARIO, sub: 'por-reponer' },
  '/esto-tienes': { seccion: REGISTRO, sub: 'esto-tienes-y-flujo-de-caja' },
  '/flujo-caja': { seccion: REGISTRO, sub: 'esto-tienes-y-flujo-de-caja' },
  '/registro': { seccion: REGISTRO, sub: 'registro-de-compras-y-ventas' },
  '/cerrar-mes': { seccion: REGISTRO, sub: 'cerrar-mes' },
  '/cobros-pagos': { seccion: COBROS, sub: 'registrar-un-cobro-o-un-pago' },
  '/tesoreria': { seccion: COBROS, sub: 'crear-una-cuenta' },
  '/gastos': { seccion: 'gastos' },
  '/bancos': { seccion: 'bancos-importar-cartolas-y-conciliar' },
  '/contabilidad': { seccion: 'contabilidad' },
  '/emisor': { seccion: PRIMEROS, sub: 'datos-del-emisor' },
  '/folios': { seccion: PRIMEROS, sub: 'folios-y-certificado' },
  '/plantilla': { seccion: PRIMEROS, sub: 'plantillas-del-pdf' },
  '/emisores/nuevo': { seccion: PRIMEROS, sub: 'agregar-una-empresa' },
  '/puesta-en-marcha': { seccion: PRIMEROS, sub: 'asistente-de-puesta-en-marcha' },
  '/usuarios': { seccion: 'usuarios-roles-y-permisos' },
  '/auditoria': { seccion: HERRAMIENTAS, sub: 'registro-de-cambios' },
  '/integraciones': { seccion: HERRAMIENTAS, sub: 'api-keys-y-webhooks' },
  '/webhooks': { seccion: HERRAMIENTAS, sub: 'api-keys-y-webhooks' },
  '/conector': { seccion: HERRAMIENTAS, sub: 'api-keys-y-webhooks' },
  '/ia': { seccion: HERRAMIENTAS, sub: 'inteligencia-artificial' },
  '/importar-historial': { seccion: HERRAMIENTAS, sub: 'importar-historial' },
  '/traer-sii': { seccion: HERRAMIENTAS, sub: 'traer-desde-el-sii' },
};

/** Tema de una pantalla, o `null` si no hay uno (se abre el índice de la ayuda). */
export function temaDe(pathname: string, search = ''): Tema | null {
  const proveedores = new URLSearchParams(search).get('tipo') === 'proveedores';
  if (proveedores && (pathname === '/clientes' || pathname.startsWith('/clientes/'))) {
    return TEMAS['/clientes?tipo=proveedores']!;
  }
  let mejor: string | null = null;
  for (const ruta of Object.keys(TEMAS)) {
    if (ruta.includes('?')) continue;
    const coincide =
      ruta === '/' ? pathname === '/' : pathname === ruta || pathname.startsWith(`${ruta}/`);
    if (coincide && (mejor === null || ruta.length > mejor.length)) mejor = ruta;
  }
  return mejor ? TEMAS[mejor]! : null;
}

/** Enlace a la ayuda de una pantalla. */
export function enlaceAyuda(pathname: string, search = ''): string {
  const t = temaDe(pathname, search);
  if (!t) return '/ayuda';
  return `/ayuda#${t.sub ? `${t.seccion}/${t.sub}` : t.seccion}`;
}
