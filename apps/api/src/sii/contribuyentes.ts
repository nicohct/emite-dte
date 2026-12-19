/**
 * Autocompletado por RUT (ADR-027): los datos de un contribuyente armados desde lo que ya hay en la
 * base, la ficha pública del SII y, si se configuró, un proveedor externo. Funciones puras; las
 * consultas viven en `ContribuyentesService`.
 */
import { formatearRut } from '@emite-dte/shared';
import { vistaDesdeXml } from '../documentos/vista-dte';

/** De dónde salió un dato, en orden de preferencia. */
export type FuenteContribuyente = 'empresa' | 'recibido' | 'emitido' | 'sii' | 'agente' | 'externo';

export interface DatosParciales {
  razonSocial?: string | null;
  giro?: string | null;
  actecos?: number[];
  direccion?: string | null;
  comuna?: string | null;
  ciudad?: string | null;
  correoIntercambio?: string | null;
}

export interface ParteContribuyente {
  fuente: FuenteContribuyente;
  /** «Factura 33 N° 1234 del 2026-10-01», «Ficha de contribuyente autorizado»… */
  referencia: string;
  datos: DatosParciales;
  /** Páginas web de donde salieron los datos (agente) y qué dato salió de cada una. */
  enlaces?: Array<{ url: string; campos: string[] }>;
}

export interface DatosContribuyente {
  rut: string;
  /** La empresa ya registrada con ese RUT: la interfaz ofrece usarla en vez de crear otra. */
  empresaId: string | null;
  razonSocial: string | null;
  giro: string | null;
  actecos: number[];
  direccion: string | null;
  comuna: string | null;
  ciudad: string | null;
  correoIntercambio: string | null;
  /** Las fuentes que aportaron al menos un dato, en orden de preferencia. */
  fuentes: Array<{
    fuente: FuenteContribuyente;
    referencia: string;
    enlaces?: Array<{ url: string; campos: string[] }>;
  }>;
  /** Lo que no se pudo consultar (SII o proveedor caído, sin certificado…). No impide responder. */
  avisos: string[];
  /**
   * Hay a quién preguntarle lo que falte (el agente o SimpleAPI): la interfaz lo pide sola cuando
   * el RUT no está registrado.
   */
  externoDisponible: boolean;
  /** Por qué no está disponible la búsqueda web (sin clave, apagada o con el límite alcanzado). */
  externoMotivo: string | null;
}

/** Largos del XSD del DTE (RznSocRecep, GiroRecep, DirRecep, CmnaRecep, CiudadRecep) y de la ficha. */
const LARGOS = { razonSocial: 100, giro: 80, direccion: 70, comuna: 20, ciudad: 20 } as const;

function limpio(valor: string | null | undefined, largo?: number): string | null {
  const v = valor?.replace(/\s+/g, ' ').trim();
  if (!v) return null;
  return largo ? v.slice(0, largo).trim() : v;
}

/**
 * Cada dato sale de la primera fuente que lo tiene. La dirección, la comuna y la ciudad van juntas
 * (de la primera fuente con dirección): mezclar la calle de una con la comuna de otra arma un
 * domicilio que no existe.
 */
export function combinarFuentes(
  rut: string,
  partes: ParteContribuyente[],
  extra: {
    empresaId?: string | null;
    avisos?: string[];
    externoDisponible?: boolean;
    externoMotivo?: string | null;
  } = {},
): DatosContribuyente {
  const r: DatosContribuyente = {
    rut: formatearRut(rut),
    empresaId: extra.empresaId ?? null,
    razonSocial: null,
    giro: null,
    actecos: [],
    direccion: null,
    comuna: null,
    ciudad: null,
    correoIntercambio: null,
    fuentes: [],
    avisos: extra.avisos ?? [],
    externoDisponible: extra.externoDisponible ?? false,
    externoMotivo: extra.externoMotivo ?? null,
  };
  const aportan = new Set<ParteContribuyente>();
  // Primero los textos intactos; un «ASESOR?A» sólo si ninguna fuente lo trae entero.
  for (const intactos of [true, false]) {
    const sirve = (v: string | null) => !!v && (!intactos || !perdido(v));
    for (const parte of partes) {
      const d = parte.datos;
      const razonSocial = limpio(d.razonSocial, LARGOS.razonSocial);
      if (!r.razonSocial && sirve(razonSocial)) {
        r.razonSocial = razonSocial;
        aportan.add(parte);
      }
      const giro = limpio(d.giro, LARGOS.giro);
      if (!r.giro && sirve(giro)) {
        r.giro = giro;
        aportan.add(parte);
      }
      if (r.actecos.length === 0 && d.actecos?.length) {
        r.actecos = d.actecos;
        aportan.add(parte);
      }
      const direccion = limpio(d.direccion, LARGOS.direccion);
      const comuna = limpio(d.comuna, LARGOS.comuna);
      if (!r.direccion && sirve(direccion) && (!intactos || !perdido(comuna ?? ''))) {
        r.direccion = direccion;
        r.comuna = comuna;
        r.ciudad = limpio(d.ciudad, LARGOS.ciudad) ?? comuna;
        aportan.add(parte);
      }
      const correo = limpio(d.correoIntercambio)?.toLowerCase() ?? null;
      if (!r.correoIntercambio && correo && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) {
        r.correoIntercambio = correo;
        aportan.add(parte);
      }
    }
  }
  r.fuentes = partes
    .filter((p) => aportan.has(p))
    .map((p) => ({
      fuente: p.fuente,
      referencia: p.referencia,
      ...(p.enlaces?.length ? { enlaces: p.enlaces } : {}),
    }));
  return r;
}

function perdido(v: string): boolean {
  return /\p{L}\?\p{L}/u.test(v);
}

/** Falta algo de lo que el DTE lleva del receptor: vale la pena preguntar a la fuente siguiente. */
export function incompleto(d: DatosContribuyente): boolean {
  return !d.razonSocial || !d.giro || !d.direccion || !d.comuna;
}

/**
 * El emisor de un documento recibido, tal como él mismo se declaró en el XML firmado: el dato más
 * confiable de giro y domicilio de un proveedor. `null` si el XML no se puede leer.
 */
export function datosDesdeXmlRecibido(xml: string): DatosParciales | null {
  try {
    const { emisor } = vistaDesdeXml(xml);
    return {
      razonSocial: emisor.razonSocial,
      giro: emisor.giro,
      direccion: emisor.direccion,
      comuna: emisor.comuna,
      ciudad: emisor.ciudad,
    };
  } catch {
    return null;
  }
}

/** «ASESOR?A»: una letra que no sobrevivió a la codificación (pasa en las copias del SII). */
export function conCaracteresPerdidos(d: DatosParciales): boolean {
  return [d.razonSocial, d.giro, d.direccion, d.comuna].some((v) => perdido(v ?? ''));
}

/** Respuesta de `GET https://rut.simpleapi.cl/v2/{rut}` (documentacion.simpleapi.cl, carpeta RUT). */
export interface RespuestaSimpleApiRut {
  rut?: string;
  razonSocial?: string;
  actividadesEconomicas?: Array<{ codigo?: string; descripcion?: string }>;
  correoIntercambio?: string;
  domicilios?: Array<{ direccion?: string; ciudad?: string; comuna?: string }>;
}

export function datosDesdeSimpleApi(r: RespuestaSimpleApiRut): DatosParciales {
  const actividades = r.actividadesEconomicas ?? [];
  const domicilio = r.domicilios?.find((d) => d.direccion?.trim()) ?? null;
  return {
    razonSocial: r.razonSocial,
    giro: actividades[0]?.descripcion,
    actecos: actividades.map((a) => Number(a.codigo)).filter((n) => Number.isInteger(n) && n > 0),
    direccion: domicilio?.direccion,
    comuna: domicilio?.comuna,
    ciudad: domicilio?.ciudad,
    correoIntercambio: r.correoIntercambio,
  };
}
