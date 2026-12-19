/** Deja sólo dígitos y K, en mayúscula: "76.123.456-7" → "761234567". */
export function limpiarRut(rut: string): string {
  return rut.replace(/[^0-9kK]/g, '').toUpperCase();
}

/** Dígito verificador (módulo 11) del cuerpo numérico de un RUT. */
export function digitoVerificador(cuerpo: string): string {
  let suma = 0;
  let multiplicador = 2;
  for (let i = cuerpo.length - 1; i >= 0; i -= 1) {
    suma += (cuerpo.charCodeAt(i) - 48) * multiplicador;
    multiplicador = multiplicador === 7 ? 2 : multiplicador + 1;
  }
  const resto = 11 - (suma % 11);
  if (resto === 11) return '0';
  if (resto === 10) return 'K';
  return String(resto);
}

/** true si el RUT tiene formato válido y su dígito verificador cuadra. */
export function validarRut(rut: string): boolean {
  const limpio = limpiarRut(rut);
  if (limpio.length < 2) return false;
  const cuerpo = limpio.slice(0, -1);
  const dv = limpio.slice(-1);
  if (!/^\d+$/.test(cuerpo)) return false;
  return digitoVerificador(cuerpo) === dv;
}

/**
 * Formato canónico del SII: cuerpo sin puntos y guion antes del dígito verificador ("76123456-7").
 * Con `conPuntos` devuelve el formato de lectura ("76.123.456-7"), sólo para impresión.
 */
export function formatearRut(rut: string, conPuntos = false): string {
  const limpio = limpiarRut(rut);
  const cuerpo = limpio.slice(0, -1);
  const dv = limpio.slice(-1);
  const cuerpoFormateado = conPuntos ? cuerpo.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : cuerpo;
  return `${cuerpoFormateado}-${dv}`;
}
