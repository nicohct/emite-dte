import type { CertificadoCargado } from './certificado';
import { devlas, type EnviadorSiiLib, type ReintentosLib } from './devlas';
import { HOSTS_SII } from './sii-gateway';
import type {
  ConsultaDocumento,
  EstadisticaEnvio,
  EstadoDocumento,
  EstadoEnvio,
  EstadoEnvioSii,
  ResultadoEnvio,
  SiiGateway,
} from './sii-gateway';
import type { Ambiente } from './tipos';

export class SiiError extends Error {
  constructor(
    mensaje: string,
    public readonly respuesta?: string,
  ) {
    super(mensaje);
    this.name = 'SiiError';
  }
}

const ESTADOS_CONOCIDOS: readonly EstadoEnvioSii[] = [
  'EPR',
  'RPR',
  'RCT',
  'RCH',
  'RSC',
  'RFR',
  'RCR',
  'SOK',
  'CRT',
  'FOK',
];

function normalizarEstado(valor: string | null | undefined): EstadoEnvioSii {
  const estado = (valor ?? '').toUpperCase() as EstadoEnvioSii;
  return ESTADOS_KNOWN(estado) ? estado : 'DESCONOCIDO';
}

function ESTADOS_KNOWN(estado: string): estado is EstadoEnvioSii {
  return (ESTADOS_CONOCIDOS as readonly string[]).includes(estado);
}

/**
 * Reintentos internos de la biblioteca. Por omisión reintenta 8 veces en cada paso (semilla,
 * token y subida) con esperas de hasta 15 s, así que sin red un solo intento tardaba más que el
 * tope del trabajo de la cola (300 s) y moría sin dejar error (ensayo del 30-10-2026). Se deja un
 * reintento inmediato por paso para los cortes intermitentes del SII (EPROTO, ECONNRESET) y el
 * resto lo hace la cola, con espera creciente y cada intento anotado en `envios_sii`.
 */
export const REINTENTOS_BIBLIOTECA: Partial<ReintentosLib> = {
  maxRetries: 2,
  initialDelay: 1000,
  maxDelay: 5000,
};

/**
 * Tope de cada llamada al SII, por debajo del `expireInSeconds` de su cola (300 s el envío,
 * 120 s la consulta): la cola vería el intento fallar con un mensaje claro en vez de abandonarlo.
 */
export const TOPE_ENVIO_MS = 150_000;
export const TOPE_CONSULTA_MS = 90_000;

/**
 * Rechaza con `SiiError` si la promesa no termina a tiempo. No cancela lo que la biblioteca tenga
 * en curso (sus peticiones tienen su propio tiempo máximo y pocos reintentos), sólo acota lo que
 * espera quien llama.
 */
export async function conTope<T>(promesa: Promise<T>, ms: number, que: string): Promise<T> {
  let temporizador: NodeJS.Timeout | undefined;
  const tope = new Promise<never>((_, rechazar) => {
    temporizador = setTimeout(
      () => rechazar(new SiiError(`El SII no respondió en ${Math.round(ms / 1000)} s (${que})`)),
      ms,
    );
  });
  try {
    return await Promise.race([promesa, tope]);
  } finally {
    clearTimeout(temporizador);
  }
}

/** Implementación directa de SiiGateway sobre los servicios SOAP del SII (Maullin / Palena). */
export class SiiGatewayDevlas implements SiiGateway {
  private readonly enviador: EnviadorSiiLib;
  private readonly topeEnvioMs: number;
  private readonly topeConsultaMs: number;

  constructor(
    cert: CertificadoCargado,
    public readonly ambiente: Ambiente,
    opciones: {
      silencioso?: boolean;
      /** Sólo para pruebas: reemplaza al enviador de la biblioteca. */
      enviador?: EnviadorSiiLib;
      topeEnvioMs?: number;
      topeConsultaMs?: number;
    } = {},
  ) {
    if (opciones.silencioso !== false) devlas.silenceLogger();
    devlas.configureRetry(REINTENTOS_BIBLIOTECA);
    this.enviador = opciones.enviador ?? new devlas.EnviadorSII(cert.lib, ambiente);
    this.topeEnvioMs = opciones.topeEnvioMs ?? TOPE_ENVIO_MS;
    this.topeConsultaMs = opciones.topeConsultaMs ?? TOPE_CONSULTA_MS;
  }

  async enviarSobre(
    sobreXml: string,
    rutEmisor: string,
    rutEnvia: string,
  ): Promise<ResultadoEnvio> {
    if (!sobreXml.includes(`<RutEmisor>${rutEmisor}</RutEmisor>`)) {
      throw new SiiError(`El sobre no es del emisor ${rutEmisor}`);
    }
    if (!sobreXml.includes(`<RutEnvia>${rutEnvia}</RutEnvia>`)) {
      throw new SiiError(`El sobre no fue firmado por ${rutEnvia}`);
    }
    const r = await conTope(
      this.enviador.enviarDteSoap({ getXML: () => sobreXml }),
      this.topeEnvioMs,
      'subida del sobre',
    );
    if (!r.ok || !r.trackId) {
      throw new SiiError(r.error ?? r.mensaje ?? 'El SII no entregó TrackID', r.respuesta);
    }
    return { trackId: String(r.trackId), respuesta: r.respuesta ?? '' };
  }

  /**
   * QueryEstUp con la respuesta completa: además del estado del sobre, la estadística por tipo
   * (`consultarEstadoSoap` de la biblioteca la descarta). Un error de red o del SII lanza
   * `SiiError`: quien llama reintenta más tarde, nunca lo toma por rechazo.
   */
  async consultarEnvio(trackId: string, rutEmisor: string): Promise<EstadoEnvio> {
    const [rut, dv] = partesRut(rutEmisor);
    const cuerpo = (token: string) =>
      soap(
        `<getEstUp><RutEmpresa>${rut}</RutEmpresa><DvEmpresa>${dv}</DvEmpresa>` +
          `<TrackId>${trackId}</TrackId><Token>${token}</Token></getEstUp>`,
      );
    const xml = await conTope(
      this.llamar('QueryEstUp', cuerpo),
      this.topeConsultaMs,
      `consulta del TrackID ${trackId}`,
    );
    const r = interpretarQueryEstUp(xml);
    if (!r.estado) {
      throw new SiiError(r.error ?? 'El SII no entregó el estado del envío', xml);
    }
    return {
      estado: normalizarEstado(r.estado),
      glosa: r.glosa,
      respuesta: xml,
      ...(r.estadisticas ? { estadisticas: r.estadisticas } : {}),
    };
  }

  /** QueryEstDte con los datos reales del documento. */
  async consultarDocumento(c: ConsultaDocumento): Promise<EstadoDocumento> {
    const [rut, dv] = partesRut(c.rutEmisor);
    const [rutRec, dvRec] = partesRut(c.rutReceptor);
    const [a, m, d] = c.fechaEmision.slice(0, 10).split('-');
    const cuerpo = (token: string) =>
      soap(
        `<getEstDte><RutConsultante>${rut}</RutConsultante><DvConsultante>${dv}</DvConsultante>` +
          `<RutCompania>${rut}</RutCompania><DvCompania>${dv}</DvCompania>` +
          `<RutReceptor>${rutRec}</RutReceptor><DvReceptor>${dvRec}</DvReceptor>` +
          `<TipoDte>${c.tipoDte}</TipoDte><FolioDte>${c.folio}</FolioDte>` +
          `<FechaEmisionDte>${d}${m}${a}</FechaEmisionDte><MontoDte>${c.montoTotal}</MontoDte>` +
          `<Token>${token}</Token></getEstDte>`,
      );
    const xml = await conTope(
      this.llamar('QueryEstDte', cuerpo),
      this.topeConsultaMs,
      `consulta del documento ${c.tipoDte}/${c.folio}`,
    );
    const r = interpretarQueryEstDte(xml);
    if (!r.estado) throw new SiiError(r.error ?? 'El SII no entregó el estado del documento', xml);
    return {
      estado: r.estado,
      glosa: r.glosa,
      recibido: documentoRecibido(r.estado),
      respuesta: xml,
    };
  }

  private async llamar(servicio: string, cuerpo: (token: string) => string): Promise<string> {
    if (!this.enviador.tokenSoap) await this.enviador.getTokenSoap();
    const token = this.enviador.tokenSoap;
    if (!token) throw new SiiError('No se pudo obtener el token del SII');
    const r = await this.enviador._siiPost(
      `${HOSTS_SII[this.ambiente].dte}/DTEWS/${servicio}.jws`,
      {
        headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: '' },
        body: cuerpo(token),
        timeoutMs: 30_000,
      },
    );
    // Maullin responde 503 u otro HTML de vez en cuando: es una caída transitoria, no un estado.
    if (!r.ok) throw new SiiError(`SII no disponible (HTTP ${r.status}) en ${servicio}`, r.text);
    return r.text;
  }
}

function partesRut(rut: string): [string, string] {
  const [num, dv] = rut.replace(/\./g, '').toUpperCase().split('-');
  if (!num || !dv) throw new SiiError(`RUT inválido: ${rut}`);
  return [num, dv];
}

function soap(interior: string): string {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"><soapenv:Body>' +
    interior +
    '</soapenv:Body></soapenv:Envelope>'
  );
}

/** El SII devuelve su XML escapado dentro del sobre SOAP. */
function desescapar(xml: string): string {
  return xml
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#xd;/gi, '\n')
    .replace(/&amp;/g, '&');
}

function etiqueta(xml: string, nombre: string): string | null {
  const m = new RegExp(`<${nombre}>([^<]*)</${nombre}>`, 'i').exec(xml);
  return m ? m[1]!.trim() : null;
}

/**
 * Respuesta de QueryEstUp: `RESP_HDR` (ESTADO, GLOSA del sobre) y, si el sobre fue procesado,
 * un `RESP_BODY` por tipo de documento con INFORMADOS, ACEPTADOS, RECHAZADOS y REPAROS.
 */
export function interpretarQueryEstUp(respuesta: string): {
  estado: string | null;
  glosa: string;
  error?: string;
  estadisticas?: EstadisticaEnvio[];
} {
  const xml = desescapar(respuesta);
  const estado = etiqueta(xml, 'ESTADO');
  const glosa = etiqueta(xml, 'GLOSA') ?? '';
  if (!estado) {
    const codigo = etiqueta(xml, 'ERR_CODE');
    return { estado: null, glosa, ...(codigo ? { error: `Error ${codigo}: ${glosa}` } : {}) };
  }
  const estadisticas: EstadisticaEnvio[] = [];
  const cuerpos = xml.match(/<SII:RESP_BODY>[\s\S]*?<\/SII:RESP_BODY>/gi) ?? [];
  for (const cuerpo of cuerpos) {
    const tipo = etiqueta(cuerpo, 'TIPO_DOCTO');
    if (!tipo) continue;
    const n = (t: string) => Number(etiqueta(cuerpo, t) ?? 0);
    estadisticas.push({
      tipoDte: Number(tipo),
      informados: n('INFORMADOS'),
      aceptados: n('ACEPTADOS'),
      rechazados: n('RECHAZADOS'),
      reparos: n('REPAROS'),
    });
  }
  return { estado, glosa, ...(estadisticas.length ? { estadisticas } : {}) };
}

/** Respuesta de QueryEstDte: ESTADO y GLOSA_ESTADO (o GLOSA) del documento; ERR_CODE si falló. */
export function interpretarQueryEstDte(respuesta: string): {
  estado: string | null;
  glosa: string;
  error?: string;
} {
  const xml = desescapar(respuesta);
  const estado = etiqueta(xml, 'ESTADO');
  const glosa = etiqueta(xml, 'GLOSA_ESTADO') ?? etiqueta(xml, 'GLOSA') ?? '';
  if (!estado) {
    const codigo = etiqueta(xml, 'ERR_CODE');
    return { estado: null, glosa, ...(codigo ? { error: `Error ${codigo}: ${glosa}` } : {}) };
  }
  // Un código numérico (-11 token vencido, etc.) es un error del servicio, no un estado.
  if (/^-?\d+$/.test(estado)) return { estado: null, glosa, error: `Error ${estado}: ${glosa}` };
  return { estado, glosa };
}

/** Estados de QueryEstDte con los que el SII tiene el documento (aunque luego lo modifique una nota). */
const RECIBIDO = new Set(['DOK', 'DNK', 'FAN', 'TMD', 'TMC', 'MMD', 'MMC', 'AND', 'ANC']);
/** El SII no tiene el documento: no recibido, no autorizado (CAF, firma) o empresa no autorizada. */
const NO_RECIBIDO = new Set(['FAU', 'FNA', 'EMP']);

export function documentoRecibido(estado: string): boolean | null {
  const e = estado.toUpperCase();
  if (RECIBIDO.has(e)) return true;
  if (NO_RECIBIDO.has(e)) return false;
  return null;
}

export function esEstadoFinal(estado: EstadoEnvioSii): boolean {
  return !['SOK', 'CRT', 'FOK', 'DESCONOCIDO'].includes(estado);
}
