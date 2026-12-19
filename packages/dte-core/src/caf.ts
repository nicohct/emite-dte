import type { TipoDte } from '@emite-dte/shared';
import { esTipoDte } from '@emite-dte/shared';
import { devlas, type CafLib } from './devlas';

export interface CafCargado {
  /** Instancia de la librería; sólo la usa dte-core. */
  readonly lib: CafLib;
  readonly rutEmisor: string;
  readonly tipo: TipoDte;
  readonly folioDesde: number;
  readonly folioHasta: number;
  readonly fechaAutorizacion: string | null;
  /** IDK 100 identifica los CAF del ambiente de certificación (Maullin). */
  readonly esCertificacion: boolean;
}

export class CafInvalidoError extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = 'CafInvalidoError';
  }
}

/** Parsea un archivo CAF del SII. Contiene una llave privada: no registrar su contenido. */
export function cargarCaf(xml: string): CafCargado {
  const lib = new devlas.CAF(xml);
  const tipo = lib.getTipoDTE();
  if (!esTipoDte(tipo)) throw new CafInvalidoError(`Tipo de DTE no soportado en el CAF: ${tipo}`);
  return {
    lib,
    rutEmisor: lib.getRutEmisor(),
    tipo,
    folioDesde: lib.getFolioDesde(),
    folioHasta: lib.getFolioHasta(),
    fechaAutorizacion: lib.getFechaAutorizacion(),
    esCertificacion: lib.esCertificacion(),
  };
}

export function cafCubreFolio(caf: CafCargado, folio: number): boolean {
  return folio >= caf.folioDesde && folio <= caf.folioHasta;
}

/** Meses transcurridos desde la autorización; el SII repara timbres con CAF muy antiguos. */
export function mesesDesdeAutorizacion(caf: CafCargado, ahora: Date = new Date()): number | null {
  if (!caf.fechaAutorizacion) return null;
  const autorizado = new Date(`${caf.fechaAutorizacion}T00:00:00`);
  return (
    (ahora.getFullYear() - autorizado.getFullYear()) * 12 +
    (ahora.getMonth() - autorizado.getMonth())
  );
}
