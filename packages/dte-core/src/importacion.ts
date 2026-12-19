/**
 * Lectura y verificación de DTE emitidos por otro sistema (historial importado, ADR-010 y ADR-016).
 *
 * Un archivo puede traer un DTE suelto, un sobre EnvioDTE con uno o más documentos o el respaldo del
 * sistema gratuito del SII (un `<SetDTE>` sin carátula ni firma de sobre). De cada DTE se
 * conservan los bytes exactos (ISO-8859-1 leído como latin1: un byte, un carácter) y se verifican
 * la firma XMLDSig del documento y el timbre (TED) con la llave pública del CAF que trae dentro.
 *
 * No se valida la cadena del certificado ni la firma del SII sobre el CAF: la verificación prueba
 * que el documento no cambió desde que se firmó y timbró, no quién era el titular del certificado.
 */
import { createHash, createPublicKey, createVerify, X509Certificate } from 'node:crypto';
import { DOMParser } from '@xmldom/xmldom';
import { C14nCanonicalization, ExclusiveCanonicalization } from 'xml-crypto';
import { RUT_SII, validarRut } from '@emite-dte/shared';
import type { Ambiente, Receptor } from './tipos';

const NS_DSIG = 'http://www.w3.org/2000/09/xmldsig#';
const NS_SII = 'http://www.sii.cl/SiiDte';
const C14N = 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315';
/** C14N exclusiva: la usan algunos sistemas de proveedores (sobre todo .NET y Java). */
const EXC_C14N = 'http://www.w3.org/2001/10/xml-exc-c14n#';
const DECLARACION_XML = '<?xml version="1.0" encoding="ISO-8859-1"?>';

const ALGORITMOS_FIRMA: Record<string, string> = {
  'http://www.w3.org/2000/09/xmldsig#rsa-sha1': 'RSA-SHA1',
  'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256': 'RSA-SHA256',
};
const ALGORITMOS_DIGEST: Record<string, string> = {
  'http://www.w3.org/2000/09/xmldsig#sha1': 'sha1',
  'http://www.w3.org/2001/04/xmlenc#sha256': 'sha256',
};
const TRANSFORMACIONES = new Set([
  C14N,
  EXC_C14N,
  'http://www.w3.org/2000/09/xmldsig#enveloped-signature',
]);

/** El archivo no se puede leer como DTE o EnvioDTE (no es XML, otra raíz, otra codificación). */
export class ArchivoDteError extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = 'ArchivoDteError';
  }
}

export interface ResultadoFirma {
  valida: boolean;
  motivo?: string;
  /** CN del certificado que firmó (informativo: la cadena no se valida). */
  firmante?: string;
}

export interface SobreLeido {
  /** El archivo completo, tal cual. */
  xml: string;
  rutEmisor: string;
  rutEnvia: string;
  rutReceptor: string;
  /** Sobre al SII (RutReceptor 60803000-K); si no, el que se entregó al cliente. */
  paraSii: boolean;
  nroResolucion: number | null;
  fechaResolucion: string | null;
  firma: ResultadoFirma;
  documentos: number;
  /** Atributo `ID` del `<SetDTE>`: el acuse de recibo lo cita en `EnvioDTEID`. */
  idSet: string | null;
}

export interface DteEnArchivo {
  /** `<DTE …>…</DTE>` exactamente como aparece en el archivo. */
  elemento: string;
  /**
   * XML suelto que se conserva: el archivo completo si traía sólo el DTE; si venía en un sobre, la
   * declaración ISO-8859-1 seguida del elemento, sin tocar un byte de él.
   */
  xml: string;
}

export interface ArchivoDte {
  /** `respaldo`: lo que entrega el «Respaldo de DTE» del sistema gratuito del SII (ADR-017). */
  clase: 'dte' | 'envio' | 'respaldo';
  documentos: DteEnArchivo[];
  sobre?: SobreLeido;
}

export interface ItemLeido {
  nroLinea: number;
  codigo?: string;
  nombre: string;
  descripcion?: string;
  cantidad?: number;
  unidad?: string;
  precioUnitario?: number;
  descuentoPorcentaje?: number;
  descuentoMonto?: number;
  monto: number;
  exento: boolean;
}

export interface ReferenciaLeida {
  nroLinea: number;
  tipoDocumento: string;
  folio: string;
  fecha?: string;
  codigo?: number;
  razon?: string;
}

/** Lo que dice el DTE, para indexarlo en las tablas. El XML sigue siendo la fuente de verdad. */
export interface DteLeido {
  idDocumento: string;
  tipo: number;
  folio: number;
  fechaEmision: string;
  fechaVencimiento?: string;
  formaPago?: number;
  indTraslado?: number;
  tipoDespacho?: number;
  emisor: { rut: string; razonSocial: string };
  receptor: Receptor;
  totales: { neto: number; exento: number; iva: number; total: number; tasaIva?: number };
  descuentoGlobal?: { porcentaje?: number; monto?: number };
  items: ItemLeido[];
  referencias: ReferenciaLeida[];
  /** Impuestos adicionales y retenciones (`Totales/ImptoReten`): código del SII, tasa y monto. */
  impuestosAdicionales: Array<{ tipo: number; tasa?: number; monto: number }>;
  /** Bloque `<TED>` tal cual (va al PDF417). */
  ted: string;
}

export interface CafDelTimbre {
  rutEmisor: string;
  tipo: number;
  folioDesde: number;
  folioHasta: number;
  idk: number;
  fechaAutorizacion?: string;
}

export interface ResultadoTimbre {
  valido: boolean;
  motivo?: string;
  caf?: CafDelTimbre;
}

export interface VerificacionDte {
  datos: DteLeido;
  firma: ResultadoFirma;
  timbre: ResultadoTimbre;
  /** Del CAF del timbre: IDK 100 es Maullin (certificación); cualquier otro, producción. */
  ambiente: Ambiente | null;
  /** Vacío si el documento es íntegro y coherente. */
  errores: string[];
}

/**
 * Lee un archivo con un DTE suelto o un EnvioDTE. Acepta ISO-8859-1 (o ASCII con otra
 * declaración); el contenido se maneja como latin1 para conservar cada byte.
 */
export function leerArchivoDte(contenido: Buffer): ArchivoDte {
  const texto = textoIso(contenido);
  const doc = parsear(texto);
  const raiz = doc.documentElement;
  if (!raiz) throw new ArchivoDteError('El archivo no tiene contenido XML');

  if (raiz.localName === 'DTE') {
    const elementos = elementosDte(texto);
    if (elementos.length !== 1) throw new ArchivoDteError('El archivo no tiene un único <DTE>');
    return { clase: 'dte', documentos: [{ elemento: elementos[0]!, xml: texto }] };
  }
  if (raiz.localName === 'SetDTE' && !hijos(raiz, 'Caratula')[0]) {
    // Respaldo del SII: varios DTE completos, cada uno con su firma, sin sobre que los envuelva.
    const elementos = elementosDte(texto);
    if (elementos.length === 0 || elementos.length !== hijos(raiz, 'DTE').length) {
      throw new ArchivoDteError('El respaldo no tiene documentos <DTE> legibles');
    }
    return {
      clase: 'respaldo',
      documentos: elementos.map((elemento) => ({
        elemento,
        xml: `${DECLARACION_XML}\n${elemento}`,
      })),
    };
  }
  if (raiz.localName !== 'EnvioDTE') {
    throw new ArchivoDteError(
      `El archivo es un <${raiz.localName}>, no un DTE ni un sobre EnvioDTE (boletas, respuestas y CAF no se importan aquí)`,
    );
  }

  const elementos = elementosDte(texto);
  const enDom = hijos(hijo(raiz, 'SetDTE'), 'DTE').length;
  if (elementos.length === 0 || elementos.length !== enDom) {
    throw new ArchivoDteError('El sobre no tiene documentos <DTE> legibles');
  }
  const caratula = hijo(hijo(raiz, 'SetDTE'), 'Caratula');
  const rutReceptor = textoDe(caratula, 'RutReceptor') ?? '';
  const nroResol = textoDe(caratula, 'NroResol');
  const firmaSobre = hijos(raiz, 'Signature', NS_DSIG)[0];
  return {
    clase: 'envio',
    documentos: elementos.map((elemento) => ({ elemento, xml: `${DECLARACION_XML}\n${elemento}` })),
    sobre: {
      xml: texto,
      rutEmisor: textoDe(caratula, 'RutEmisor') ?? '',
      rutEnvia: textoDe(caratula, 'RutEnvia') ?? '',
      rutReceptor,
      paraSii: rutReceptor.toUpperCase() === RUT_SII,
      nroResolucion: nroResol === undefined ? null : Number(nroResol),
      fechaResolucion: textoDe(caratula, 'FchResol') ?? null,
      firma: firmaSobre
        ? verificarFirma(doc, firmaSobre)
        : { valida: false, motivo: 'El sobre no está firmado' },
      documentos: elementos.length,
      idSet: hijo(raiz, 'SetDTE').getAttribute('ID') || null,
    },
  };
}

/** Extrae los datos de negocio de un `<DTE>` (sin verificar nada). */
export function leerDte(elemento: string): DteLeido {
  const doc = parsear(elemento);
  const documento = hijo(doc.documentElement, 'Documento');
  const encabezado = hijo(documento, 'Encabezado');
  const idDoc = hijo(encabezado, 'IdDoc');
  const emisor = hijo(encabezado, 'Emisor');
  const receptor = hijo(encabezado, 'Receptor');
  const totales = hijo(encabezado, 'Totales');
  const ted = /<TED[\s>][\s\S]*?<\/TED>/.exec(elemento)?.[0];
  if (!ted) throw new ArchivoDteError('El DTE no tiene timbre (TED)');

  const descuento = hijos(documento, 'DscRcgGlobal').find(
    (d) => textoDe(d, 'TpoMov')?.toUpperCase() === 'D',
  );
  const valorDescuento = descuento ? numero(textoDe(descuento, 'ValorDR')) : undefined;

  return {
    idDocumento: documento.getAttribute('ID') ?? '',
    tipo: entero(textoDe(idDoc, 'TipoDTE'), 'TipoDTE'),
    folio: entero(textoDe(idDoc, 'Folio'), 'Folio'),
    fechaEmision: fecha(textoDe(idDoc, 'FchEmis'), 'FchEmis'),
    fechaVencimiento: textoDe(idDoc, 'FchVenc'),
    formaPago: numero(textoDe(idDoc, 'FmaPago')),
    indTraslado: numero(textoDe(idDoc, 'IndTraslado')),
    tipoDespacho: numero(textoDe(idDoc, 'TipoDespacho')),
    emisor: {
      rut: textoDe(emisor, 'RUTEmisor') ?? '',
      razonSocial: textoDe(emisor, 'RznSoc') ?? textoDe(emisor, 'RznSocEmisor') ?? '',
    },
    receptor: sinVacios({
      rut: textoDe(receptor, 'RUTRecep') ?? '',
      razonSocial: textoDe(receptor, 'RznSocRecep') ?? '',
      giro: textoDe(receptor, 'GiroRecep'),
      direccion: textoDe(receptor, 'DirRecep'),
      comuna: textoDe(receptor, 'CmnaRecep'),
      ciudad: textoDe(receptor, 'CiudadRecep'),
      contacto: textoDe(receptor, 'Contacto'),
      correo: textoDe(receptor, 'CorreoRecep'),
    }),
    totales: {
      neto: numero(textoDe(totales, 'MntNeto')) ?? 0,
      exento: numero(textoDe(totales, 'MntExe')) ?? 0,
      iva: numero(textoDe(totales, 'IVA')) ?? 0,
      total: entero(textoDe(totales, 'MntTotal'), 'MntTotal'),
      tasaIva: numero(textoDe(totales, 'TasaIVA')),
    },
    descuentoGlobal:
      valorDescuento === undefined
        ? undefined
        : textoDe(descuento!, 'TpoValor') === '%'
          ? { porcentaje: valorDescuento }
          : { monto: valorDescuento },
    items: hijos(documento, 'Detalle').map((d, i) => {
      const codigo = hijos(d, 'CdgItem')[0];
      return sinVacios({
        nroLinea: numero(textoDe(d, 'NroLinDet')) ?? i + 1,
        codigo: codigo ? textoDe(codigo, 'VlrCodigo') : undefined,
        nombre: textoDe(d, 'NmbItem') ?? '',
        descripcion: textoDe(d, 'DscItem'),
        cantidad: numero(textoDe(d, 'QtyItem')),
        unidad: textoDe(d, 'UnmdItem'),
        precioUnitario: numero(textoDe(d, 'PrcItem')),
        descuentoPorcentaje: numero(textoDe(d, 'DescuentoPct')),
        descuentoMonto: numero(textoDe(d, 'DescuentoMonto')),
        monto: numero(textoDe(d, 'MontoItem')) ?? 0,
        exento: textoDe(d, 'IndExe') === '1',
      });
    }),
    referencias: hijos(documento, 'Referencia').map((r, i) =>
      sinVacios({
        nroLinea: numero(textoDe(r, 'NroLinRef')) ?? i + 1,
        tipoDocumento: textoDe(r, 'TpoDocRef') ?? '',
        folio: textoDe(r, 'FolioRef') ?? '',
        fecha: textoDe(r, 'FchRef'),
        codigo: numero(textoDe(r, 'CodRef')),
        razon: textoDe(r, 'RazonRef'),
      }),
    ),
    impuestosAdicionales: hijos(totales, 'ImptoReten')
      .map((t) =>
        sinVacios({
          tipo: numero(textoDe(t, 'TipoImp')) ?? 0,
          tasa: numero(textoDe(t, 'TasaImp')),
          monto: numero(textoDe(t, 'MontoImp')) ?? 0,
        }),
      )
      .filter((t) => t.tipo > 0),
    ted,
  };
}

/**
 * Verifica un `<DTE>`: firma XMLDSig del documento, timbre con la llave del CAF y coherencia entre
 * el timbre, el CAF y el encabezado. El DTE se verifica como documento propio, que es como se
 * firmó: dentro del sobre heredaría los espacios de nombres del sobre y la firma no cuadraría.
 */
export function verificarDte(elemento: string): VerificacionDte {
  const datos = leerDte(elemento);
  const firma = verificarFirmaDte(elemento, datos.idDocumento);
  const timbre = verificarTimbre(datos);
  const errores: string[] = [];
  if (!firma.valida) errores.push(`Firma del documento inválida: ${firma.motivo}`);
  if (!timbre.valido) errores.push(`Timbre (TED) inválido: ${timbre.motivo}`);
  if (!validarRut(datos.emisor.rut)) errores.push(`RUT emisor inválido: ${datos.emisor.rut}`);
  if (!validarRut(datos.receptor.rut)) errores.push(`RUT receptor inválido: ${datos.receptor.rut}`);
  return {
    datos,
    firma,
    timbre,
    ambiente: timbre.caf ? (timbre.caf.idk === 100 ? 'certificacion' : 'produccion') : null,
    errores,
  };
}

/**
 * Sistema que emitió el documento, si se reconoce por su `Documento ID`: el facturador gratuito del
 * SII los identifica como `MiPE<rut>-<número>`. Otros sistemas usan IDs libres (`F216T33`…).
 */
export function origenSegunId(idDocumento: string): 'SII_GRATUITO' | null {
  return /^MiPE\d{1,8}-\d+$/i.test(idDocumento) ? 'SII_GRATUITO' : null;
}

/** Nombre local de la raíz de un XML (sin parsearlo entero), para clasificar adjuntos. */
export function raizXml(contenido: Buffer): string | null {
  const texto = contenido.subarray(0, 4096).toString('latin1');
  const sinPrologo = texto.replace(/<\?[\s\S]*?\?>/g, '').replace(/<!--[\s\S]*?-->/g, '');
  return /<(?:[\w.-]+:)?([\w.-]+)[\s>/]/.exec(sinPrologo)?.[1] ?? null;
}

/**
 * Huella del contenido de un `<DTE>` sin el formato: dos copias del mismo documento firmado (el
 * «firmado» suelto y el que va en el sobre) pueden diferir sólo en saltos de línea y sangría.
 */
export function huellaContenidoDte(elemento: string): string {
  const compacto = elemento.replace(/\r\n?/g, '\n').replace(/>\s+</g, '><').trim();
  return createHash('sha256').update(compacto, 'latin1').digest('hex');
}

/**
 * Verifica la firma que cuelga de la raíz de un XML (un sobre, un acuse de recibo): la que firma un
 * hijo por su `ID`.
 */
export function verificarFirmaXml(contenido: Buffer): ResultadoFirma {
  const doc = parsear(textoIso(contenido));
  const firma = hijos(doc.documentElement ?? undefined, 'Signature', NS_DSIG)[0];
  return firma ? verificarFirma(doc, firma) : { valida: false, motivo: 'no está firmado' };
}

/** `<DTE>…</DTE>` de un XML suelto guardado (con o sin declaración). */
export function elementoDte(xml: string): string | null {
  return elementosDte(xml)[0] ?? null;
}

function verificarFirmaDte(elemento: string, idDocumento: string): ResultadoFirma {
  const intentar = (xml: string): ResultadoFirma => {
    const doc = parsear(xml);
    const firma = hijos(doc.documentElement, 'Signature', NS_DSIG)[0];
    if (!firma) return { valida: false, motivo: 'el DTE no está firmado' };
    return verificarFirma(doc, firma, idDocumento);
  };
  const resultado = intentar(elemento);
  // Hay emisores que firman el DTE dentro del espacio de nombres del SII aunque el elemento no lo
  // declare (lo hereda del sobre). Se reintenta así, sólo para verificar: lo guardado no cambia.
  const apertura = /^<DTE\b[^>]*>/.exec(elemento)?.[0] ?? '';
  if (resultado.valida || /\sxmlns=/.test(apertura)) return resultado;
  const conNs = intentar(elemento.replace(/^<DTE\b/, `<DTE xmlns="${NS_SII}"`));
  return conNs.valida ? conNs : resultado;
}

/**
 * Verifica una firma XMLDSig enveloped con C14N inclusiva (la del SII) o exclusiva, sin seguir
 * referencias externas.
 */
function verificarFirma(doc: Document, firma: Element, idEsperado?: string): ResultadoFirma {
  try {
    const signedInfo = hijo(firma, 'SignedInfo', NS_DSIG);
    const c14n = hijo(signedInfo, 'CanonicalizationMethod', NS_DSIG).getAttribute('Algorithm');
    if (c14n !== C14N && c14n !== EXC_C14N) {
      return { valida: false, motivo: `canonicalización no admitida (${c14n})` };
    }
    const algoritmo =
      ALGORITMOS_FIRMA[
        hijo(signedInfo, 'SignatureMethod', NS_DSIG).getAttribute('Algorithm') ?? ''
      ];
    if (!algoritmo) return { valida: false, motivo: 'algoritmo de firma no admitido' };

    const referencias = hijos(signedInfo, 'Reference', NS_DSIG);
    if (referencias.length !== 1) return { valida: false, motivo: 'se esperaba una referencia' };
    const referencia = referencias[0]!;
    const uri = referencia.getAttribute('URI') ?? '';
    if (!uri.startsWith('#')) return { valida: false, motivo: `referencia no admitida (${uri})` };
    const id = uri.slice(1);
    if (idEsperado !== undefined && id !== idEsperado) {
      return { valida: false, motivo: `la firma apunta a ${id}, no al documento ${idEsperado}` };
    }
    const transformaciones = hijos(
      hijos(referencia, 'Transforms', NS_DSIG)[0],
      'Transform',
      NS_DSIG,
    );
    for (const t of transformaciones) {
      if (!TRANSFORMACIONES.has(t.getAttribute('Algorithm') ?? '')) {
        return { valida: false, motivo: 'transformación no admitida' };
      }
    }
    const exclusiva = transformaciones.some((t) => t.getAttribute('Algorithm') === EXC_C14N);
    const digest =
      ALGORITMOS_DIGEST[hijo(referencia, 'DigestMethod', NS_DSIG).getAttribute('Algorithm') ?? ''];
    if (!digest) return { valida: false, motivo: 'algoritmo de digest no admitido' };

    const objetivos = conId(doc, id);
    if (objetivos.length !== 1) {
      return { valida: false, motivo: `el elemento ${id} no existe o está repetido` };
    }
    const objetivo = objetivos[0]!;
    const esperado = (textoDe(referencia, 'DigestValue', NS_DSIG) ?? '').replace(/\s/g, '');
    const canonico = canonicalizarSin(objetivo, firma, exclusiva);
    // C14N produce UTF-8; algunos firmantes calculan sobre los bytes ISO-8859-1.
    const coincide = (['utf8', 'latin1'] as const).some(
      (cod) => createHash(digest).update(canonico, cod).digest('base64') === esperado,
    );
    if (!coincide) return { valida: false, motivo: 'el contenido cambió después de firmarse' };

    const llave = llaveDeFirma(firma);
    if (!llave.publica) return { valida: false, motivo: 'la firma no trae certificado ni llave' };
    const firmaBytes = Buffer.from(
      (textoDe(firma, 'SignatureValue', NS_DSIG) ?? '').replace(/\s/g, ''),
      'base64',
    );
    const signedInfoCanonico = canonicalizar(signedInfo, c14n === EXC_C14N);
    const valida = (['utf8', 'latin1'] as const).some((cod) =>
      createVerify(algoritmo)
        .update(Buffer.from(signedInfoCanonico, cod))
        .verify(llave.publica!, firmaBytes),
    );
    return valida
      ? { valida: true, firmante: llave.firmante }
      : { valida: false, motivo: 'la firma no corresponde a la llave del certificado' };
  } catch (error) {
    return { valida: false, motivo: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Timbre: FRMT es la firma RSA-SHA1 del `<DD>` aplanado (sin espacios entre etiquetas) con la llave
 * privada del CAF; se verifica con la pública (RSAPK) que el mismo CAF trae dentro del DD.
 */
function verificarTimbre(datos: DteLeido): ResultadoTimbre {
  try {
    const dd = /<DD>[\s\S]*<\/DD>/.exec(datos.ted)?.[0];
    const frmt = /<FRMT[^>]*>([^<]+)<\/FRMT>/.exec(datos.ted)?.[1];
    if (!dd || !frmt) return { valido: false, motivo: 'el TED no tiene DD o FRMT' };
    const ted = parsear(datos.ted).documentElement;
    const nodoDd = hijo(ted, 'DD');
    const da = hijo(hijo(nodoDd, 'CAF'), 'DA');
    const rango = hijo(da, 'RNG');
    const rsapk = hijo(da, 'RSAPK');
    const caf: CafDelTimbre = {
      rutEmisor: textoDe(da, 'RE') ?? '',
      tipo: entero(textoDe(da, 'TD'), 'TD del CAF'),
      folioDesde: entero(textoDe(rango, 'D'), 'RNG/D'),
      folioHasta: entero(textoDe(rango, 'H'), 'RNG/H'),
      idk: entero(textoDe(da, 'IDK'), 'IDK'),
      fechaAutorizacion: textoDe(da, 'FA'),
    };
    const llave = createPublicKey({
      key: {
        kty: 'RSA',
        n: base64Url(textoDe(rsapk, 'M') ?? ''),
        e: base64Url(textoDe(rsapk, 'E') ?? ''),
      },
      format: 'jwk',
    });
    const firma = Buffer.from(frmt.replace(/\s/g, ''), 'base64');
    const valido = [dd.replace(/>\s+</g, '><'), dd].some((v) =>
      createVerify('RSA-SHA1').update(Buffer.from(v, 'latin1')).verify(llave, firma),
    );
    if (!valido) return { valido: false, motivo: 'FRMT no corresponde a la llave del CAF', caf };

    const iguales = (a: string | undefined, b: string | number) =>
      (a ?? '').trim().toUpperCase() === String(b).trim().toUpperCase();
    const distintos = [
      ['RE', textoDe(nodoDd, 'RE'), datos.emisor.rut],
      ['TD', textoDe(nodoDd, 'TD'), datos.tipo],
      ['F', textoDe(nodoDd, 'F'), datos.folio],
      ['FE', textoDe(nodoDd, 'FE'), datos.fechaEmision],
      ['RR', textoDe(nodoDd, 'RR'), datos.receptor.rut],
      ['MNT', textoDe(nodoDd, 'MNT'), datos.totales.total],
    ].filter(([, a, b]) => !iguales(a as string | undefined, b as string | number));
    if (distintos.length > 0) {
      return {
        valido: false,
        motivo: `el timbre no coincide con el documento en ${distintos.map(([c]) => c).join(', ')}`,
        caf,
      };
    }
    if (!iguales(caf.rutEmisor, datos.emisor.rut) || caf.tipo !== datos.tipo) {
      return { valido: false, motivo: 'el CAF es de otro emisor o de otro tipo', caf };
    }
    if (datos.folio < caf.folioDesde || datos.folio > caf.folioHasta) {
      return {
        valido: false,
        motivo: `el folio ${datos.folio} está fuera del CAF ${caf.folioDesde}-${caf.folioHasta}`,
        caf,
      };
    }
    return { valido: true, caf };
  } catch (error) {
    return { valido: false, motivo: error instanceof Error ? error.message : String(error) };
  }
}

function llaveDeFirma(firma: Element): {
  publica?: ReturnType<typeof createPublicKey>;
  firmante?: string;
} {
  const keyInfo = hijos(firma, 'KeyInfo', NS_DSIG)[0];
  const certificado = keyInfo
    ? (textoDe(hijos(keyInfo, 'X509Data', NS_DSIG)[0], 'X509Certificate', NS_DSIG) ?? '')
    : '';
  if (certificado) {
    const x509 = new X509Certificate(Buffer.from(certificado.replace(/\s/g, ''), 'base64'));
    const cn = /(?:^|\n)CN=([^\n]+)/.exec(x509.subject)?.[1];
    return { publica: x509.publicKey, firmante: cn };
  }
  const rsa = keyInfo
    ? hijos(hijos(keyInfo, 'KeyValue', NS_DSIG)[0], 'RSAKeyValue', NS_DSIG)[0]
    : undefined;
  if (!rsa) return {};
  return {
    publica: createPublicKey({
      key: {
        kty: 'RSA',
        n: base64Url(textoDe(rsa, 'Modulus', NS_DSIG) ?? ''),
        e: base64Url(textoDe(rsa, 'Exponent', NS_DSIG) ?? ''),
      },
      format: 'jwk',
    }),
  };
}

// --- XML ---------------------------------------------------------------------------------------

function textoIso(contenido: Buffer): string {
  let bytes = contenido;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) bytes = bytes.subarray(3);
  const texto = bytes.toString('latin1');
  const codificacion = /^<\?xml[^>]*encoding=["']([^"']+)["']/i.exec(texto)?.[1]?.toUpperCase();
  const latin1 = !codificacion || ['ISO-8859-1', 'ISO8859-1', 'LATIN1'].includes(codificacion);
  if (!latin1 && /[^\x00-\x7f]/.test(texto)) {
    throw new ArchivoDteError(
      `El XML declara ${codificacion}; los DTE del SII van en ISO-8859-1 y no se pueden convertir sin alterar la firma`,
    );
  }
  return texto;
}

/** Contenido que un navegador ejecutaría si el XML se abriera: no tiene lugar en un DTE. */
const CONTENIDO_ACTIVO =
  /http:\/\/www\.w3\.org\/1999\/xhtml|http:\/\/www\.w3\.org\/2000\/svg|<\?xml-stylesheet|XSL\/Transform/i;

function parsear(xml: string): Document {
  if (/<!DOCTYPE/i.test(xml)) throw new ArchivoDteError('El XML trae DOCTYPE; no se procesa');
  if (CONTENIDO_ACTIVO.test(xml)) {
    throw new ArchivoDteError(
      'El XML trae XHTML, SVG u hojas de estilo; no es un DTE y no se procesa',
    );
  }
  const errores: string[] = [];
  const doc = new DOMParser({
    errorHandler: {
      warning: () => undefined,
      error: (m: string) => errores.push(m),
      fatalError: (m: string) => errores.push(m),
    },
  }).parseFromString(xml, 'text/xml');
  if (errores.length > 0 || !doc.documentElement) {
    throw new ArchivoDteError(`El archivo no es XML válido: ${errores[0] ?? 'sin raíz'}`);
  }
  return doc;
}

function elementosDte(texto: string): string[] {
  return texto.match(/<DTE[\s>][\s\S]*?<\/DTE>/g) ?? [];
}

function hijos(padre: Element | undefined, nombre: string, ns?: string): Element[] {
  if (!padre) return [];
  const lista: Element[] = [];
  for (let n = padre.firstChild; n; n = n.nextSibling) {
    if (n.nodeType !== 1) continue;
    const e = n as Element;
    if (e.localName === nombre && (ns === undefined || e.namespaceURI === ns)) lista.push(e);
  }
  return lista;
}

function hijo(padre: Element | undefined, nombre: string, ns?: string): Element {
  const e = hijos(padre, nombre, ns)[0];
  if (!e) throw new ArchivoDteError(`Falta <${nombre}> en <${padre?.localName ?? '?'}>`);
  return e;
}

function textoDe(padre: Element | undefined, nombre: string, ns?: string): string | undefined {
  const e = hijos(padre, nombre, ns)[0];
  const t = e?.textContent?.trim();
  return t ? t : undefined;
}

function conId(doc: Document, id: string): Element[] {
  const encontrados: Element[] = [];
  const recorrer = (n: Node) => {
    if (n.nodeType === 1) {
      const e = n as Element;
      if (['ID', 'Id', 'id'].some((a) => e.getAttribute(a) === id)) encontrados.push(e);
    }
    for (let h = n.firstChild; h; h = h.nextSibling) recorrer(h);
  };
  recorrer(doc);
  return encontrados;
}

/** Prefijos declarados en los ancestros (el más cercano gana), para la C14N inclusiva. */
function nsAncestros(nodo: Element): Array<{ prefix: string; namespaceURI: string }> {
  const vistos = new Map<string, string>();
  for (let p = nodo.parentNode; p && p.nodeType === 1; p = p.parentNode) {
    const atributos = (p as Element).attributes;
    for (let i = 0; i < atributos.length; i++) {
      const a = atributos.item(i)!;
      // El espacio por omisión no va aquí: el canonicalizador lo toma del propio elemento.
      if (!a.name.startsWith('xmlns:')) continue;
      const prefijo = a.name.slice(6);
      if (!vistos.has(prefijo)) vistos.set(prefijo, a.value);
    }
  }
  return [...vistos].map(([prefix, namespaceURI]) => ({ prefix, namespaceURI }));
}

function canonicalizar(nodo: Element, exclusiva = false): string {
  if (exclusiva) return new ExclusiveCanonicalization().process(nodo, {});
  return new C14nCanonicalization().process(nodo, { ancestorNamespaces: nsAncestros(nodo) });
}

/** C14N del objetivo; si la firma está dentro de él (enveloped), se calcula sin ella. */
function canonicalizarSin(objetivo: Element, firma: Element, exclusiva: boolean): string {
  let dentro = false;
  for (let p = firma.parentNode; p; p = p.parentNode) if (p === objetivo) dentro = true;
  if (!dentro) return canonicalizar(objetivo, exclusiva);
  const padre = firma.parentNode!;
  const siguiente = firma.nextSibling;
  padre.removeChild(firma);
  try {
    return canonicalizar(objetivo, exclusiva);
  } finally {
    padre.insertBefore(firma, siguiente);
  }
}

// --- Valores -----------------------------------------------------------------------------------

function base64Url(b64: string): string {
  return Buffer.from(b64.replace(/\s/g, ''), 'base64').toString('base64url');
}

function numero(v: string | undefined): number | undefined {
  if (v === undefined) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function entero(v: string | undefined, campo: string): number {
  const n = numero(v);
  if (n === undefined || !Number.isInteger(n)) {
    throw new ArchivoDteError(`<${campo}> falta o no es un número entero`);
  }
  return n;
}

function fecha(v: string | undefined, campo: string): string {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new ArchivoDteError(`<${campo}> no es una fecha`);
  return v;
}

function sinVacios<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}
