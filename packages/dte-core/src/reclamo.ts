import type { CertificadoCargado } from './certificado';
import { devlas, type WsReclamoLib } from './devlas';
import { SiiError } from './sii-gateway-devlas';
import type { Ambiente } from './tipos';

/**
 * Acciones del Registro de Aceptación o Reclamo de un DTE recibido (Ley 19.983). ACD acepta el
 * contenido, ERM otorga el recibo de mercaderías o servicios, RCD reclama el contenido, RFP y RFT
 * reclaman la falta parcial o total de mercaderías. Todas son definitivas: el SII no las deshace.
 */
export const ACCIONES_RECIBIDO = {
  ACD: 'Acepta el contenido del documento',
  ERM: 'Otorga recibo de mercaderías o servicios',
  RCD: 'Reclamo al contenido del documento',
  RFP: 'Reclamo por falta parcial de mercaderías',
  RFT: 'Reclamo por falta total de mercaderías',
} as const;

export type AccionRecibido = keyof typeof ACCIONES_RECIBIDO;

export const ACCIONES_ACEPTACION: readonly AccionRecibido[] = ['ACD', 'ERM'];
export const ACCIONES_RECLAMO: readonly AccionRecibido[] = ['RCD', 'RFP', 'RFT'];

/** Tipos que admiten aceptación o reclamo en el SII (código 3 del servicio para los demás). */
export const TIPOS_RECLAMABLES: readonly number[] = [33, 34, 43];

/** Respuesta del servicio tal como la entrega el SII. */
export interface RespuestaReclamo {
  codigo: number;
  glosa: string;
}

/** Qué significa la respuesta de `ingresarAceptacionReclamoDoc` para quien la pidió. */
export type ResultadoReclamo =
  /** Registrado ahora. */
  | 'registrado'
  /** El SII ya tenía ese mismo evento (código 7): el documento queda como se pidió. */
  | 'ya_registrado'
  /** Error interno del SII (código -1): se puede reintentar. */
  | 'reintentar'
  /** El SII no lo acepta (plazo vencido, ya reclamado, tipo no admitido…): no tiene caso reintentar. */
  | 'rechazado';

export function resultadoReclamo(codigo: number): ResultadoReclamo {
  if (codigo === 0) return 'registrado';
  if (codigo === 7) return 'ya_registrado';
  if (codigo === -1) return 'reintentar';
  return 'rechazado';
}

export interface EventoRecibido {
  /** ACD, ERM, RCD, RFP, RFT, o NCA / ENC (nota de crédito del emisor que lo referencia). */
  accion: string;
  glosa: string;
  /** RUT de quien registró el evento, con guion. */
  rutResponsable: string;
  /** Hora de Chile, AAAA-MM-DDTHH:MM:SS. El SII la entrega como DD-MM-AAAA HH:MM:SS. */
  fecha: string;
}

export interface EventosRecibido extends RespuestaReclamo {
  eventos: EventoRecibido[];
}

/** Fecha del SII («29-12-2016 12:05:36») al formato de `timestampChile`. Si no calza, tal cual. */
export function fechaEventoSii(valor: string): string {
  const m = /^(\d{2})-(\d{2})-(\d{4})(?:\s+(\d{2}:\d{2}:\d{2}))?$/.exec(valor.trim());
  if (!m) return valor;
  return `${m[3]}-${m[2]}-${m[1]}T${m[4] ?? '00:00:00'}`;
}

/**
 * Decisión que dejan los eventos del SII: un reclamo manda (el SII no deja aceptar después), luego
 * la aceptación o el recibo. `null` si ningún evento decide (sin eventos, o sólo notas de crédito).
 */
export function decisionSegunEventos(eventos: EventoRecibido[]): 'aceptado' | 'reclamado' | null {
  const acciones = new Set(eventos.map((e) => e.accion));
  if (ACCIONES_RECLAMO.some((a) => acciones.has(a))) return 'reclamado';
  if (ACCIONES_ACEPTACION.some((a) => acciones.has(a))) return 'aceptado';
  return null;
}

export interface DocumentoRecibidoSii {
  /** RUT del proveedor que emitió el documento, con guion. */
  rutEmisor: string;
  tipo: number;
  folio: number;
}

/** Aceptación y reclamo de documentos recibidos ante el SII. */
export interface ReclamoSii {
  readonly ambiente: Ambiente;
  registrar(doc: DocumentoRecibidoSii, accion: AccionRecibido): Promise<RespuestaReclamo>;
  eventos(doc: DocumentoRecibidoSii): Promise<EventosRecibido>;
}

function partirRut(rut: string): [string, string] {
  const limpio = rut.replace(/\./g, '').toUpperCase();
  const m = /^(\d{1,9})-([\dK])$/.exec(limpio);
  if (!m) throw new SiiError(`RUT inválido: ${rut}`);
  return [m[1]!, m[2]!];
}

/**
 * Implementación directa sobre WSRECLAMO (`WsReclamo` de @devlas/dte-sii). Se autentica con el
 * certificado del receptor, que tiene que estar autorizado en el SII para la empresa (código 14 o
 * 17 si no). Los errores de red se lanzan como `SiiError`: la acción puede haber quedado
 * registrada o no, y sólo consultar los eventos lo dice.
 */
export class ReclamoSiiDevlas implements ReclamoSii {
  private readonly ws: WsReclamoLib;

  constructor(
    cert: CertificadoCargado,
    public readonly ambiente: Ambiente,
    opciones: { silencioso?: boolean } = {},
  ) {
    if (opciones.silencioso !== false) devlas.silenceLogger();
    this.ws = new devlas.WsReclamo(cert.lib, ambiente);
  }

  async registrar(doc: DocumentoRecibidoSii, accion: AccionRecibido): Promise<RespuestaReclamo> {
    if (!(accion in ACCIONES_RECIBIDO)) throw new SiiError(`Acción inválida: ${accion}`);
    const [rut, dv] = partirRut(doc.rutEmisor);
    try {
      const r = await this.ws.ingresarAceptacion(rut, dv, doc.tipo, doc.folio, accion);
      return { codigo: r.codResp, glosa: r.descResp };
    } catch (e) {
      throw new SiiError(`WSRECLAMO no respondió: ${(e as Error).message}`);
    }
  }

  async eventos(doc: DocumentoRecibidoSii): Promise<EventosRecibido> {
    const [rut, dv] = partirRut(doc.rutEmisor);
    let r: Awaited<ReturnType<WsReclamoLib['listarEventosHistDoc']>>;
    try {
      r = await this.ws.listarEventosHistDoc(rut, dv, doc.tipo, doc.folio);
    } catch (e) {
      throw new SiiError(`WSRECLAMO no respondió: ${(e as Error).message}`);
    }
    return {
      codigo: r.codResp,
      glosa: r.descResp,
      eventos: r.eventos.map((e) => ({
        accion: e.codEvento,
        glosa: e.descEvento,
        rutResponsable: e.rutResponsable ? `${e.rutResponsable}-${e.dvResponsable}` : '',
        fecha: fechaEventoSii(e.fechaEvento),
      })),
    };
  }
}
