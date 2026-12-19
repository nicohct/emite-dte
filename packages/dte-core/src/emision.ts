import { RUT_SII } from '@emite-dte/shared';
import { cafCubreFolio, type CafCargado } from './caf';
import type { CertificadoCargado } from './certificado';
import { devlas, type DteLib } from './devlas';
import { construirDatosSii } from './documento';
import { timestampChile } from './fecha';
import type { DocumentoDte, DteFirmado } from './tipos';

const DECLARACION_XML = '<?xml version="1.0" encoding="ISO-8859-1"?>';

export class EmisionError extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = 'EmisionError';
  }
}

export interface DteEmitido {
  firmado: DteFirmado;
  /** Instancia de la librería, necesaria para armar los sobres. No persistir. */
  instancia: DteLib;
}

/**
 * Construye el XML del DTE, lo timbra con el CAF (TED firmado con la llave del CAF) y lo firma
 * con el certificado del emisor. Es síncrono y no toca la red: emitir nunca depende del SII.
 */
export function emitirDte(
  doc: DocumentoDte,
  caf: CafCargado,
  cert: CertificadoCargado,
  opciones: { ahora?: Date } = {},
): DteEmitido {
  if (caf.tipo !== doc.tipo) {
    throw new EmisionError(`El CAF es del tipo ${caf.tipo} y el documento del tipo ${doc.tipo}`);
  }
  if (caf.rutEmisor !== doc.emisor.rut) {
    throw new EmisionError(`El CAF pertenece a ${caf.rutEmisor}, no a ${doc.emisor.rut}`);
  }
  if (!cafCubreFolio(caf, doc.folio)) {
    throw new EmisionError(
      `El folio ${doc.folio} está fuera del rango ${caf.folioDesde}-${caf.folioHasta}`,
    );
  }

  const { datos, calculo } = construirDatosSii(doc);
  const ahora = opciones.ahora ?? new Date();
  const firmadoEn = timestampChile(ahora);

  const instancia = new devlas.DTE(datos);
  instancia.generarXML();
  corregirOrdenEmisor(instancia);
  // La librería usaría UTC para el TSTED; se le pasa la hora de Chile.
  instancia.timbrar(caf.lib, firmadoEn);
  instancia.firmar(cert.lib);

  const xmlDte = instancia.getXML();
  const ted = instancia.tedXml;
  if (!xmlDte || !ted) throw new EmisionError('La librería no produjo XML o TED');

  // Dentro del sobre el <DTE> va sin declaración; como archivo suelto (el que se conserva 6 años
  // y se entrega al cliente) lleva la declaración ISO-8859-1.
  const xml = xmlDte.startsWith('<?xml') ? xmlDte : `${DECLARACION_XML}\n${xmlDte}`;

  return {
    firmado: { tipo: doc.tipo, folio: doc.folio, xml, ted, totales: calculo.totales, firmadoEn },
    instancia,
  };
}

/** Orden de <Emisor> según DTE_v10.xsd. */
const ORDEN_EMISOR = [
  'RUTEmisor',
  'RznSoc',
  'GiroEmis',
  'Telefono',
  'CorreoEmisor',
  'Acteco',
  'GuiaExport',
  'Sucursal',
  'CdgSIISucur',
  'DirOrigen',
  'CmnaOrigen',
  'CiudadOrigen',
  'CdgVendedor',
  'IdAdicEmisor',
];

/**
 * La librería (2.42) escribe Acteco antes de Telefono y CorreoEmisor; el XSD exige el orden
 * inverso y Maullin rechaza el envío ("Invalid content was found starting with element
 * 'Telefono'"). Se reordena el árbol antes de firmar; el serializador respeta el orden de
 * inserción de las claves.
 */
function corregirOrdenEmisor(instancia: DteLib): void {
  const encabezado = instancia.documento?.Documento.Encabezado;
  if (!encabezado) return;
  const original = encabezado.Emisor;
  const ordenado: Record<string, unknown> = {};
  for (const clave of ORDEN_EMISOR) {
    if (original[clave] !== undefined) ordenado[clave] = original[clave];
  }
  for (const clave of Object.keys(original)) {
    if (!(clave in ordenado)) ordenado[clave] = original[clave];
  }
  encabezado.Emisor = ordenado;
}

export interface OpcionesSobre {
  rutEmisor: string;
  /** RUT del firmante (titular del certificado). */
  rutEnvia: string;
  /** RUT del SII para el envío al SII; RUT del cliente para el sobre que se le entrega. */
  rutReceptor?: string;
  resolucion: { numero: number; fecha: string };
  ahora?: Date;
}

/** Arma y firma un sobre EnvioDTE con uno o más DTE ya firmados. */
export function construirSobre(
  dtes: DteEmitido[],
  cert: CertificadoCargado,
  opciones: OpcionesSobre,
): string {
  if (dtes.length === 0) throw new EmisionError('El sobre no tiene documentos');
  const sobre = new devlas.EnvioDTE({ certificado: cert.lib });
  for (const dte of dtes) sobre.agregar(dte.instancia);
  sobre.setCaratula({
    RutEmisor: opciones.rutEmisor,
    RutEnvia: opciones.rutEnvia,
    RutReceptor: opciones.rutReceptor ?? RUT_SII,
    FchResol: opciones.resolucion.fecha,
    NroResol: opciones.resolucion.numero,
    TmstFirmaEnv: timestampChile(opciones.ahora ?? new Date()),
  });
  sobre.generar();
  return sobre.getXML();
}
