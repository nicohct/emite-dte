/**
 * `Content-Disposition` para un archivo con nombre legible («Factura 1250 - Cliente.pdf»): es el
 * nombre que propone el visor de PDF del navegador al guardar. Lleva una versión ASCII para los
 * clientes antiguos y `filename*` (RFC 5987) con el nombre completo.
 */
export function disposicionConNombre(nombre: string, tipo: 'inline' | 'attachment'): string {
  const limpio = limpiarNombreArchivo(nombre);
  const ascii = limpio
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7e]/g, '_');
  const codificado = encodeURIComponent(limpio).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${tipo}; filename="${ascii}"; filename*=UTF-8''${codificado}`;
}

/** Sin los caracteres que Windows no acepta en un nombre ni los que rompen el header. */
export function limpiarNombreArchivo(nombre: string): string {
  const limpio = nombre
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const ext = /\.[A-Za-z0-9]{1,4}$/.exec(limpio)?.[0] ?? '';
  const base = (ext ? limpio.slice(0, -ext.length) : limpio).slice(0, 120).replace(/[ .]+$/, '');
  return `${base || 'documento'}${ext}`;
}
