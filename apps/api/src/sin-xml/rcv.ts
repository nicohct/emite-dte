import { leerRcvDetalle } from '../registro/rcv-csv';

/**
 * Detalle de ventas del Registro de Compras y Ventas (RCV) para el importador sin XML (ADR-020):
 * lee con el lector del registro (`registro/rcv-csv.ts`, ADR-024) y se queda con los tipos que se
 * guardan como documentos sin XML.
 */

/** Tipos de DTE del registro de ventas que se guardan como documentos sin XML. */
export const TIPOS_SIN_XML = [33, 34, 56, 61] as const;

export interface FilaRcv {
  /** Número de línea en el archivo (la cabecera es la 1). */
  linea: number;
  tipoDte: number;
  folio: number;
  /** AAAA-MM-DD. */
  fechaEmision: string;
  receptorRut: string;
  receptorRazonSocial: string;
  montoExento: number;
  montoNeto: number;
  iva: number;
  montoTotal: number;
  /** La fila con los nombres de columna del archivo. */
  original: Record<string, string>;
}

export interface LecturaRcv {
  filas: FilaRcv[];
  /** Filas que no se pueden usar, con el motivo. */
  errores: Array<{ linea: number; motivo: string }>;
  /** Filas de otros tipos (boletas, resúmenes), que no son documentos sin XML. */
  omitidas: Array<{ linea: number; tipoDte: number }>;
}

export function leerRcvVentas(texto: string): LecturaRcv {
  const { filas, errores } = leerRcvDetalle(texto, 'ventas');
  const resultado: LecturaRcv = { filas: [], errores, omitidas: [] };
  for (const f of filas) {
    if (!(TIPOS_SIN_XML as readonly number[]).includes(f.tipoDte)) {
      resultado.omitidas.push({ linea: f.linea, tipoDte: f.tipoDte });
      continue;
    }
    resultado.filas.push({
      linea: f.linea,
      tipoDte: f.tipoDte,
      folio: f.folio,
      fechaEmision: f.fechaEmision,
      receptorRut: f.rutContraparte,
      receptorRazonSocial: f.razonSocial,
      montoExento: f.montoExento,
      montoNeto: f.montoNeto,
      iva: f.iva,
      montoTotal: f.montoTotal,
      original: f.original,
    });
  }
  return resultado;
}
