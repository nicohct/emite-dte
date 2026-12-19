const UNIDADES = [
  '',
  'uno',
  'dos',
  'tres',
  'cuatro',
  'cinco',
  'seis',
  'siete',
  'ocho',
  'nueve',
  'diez',
  'once',
  'doce',
  'trece',
  'catorce',
  'quince',
  'dieciséis',
  'diecisiete',
  'dieciocho',
  'diecinueve',
  'veinte',
  'veintiuno',
  'veintidós',
  'veintitrés',
  'veinticuatro',
  'veinticinco',
  'veintiséis',
  'veintisiete',
  'veintiocho',
  'veintinueve',
];
const DECENAS = [
  '',
  '',
  '',
  'treinta',
  'cuarenta',
  'cincuenta',
  'sesenta',
  'setenta',
  'ochenta',
  'noventa',
];
const CENTENAS = [
  '',
  'ciento',
  'doscientos',
  'trescientos',
  'cuatrocientos',
  'quinientos',
  'seiscientos',
  'setecientos',
  'ochocientos',
  'novecientos',
];

/** 1..999 en palabras. `apocope` convierte "uno" en "un" (antes de mil y millón). */
function centenas(n: number, apocope: boolean): string {
  if (n === 100) return 'cien';
  const c = Math.floor(n / 100);
  const resto = n % 100;
  const partes: string[] = [];
  if (c > 0) partes.push(CENTENAS[c]!);
  if (resto > 0) {
    if (resto < 30) {
      let palabra = UNIDADES[resto]!;
      if (apocope && resto === 1) palabra = 'un';
      if (apocope && resto === 21) palabra = 'veintiún';
      partes.push(palabra);
    } else {
      const d = Math.floor(resto / 10);
      const u = resto % 10;
      let palabra = DECENAS[d]!;
      if (u > 0) palabra += ` y ${apocope && u === 1 ? 'un' : UNIDADES[u]}`;
      partes.push(palabra);
    }
  }
  return partes.join(' ');
}

/**
 * Número entero (pesos) a palabras en español, para "Son: ..." del documento impreso.
 * Soporta hasta 999.999.999.999. Devuelve en minúsculas salvo la primera letra.
 */
export function numeroALetras(valor: number): string {
  if (!Number.isInteger(valor) || valor < 0 || valor > 999_999_999_999) {
    throw new RangeError(`No se puede escribir en letras: ${valor}`);
  }
  if (valor === 0) return 'Cero';

  const millones = Math.floor(valor / 1_000_000);
  const miles = Math.floor((valor % 1_000_000) / 1000);
  const resto = valor % 1000;
  const partes: string[] = [];

  if (millones === 1) partes.push('un millón');
  else if (millones > 1) partes.push(`${milesEnLetras(millones)} millones`);

  if (miles === 1) partes.push('mil');
  else if (miles > 1) partes.push(`${centenas(miles, true)} mil`);

  if (resto > 0) partes.push(centenas(resto, false));

  const texto = partes.join(' ');
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/** Cantidad de millones (1..999.999) en palabras, con "un" apocopado antes de "mil". */
function milesEnLetras(n: number): string {
  const miles = Math.floor(n / 1000);
  const resto = n % 1000;
  const partes: string[] = [];
  if (miles === 1) partes.push('mil');
  else if (miles > 1) partes.push(`${centenas(miles, true)} mil`);
  if (resto > 0) partes.push(centenas(resto, true));
  return partes.join(' ');
}
