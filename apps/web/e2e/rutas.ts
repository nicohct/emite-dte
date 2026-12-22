import { readFileSync } from 'node:fs';

/** Mismo usuario que crea `apps/api/scripts/sembrar-humo.ts`. */
export const USUARIO_HUMO = { email: 'humo@example.com', clave: 'clave-de-humo-2026' };

/** Id que escribe `sembrar-humo` (variable `HUMO_SALIDA`) para abrir las fichas. */
export interface IdsHumo {
  emisorId: string;
  clienteId: string;
  proveedorId: string;
  productoId: string;
  dteId: string;
  cotizacionId: string;
  ordenCompraId: string;
  importacionId: string;
}

export function leerIds(): IdsHumo {
  const ruta = process.env.HUMO_IDS ?? 'e2e/resultados/ids.json';
  return JSON.parse(readFileSync(ruta, 'utf8')) as IdsHumo;
}

/**
 * Todas las rutas de `src/App.tsx`, con un nombre para la captura. `e2e/rutas.test.ts`
 * falla si una ruta de la aplicación queda fuera de esta lista.
 */
export function rutas(ids: IdsHumo): { nombre: string; ruta: string }[] {
  return [
    { nombre: 'inicio', ruta: '/' },
    { nombre: 'documentos', ruta: '/documentos' },
    { nombre: 'documento', ruta: `/documentos/${ids.dteId}` },
    { nombre: 'documentos-sin-xml', ruta: '/documentos/sin-xml' },
    { nombre: 'emitir', ruta: '/emitir' },
    { nombre: 'emitir-a-cliente', ruta: `/emitir?receptor=${ids.clienteId}` },
    { nombre: 'emitir-borrador', ruta: `/emitir?editar=${ids.dteId}` },
    { nombre: 'envios', ruta: '/envios' },
    { nombre: 'panel', ruta: '/panel' },
    { nombre: 'cotizaciones', ruta: '/cotizaciones' },
    { nombre: 'cotizacion-nueva', ruta: '/cotizaciones/nueva' },
    { nombre: 'cotizacion', ruta: `/cotizaciones/${ids.cotizacionId}` },
    { nombre: 'cotizacion-editar', ruta: `/cotizaciones/${ids.cotizacionId}/editar` },
    { nombre: 'recibidos', ruta: '/recibidos' },
    { nombre: 'ordenes-compra', ruta: '/ordenes-compra' },
    { nombre: 'orden-compra-nueva', ruta: '/ordenes-compra/nueva' },
    { nombre: 'orden-compra', ruta: `/ordenes-compra/${ids.ordenCompraId}` },
    { nombre: 'orden-compra-editar', ruta: `/ordenes-compra/${ids.ordenCompraId}/editar` },
    { nombre: 'importaciones', ruta: '/importaciones' },
    { nombre: 'importacion', ruta: `/importaciones/${ids.importacionId}` },
    { nombre: 'registro', ruta: '/registro' },
    { nombre: 'clientes', ruta: '/clientes' },
    { nombre: 'proveedores', ruta: '/clientes?tipo=proveedores' },
    { nombre: 'cliente', ruta: `/clientes/${ids.clienteId}` },
    { nombre: 'productos', ruta: '/productos' },
    { nombre: 'producto', ruta: `/productos/${ids.productoId}` },
    { nombre: 'inventario', ruta: '/inventario' },
    { nombre: 'kardex', ruta: `/inventario/${ids.productoId}` },
    { nombre: 'por-reponer', ruta: '/inventario/por-reponer' },
    { nombre: 'cerrar-mes', ruta: '/cerrar-mes' },
    { nombre: 'cobros-pagos', ruta: '/cobros-pagos' },
    { nombre: 'pagos-registrados', ruta: '/cobros-pagos?vista=registrados' },
    { nombre: 'tesoreria', ruta: '/tesoreria' },
    { nombre: 'gastos', ruta: '/gastos' },
    { nombre: 'flujo-caja', ruta: '/flujo-caja' },
    { nombre: 'esto-tienes', ruta: '/esto-tienes' },
    { nombre: 'bancos', ruta: '/bancos' },
    { nombre: 'contabilidad', ruta: '/contabilidad' },
    { nombre: 'emisor', ruta: '/emisor' },
    { nombre: 'folios', ruta: '/folios' },
    { nombre: 'plantilla', ruta: '/plantilla' },
    { nombre: 'puesta-en-marcha', ruta: '/puesta-en-marcha' },
    { nombre: 'usuarios', ruta: '/usuarios' },
    { nombre: 'roles', ruta: '/usuarios?pestana=roles' },
    { nombre: 'auditoria', ruta: '/auditoria' },
    { nombre: 'integraciones', ruta: '/integraciones' },
    { nombre: 'conector', ruta: '/conector' },
    { nombre: 'ia', ruta: '/ia' },
    { nombre: 'correo', ruta: '/correo' },
    { nombre: 'webhooks', ruta: '/webhooks' },
    { nombre: 'importar-historial', ruta: '/importar-historial' },
    { nombre: 'traer-sii', ruta: '/traer-sii' },
    { nombre: 'emisor-nuevo', ruta: '/emisores/nuevo' },
    { nombre: 'ayuda', ruta: '/ayuda' },
    { nombre: 'ayuda-bancos', ruta: '/ayuda#bancos-importar-cartolas-y-conciliar' },
    { nombre: 'componentes', ruta: '/componentes' },
  ];
}
