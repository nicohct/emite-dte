import type { Ambiente } from './tipos';

/** Hosts del SII por ambiente. Las boletas en producción van por la API REST (api.sii.cl). */
export const HOSTS_SII: Record<Ambiente, { dte: string; boletas: string }> = {
  certificacion: { dte: 'https://maullin.sii.cl', boletas: 'https://maullin.sii.cl' },
  produccion: { dte: 'https://palena.sii.cl', boletas: 'https://api.sii.cl' },
};

export type EstadoEnvioSii =
  | 'EPR' // envío procesado
  | 'RPR' // aceptado con reparos
  | 'RCT' // rechazado
  | 'RCH' // rechazado por error de carátula o contenido
  | 'RSC' // rechazado por esquema
  | 'RFR' // rechazado por firma
  | 'RCR' // rechazado por carátula
  | 'SOK' // esquema validado, en proceso
  | 'CRT' // carátula ok, en proceso
  | 'FOK' // firma ok, en proceso
  | 'DESCONOCIDO';

export interface ResultadoEnvio {
  trackId: string;
  /** Respuesta cruda del SII, se guarda tal cual para auditoría. */
  respuesta: string;
}

/** Cuántos documentos de cada tipo trajo el sobre y qué hizo el SII con ellos (`RESP_BODY`). */
export interface EstadisticaEnvio {
  tipoDte: number;
  informados: number;
  aceptados: number;
  rechazados: number;
  reparos: number;
}

export interface EstadoEnvio {
  estado: EstadoEnvioSii;
  glosa: string;
  respuesta: string;
  /**
   * Estadística por tipo de documento. «EPR» es el estado del **sobre**: un sobre procesado puede
   * traer documentos rechazados (p. ej. CAF vencido). Sin ella no se puede saber.
   */
  estadisticas?: EstadisticaEnvio[];
}

/** Estado de un documento según QueryEstDte (consulta con los datos reales del DTE). */
export interface EstadoDocumento {
  /** DOK, DNK, FAU, FNA, FAN, EMP, TMD, TMC, MMD, MMC, AND, ANC… o DESCONOCIDO. */
  estado: string;
  glosa: string;
  /** true: el SII tiene el documento; false: no lo recibió o no lo autorizó; null: no se pudo saber. */
  recibido: boolean | null;
  respuesta: string;
}

export interface ConsultaDocumento {
  rutEmisor: string;
  rutReceptor: string;
  tipoDte: number;
  folio: number;
  /** AAAA-MM-DD. */
  fechaEmision: string;
  montoTotal: number;
}

/**
 * Lo único que el dominio sabe del SII. Implementaciones: directa (@devlas/dte-sii contra
 * Maullin/Palena/api.sii.cl) e intermediaria (un proveedor certificado), intercambiables.
 */
export interface SiiGateway {
  readonly ambiente: Ambiente;
  /** Sube un sobre EnvioDTE o EnvioBOLETA ya firmado. Devuelve el TrackID. */
  enviarSobre(sobreXml: string, rutEmisor: string, rutEnvia: string): Promise<ResultadoEnvio>;
  /** Consulta el estado de un envío por TrackID. */
  consultarEnvio(trackId: string, rutEmisor: string): Promise<EstadoEnvio>;
  /** Consulta un documento con sus datos reales (QueryEstDte): si el SII lo tiene y si coinciden. */
  consultarDocumento(consulta: ConsultaDocumento): Promise<EstadoDocumento>;
}
