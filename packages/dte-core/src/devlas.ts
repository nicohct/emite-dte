/**
 * Acceso tipado a @devlas/dte-sii (CommonJS). La librería trae un dte-sii.d.ts desactualizado en
 * varias firmas (constructores de EnvioDTE y EnviadorSII), así que aquí se declara SOLO lo que
 * este paquete usa, verificado contra el código fuente de la versión instalada (2.42.x).
 * Nadie fuera de dte-core importa la librería.
 */

export interface CertificadoLib {
  rut: string;
  nombre: string;
  getPrivateKeyPem(): string;
  getCertificatePem(): string;
}

export interface CafLib {
  getRutEmisor(): string;
  getTipoDTE(): number;
  getFolioDesde(): number;
  getFolioHasta(): number;
  getIDK(): number;
  esCertificacion(): boolean;
  getFechaAutorizacion(): string | null;
  getCafXml(): string;
  isFolioValido(folio: number): boolean;
}

export interface DteLib {
  datos: { Encabezado: { IdDoc: { TipoDTE: number; Folio: number; FchEmis: string } } };
  /** Árbol que la librería serializa a XML al firmar; existe después de generarXML(). */
  documento?: { Documento: { Encabezado: { Emisor: Record<string, unknown> } } };
  xml: string | null;
  tedXml: string | null;
  generarXML(): DteLib;
  timbrar(caf: CafLib, timestampOverride?: string): DteLib;
  firmar(certificado: CertificadoLib): DteLib;
  getXML(): string;
}

export interface CaratulaLib {
  RutEmisor: string;
  RutEnvia: string;
  RutReceptor: string;
  FchResol: string;
  NroResol: number;
  TmstFirmaEnv?: string;
}

export interface EnvioDteLib {
  agregar(dte: DteLib): EnvioDteLib;
  setCaratula(caratula: CaratulaLib): EnvioDteLib;
  generar(): string;
  getXML(): string;
}

export interface ResultadoUploadLib {
  ok: boolean;
  trackId?: string | null;
  status?: number;
  mensaje?: string;
  error?: string;
  respuesta?: string;
  duplicado?: boolean;
}

export interface ResultadoEstadoLib {
  ok: boolean;
  estado?: string | null;
  glosa?: string | null;
  mensaje?: string;
  error?: string;
  esExitoso?: boolean;
  esIntermedio?: boolean;
  esRechazado?: boolean;
  respuesta?: string;
}

export interface EnviadorSiiLib {
  /**
   * Sube un EnvioDTE por SOAP/DTEUpload (facturas, guías, notas). Sólo usa `getXML()` del
   * argumento y lee RutEmisor/RutEnvia de la carátula. El XML se envía en ISO-8859-1.
   */
  enviarDteSoap(envio: { getXML(): string }): Promise<ResultadoUploadLib>;
  consultarEstadoSoap(trackId: string, rutEmisor: string): Promise<ResultadoEstadoLib>;
  /** Token SOAP vigente (semilla firmada), o null si aún no se pidió. */
  tokenSoap: string | null;
  getTokenSoap(): Promise<unknown>;
  /**
   * POST a un web service del SII con el tiempo máximo indicado (EnviadorSII.js, `_siiPost`).
   * El gateway lo usa para QueryEstUp y QueryEstDte porque `consultarEstadoSoap` descarta el
   * cuerpo de la respuesta (la estadística por tipo de documento) y la biblioteca no consulta
   * documentos con sus datos reales. Verificado contra 2.42.2.
   */
  _siiPost(
    url: string,
    opciones: { headers?: Record<string, string>; body?: string; timeoutMs?: number },
  ): Promise<{ ok: boolean; status: number; text: string }>;
}

/** Cliente del web service de aceptación y reclamo (WSRECLAMO). `codResp` llega como número. */
export interface WsReclamoLib {
  listarEventosHistDoc(
    rutEmisor: string,
    dvEmisor: string,
    tipoDoc: number,
    folio: number,
  ): Promise<{
    codResp: number;
    descResp: string;
    eventos: Array<{
      codEvento: string;
      descEvento: string;
      rutResponsable: string;
      dvResponsable: string;
      fechaEvento: string;
    }>;
  }>;
  ingresarAceptacion(
    rutEmisor: string,
    dvEmisor: string,
    tipoDoc: number,
    folio: number,
    accionDoc: string,
  ): Promise<{ codResp: number; descResp: string }>;
}

export interface PfxDataLib {
  rut: string;
  cn: string;
  notBefore: Date;
  notAfter: Date;
}

/** Sección `retry` de la configuración global de la biblioteca (utils/config.js). */
export interface ReintentosLib {
  maxRetries: number;
  initialDelay: number;
  maxDelay: number;
  backoffMultiplier: number;
  retryableStatusCodes: number[];
  retryableErrors: string[];
}

export interface DevlasLib {
  Certificado: new (pfx: Buffer, clave: string) => CertificadoLib;
  CAF: new (xml: string) => CafLib;
  DTE: new (datos: object) => DteLib;
  EnvioDTE: new (config: { certificado: CertificadoLib }) => EnvioDteLib;
  EnviadorSII: new (
    certificado: CertificadoLib,
    ambiente: 'certificacion' | 'produccion',
    opciones?: { useTokenCache?: boolean },
  ) => EnviadorSiiLib;
  WsReclamo: new (
    certificado: CertificadoLib,
    ambiente: 'certificacion' | 'produccion',
    opciones?: { useTokenCache?: boolean },
  ) => WsReclamoLib;
  loadPfxFromBuffer(pfx: Buffer, clave: string): PfxDataLib;
  silenceLogger(): void;
  enableLogger(): void;
  /** Cambia los reintentos internos (globales para todo el proceso); devuelve la sección completa. */
  configureRetry(opciones: Partial<ReintentosLib>): ReintentosLib;
  getConfigSection(seccion: 'retry'): ReintentosLib;
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
export const devlas = require('@devlas/dte-sii') as DevlasLib;
