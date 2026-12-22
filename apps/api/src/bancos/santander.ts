import { CartolaIlegible, filasCsv, type CartolaLeida, type MovimientoLeido } from './lectores';

/**
 * Cartola de cierre de cuenta corriente de Santander, en sus dos exportaciones de texto:
 *
 * - CSV separado por «;», con cabecera (cuenta, cartola, desde, hasta y los saldos) y una tabla
 *   «Num. Doc.;Fecha;Sucursal;Descripcion;Cargos;Abonos;Saldo Diario». Los montos vienen en
 *   centavos, con signo y relleno de ceros («+0000000123456700» son $1.234.567).
 * - TXT de ancho fijo con la misma información: montos «1.234.567,00» alineados a la derecha bajo
 *   las columnas Cargos, Abonos y Saldos Diarios, y fechas «dd/mm» (el año sale del periodo).
 *
 * En ambas, el saldo diario aparece en el primer movimiento del día y es el saldo al cierre de ese
 * día. Los totales de cargos y abonos de la cabecera no siempre son la suma de los movimientos
 * (el banco suma ahí otras partidas), así que se valida con los saldos: el inicial más los
 * movimientos debe dar el final, y cada saldo diario debe calzar.
 */

export function esSantander(texto: string): 'csv' | 'txt' | null {
  if (
    /CARTOLA CIERRE/i.test(texto) &&
    /;Num\. Doc\.;Fecha;Sucursal;Descripcion;Cargos;Abonos/i.test(texto)
  )
    return 'csv';
  if (/BCO\. SANTANDER/i.test(texto) && /Saldos Diarios/i.test(texto) && /Num\. Doc\./.test(texto))
    return 'txt';
  return null;
}

/** «05/11/2026» → «2026-11-05». */
function isoDeDmy(t: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(t.trim());
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

/** Centavos con signo y ceros a la izquierda → pesos. Null si la celda está vacía. */
function centavos(t: string | undefined, avisos: Set<string>): number | null {
  const s = (t ?? '').trim();
  if (!s) return null;
  if (!/^[+-]?\d+$/.test(s)) throw new CartolaIlegible(`Monto inesperado en la cartola: «${s}».`);
  const n = Number(s);
  if (n % 100 !== 0) avisos.add('La cartola trae centavos; se redondearon a pesos.');
  return Math.round(n / 100);
}

/** «1.234.567,00» → 1234567. */
function pesosTexto(t: string, avisos: Set<string>): number {
  const n = Number(t.replace(/\./g, '').replace(',', '.'));
  if (!Number.isFinite(n)) throw new CartolaIlegible(`Monto inesperado en la cartola: «${t}».`);
  if (!Number.isInteger(n)) avisos.add('La cartola trae centavos; se redondearon a pesos.');
  return Math.round(n);
}

interface Fila {
  fecha: string;
  documento: string | null;
  glosa: string;
  monto: number;
  saldoDiario: number | null;
}

/**
 * Pone el saldo a cada movimiento a partir del inicial y revisa que calce con los saldos diarios y
 * el final que informa el banco.
 */
function cerrar(
  filas: Fila[],
  saldoInicial: number,
  saldoFinal: number,
  avisos: Set<string>,
): CartolaLeida {
  let saldo = saldoInicial;
  const movimientos: MovimientoLeido[] = filas.map((f) => {
    saldo += f.monto;
    return { fecha: f.fecha, glosa: f.glosa, documento: f.documento, monto: f.monto, saldo };
  });
  // El saldo diario va en la primera fila del día y vale el saldo al cierre del día.
  const cierreDelDia = new Map<string, number>();
  for (const m of movimientos) cierreDelDia.set(m.fecha, m.saldo!);
  const descuadres = filas.filter(
    (f) => f.saldoDiario !== null && f.saldoDiario !== cierreDelDia.get(f.fecha),
  );
  if (descuadres.length || saldo !== saldoFinal) {
    avisos.add(
      'Los saldos de la cartola no cuadran con sus movimientos: revise que el archivo esté completo.',
    );
  }
  return {
    formato: 'santander',
    movimientos,
    saldoInicial,
    saldoFinal,
    avisos: [...avisos],
  };
}

function documento(t: string): string | null {
  const s = t.trim().replace(/^0+/, '');
  return s ? s : null;
}

export function leerSantanderCsv(texto: string): CartolaLeida {
  const filas = filasCsv(texto).map((f) => f.map((c) => c.trim()));
  const avisos = new Set<string>();
  const iSaldos = filas.findIndex((f) => f[1] === 'Saldo Inicial($)');
  if (iSaldos < 0 || !filas[iSaldos + 1]) {
    throw new CartolaIlegible('La cartola de Santander no trae la fila de saldos.');
  }
  const saldoInicial = centavos(filas[iSaldos + 1]![1], avisos);
  const saldoFinal = centavos(filas[iSaldos + 1]![4], avisos);
  if (saldoInicial === null || saldoFinal === null) {
    throw new CartolaIlegible('La cartola de Santander no trae el saldo inicial y el final.');
  }
  const movs: Fila[] = [];
  for (const f of filas) {
    const fecha = f.length >= 8 ? isoDeDmy(f[2] ?? '') : null;
    if (!fecha) continue;
    const cargo = centavos(f[5], avisos) ?? 0;
    const abono = centavos(f[6], avisos) ?? 0;
    movs.push({
      fecha,
      documento: documento(f[1] ?? ''),
      glosa: (f[4] ?? '').replace(/\s+/g, ' ').trim(),
      monto: abono - cargo,
      saldoDiario: centavos(f[7], avisos),
    });
  }
  if (!movs.length) throw new CartolaIlegible('La cartola de Santander no trae movimientos.');
  return cerrar(movs, saldoInicial, saldoFinal, avisos);
}

const NUMERO = /\d{1,3}(?:\.\d{3})*,\d{2}/g;

/** -1 si justo antes del número (salvo espacios) hay un signo menos. */
function negativoAntes(linea: string, inicio: number): number {
  return /-\s*$/.test(linea.slice(Math.max(0, inicio - 4), inicio)) ? -1 : 1;
}

export function leerSantanderTxt(texto: string): CartolaLeida {
  const lineas = texto.replace(/\r\n?/g, '\n').split('\n');
  const avisos = new Set<string>();
  const iPeriodo = lineas.findIndex((l) => /Cartola\s+Desde\s+Hasta/.test(l));
  const periodo = iPeriodo >= 0 ? (lineas[iPeriodo + 1] ?? '').match(/\d{2}\/\d{2}\/\d{4}/g) : null;
  if (!periodo || periodo.length < 2) {
    throw new CartolaIlegible('La cartola de Santander no trae el periodo (desde y hasta).');
  }
  const desde = isoDeDmy(periodo[0]!)!;
  const hasta = isoDeDmy(periodo[1]!)!;
  const iSaldos = lineas.findIndex((l) => /Saldo Inicial\(\$\)/.test(l));
  const saldos = iSaldos >= 0 ? (lineas[iSaldos + 1] ?? '').match(NUMERO) : null;
  if (!saldos || saldos.length < 4) {
    throw new CartolaIlegible('La cartola de Santander no trae la fila de saldos.');
  }
  // El saldo inicial o el final pueden ser negativos (sobregiro): el signo va antes del número.
  const lineaSaldos = lineas[iSaldos + 1]!;
  const valores = [...lineaSaldos.matchAll(NUMERO)].map(
    (n) => negativoAntes(lineaSaldos, n.index!) * pesosTexto(n[0], avisos),
  );
  const saldoInicial = valores[0]!;
  const saldoFinal = valores[3]!;

  const encabezado = lineas.find((l) => l.startsWith('Num. Doc.'));
  if (!encabezado)
    throw new CartolaIlegible('La cartola de Santander no trae la tabla de movimientos.');
  const finCargos = encabezado.indexOf('Abonos');
  const finAbonos = encabezado.indexOf('Saldos Diarios') + 'Saldos Diarios'.length;
  const inicioGlosa = encabezado.indexOf('Descripcion');
  const inicioCargos = encabezado.indexOf('Cargos');

  const movs: Fila[] = [];
  for (const l of lineas) {
    const m = /^\s*(\d+)\s+(\d{2})\/(\d{2})\s/.exec(l);
    if (!m) continue;
    const [dia, mes] = [m[2]!, m[3]!];
    // Una cartola de diciembre a enero cruza el año: el mes decide cuál de los dos es.
    const anio = mes >= desde.slice(5, 7) ? desde.slice(0, 4) : hasta.slice(0, 4);
    const numeros = [...l.matchAll(NUMERO)].map((n) => ({
      valor: negativoAntes(l, n.index!) * pesosTexto(n[0], avisos),
      fin: n.index! + n[0].length,
    }));
    if (!numeros.length) continue;
    const [primero, segundo] = numeros;
    // Los montos van alineados a la derecha: un cargo termina antes del fin del título «Abonos».
    const esCargo = primero!.fin <= finCargos + 'Abonos'.length;
    const saldoDiario =
      segundo && segundo.fin > finAbonos - 'Saldos Diarios'.length ? segundo.valor : null;
    movs.push({
      fecha: `${anio}-${mes}-${dia}`,
      documento: documento(m[1]!),
      glosa: l.slice(inicioGlosa, inicioCargos).replace(/\s+/g, ' ').trim(),
      monto: esCargo ? -Math.abs(primero!.valor) : Math.abs(primero!.valor),
      saldoDiario,
    });
  }
  if (!movs.length) throw new CartolaIlegible('La cartola de Santander no trae movimientos.');
  return cerrar(movs, saldoInicial, saldoFinal, avisos);
}
