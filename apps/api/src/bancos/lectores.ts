import { createHash } from 'node:crypto';
import ExcelJS from 'exceljs';
import { unzipSync, zipSync } from 'fflate';
import { decodificarCsv } from '../comun/csv';
import {
  CifradoNoSoportado,
  ClaveIncorrecta,
  descifrarOffice,
  esOfficeCifrado,
} from './office-cifrado';
import { esSantander, leerSantanderCsv, leerSantanderTxt } from './santander';

/**
 * Lectores de cartolas. Los bancos no documentan sus formatos, así que en vez de
 * un lector por banco hay tres: MT940 (estándar SWIFT, lo entrega BCI y otros), una tabla en CSV o
 * Excel cuyas columnas se reconocen por su nombre (Fecha, Descripción, Cargos, Abonos, Saldo y sus
 * variantes) y la plantilla genérica de la aplicación (fecha, glosa, cargo, abono, documento, saldo),
 * que es un caso de la tabla. Todo es puro: recibe bytes y devuelve movimientos.
 */

export interface MovimientoLeido {
  /** AAAA-MM-DD. */
  fecha: string;
  glosa: string;
  documento: string | null;
  /** Abono positivo, cargo negativo, en pesos. */
  monto: number;
  /** Saldo después del movimiento, si el archivo lo trae. */
  saldo: number | null;
}

export interface CartolaLeida {
  formato: 'mt940' | 'tabla' | 'santander' | 'columnas';
  movimientos: MovimientoLeido[];
  /** Saldos que informa el archivo (MT940 los trae; una tabla con columna saldo, se deducen). */
  saldoInicial: number | null;
  saldoFinal: number | null;
  avisos: string[];
  /** La clave con que se abrió un Excel protegido; nunca va en una respuesta. */
  claveUsada?: string;
}

export class CartolaIlegible extends Error {
  /** `CARTOLA_SIN_COLUMNAS` cuando no se reconocen las columnas y hay que elegirlas a mano. */
  constructor(
    message: string,
    readonly codigo = 'CARTOLA_ILEGIBLE',
  ) {
    super(message);
  }
}

const DIA = 86_400_000;

/** «Cargos (CLP)», «N° Documento» → «cargos», «n documento». */
export function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\(.*?\)|\$|clp/g, ' ')
    .replace(/[°º.:#/_-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Monto escrito como lo exportan los bancos: «$ 1.234.567», «-1.234», «(1.234)», «1.234,50»,
 * «1234.5». Devuelve pesos enteros o null si no es un número.
 */
export function leerMonto(valor: unknown): number | null {
  if (typeof valor === 'number') return Number.isFinite(valor) ? Math.round(valor) : null;
  if (valor === null || valor === undefined) return null;
  let t = String(valor).trim();
  if (!t) return null;
  const negativo = /^\(.*\)$/.test(t) || t.includes('-');
  t = t.replace(/[^\d.,]/g, '');
  if (!t || !/\d/.test(t)) return null;
  const coma = t.lastIndexOf(',');
  const punto = t.lastIndexOf('.');
  if (coma >= 0 && punto >= 0) {
    // El último separador es el decimal.
    t = coma > punto ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  } else if (coma >= 0) {
    // «1,5» es decimal; «1,234» o «1,234,567» son miles.
    t = /,\d{3}(,|$)/.test(t) && !/,\d{1,2}$/.test(t) ? t.replace(/,/g, '') : t.replace(',', '.');
  } else if (punto >= 0) {
    // En Chile el punto es de miles: «1.234» son mil doscientos treinta y cuatro.
    t = /\.\d{3}(\.|$)/.test(t) ? t.replace(/\./g, '') : t;
  }
  const n = Number(t);
  if (!Number.isFinite(n)) return null;
  return Math.round(negativo ? -n : n);
}

/**
 * Fecha como la exportan los bancos: «15/12/2026», «15-12-2026», «15.12.26», «2026-12-15», una
 * fecha de Excel (Date o número de serie). Devuelve AAAA-MM-DD o null.
 */
export function leerFecha(valor: unknown, orden: OrdenFecha = 'dma'): string | null {
  if (valor instanceof Date) {
    return Number.isNaN(valor.getTime()) ? null : valor.toISOString().slice(0, 10);
  }
  if (typeof valor === 'number' && valor > 20000 && valor < 80000) {
    // Serie de Excel: días desde 1899-12-30.
    return new Date(Date.UTC(1899, 11, 30) + Math.round(valor) * DIA).toISOString().slice(0, 10);
  }
  if (typeof valor !== 'string') return null;
  const t = valor.trim();
  let a: number, m: number, d: number;
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(t);
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})\b/.exec(t);
  if (iso) [a, m, d] = [+iso[1]!, +iso[2]!, +iso[3]!];
  else if (dmy) {
    // Día y mes según el orden del banco: casi todos en Chile usan día/mes/año.
    [d, m] = orden === 'mda' ? [+dmy[2]!, +dmy[1]!] : [+dmy[1]!, +dmy[2]!];
    a = dmy[3]!.length === 2 ? 2000 + +dmy[3]! : +dmy[3]!;
  } else return null;
  const f = new Date(Date.UTC(a, m - 1, d));
  if (f.getUTCFullYear() !== a || f.getUTCMonth() !== m - 1 || f.getUTCDate() !== d) return null;
  return f.toISOString().slice(0, 10);
}

export type Rol = 'fecha' | 'glosa' | 'documento' | 'cargo' | 'abono' | 'monto' | 'saldo';

export type OrdenFecha = 'dma' | 'mda';

/**
 * Columnas de una cartola, detectadas por su nombre o elegidas por el usuario para un banco sin
 * lector propio. Índices desde 0; `filaEncabezado` -1 si el archivo no trae títulos.
 */
export interface MapeoCartola {
  filaEncabezado: number;
  columnas: Partial<Record<Rol, number>>;
  /** Orden de día y mes cuando la fecha viene como «03/04/2026». */
  fechas: OrdenFecha;
  /** Montos en centavos (sin separador decimal), como el CSV de algunos bancos. */
  centavos: boolean;
  /** En una sola columna de monto, los cargos vienen positivos y los abonos negativos. */
  invertirSigno: boolean;
}

/** Nombres de columna que usan los bancos chilenos para cada dato, ya normalizados. */
const SINONIMOS: Record<Rol, string[]> = {
  fecha: [
    'fecha',
    'fecha movimiento',
    'fecha operacion',
    'fecha contable',
    'fecha transaccion',
    'fec',
    'dia',
  ],
  glosa: [
    'glosa',
    'descripcion',
    'detalle',
    'concepto',
    'descripcion movimiento',
    'movimiento',
    'transaccion',
    'descripcion operacion',
    'detalle movimiento',
    'detalle de movimiento',
    'detalle transaccion',
  ],
  documento: [
    'documento',
    'n documento',
    'nro documento',
    'numero documento',
    'num documento',
    'n doc',
    'nro doc',
    'n operacion',
    'nro operacion',
    'numero operacion',
    'serial',
    'n serie',
    'docto',
    'docto nro',
    'nro docto',
    'n docto',
  ],
  cargo: [
    'cargo',
    'cargos',
    'cheques y otros cargos',
    'cheque o cargo',
    'cheques o cargos',
    'cheques y cargos',
    'giros y cargos',
    'debito',
    'debitos',
    'debe',
    'monto cargo',
    'egreso',
    'egresos',
  ],
  abono: [
    'abono',
    'abonos',
    'depositos y otros abonos',
    'deposito o abono',
    'depositos o abonos',
    'depositos y abonos',
    'credito',
    'creditos',
    'haber',
    'monto abono',
    'ingreso',
    'ingresos',
  ],
  monto: ['monto', 'importe', 'valor', 'monto movimiento'],
  saldo: ['saldo', 'saldo diario', 'saldo contable', 'saldo disponible', 'saldo final'],
};

function rolDe(encabezado: string): Rol | null {
  const n = normalizar(encabezado);
  if (!n) return null;
  for (const rol of Object.keys(SINONIMOS) as Rol[]) {
    if (SINONIMOS[rol].includes(n)) return rol;
  }
  // «Fecha de la operación», «Saldo ($)»: por la primera palabra, sólo para las inequívocas.
  if (n.startsWith('fecha')) return 'fecha';
  if (n.startsWith('saldo')) return 'saldo';
  return null;
}

/**
 * Busca la fila de encabezados en las primeras 40 (los bancos ponen antes el nombre del titular, la
 * cuenta y el periodo) y reconoce sus columnas por el nombre. Null si no la encuentra.
 */
export function detectarColumnas(filas: unknown[][]): MapeoCartola | null {
  for (let i = 0; i < Math.min(filas.length, 40); i++) {
    const roles: Partial<Record<Rol, number>> = {};
    filas[i]!.forEach((celda, j) => {
      const rol = typeof celda === 'string' ? rolDe(celda) : null;
      if (rol && roles[rol] === undefined) roles[rol] = j;
    });
    if (
      roles.fecha !== undefined &&
      (roles.monto !== undefined || roles.cargo !== undefined || roles.abono !== undefined)
    ) {
      return {
        filaEncabezado: i,
        columnas: roles,
        fechas: 'dma',
        centavos: false,
        invertirSigno: false,
      };
    }
  }
  return null;
}

/** Una tabla (filas de celdas) a movimientos, con columnas reconocidas por su nombre. */
export function leerTabla(filas: unknown[][]): CartolaLeida {
  const mapeo = detectarColumnas(filas);
  if (!mapeo) {
    throw new CartolaIlegible(
      'No reconocí las columnas de la cartola: elija cuál es la fecha, la glosa y los montos.',
      'CARTOLA_SIN_COLUMNAS',
    );
  }
  return leerConColumnas(filas, mapeo, 'tabla');
}

/** Lee una tabla con columnas ya conocidas: detectadas o elegidas por el usuario. */
export function leerConColumnas(
  filas: unknown[][],
  mapeo: MapeoCartola,
  formato: 'tabla' | 'columnas' = 'columnas',
): CartolaLeida {
  const { columnas } = mapeo;
  const cabecera = mapeo.filaEncabezado;
  const monto = (v: unknown) => {
    const n = leerMonto(v);
    return n === null ? null : mapeo.centavos ? Math.round(n / 100) : n;
  };
  const avisos: string[] = [];
  const movimientos: MovimientoLeido[] = [];
  let omitidas = 0;
  for (const fila of filas.slice(cabecera + 1)) {
    const celda = (rol: Rol) => (columnas[rol] === undefined ? undefined : fila[columnas[rol]!]);
    const fecha = leerFecha(celda('fecha'), mapeo.fechas);
    if (!fecha) {
      // Totales, líneas en blanco o el pie del banco.
      if (fila.some((c) => c !== null && c !== undefined && String(c).trim() !== '')) omitidas++;
      continue;
    }
    let importe: number | null;
    if (columnas.monto !== undefined) {
      importe = monto(celda('monto'));
      if (importe !== null && mapeo.invertirSigno) importe = -importe;
    } else {
      const cargo = Math.abs(monto(celda('cargo')) ?? 0);
      const abono = Math.abs(monto(celda('abono')) ?? 0);
      importe = abono - cargo;
    }
    if (!importe) {
      omitidas++;
      continue;
    }
    const glosa = String(celda('glosa') ?? '')
      .replace(/\s+/g, ' ')
      .trim();
    const doc = celda('documento');
    movimientos.push({
      fecha,
      glosa: glosa.slice(0, 300) || '(sin glosa)',
      // Banco de Chile rellena con ceros el número de documento cuando no hay.
      documento:
        doc === undefined || doc === null || /^0*$/.test(String(doc).trim())
          ? null
          : String(doc).trim().slice(0, 60),
      monto: importe,
      saldo: monto(celda('saldo')),
    });
  }
  if (omitidas > 0) {
    avisos.push(
      `${omitidas} fila(s) sin fecha o sin monto se saltaron (totales, líneas en blanco o el pie del banco).`,
    );
  }
  if (movimientos.length === 0) throw new CartolaIlegible('La cartola no tiene movimientos.');
  const saldos = deducirSaldos(movimientos);
  if (saldos.avisos) avisos.push(...saldos.avisos);
  return {
    formato,
    movimientos: saldos.ordenados,
    saldoInicial: saldos.saldoInicial,
    saldoFinal: saldos.saldoFinal,
    avisos,
  };
}

/**
 * Con columna de saldo, revisa que cada saldo sea el anterior más el movimiento, en el orden del
 * archivo o al revés (hay bancos que ponen lo más reciente arriba), y deduce los saldos inicial y
 * final. Devuelve los movimientos del más antiguo al más nuevo.
 */
export function deducirSaldos(movs: MovimientoLeido[]): {
  ordenados: MovimientoLeido[];
  saldoInicial: number | null;
  saldoFinal: number | null;
  cuadra: boolean | null;
  avisos?: string[];
} {
  const descendente = movs.length > 1 && movs[0]!.fecha > movs[movs.length - 1]!.fecha;
  const ordenados = descendente ? [...movs].reverse() : [...movs];
  if (!ordenados.every((m) => m.saldo !== null)) {
    return { ordenados, saldoInicial: null, saldoFinal: null, cuadra: null };
  }
  const cuadraEn = (lista: MovimientoLeido[]) =>
    lista.every((m, i) => i === 0 || lista[i - 1]!.saldo! + m.monto === m.saldo);
  let lista = ordenados;
  if (!cuadraEn(lista) && cuadraEn([...lista].reverse())) lista = [...lista].reverse();
  const cuadra = cuadraEn(lista);
  return {
    ordenados: lista,
    saldoInicial: lista[0]!.saldo! - lista[0]!.monto,
    saldoFinal: lista[lista.length - 1]!.saldo!,
    cuadra,
    avisos: cuadra
      ? undefined
      : [
          'Los saldos de la cartola no cuadran con sus movimientos: revise que el archivo esté completo.',
        ],
  };
}

/** MT940: :60F: saldo inicial, :61: movimiento (con :86: de glosa), :62F: saldo final. */
export function leerMt940(texto: string): CartolaLeida {
  const montoMt = (s: string) => Math.round(Number(s.replace(',', '.')));
  const fechaMt = (s: string) => {
    const a = 2000 + Number(s.slice(0, 2));
    return leerFecha(`${a}-${s.slice(2, 4)}-${s.slice(4, 6)}`);
  };
  // Une las líneas que continúan un campo (no empiezan con «:XX:»).
  const campos: Array<[string, string]> = [];
  for (const linea of texto.replace(/\r/g, '').split('\n')) {
    const m = /^:(\d{2}[A-Z]?):(.*)$/.exec(linea);
    if (m) campos.push([m[1]!, m[2]!]);
    else if (campos.length && linea.trim() && linea.trim() !== '-') {
      campos[campos.length - 1]![1] += ` ${linea.trim()}`;
    }
  }
  let saldoInicial: number | null = null;
  let saldoFinal: number | null = null;
  const movimientos: MovimientoLeido[] = [];
  for (const [etiqueta, valor] of campos) {
    if (etiqueta === '60F' || etiqueta === '60M') {
      const m = /^([CD])(\d{6})[A-Z]{3}([\d,]+)/.exec(valor);
      if (m && saldoInicial === null) saldoInicial = (m[1] === 'D' ? -1 : 1) * montoMt(m[3]!);
    } else if (etiqueta === '62F' || etiqueta === '62M') {
      const m = /^([CD])(\d{6})[A-Z]{3}([\d,]+)/.exec(valor);
      if (m) saldoFinal = (m[1] === 'D' ? -1 : 1) * montoMt(m[3]!);
    } else if (etiqueta === '61') {
      // AAMMDD [MMDD] (R)C|D [letra de moneda] monto N/F + código + referencia.
      const m =
        /^(\d{6})(\d{4})?(R?[CD])[A-Z]?([\d,]+)[NFS][A-Z0-9]{3}([^/\s]*)(?:\/\/(\S*))?(.*)$/.exec(
          valor,
        );
      const fecha = m ? fechaMt(m[1]!) : null;
      if (!m || !fecha) continue;
      const signo = m[3] === 'C' || m[3] === 'RD' ? 1 : -1;
      const referencia = m[5] && m[5] !== 'NONREF' ? m[5] : (m[6] ?? null);
      movimientos.push({
        fecha,
        glosa: m[7]?.trim() || '(sin glosa)',
        documento: referencia ? referencia.slice(0, 60) : null,
        monto: signo * montoMt(m[4]!),
        saldo: null,
      });
    } else if (etiqueta === '86' && movimientos.length) {
      const ultimo = movimientos[movimientos.length - 1]!;
      const info = valor.replace(/\s+/g, ' ').trim();
      ultimo.glosa = (ultimo.glosa === '(sin glosa)' ? info : `${ultimo.glosa} ${info}`).slice(
        0,
        300,
      );
    }
  }
  if (movimientos.length === 0)
    throw new CartolaIlegible('El archivo MT940 no tiene movimientos (:61:).');
  const avisos: string[] = [];
  if (saldoInicial !== null && saldoFinal !== null) {
    const suma = movimientos.reduce((s, m) => s + m.monto, 0);
    if (saldoInicial + suma !== saldoFinal) {
      avisos.push(
        'El saldo final del MT940 no es el inicial más los movimientos: revise que el archivo esté completo.',
      );
    }
  }
  return { formato: 'mt940', movimientos, saldoInicial, saldoFinal, avisos };
}

/** Separa un CSV en filas y celdas, con el separador más frecuente (; , o tabulación) y comillas. */
export function filasCsv(texto: string): string[][] {
  const lineas = texto.replace(/\r\n?/g, '\n').split('\n');
  const muestra = lineas.slice(0, 40).join('\n');
  const separador = [';', ',', '\t'].sort(
    (a, b) => muestra.split(b).length - muestra.split(a).length,
  )[0]!;
  const filas: string[][] = [];
  let fila: string[] = [];
  let celda = '';
  let comillas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]!;
    if (comillas) {
      if (c === '"' && texto[i + 1] === '"') {
        celda += '"';
        i++;
      } else if (c === '"') comillas = false;
      else celda += c;
    } else if (c === '"') comillas = true;
    else if (c === separador) {
      fila.push(celda);
      celda = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && texto[i + 1] === '\n') i++;
      fila.push(celda);
      filas.push(fila);
      fila = [];
      celda = '';
    } else celda += c;
  }
  if (celda || fila.length) {
    fila.push(celda);
    filas.push(fila);
  }
  return filas;
}

/** Valor de una celda de Excel: fecha, número o texto (con fórmulas y texto enriquecido resueltos). */
function valorExcel(v: ExcelJS.CellValue): unknown {
  if (v === null || v === undefined) return null;
  if (v instanceof Date || typeof v === 'number' || typeof v === 'string') return v;
  if (typeof v === 'object') {
    if ('result' in v) return valorExcel(v.result as ExcelJS.CellValue);
    if ('richText' in v) return v.richText.map((t) => t.text).join('');
    if ('text' in v) return String(v.text);
  }
  return String(v);
}

/** Límites de un .xlsx descomprimido: una cartola de un año pesa unos cientos de KB. */
export const LIMITES_XLSX = { entradas: 500, porArchivo: 40_000_000, total: 80_000_000 };

/**
 * Descomprime el .xlsx con fflate, que no pasa del tamaño declarado de cada entrada, y lo vuelve a
 * empaquetar sin compresión para ExcelJS. Así un archivo de 5 MB que se infla a varios GB (bomba
 * de ZIP) se rechaza antes de llenar la memoria.
 */
export function xlsxAcotado(bytes: Buffer): Buffer {
  let entradas = 0;
  let total = 0;
  let extraidos: Record<string, Uint8Array>;
  try {
    extraidos = unzipSync(new Uint8Array(bytes), {
      filter: (f) => {
        entradas += 1;
        total += f.originalSize;
        if (entradas > LIMITES_XLSX.entradas) throw new Error('demasiadas entradas');
        if (f.originalSize > LIMITES_XLSX.porArchivo || total > LIMITES_XLSX.total) {
          throw new Error('demasiado grande');
        }
        if (f.compression !== 0 && f.compression !== 8) throw new Error('compresión');
        return true;
      },
    });
  } catch {
    throw new CartolaIlegible(
      'No se pudo abrir el Excel: está dañado o es demasiado grande descomprimido.',
    );
  }
  return Buffer.from(zipSync(extraidos, { level: 0 }));
}

/** Celdas de un Excel (.xlsx), primera hoja. */
async function filasExcel(bytes: Buffer): Promise<unknown[][]> {
  const libro = new ExcelJS.Workbook();
  const acotado = xlsxAcotado(bytes);
  try {
    await libro.xlsx.load(acotado as unknown as ArrayBuffer);
  } catch {
    throw new CartolaIlegible(
      'No se pudo abrir el Excel. Si es un .xls antiguo, guárdelo como .xlsx o CSV.',
    );
  }
  const hoja = libro.worksheets[0];
  if (!hoja) throw new CartolaIlegible('El Excel no tiene hojas.');
  const filas: unknown[][] = [];
  hoja.eachRow({ includeEmpty: false }, (row) => {
    const valores = row.values as ExcelJS.CellValue[];
    filas.push(valores.slice(1).map(valorExcel));
  });
  return filas;
}

/**
 * Lo que trae el archivo: el formato de un lector propio (MT940, Santander), o las filas de una
 * tabla (Excel o CSV) para leerlas por columnas.
 */
export async function abrirArchivo(
  bytes: Buffer,
  nombre: string,
  claves: string[] = [],
): Promise<{
  propio: 'mt940' | 'santander' | null;
  texto: string | null;
  filas: unknown[][];
  claveUsada?: string;
}> {
  if (bytes.length === 0) throw new CartolaIlegible('El archivo está vacío.');
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    return { propio: null, texto: null, filas: await filasExcel(bytes) };
  }
  if (esOfficeCifrado(bytes)) {
    // Excel con clave: se prueban las claves en memoria (la escrita, la guardada y las del RUT).
    for (const clave of claves) {
      try {
        const xlsx = descifrarOffice(bytes, clave);
        return { propio: null, texto: null, filas: await filasExcel(xlsx), claveUsada: clave };
      } catch (e) {
        if (e instanceof ClaveIncorrecta) continue;
        if (e instanceof CifradoNoSoportado) {
          throw new CartolaIlegible(
            'Este Excel usa una protección antigua que no se puede abrir: quítele la clave en Excel o guárdelo como CSV.',
          );
        }
        throw e;
      }
    }
    throw new CartolaIlegible(
      claves.length
        ? 'El archivo tiene clave y no se abrió con las claves probadas: escriba la clave del archivo.'
        : 'El archivo tiene clave: escriba la clave del archivo.',
      'CARTOLA_CON_CLAVE',
    );
  }
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) {
    throw new CartolaIlegible('Los .xls antiguos no se leen: guarde la cartola como .xlsx o CSV.');
  }
  const texto = decodificarCsv(bytes);
  if (esSantander(texto)) return { propio: 'santander', texto, filas: [] };
  if (/\.ca4$/i.test(nombre)) {
    throw new CartolaIlegible(
      'El formato CA4 de Santander todavía no se lee: descargue la cartola en CSV o TXT.',
    );
  }
  if ((/(^|\n):20:/.test(texto) && /(^|\n):61:/.test(texto)) || /\.(sta|mt940)$/i.test(nombre)) {
    return { propio: 'mt940', texto, filas: [] };
  }
  return { propio: null, texto, filas: filasCsv(texto) };
}

/**
 * Lee una cartola desde sus bytes. Primero los lectores propios (MT940, Santander); si no, una
 * tabla con las columnas guardadas para la cuenta (`mapeo`) o reconocidas por su nombre.
 */
export async function leerCartola(
  bytes: Buffer,
  nombre: string,
  mapeo?: MapeoCartola | null,
  claves: string[] = [],
): Promise<CartolaLeida> {
  const a = await abrirArchivo(bytes, nombre, claves);
  if (a.propio === 'santander') {
    return esSantander(a.texto!) === 'csv'
      ? leerSantanderCsv(a.texto!)
      : leerSantanderTxt(a.texto!);
  }
  if (a.propio === 'mt940') return leerMt940(a.texto!);
  const leida = mapeo ? leerConColumnas(a.filas, mapeo) : leerTabla(a.filas);
  return a.claveUsada ? { ...leida, claveUsada: a.claveUsada } : leida;
}

/** Las primeras filas de una tabla como texto corto, para elegir columnas a mano. */
export function muestraDeFilas(filas: unknown[][], max = 25): string[][] {
  const texto = (v: unknown) =>
    v instanceof Date
      ? v.toISOString().slice(0, 10)
      : v === null || v === undefined
        ? ''
        : String(v);
  return filas
    .slice(0, max)
    .map((f) => f.slice(0, 20).map((c) => texto(c).replace(/\s+/g, ' ').trim().slice(0, 40)));
}

/**
 * Huella de un movimiento para no repetirlo entre cartolas de la misma cuenta. `orden` distingue
 * movimientos idénticos el mismo día (dos transferencias iguales a la misma persona).
 */
export function huella(cuentaId: string, m: MovimientoLeido, orden: number): string {
  const glosa = normalizar(m.glosa).replace(/\s/g, '');
  return createHash('sha256')
    .update([cuentaId, m.fecha, m.monto, glosa, m.documento ?? '', orden].join('|'))
    .digest('hex');
}

/** Huellas de una cartola: el orden cuenta los idénticos del día dentro del mismo archivo. */
export function huellas(cuentaId: string, movs: MovimientoLeido[]): string[] {
  const vistos = new Map<string, number>();
  return movs.map((m) => {
    const clave = [m.fecha, m.monto, normalizar(m.glosa), m.documento ?? ''].join('|');
    const n = vistos.get(clave) ?? 0;
    vistos.set(clave, n + 1);
    return huella(cuentaId, m, n);
  });
}
