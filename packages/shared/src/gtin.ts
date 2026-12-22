/**
 * Códigos de barras GTIN (EAN-8, UPC-A, EAN-13, DUN-14): sólo dígitos, con el dígito verificador
 * módulo 10 de GS1. Se aceptan espacios y guiones al escribirlo; se guarda limpio.
 */
export function limpiarGtin(codigo: string): string {
  return codigo.replace(/[\s-]/g, '');
}

export function validarGtin(codigo: string): boolean {
  const c = limpiarGtin(codigo);
  if (!/^(\d{8}|\d{12}|\d{13}|\d{14})$/.test(c)) return false;
  const digitos = c.split('').map(Number);
  const verificador = digitos.pop()!;
  // Desde la derecha (sin el verificador), los impares pesan 3 y los pares 1.
  const suma = digitos.reverse().reduce((s, d, i) => s + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (suma % 10)) % 10 === verificador;
}

/** Tipo de código para el CdgItem del DTE (TpoCodigo, hasta 10 caracteres). */
export function tipoGtin(codigo: string): 'EAN8' | 'UPC' | 'EAN13' | 'DUN14' {
  const n = limpiarGtin(codigo).length;
  return n === 8 ? 'EAN8' : n === 12 ? 'UPC' : n === 13 ? 'EAN13' : 'DUN14';
}
