/**
 * Intercambio entre contribuyentes (recepción, ADR-018): el acuse de recibo de un EnvioDTE que llegó
 * a la casilla de intercambio. Es la «Respuesta de Recepción de Envío» (RespuestaDTE con
 * RecepcionEnvio, esquema RespuestaEnvioDTE_v10.xsd), firmada con el certificado del receptor y
 * devuelta por correo al emisor. No es la aceptación comercial ni el acuse de la Ley 19.983: sólo
 * dice que el archivo llegó y si cada documento se pudo leer.
 */
import { createPublicKey, X509Certificate } from 'node:crypto';
import { SignedXml } from 'xml-crypto';
import type { CertificadoCargado } from './certificado';
import { timestampChile } from './fecha';

const C14N = 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315';

/** Estado del envío completo (EstadoRecepEnv). */
export const ESTADO_RECEPCION_ENVIO = {
  CONFORME: 0,
  ERROR_SCHEMA: 1,
  ERROR_FIRMA: 2,
  RUT_RECEPTOR_NO_CORRESPONDE: 3,
  REPETIDO: 90,
  ILEGIBLE: 91,
  OTRO: 99,
} as const;

/** Estado de cada documento (EstadoRecepDTE). */
export const ESTADO_RECEPCION_DTE = {
  OK: 0,
  ERROR_FIRMA: 1,
  ERROR_RUT_EMISOR: 2,
  ERROR_RUT_RECEPTOR: 3,
  REPETIDO: 4,
  OTRO: 99,
} as const;

const GLOSA_ENVIO: Record<number, string> = {
  0: 'Envio Recibido Conforme',
  1: 'Envio Rechazado - Error de Schema',
  2: 'Envio Rechazado - Error de Firma',
  3: 'Envio Rechazado - RUT Receptor No Corresponde',
  90: 'Envio Rechazado - Archivo Repetido',
  91: 'Envio Rechazado - Archivo Ilegible',
  99: 'Envio Rechazado - Otros',
};

const GLOSA_DTE: Record<number, string> = {
  0: 'DTE Recibido OK',
  1: 'DTE No Recibido - Error de Firma',
  2: 'DTE No Recibido - Error en RUT Emisor',
  3: 'DTE No Recibido - Error en RUT Receptor',
  4: 'DTE No Recibido - DTE Repetido',
  99: 'DTE No Recibido - Otros',
};

export interface DocumentoAcusado {
  tipo: number;
  folio: number;
  fechaEmision: string;
  rutEmisor: string;
  rutReceptor: string;
  montoTotal: number;
  estado: number;
}

export interface DatosAcuseRecepcion {
  /** RUT de quien responde (el receptor de los documentos, nuestro emisor). */
  rutResponde: string;
  /** RUT de quien envió el sobre (RutEmisor de la carátula). */
  rutRecibe: string;
  /** Nombre del archivo recibido (NmbEnvio, hasta 80 caracteres). */
  nombreEnvio: string;
  /** Atributo `ID` del SetDTE recibido. */
  idEnvio: string | null;
  /** Correlativo de la respuesta. */
  idRespuesta: number;
  estadoEnvio: number;
  documentos: DocumentoAcusado[];
  contacto?: { nombre?: string; correo?: string; telefono?: string };
  /** Por omisión, ahora. */
  fechaRecepcion?: Date;
}

/** Arma y firma el acuse de recibo. Devuelve el XML en ISO-8859-1 (sólo caracteres ASCII). */
export function generarAcuseRecepcion(
  datos: DatosAcuseRecepcion,
  certificado: CertificadoCargado,
): string {
  const ahora = timestampChile(datos.fechaRecepcion ?? new Date());
  const id = `R${datos.idRespuesta}`;
  const contacto = datos.contacto ?? {};
  const caratula = [
    `<RutResponde>${rut(datos.rutResponde)}</RutResponde>`,
    `<RutRecibe>${rut(datos.rutRecibe)}</RutRecibe>`,
    `<IdRespuesta>${entero(datos.idRespuesta)}</IdRespuesta>`,
    `<NroDetalles>1</NroDetalles>`,
    contacto.nombre ? `<NmbContacto>${texto(contacto.nombre, 40)}</NmbContacto>` : '',
    contacto.telefono ? `<FonoContacto>${texto(contacto.telefono, 40)}</FonoContacto>` : '',
    contacto.correo ? `<MailContacto>${texto(contacto.correo, 80)}</MailContacto>` : '',
    `<TmstFirmaResp>${ahora}</TmstFirmaResp>`,
  ].join('');
  const documentos = datos.documentos
    .map(
      (d) =>
        `<RecepcionDTE><TipoDTE>${entero(d.tipo)}</TipoDTE><Folio>${entero(d.folio)}</Folio>` +
        `<FchEmis>${fecha(d.fechaEmision)}</FchEmis><RUTEmisor>${rut(d.rutEmisor)}</RUTEmisor>` +
        `<RUTRecep>${rut(d.rutReceptor)}</RUTRecep><MntTotal>${entero(Math.round(d.montoTotal))}</MntTotal>` +
        `<EstadoRecepDTE>${entero(d.estado)}</EstadoRecepDTE>` +
        `<RecepDTEGlosa>${GLOSA_DTE[d.estado] ?? GLOSA_DTE[99]}</RecepDTEGlosa></RecepcionDTE>`,
    )
    .join('');
  const recepcion = [
    `<NmbEnvio>${texto(datos.nombreEnvio, 80)}</NmbEnvio>`,
    `<FchRecep>${ahora}</FchRecep>`,
    `<CodEnvio>${entero(datos.idRespuesta)}</CodEnvio>`,
    `<EnvioDTEID>${texto(datos.idEnvio ?? 'SetDoc', 80)}</EnvioDTEID>`,
    `<RutEmisor>${rut(datos.rutRecibe)}</RutEmisor>`,
    `<RutReceptor>${rut(datos.rutResponde)}</RutReceptor>`,
    `<EstadoRecepEnv>${entero(datos.estadoEnvio)}</EstadoRecepEnv>`,
    `<RecepEnvGlosa>${GLOSA_ENVIO[datos.estadoEnvio] ?? GLOSA_ENVIO[99]}</RecepEnvGlosa>`,
    datos.documentos.length > 0 ? `<NroDTE>${datos.documentos.length}</NroDTE>${documentos}` : '',
  ].join('');
  const xml =
    `<RespuestaDTE xmlns="http://www.sii.cl/SiiDte" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ` +
    `xsi:schemaLocation="http://www.sii.cl/SiiDte RespuestaEnvioDTE_v10.xsd" version="1.0">` +
    `<Resultado ID="${id}"><Caratula version="1.0">${caratula}</Caratula>` +
    `<RecepcionEnvio>${recepcion}</RecepcionEnvio></Resultado></RespuestaDTE>`;

  const certificadoPem = certificado.lib.getCertificatePem();
  const llave = createPublicKey(certificadoPem).export({ format: 'jwk' });
  const base64 = (b64url: string) => Buffer.from(b64url, 'base64url').toString('base64');
  const x509 = new X509Certificate(certificadoPem).raw.toString('base64');
  const firma = new SignedXml({
    privateKey: certificado.lib.getPrivateKeyPem(),
    publicCert: certificadoPem,
    canonicalizationAlgorithm: C14N,
    signatureAlgorithm: 'http://www.w3.org/2000/09/xmldsig#rsa-sha1',
    getKeyInfoContent: () =>
      `<KeyValue><RSAKeyValue><Modulus>${base64(llave.n!)}</Modulus>` +
      `<Exponent>${base64(llave.e!)}</Exponent></RSAKeyValue></KeyValue>` +
      `<X509Data><X509Certificate>${x509}</X509Certificate></X509Data>`,
  });
  firma.addReference({
    xpath: `//*[local-name(.)='Resultado']`,
    transforms: [C14N],
    digestAlgorithm: 'http://www.w3.org/2000/09/xmldsig#sha1',
  });
  firma.computeSignature(xml, {
    location: { reference: `//*[local-name(.)='Resultado']`, action: 'after' },
  });
  return `<?xml version="1.0" encoding="ISO-8859-1"?>\n${firma.getSignedXml()}`;
}

/**
 * Lo que va al acuse sale en parte del sobre recibido (lo escribe un tercero) y se firma con nuestro
 * certificado: cada valor se valida antes de entrar al XML; uno que no cuadra detiene el acuse.
 */
export class AcuseInvalidoError extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = 'AcuseInvalidoError';
  }
}

function rut(valor: string): string {
  const limpio = valor.replace(/\./g, '').toUpperCase();
  if (!/^\d{1,8}-[\dK]$/.test(limpio))
    throw new AcuseInvalidoError(`RUT inválido en el acuse: ${valor.slice(0, 20)}`);
  return limpio;
}

function fecha(valor: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor))
    throw new AcuseInvalidoError('Fecha inválida en el acuse');
  return valor;
}

function entero(valor: number): number {
  if (!Number.isSafeInteger(valor)) throw new AcuseInvalidoError('Número inválido en el acuse');
  return valor;
}

/** ASCII y escapado: el acuse no lleva tildes, así la firma no depende de la codificación. */
function texto(valor: string, maximo: number): string {
  return valor
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\x20-\x7e]/g, '')
    .slice(0, maximo)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
