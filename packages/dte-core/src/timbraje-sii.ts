/**
 * Timbraje de folios con el certificado digital (ADR-028), a través de `CafSolicitor` y
 * `FolioService` de @devlas/dte-sii: consultar el tope y los rangos sin usar, pedir un CAF,
 * recuperar uno ya autorizado y anular un tramo de folios.
 *
 * La biblioteca tiene trampas que este módulo esconde:
 * - `anularFolios` sin tramo anula todos los folios sin usar del tipo: aquí el tramo es obligatorio.
 * - `solicitarCafConFallback` y `solicitarCafPorTandas` anulan o piden por su cuenta: no se usan.
 * - Escribe en `baseDir` el CAF (con su clave privada) y el HTML de cada paso: se le da un
 *   directorio temporal propio que se borra al terminar.
 *
 * El ambiente (Maullin o Palena) sale del emisor. Una operación a la vez en el proceso: el SII
 * limita las sesiones del certificado, y la biblioteca guarda la sesión en un registro global.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PortalSiiError, sesionPortalEnMemoria, type CodigoPortalSii } from './portal-sii';
import type { Ambiente } from './tipos';

/** Lo que el SII autoriza hoy para un tipo, sin pedir nada. */
export interface TopeTimbraje {
  /** Máximo de folios por solicitud; null si el SII no lo publicó. */
  maxAutor: number | null;
  /** Folios disponibles según el SII; null si no lo publicó. */
  foliosDisp: number | null;
  /** El SII no está limitando este tipo. */
  sinTope: boolean;
  /** El SII bloqueó el timbraje de este tipo («NO SE AUTORIZA TIMBRAJE»). */
  bloqueado: boolean;
}

/** Un rango timbrado con folios que el SII no ha recibido (página de anulación). */
export interface RangoSinUsarSii {
  desde: number;
  hasta: number;
  /** Folios del rango según el SII. */
  cantidad: number | null;
  /** Fecha de autorización (AAAA-MM-DD), si el SII la mostró. */
  fecha: string | null;
}

export interface CafObtenidoSii {
  /** El XML tal como lo entregó el SII. */
  xml: string;
  desde: number;
  hasta: number;
}

/** Rango ya autorizado que el portal deja volver a bajar. `campos` es opaco: se devuelve tal cual. */
export interface RangoReobtenibleSii {
  desde: number;
  hasta: number;
  cantidad: number;
  anulado: boolean;
  /** El elemento de la biblioteca, que `reobtener` necesita entero. */
  original: unknown;
}

export interface ResultadoAnulacionSii {
  anulados: Array<{ desde: number; hasta: number }>;
  /** `motivo`: `ya-anulado`, `recepcionado` (el SII tiene un documento con ese folio) u otro. */
  rechazados: Array<{ desde: number; hasta: number; motivo: string }>;
}

export interface SesionTimbrajeSii {
  consultarTope(tipoDte: number): Promise<TopeTimbraje>;
  rangosSinUsar(tipoDte: number): Promise<RangoSinUsarSii[]>;
  /**
   * Pide un CAF nuevo. No es idempotente: si falla después de que el SII autorizó, el rango se
   * recupera con `reobtenibles` y `reobtener`, nunca pidiendo otra vez.
   */
  solicitar(tipoDte: number, cantidad: number, minCantidad?: number): Promise<CafObtenidoSii>;
  reobtenibles(tipoDte: number): Promise<RangoReobtenibleSii[]>;
  reobtener(tipoDte: number, rango: RangoReobtenibleSii): Promise<CafObtenidoSii>;
  /** Anula exactamente los folios `desde`–`hasta` que el SII tenga sin usar. */
  anular(
    tipoDte: number,
    desde: number,
    hasta: number,
    motivo: string,
  ): Promise<ResultadoAnulacionSii>;
}

export interface OpcionesTimbraje {
  pfx: Buffer;
  clave: string;
  /** RUT del emisor con guion (76000000-K). */
  rutEmisor: string;
  ambiente: Ambiente;
}

// --- Biblioteca -----------------------------------------------------------------------------

interface ResultadoSolicitud {
  success: boolean;
  xml?: string;
  error?: string;
  errorCode?: string;
  folioDesde?: number;
  folioHasta?: number;
}

/** Lo que este módulo usa de `CafSolicitor` (2.42.x), verificado contra su código fuente. */
export interface CafSolicitorLib {
  solicitar(o: {
    tipoDte: number;
    cantidad: number;
    minCantidad?: number | null;
  }): Promise<ResultadoSolicitud>;
  listarReobtenibles(
    tipoDte: number,
  ): Promise<Array<{ folioDesde: number; folioHasta: number; cantidad: number; anulado: boolean }>>;
  reobtenerCaf(tipoDte: number, rango: unknown): Promise<ResultadoSolicitud>;
}

/** Lo que este módulo usa de `FolioService`: `consultarFolios` y `anularFolios` no están en sus tipos. */
export interface FolioServiceLib {
  consultarTope(o: { tipoDte: number }): Promise<TopeTimbraje>;
  consultarFolios(o: { tipoDte: number }): Promise<{
    ranges: Array<{
      folioDesde: number;
      folioHasta: number;
      cantidad: number | null;
      fecha: string | null;
    }>;
  }>;
  anularFolios(o: {
    tipoDte: number;
    folioDesde: number;
    folioHasta: number;
    motivo: string;
    maxRangos: number;
  }): Promise<{
    anulados: Array<{ folioDesde: number; folioHasta: number }>;
    rechazados: Array<{ folioDesde: number; folioHasta: number; reason?: string }>;
  }>;
}

/** Fábrica de la biblioteca; las pruebas pasan una falsa. */
export interface BibliotecaTimbraje {
  crear(o: {
    ambiente: Ambiente;
    rutEmisor: string;
    pfxBuffer: Buffer;
    pfxPassword: string;
    baseDir: string;
  }): { solicitor: CafSolicitorLib; servicio: FolioServiceLib };
  /** Cierra en el SII las sesiones que la biblioteca dejó abiertas. */
  cerrar(): Promise<void>;
}

const devlas: BibliotecaTimbraje = {
  crear(o) {
    sesionPortalEnMemoria();
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { FolioService } = require('@devlas/dte-sii') as {
      FolioService: new (c: Record<string, unknown>) => FolioServiceLib & {
        cafSolicitor: CafSolicitorLib | null;
      };
    };
    const servicio = new FolioService({
      ...o,
      cafDir: join(o.baseDir, 'caf'),
      debugDir: join(o.baseDir, 'debug'),
      stateDir: join(o.baseDir, 'estado'),
      // Sin archivo de sesión ni registro de folios propio: los folios los lleva Emite DTE.
      sessionPath: null,
      useRegistry: false,
      singleRequest: true,
    });
    if (!servicio.cafSolicitor) throw new Error('FolioService no creó su CafSolicitor');
    return { solicitor: servicio.cafSolicitor, servicio };
  },
  async cerrar() {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { CafSolicitor } = require('@devlas/dte-sii') as {
      CafSolicitor: { closeAllSessions(): Promise<void> };
    };
    await CafSolicitor.closeAllSessions();
  },
};

let fila: Promise<unknown> = Promise.resolve();

/**
 * Abre la sesión de timbraje del emisor, ejecuta `fn` y la cierra en el SII, salga bien o mal.
 * Los errores salen como `PortalSiiError`, con el texto del SII en `mensajePortal`.
 */
export async function conTimbrajeSii<T>(
  opciones: OpcionesTimbraje,
  fn: (sesion: SesionTimbrajeSii) => Promise<T>,
  biblioteca: BibliotecaTimbraje = devlas,
): Promise<T> {
  const turno = fila.then(() => ejecutar(opciones, fn, biblioteca));
  fila = turno.catch(() => undefined);
  return turno;
}

async function ejecutar<T>(
  opciones: OpcionesTimbraje,
  fn: (sesion: SesionTimbrajeSii) => Promise<T>,
  biblioteca: BibliotecaTimbraje,
): Promise<T> {
  const baseDir = await mkdtemp(join(tmpdir(), 'emite-dte-timbraje-'));
  try {
    let lib: ReturnType<BibliotecaTimbraje['crear']>;
    try {
      lib = biblioteca.crear({
        ambiente: opciones.ambiente,
        rutEmisor: opciones.rutEmisor,
        pfxBuffer: opciones.pfx,
        pfxPassword: opciones.clave,
        baseDir,
      });
    } catch (error) {
      throw new PortalSiiError('RESPUESTA_INESPERADA', mensajeDe(error));
    }
    return await fn(sesionSobre(lib.solicitor, lib.servicio));
  } catch (error) {
    throw traducirExcepcion(error);
  } finally {
    await biblioteca.cerrar().catch(() => undefined);
    await rm(baseDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** Texto de `CafSolicitor.solicitar` cuando el primer formulario devuelve la página de autenticación. */
const RECHAZO_ANTES_DEL_FLUJO = 'El SII devolvió página de autenticación';

function sesionSobre(solicitor: CafSolicitorLib, servicio: FolioServiceLib): SesionTimbrajeSii {
  return {
    async consultarTope(tipoDte) {
      const t = await servicio.consultarTope({ tipoDte });
      return {
        maxAutor: t.maxAutor ?? null,
        foliosDisp: t.foliosDisp ?? null,
        sinTope: Boolean(t.sinTope),
        bloqueado: Boolean(t.bloqueado),
      };
    },

    async rangosSinUsar(tipoDte) {
      const r = await servicio.consultarFolios({ tipoDte });
      return r.ranges.map((x) => ({
        desde: x.folioDesde,
        hasta: x.folioHasta,
        cantidad: x.cantidad ?? null,
        fecha: fechaIso(x.fecha),
      }));
    },

    async solicitar(tipoDte, cantidad, minCantidad) {
      if (!Number.isInteger(cantidad) || cantidad < 1) {
        throw new PortalSiiError('RESPUESTA_INESPERADA', `Cantidad inválida: ${cantidad}`);
      }
      const pedir = () =>
        solicitor.solicitar({ tipoDte, cantidad, minCantidad: minCantidad ?? null });
      let r = await pedir();
      // Con una sesión recién abierta, el SII a veces responde la página de autenticación al
      // primer formulario (Maullin, 27-10-2026). Ese rechazo ocurre antes del flujo que timbra,
      // así que no autorizó nada y se reintenta una vez; el otro SESSION_EXPIRED, no.
      if (r.errorCode === 'SESSION_EXPIRED' && r.error === RECHAZO_ANTES_DEL_FLUJO)
        r = await pedir();
      return cafDe(r, tipoDte);
    },

    async reobtenibles(tipoDte) {
      const lista = await solicitor.listarReobtenibles(tipoDte);
      return lista.map((x) => ({
        desde: x.folioDesde,
        hasta: x.folioHasta,
        cantidad: x.cantidad,
        anulado: x.anulado,
        original: x,
      }));
    },

    async reobtener(tipoDte, rango) {
      return cafDe(await solicitor.reobtenerCaf(tipoDte, rango.original), tipoDte);
    },

    async anular(tipoDte, desde, hasta, motivo) {
      if (!Number.isInteger(desde) || !Number.isInteger(hasta) || desde < 1 || hasta < desde) {
        throw new PortalSiiError('RESPUESTA_INESPERADA', `Tramo inválido: ${desde}–${hasta}`);
      }
      const r = await servicio.anularFolios({
        tipoDte,
        folioDesde: desde,
        folioHasta: hasta,
        motivo,
        maxRangos: 20,
      });
      // La biblioteca recorta cada rango del SII al tramo; esto lo asegura por si cambia.
      const dentro = (x: { folioDesde: number; folioHasta: number }) =>
        x.folioDesde >= desde && x.folioHasta <= hasta;
      const fuera = [...r.anulados, ...r.rechazados].filter((x) => !dentro(x));
      if (fuera.length > 0) {
        throw new PortalSiiError(
          'RESPUESTA_INESPERADA',
          `La biblioteca informó folios fuera del tramo ${desde}–${hasta}: revise en sii.cl`,
        );
      }
      return {
        anulados: r.anulados.map((x) => ({ desde: x.folioDesde, hasta: x.folioHasta })),
        rechazados: r.rechazados.map((x) => ({
          desde: x.folioDesde,
          hasta: x.folioHasta,
          motivo: x.reason ?? 'desconocido',
        })),
      };
    },
  };
}

/** El CAF de la respuesta, o el rechazo del SII como `PortalSiiError`. */
function cafDe(r: ResultadoSolicitud, tipoDte: number): CafObtenidoSii {
  if (r.success && r.xml?.includes('<AUTORIZACION')) {
    const rango = /<RNG>\s*<D>(\d+)<\/D>\s*<H>(\d+)<\/H>/.exec(r.xml);
    const td = /<TD>(\d+)<\/TD>/.exec(r.xml);
    if (!rango || Number(td?.[1]) !== tipoDte) {
      throw new PortalSiiError('RESPUESTA_INESPERADA', 'El SII entregó un CAF que no se pudo leer');
    }
    return { xml: r.xml, desde: Number(rango[1]), hasta: Number(rango[2]) };
  }
  const codigo = CODIGOS_SOLICITUD[r.errorCode ?? ''] ?? 'INDETERMINADO';
  const mensaje = r.error ?? 'El SII no entregó el CAF';
  throw new PortalSiiError(codigo, mensaje, r.error);
}

/**
 * `errorCode` de `CafSolicitor` → código estable. `INDETERMINADO` y `RED` pueden ocurrir después de
 * que el SII autorizó: la pantalla ofrece recuperar, no volver a pedir.
 */
const CODIGOS_SOLICITUD: Record<string, CodigoPortalSii> = {
  TIMBRAJE_BLOQUEADO: 'BLOQUEO_TIMBRAJE',
  MAX_AUTOR_INSUFICIENTE: 'TOPE_INSUFICIENTE',
  MAX_AUTOR_EXCEEDED: 'TOPE_INSUFICIENTE',
  EMPRESA_NO_AUTORIZADA: 'EMPRESA_NO_AUTORIZADA',
  USUARIO_SIN_PERMISO: 'SIN_PERMISO',
  NO_AUTORIZADO_INGRESAR_OPCION: 'SIN_PERMISO',
  PERSONA_CON_SITUACIONES_PENDIENTES: 'SITUACIONES_PENDIENTES',
  REQUIERE_TRAMITE_PRESENCIAL: 'TRAMITE_PRESENCIAL',
  VERIFICACION_ACTIVIDADES_PENDIENTE: 'VERIFICACION_ACTIVIDADES',
  WAAP_BLOCKED: 'BLOQUEO_WAAP',
  SSL_CERT_CHAIN: 'CERTIFICADO_NO_HABILITADO',
  SSL_CERT_EXPIRED: 'CERTIFICADO_NO_HABILITADO',
  SSL_ERROR: 'RED',
  NETWORK_ERROR: 'RED',
  RANGO_YA_AUTORIZADO: 'INDETERMINADO',
  RANGO_ANULADO: 'RECHAZADO',
  SESSION_EXPIRED: 'INDETERMINADO',
  UNKNOWN: 'INDETERMINADO',
};

function traducirExcepcion(error: unknown): PortalSiiError {
  if (error instanceof PortalSiiError) return error;
  const mensaje = mensajeDe(error);
  if (
    /EPROTO|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|socket hang up/i.test(mensaje)
  ) {
    return new PortalSiiError('RED', mensaje);
  }
  return new PortalSiiError('RESPUESTA_INESPERADA', mensaje);
}

/** «22-08-2014» → «2014-08-22»; otra forma, null. */
function fechaIso(texto: string | null | undefined): string | null {
  const m = /^(\d{2})[-/](\d{2})[-/](\d{4})/.exec((texto ?? '').trim());
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

function mensajeDe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
