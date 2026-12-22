/**
 * Lectura de CSV para las importaciones de catálogos. Acepta lo que exportan Excel y LibreOffice
 * en Chile: separador `;`, `,` o tabulación; UTF-8 (con o sin BOM) o Windows-1252; comillas
 * dobles con `""` como escape y saltos de línea dentro de campos entre comillas.
 */

export interface FilaCsv {
  /** Número de línea del archivo (la cabecera es la 1). */
  numero: number;
  valores: Record<string, string>;
}

export interface Csv {
  encabezados: string[];
  filas: FilaCsv[];
}

/** UTF-8 si es válido; si no, Windows-1252 (lo que guarda Excel con "CSV (delimitado por comas)"). */
export function decodificarCsv(bytes: Buffer): string {
  let texto: string;
  try {
    texto = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    texto = new TextDecoder('windows-1252').decode(bytes);
  }
  return texto.charCodeAt(0) === 0xfeff ? texto.slice(1) : texto;
}

/** "Razón Social" → "razon_social". */
export function normalizarEncabezado(nombre: string): string {
  return nombre
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function detectarSeparador(texto: string): string {
  const fin = texto.search(/\r?\n/);
  const primera = fin === -1 ? texto : texto.slice(0, fin);
  let mejor = ',';
  let maximo = -1;
  for (const candidato of [';', ',', '\t']) {
    const cuenta = primera.split(candidato).length - 1;
    if (cuenta > maximo) {
      mejor = candidato;
      maximo = cuenta;
    }
  }
  return mejor;
}

/** Separa el texto en registros y campos (RFC 4180 con el separador detectado). */
export function separarRegistros(texto: string): Array<{ linea: number; campos: string[] }> {
  const sep = detectarSeparador(texto);
  const registros: Array<{ linea: number; campos: string[] }> = [];
  let campos: string[] = [];
  let campo = '';
  let entreComillas = false;
  let linea = 1;
  let lineaInicio = 1;
  for (let i = 0; i < texto.length; i += 1) {
    const c = texto[i]!;
    if (entreComillas) {
      if (c === '"') {
        if (texto[i + 1] === '"') {
          campo += '"';
          i += 1;
        } else {
          entreComillas = false;
        }
      } else {
        if (c === '\n') linea += 1;
        campo += c;
      }
      continue;
    }
    if (c === '"' && campo === '') {
      entreComillas = true;
    } else if (c === sep) {
      campos.push(campo);
      campo = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && texto[i + 1] === '\n') i += 1;
      campos.push(campo);
      registros.push({ linea: lineaInicio, campos });
      campos = [];
      campo = '';
      linea += 1;
      lineaInicio = linea;
    } else {
      campo += c;
    }
  }
  if (campo !== '' || campos.length > 0) {
    campos.push(campo);
    registros.push({ linea: lineaInicio, campos });
  }
  return registros.filter((r) => r.campos.some((v) => v.trim() !== ''));
}

/** Parsea un CSV con cabecera; las claves de cada fila son los encabezados normalizados. */
export function leerCsv(texto: string): Csv {
  const registros = separarRegistros(texto);
  const cabecera = registros.shift();
  if (!cabecera) return { encabezados: [], filas: [] };
  const encabezados = cabecera.campos.map(normalizarEncabezado);
  const filas = registros.map((r) => {
    const valores: Record<string, string> = {};
    encabezados.forEach((nombre, i) => {
      if (nombre) valores[nombre] = (r.campos[i] ?? '').trim();
    });
    return { numero: r.linea, valores };
  });
  return { encabezados, filas };
}

/** Primer valor no vacío entre varios nombres de columna posibles. */
export function columna(valores: Record<string, string>, ...nombres: string[]): string | undefined {
  for (const nombre of nombres) {
    const valor = valores[nombre];
    if (valor !== undefined && valor !== '') return valor;
  }
  return undefined;
}

/** "sí", "si", "x", "1", "true", "verdadero" → true; "no", "0", "false" → false; vacío → undefined. */
export function booleanoCsv(valor: string | undefined): boolean | undefined {
  if (valor === undefined) return undefined;
  const v = normalizarEncabezado(valor);
  if (['si', 's', 'x', '1', 'true', 'verdadero', 'yes'].includes(v)) return true;
  if (['no', 'n', '0', 'false', 'falso'].includes(v)) return false;
  throw new Error(`"${valor}" no es sí/no`);
}

/**
 * Montos como los escribe una planilla chilena: "$ 12.345", "12345", "4201,68", "4.201,68" o
 * "4201.68". Un punto seguido de grupos de exactamente tres dígitos es separador de miles.
 */
export function numeroCsv(valor: string | undefined): number | undefined {
  if (valor === undefined) return undefined;
  let v = valor.replace(/[$\s]/g, '');
  if (v.includes(',')) {
    v = v.replace(/\./g, '').replace(',', '.');
  } else if (/^-?\d{1,3}(\.\d{3})+$/.test(v)) {
    v = v.replace(/\./g, '');
  }
  const n = Number(v);
  if (v === '' || !Number.isFinite(n)) throw new Error(`"${valor}" no es un número`);
  return n;
}

/** Un texto que una planilla tomaría por fórmula (empieza por =, +, -, @, tabulador o retorno). */
const PARECE_FORMULA = /^[=+\-@\t\r]/;

/**
 * Campo de un CSV exportado: entre comillas si hace falta y, si parece una fórmula, con un
 * apóstrofo delante para que Excel o LibreOffice lo muestren como texto (muchos textos vienen de
 * XML de terceros). `sinEscape` quita ese apóstrofo al volver a importar.
 */
export function campoCsv(valor: string): string {
  const seguro = PARECE_FORMULA.test(valor) ? `'${valor}` : valor;
  return /[;"\r\n]/.test(seguro) ? `"${seguro.replace(/"/g, '""')}"` : seguro;
}

export function sinEscape(valor: string | undefined): string | undefined {
  return valor !== undefined && valor.startsWith("'") && PARECE_FORMULA.test(valor.slice(1))
    ? valor.slice(1)
    : valor;
}

/** CSV para Excel en Chile: UTF-8 con BOM, separado por `;`, decimales con coma, CRLF. */
export function escribirCsv(cabecera: string[], filas: string[][]): Buffer {
  const texto = [cabecera, ...filas].map((c) => c.map(campoCsv).join(';')).join('\r\n');
  return Buffer.from(`﻿${texto}\r\n`, 'utf8');
}

/** Número con coma decimal para el CSV; vacío si no hay valor. */
export function numeroCsvSalida(valor: number | bigint | null | undefined): string {
  if (valor === null || valor === undefined) return '';
  return String(Number(valor)).replace('.', ',');
}

/** «05/01/2026», «5-1-2026» o «2026-01-05» → «2026-01-05»; otra cosa, undefined. */
export function fechaDesdeCsv(valor: string | undefined): string | undefined {
  if (!valor) return undefined;
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(valor.trim());
  const iso = dmy
    ? `${dmy[3]}-${dmy[2]!.padStart(2, '0')}-${dmy[1]!.padStart(2, '0')}`
    : /^\d{4}-\d{2}-\d{2}$/.test(valor.trim())
      ? valor.trim()
      : undefined;
  if (!iso) return undefined;
  const d = new Date(`${iso}T00:00:00Z`);
  // `Date` acepta el 31 de febrero (lo pasa a marzo): solo vale si vuelve al mismo día.
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : undefined;
}

/** Fecha de día (AAAA-MM-DD) para el CSV. */
export function fechaCsv(valor: Date | null | undefined): string {
  return valor ? valor.toISOString().slice(0, 10) : '';
}
