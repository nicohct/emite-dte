/**
 * Portal web del SII con el certificado digital (TLS mutuo, sin clave tributaria), a través de
 * `SiiPortalAuth` de @devlas/dte-sii (ADR-017):
 *
 * - datos del contribuyente y resolución vigente en un ambiente (para crear el emisor),
 * - «Respaldo de DTE» del sistema gratuito (MiPyme): los XML emitidos y recibidos, completos y
 *   firmados, de 20 en 20 (la biblioteca trocea el rango),
 * - antecedentes de un contribuyente autorizado: su casilla de intercambio.
 *
 * Todo es de sólo lectura contra el SII. El respaldo existe sólo en producción (www1.sii.cl): con
 * el resto del sistema en Maullin igual entrega documentos reales, así que quien lo llame decide si
 * la instalación puede recibirlos.
 *
 * Una sesión por certificado a la vez: el SII limita las sesiones abiertas. `conPortalSii` la abre
 * (o reutiliza la del proceso), ejecuta y la cierra en el SII al terminar.
 */
import type { Ambiente } from './tipos';

/** Por qué el portal no entregó lo pedido. `RED` e `INDETERMINADO` se pueden reintentar más tarde. */
export type CodigoPortalSii =
  | 'CAPTCHA'
  | 'BLOQUEO_WAAP'
  | 'LIMITE_SESIONES'
  | 'CERTIFICADO_NO_HABILITADO'
  | 'EMPRESA_NO_AUTORIZADA'
  | 'RECHAZADO'
  | 'INDETERMINADO'
  | 'RED'
  | 'RESPUESTA_INESPERADA'
  // Timbraje de folios (ADR-028): rechazos del SII que no se arreglan insistiendo.
  | 'BLOQUEO_TIMBRAJE'
  | 'TOPE_INSUFICIENTE'
  | 'SIN_PERMISO'
  | 'SITUACIONES_PENDIENTES'
  | 'TRAMITE_PRESENCIAL'
  | 'VERIFICACION_ACTIVIDADES';

export class PortalSiiError extends Error {
  constructor(
    readonly codigo: CodigoPortalSii,
    mensaje: string,
    /** Texto exacto del SII, cuando lo dio: se muestra tal cual. */
    readonly mensajePortal?: string,
  ) {
    super(mensaje);
    this.name = 'PortalSiiError';
  }

  get reintentable(): boolean {
    return this.codigo === 'RED' || this.codigo === 'INDETERMINADO';
  }
}

/** Datos del contribuyente para el emisor, con la resolución del ambiente pedido. */
export interface ContribuyenteSii {
  rut: string;
  razonSocial: string;
  /** Descripción de la primera actividad económica. */
  giro: string;
  actecos: number[];
  direccion: string;
  comuna: string;
  ciudad: string;
  nroResolucion: number | null;
  fechaResolucion: string | null;
}

/** Ficha pública de un contribuyente autorizado como emisor electrónico. */
export interface ContribuyenteAutorizado {
  rut: string;
  razonSocial: string;
  nroResolucion: number | null;
  fechaResolucion: string | null;
  /** «Mail de contacto»: la casilla de intercambio que el contribuyente registró en el SII. */
  correoIntercambio: string | null;
}

export interface TramoRespaldo {
  desde: string;
  hasta: string;
  total: number;
  /** El XML tal como lo entrega el SII (ISO-8859-1): un `<SetDTE>` con hasta 20 `<DTE>`. */
  contenido: Buffer;
}

export interface OpcionesRespaldo {
  /** Emitidos por el contribuyente o recibidos de sus proveedores. */
  origen: 'emitidos' | 'recibidos';
  /** AAAA-MM-DD, ambos incluidos. */
  desde: string;
  hasta: string;
  /** Se llama por cada tramo descargado, del más reciente al más antiguo. */
  alTramo: (tramo: TramoRespaldo) => Promise<void>;
}

/** Un documento de la «Consulta de DTE emitidos» (consemitidos): metadatos, sin XML. */
export type DocumentoConsultaSii = Record<string, unknown> & { tipoDoc: number };

/** Totales de un período en el RCV oficial (consdcv), por tipo de documento. */
export interface ResumenRegistroSii {
  resumen: Array<Record<string, unknown>>;
  cabecera: Record<string, unknown> | null;
}

export interface SesionPortalSii {
  contribuyente(rut: string, ambiente: Ambiente): Promise<ContribuyenteSii>;
  /** `null` si el RUT no es contribuyente autorizado en ese ambiente. */
  contribuyenteAutorizado(rut: string, ambiente: Ambiente): Promise<ContribuyenteAutorizado | null>;
  descargarRespaldo(rut: string, opciones: OpcionesRespaldo): Promise<{ total: number }>;
  /**
   * Documentos emitidos (`ventas`) o recibidos (`compras`) de un mes (AAAA-MM), uno por uno, de la
   * consulta del SII que no pide captcha. No es el RCV oficial ni incluye boletas.
   */
  documentosDelPeriodo(
    rut: string,
    periodo: string,
    operacion: 'ventas' | 'compras',
  ): Promise<{ resumen: Array<Record<string, unknown>>; documentos: DocumentoConsultaSii[] }>;
  /** Totales del RCV oficial de un mes, por estado contable (`REGISTRO` por omisión). */
  resumenRegistro(
    rut: string,
    periodo: string,
    operacion: 'ventas' | 'compras',
    estado?: 'REGISTRO' | 'PENDIENTE' | 'NO_INCLUIR' | 'RECLAMADO',
  ): Promise<ResumenRegistroSii>;
}

type CookieJar = Record<string, string>;
interface RespuestaPortal {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}
interface PeticionPortal {
  method?: string;
  cookieJar?: CookieJar;
  body?: string | null;
  headers?: Record<string, string>;
}

/** Lo que este módulo usa de `SiiPortalAuth` (2.42.x), verificado contra su código fuente. */
interface SiiPortalAuthLib {
  conSesion<T>(fn: (jar: CookieJar) => Promise<T>): Promise<T>;
  autenticar(): Promise<CookieJar>;
  limpiarSesion(): Promise<void>;
  obtenerDatosEmpresa(
    rut: string,
    dv: string,
    jar: CookieJar,
    ambiente: Ambiente,
  ): Promise<{ fch_resol?: string; nro_resol?: number | string; razonSocial?: string }>;
  obtenerDatosContribuyente(
    rut: string,
    dv: string,
    jar: CookieJar,
  ): Promise<{
    razonSocial: string | null;
    giro: string | null;
    direccion: string | null;
    comuna: string | null;
    ciudad: string | null;
    actividades: Array<{ codigo: string; descripcion: string }> | null;
    glosa: string | null;
  }>;
  descargarRespaldoMipyme(
    rut: string,
    dv: string,
    opciones: {
      origen: 'ENV' | 'RCP';
      desde: string;
      hasta: string;
      cookieJar: CookieJar;
      onTramo: (t: { desde: string; hasta: string; total: number; xml: string }) => Promise<void>;
    },
  ): Promise<{ total: number }>;
  obtenerDetalleDtes(
    rut: string,
    dv: string,
    periodo: string,
    operacion: 1 | 2,
    jar: CookieJar,
    ambiente: 'produccion',
  ): Promise<{ resumen: Array<Record<string, unknown>>; detalles: DocumentoConsultaSii[] }>;
  obtenerResumenRegistro(
    rut: string,
    dv: string,
    periodo: string,
    operacion: 'COMPRA' | 'VENTA',
    estado: string,
    jar: CookieJar,
    ambiente: 'produccion',
  ): Promise<ResumenRegistroSii>;
  _request(url: string, opciones: PeticionPortal): Promise<RespuestaPortal>;
  _bloqueosDetectados?: boolean;
}
interface SiiPortalAuthClase {
  new (opciones: { pfxBuffer: Buffer; pfxPassword: string }): SiiPortalAuthLib;
  configurarSesion(puertos: { store?: unknown }): void;
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const SiiPortalAuth = require('@devlas/dte-sii/SiiPortalAuth') as SiiPortalAuthClase;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { MemorySessionStore } = require('@devlas/dte-sii') as {
  MemorySessionStore: new () => unknown;
};

let sesionEnMemoria = false;

/**
 * Las cookies del portal viven en memoria del proceso, no en un archivo en disco. La biblioteca
 * comparte ese almacén entre `SiiPortalAuth` y el timbraje (`timbraje-sii.ts`).
 */
export function sesionPortalEnMemoria(): void {
  if (sesionEnMemoria) return;
  SiiPortalAuth.configurarSesion({ store: new MemorySessionStore() });
  sesionEnMemoria = true;
}

/**
 * Abre (o reutiliza) la sesión del certificado en el portal del SII, ejecuta `fn` y la cierra en el
 * SII al terminar, salga bien o mal. Las llamadas con el mismo certificado se ejecutan de a una.
 */
export async function conPortalSii<T>(
  pfx: Buffer,
  clave: string,
  fn: (sesion: SesionPortalSii) => Promise<T>,
): Promise<T> {
  sesionPortalEnMemoria();
  let auth: SiiPortalAuthLib;
  try {
    auth = new SiiPortalAuth({ pfxBuffer: pfx, pfxPassword: clave });
  } catch (error) {
    throw new PortalSiiError('RESPUESTA_INESPERADA', mensajeDe(error));
  }
  detectarBloqueos(auth);
  try {
    return await auth.conSesion(async (jar) => {
      try {
        return await fn(sesionSobre(auth, jar));
      } finally {
        await auth
          ._request('https://herculesr.sii.cl/cgi_AUT2000/autLogout.cgi', { cookieJar: jar })
          .catch(() => undefined);
        await auth.limpiarSesion().catch(() => undefined);
      }
    });
  } catch (error) {
    throw traducir(error);
  }
}

function sesionSobre(auth: SiiPortalAuthLib, jarInicial: CookieJar): SesionPortalSii {
  let jar = jarInicial;
  return {
    async contribuyente(rut, ambiente) {
      const [numero, dv] = partesRut(rut);
      // Secuencial: las dos páginas comparten cookies y en paralelo una pisa a la otra. A veces la
      // sesión pasa la validación pero ad_empresa2 devuelve otra página: se reintenta una vez con
      // una sesión nueva (mismo criterio que `SiiPortalAuth.obtenerEmisor`).
      let resolucion: Awaited<ReturnType<SiiPortalAuthLib['obtenerDatosEmpresa']>> | undefined;
      for (let intento = 1; ; intento++) {
        try {
          resolucion = await auth.obtenerDatosEmpresa(numero, dv, jar, ambiente);
          break;
        } catch (error) {
          if (intento === 2 || noSeReintenta(error)) throw error;
          await auth.limpiarSesion();
          jar = await auth.autenticar();
        }
      }
      const datos = await auth.obtenerDatosContribuyente(numero, dv, jar);
      const actecos = (datos.actividades ?? [])
        .map((a) => Number(a.codigo))
        .filter((n) => Number.isInteger(n) && n > 0);
      return {
        rut: `${numero}-${dv}`,
        razonSocial: datos.razonSocial ?? resolucion.razonSocial ?? '',
        giro: datos.actividades?.[0]?.descripcion ?? datos.glosa ?? '',
        actecos,
        direccion: datos.direccion ?? '',
        comuna: datos.comuna ?? '',
        ciudad: datos.ciudad ?? datos.comuna ?? '',
        nroResolucion:
          resolucion.nro_resol === undefined || resolucion.nro_resol === ''
            ? null
            : Number(resolucion.nro_resol),
        fechaResolucion: resolucion.fch_resol ?? null,
      };
    },

    async contribuyenteAutorizado(rut, ambiente) {
      const [numero, dv] = partesRut(rut);
      const host = ambiente === 'produccion' ? 'palena.sii.cl' : 'maullin.sii.cl';
      const r = await auth._request(`https://${host}/cvc_cgi/dte/ce_consulta_e`, {
        method: 'POST',
        cookieJar: jar,
        body: `RUT_EMP=${numero}&DV_EMP=${dv}&ACEPTAR=Consultar`,
      });
      return leerContribuyenteAutorizado(r.body);
    },

    async descargarRespaldo(rut, opciones) {
      const [numero, dv] = partesRut(rut);
      try {
        return await auth.descargarRespaldoMipyme(numero, dv, {
          origen: opciones.origen === 'emitidos' ? 'ENV' : 'RCP',
          desde: opciones.desde,
          hasta: opciones.hasta,
          cookieJar: jar,
          onTramo: (t) =>
            opciones.alTramo({
              desde: t.desde,
              hasta: t.hasta,
              total: t.total,
              // La biblioteca decodifica las páginas del SII como latin1: un byte, un carácter.
              contenido: Buffer.from(t.xml, 'latin1'),
            }),
        });
      } catch (error) {
        // «No existe información en MIPYME»: el veredicto es que no hay nada que bajar.
        if ((error as { code?: string }).code === 'RESPALDO_SIN_DATOS') return { total: 0 };
        throw error;
      }
    },

    // Ambas consultas existen sólo en producción (www4.sii.cl): son el registro tributario real.
    async documentosDelPeriodo(rut, periodo, operacion) {
      const [numero, dv] = partesRut(rut);
      const r = await auth.obtenerDetalleDtes(
        numero,
        dv,
        periodo,
        operacion === 'ventas' ? 2 : 1,
        jar,
        'produccion',
      );
      return { resumen: r.resumen, documentos: r.detalles };
    },

    async resumenRegistro(rut, periodo, operacion, estado = 'REGISTRO') {
      const [numero, dv] = partesRut(rut);
      return auth.obtenerResumenRegistro(
        numero,
        dv,
        periodo,
        operacion === 'ventas' ? 'VENTA' : 'COMPRA',
        estado,
        jar,
        'produccion',
      );
    },
  };
}

/**
 * Lee la ficha de `ce_consulta_e` (CONSULTA CONTRIBUYENTES AUTORIZADOS): una tabla de pares
 * etiqueta/valor. `null` si el SII dice que el RUT no es contribuyente autorizado.
 */
export function leerContribuyenteAutorizado(html: string): ContribuyenteAutorizado | null {
  if (/no es un Contribuyente autorizado/i.test(html)) return null;
  const campos = new Map<string, string>();
  for (const fila of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const celdas = [...fila[1]!.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) =>
      textoHtml(m[1]!),
    );
    if (celdas.length === 2 && celdas[0]) campos.set(normalizar(celdas[0]), celdas[1]!);
  }
  const rut = campos.get('rut');
  if (!rut) {
    throw new PortalSiiError(
      'RESPUESTA_INESPERADA',
      'La consulta de contribuyentes autorizados no devolvió la ficha esperada',
    );
  }
  const resolucion = campos.get('n resolucion');
  const fecha = /^(\d{2})-(\d{2})-(\d{4})$/.exec(campos.get('fecha resolucion') ?? '');
  const correo = (campos.get('mail de contacto') ?? '').trim().toLowerCase();
  return {
    rut: rut.toUpperCase(),
    razonSocial: campos.get('razon social/nombres') ?? '',
    nroResolucion: resolucion && /^\d+$/.test(resolucion) ? Number(resolucion) : null,
    fechaResolucion: fecha ? `${fecha[3]}-${fecha[2]}-${fecha[1]}` : null,
    correoIntercambio: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo) ? correo : null,
  };
}

/**
 * El firewall del SII (WAAP) responde 403 o una página «The requested URL was rejected»; sin esto
 * la biblioteca lo informa como una página que no entendió.
 */
function detectarBloqueos(auth: SiiPortalAuthLib): void {
  if (auth._bloqueosDetectados) return;
  const original = auth._request.bind(auth);
  auth._request = async (url, opciones) => {
    const r = await original(url, opciones);
    if (
      r.status === 403 ||
      /The requested URL was rejected|Request Rejected|acceso restringido/i.test(
        r.body.slice(0, 4000),
      )
    ) {
      throw new PortalSiiError(
        'BLOQUEO_WAAP',
        'El firewall del SII rechazó la conexión desde esta IP; esperar antes de reintentar',
      );
    }
    return r;
  };
  auth._bloqueosDetectados = true;
}

function noSeReintenta(error: unknown): boolean {
  return error instanceof PortalSiiError || traducir(error).codigo !== 'RESPUESTA_INESPERADA';
}

/** Lleva los errores de la biblioteca a un código estable, con el texto del SII cuando lo hay. */
function traducir(error: unknown): PortalSiiError {
  if (error instanceof PortalSiiError) return error;
  const e = error as { code?: string; message?: string; mensajePortal?: string };
  const mensaje = mensajeDe(error);
  const codigos: Record<string, CodigoPortalSii> = {
    RESPALDO_CAPTCHA: 'CAPTCHA',
    WAAP_BLOCKED: 'BLOQUEO_WAAP',
    SII_LIMITE_SESIONES: 'LIMITE_SESIONES',
    CERTIFICADO_NO_HABILITADO: 'CERTIFICADO_NO_HABILITADO',
    EMPRESA_NO_AUTORIZADA: 'EMPRESA_NO_AUTORIZADA',
    RESPALDO_RECHAZADO: 'RECHAZADO',
    RESPALDO_SIN_EMPRESA: 'RECHAZADO',
    RESPALDO_INDETERMINADO: 'INDETERMINADO',
  };
  const codigo = e.code ? codigos[e.code] : undefined;
  if (codigo) return new PortalSiiError(codigo, mensaje, e.mensajePortal);
  if (
    /EPROTO|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|socket hang up|tiempo de espera/i.test(
      `${e.code ?? ''} ${mensaje}`,
    )
  ) {
    return new PortalSiiError('RED', mensaje);
  }
  return new PortalSiiError('RESPUESTA_INESPERADA', mensaje, e.mensajePortal);
}

function mensajeDe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function partesRut(rut: string): [string, string] {
  const m = /^(\d{1,8})-?([\dkK])$/.exec(rut.replace(/\./g, '').trim());
  if (!m) throw new PortalSiiError('RESPUESTA_INESPERADA', `RUT inválido: ${rut}`);
  return [m[1]!, m[2]!.toUpperCase()];
}

const ENTIDADES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  aacute: 'á',
  eacute: 'é',
  iacute: 'í',
  oacute: 'ó',
  uacute: 'ú',
  ntilde: 'ñ',
  Aacute: 'Á',
  Eacute: 'É',
  Iacute: 'Í',
  Oacute: 'Ó',
  Uacute: 'Ú',
  Ntilde: 'Ñ',
};

function textoHtml(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(\w+);/g, (m, e: string) => ENTIDADES[e] ?? m)
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, ' ')
    .trim();
}

/** Etiqueta sin tildes, signos ni mayúsculas: «N° Resolución» → «n resolucion». */
function normalizar(etiqueta: string): string {
  return etiqueta
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z/ ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
