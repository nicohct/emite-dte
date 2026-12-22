import { Prisma, type PrismaClient } from '@emite-dte/database';
import type { Transporter } from 'nodemailer';
import { COLAS } from '../comun/cola';

/**
 * Documentos propios que el SII todavía no resuelve (emitidos o enviados sin estado final), con su
 * último envío y si la cola tiene un trabajo vivo para ellos. Sirve a tres cosas: el barrido del
 * worker, que reencola lo que quedó sin trabajo (un envío que agotó sus reintentos o una consulta
 * que llegó a su tope); el aviso por correo de lo que lleva más de 24 horas; y la vista de
 * pendientes (`GET /envios-sii/pendientes`).
 */
export interface Pendiente {
  dteId: string;
  emisorId: string;
  ambiente: 'certificacion' | 'produccion';
  tipoDte: number;
  folio: number;
  fechaEmision: Date;
  estado: 'emitido' | 'enviado_sii';
  receptor: string | null;
  montoTotal: number;
  /** Cuándo se firmó (evento `emitido`); si falta, la creación del documento. */
  emitidoEn: Date;
  envioId: string | null;
  envioEstado: string | null;
  trackId: string | null;
  intentos: number;
  ultimoError: string | null;
  /** Última vez que se tocó el envío (subida, consulta o error). */
  envioActualizadoEn: Date | null;
  /** Hay un trabajo `enviar_sii` creado, en reintento o en curso para el documento. */
  envioEnCola: boolean;
  /** Hay un trabajo `consultar_estado` creado, en reintento o en curso para su envío. */
  consultaEnCola: boolean;
  /** Último aviso por correo de este documento (evento `aviso_pendiente`). */
  avisadoEn: Date | null;
}

const VIVOS = ['created', 'retry', 'active'];

interface FilaPendiente {
  dte_id: string;
  emisor_id: string;
  ambiente: Pendiente['ambiente'];
  tipo_dte: number;
  folio: number;
  fecha_emision: Date;
  estado: Pendiente['estado'];
  receptor: string | null;
  monto_total: string;
  emitido_en: Date;
  envio_id: string | null;
  envio_estado: string | null;
  track_id: string | null;
  intentos: number | null;
  ultimo_error: string | null;
  envio_actualizado_en: Date | null;
  envio_en_cola: boolean;
  consulta_en_cola: boolean;
  avisado_en: Date | null;
}

export async function listarPendientes(
  prisma: PrismaClient,
  /** Un emisor, varios (usuario limitado a algunas empresas) o, sin valor, todos. */
  emisorId?: string | readonly string[],
): Promise<Pendiente[]> {
  const filtroEmisor =
    typeof emisorId === 'string'
      ? Prisma.sql`AND d.emisor_id = ${emisorId}::uuid`
      : emisorId
        ? Prisma.sql`AND d.emisor_id = ANY(${[...emisorId]}::uuid[])`
        : Prisma.empty;
  const filas = await prisma.$queryRaw<FilaPendiente[]>`
    SELECT d.id AS dte_id, d.emisor_id, d.ambiente::text AS ambiente, d.tipo_dte, d.folio,
      d.fecha_emision, d.estado::text AS estado, d.receptor_snapshot->>'razonSocial' AS receptor,
      d.monto_total::text AS monto_total,
      coalesce((SELECT min(e.ocurrido_en) FROM dte_eventos e
                WHERE e.dte_id = d.id AND e.tipo = 'emitido'), d.created_at) AS emitido_en,
      (SELECT max(e.ocurrido_en) FROM dte_eventos e
        WHERE e.dte_id = d.id AND e.tipo = 'aviso_pendiente') AS avisado_en,
      env.id AS envio_id, env.estado::text AS envio_estado, env.track_id, env.intentos,
      env.ultimo_error, env.updated_at AS envio_actualizado_en,
      EXISTS (SELECT 1 FROM cola.job j
              WHERE j.name = ${COLAS.ENVIAR_SII} AND j.state::text = ANY(${VIVOS})
                AND j.data->>'dteId' = d.id::text) AS envio_en_cola,
      (env.id IS NOT NULL AND EXISTS (SELECT 1 FROM cola.job j
              WHERE j.name = ${COLAS.CONSULTAR_ESTADO} AND j.state::text = ANY(${VIVOS})
                AND j.data->>'envioId' = env.id::text)) AS consulta_en_cola
    FROM dtes d
    LEFT JOIN LATERAL (
      SELECT s.* FROM envios_sii s JOIN envios_sii_dtes sd ON sd.envio_id = s.id
      WHERE sd.dte_id = d.id ORDER BY s.created_at DESC LIMIT 1
    ) env ON true
    WHERE d.origen = 'propio' AND d.estado IN ('emitido', 'enviado_sii') AND d.folio IS NOT NULL
      ${filtroEmisor}
    ORDER BY emitido_en`;
  return filas.map((f) => ({
    dteId: f.dte_id,
    emisorId: f.emisor_id,
    ambiente: f.ambiente,
    tipoDte: f.tipo_dte,
    folio: f.folio,
    fechaEmision: f.fecha_emision,
    estado: f.estado,
    receptor: f.receptor,
    montoTotal: Number(f.monto_total),
    emitidoEn: f.emitido_en,
    envioId: f.envio_id,
    envioEstado: f.envio_estado,
    trackId: f.track_id,
    intentos: f.intentos ?? 0,
    ultimoError: f.ultimo_error,
    envioActualizadoEn: f.envio_actualizado_en,
    envioEnCola: f.envio_en_cola,
    consultaEnCola: f.consulta_en_cola,
    avisadoEn: f.avisado_en,
  }));
}

export const BARRIDO = {
  /** Sin trabajo en la cola y sin movimiento durante este tiempo: se reencola. */
  esperaMs: 30 * 60_000,
  /** Más antiguos que esto no se reencolan solos: quedan en la vista y en el aviso. */
  ventanaMs: 7 * 24 * 3600_000,
  /** Desde cuándo un pendiente se avisa por correo, y cada cuánto se repite el aviso. */
  avisoMs: 24 * 3600_000,
};

export type AccionBarrido =
  { tipo: 'reenviar'; dteId: string } | { tipo: 'consultar'; envioId: string; dteId: string };

/** El envío subió y tiene TrackID, pero el SII no da estado final: falta consultar, no subir. */
export function esperaEstado(p: Pendiente): boolean {
  return p.envioEstado === 'enviado' && p.trackId !== null;
}

/**
 * Qué reencolar. Nada que tenga un trabajo vivo en la cola (los reintentos de pg-boss siguen su
 * curso) ni que se haya movido en los últimos 30 minutos. Lo emitido hace más de 7 días no se toca
 * solo: un documento tan atrasado lo revisa una persona.
 */
export function accionesBarrido(
  pendientes: Pendiente[],
  ahora: Date,
  opciones = BARRIDO,
): AccionBarrido[] {
  const acciones: AccionBarrido[] = [];
  for (const p of pendientes) {
    if (ahora.getTime() - p.emitidoEn.getTime() > opciones.ventanaMs) continue;
    const ultimo = (p.envioActualizadoEn ?? p.emitidoEn).getTime();
    if (ahora.getTime() - ultimo < opciones.esperaMs) continue;
    if (esperaEstado(p)) {
      if (!p.consultaEnCola && !p.envioEnCola) {
        acciones.push({ tipo: 'consultar', envioId: p.envioId!, dteId: p.dteId });
      }
    } else if (!p.envioEnCola) {
      acciones.push({ tipo: 'reenviar', dteId: p.dteId });
    }
  }
  return acciones;
}

/** Lo que lleva más de 24 horas sin respuesta y no se avisó en las últimas 24 horas. */
export function paraAvisar(pendientes: Pendiente[], ahora: Date, opciones = BARRIDO): Pendiente[] {
  return pendientes.filter(
    (p) =>
      ahora.getTime() - p.emitidoEn.getTime() >= opciones.avisoMs &&
      (!p.avisadoEn || ahora.getTime() - p.avisadoEn.getTime() >= opciones.avisoMs),
  );
}

const NOMBRES: Record<number, string> = {
  33: 'Factura',
  34: 'Factura exenta',
  39: 'Boleta',
  41: 'Boleta exenta',
  52: 'Guía de despacho',
  56: 'Nota de débito',
  61: 'Nota de crédito',
};

/** Texto del correo de aviso: una línea por documento y qué hacer. */
export function textoAviso(pendientes: Pendiente[], ahora: Date, url?: string): string {
  const lineas = pendientes.map((p) => {
    const horas = Math.floor((ahora.getTime() - p.emitidoEn.getTime()) / 3600_000);
    const estado = esperaEstado(p) ? 'enviado, sin respuesta del SII' : 'sin subir al SII';
    const error = p.ultimoError ? ` Último error: ${p.ultimoError.slice(0, 200)}` : '';
    return `- ${NOMBRES[p.tipoDte] ?? `Tipo ${p.tipoDte}`} ${p.folio} (${p.receptor ?? 'sin receptor'}): ${estado} hace ${horas} h; ${p.intentos} intentos.${error}`;
  });
  return [
    `${pendientes.length === 1 ? 'Un documento lleva' : `${pendientes.length} documentos llevan`} más de 24 horas sin respuesta del SII:`,
    '',
    ...lineas,
    '',
    'El sistema los reintenta solo durante 7 días. Revise la conexión a internet y el estado del SII,',
    `y la vista «Envíos pendientes»${url ? ` (${url.replace(/\/$/, '')}/envios)` : ''}, donde puede reenviarlos o consultar su estado.`,
    'Este aviso se repite cada 24 horas mientras sigan pendientes.',
  ].join('\n');
}

/**
 * Manda un aviso con lo que lleva más de 24 horas y lo anota en la traza de cada documento
 * (`aviso_pendiente`), que es lo que evita repetirlo antes de 24 horas. Sin transporte o sin
 * destinatario no anota nada: el próximo barrido lo vuelve a intentar.
 */
export async function avisarPendientes(
  prisma: PrismaClient,
  pendientes: Pendiente[],
  ahora: Date,
  correo: { transporter?: Transporter; from?: string; para: string[]; url?: string },
): Promise<{ avisados: number; motivo?: string }> {
  const avisar = paraAvisar(pendientes, ahora);
  if (avisar.length === 0) return { avisados: 0 };
  if (!correo.transporter || !correo.from) return { avisados: 0, motivo: 'sin SMTP' };
  const para = correo.para.length > 0 ? correo.para : [correo.from];
  await correo.transporter.sendMail({
    from: correo.from,
    to: para.join(', '),
    subject: `Emite DTE: ${avisar.length} ${avisar.length === 1 ? 'documento' : 'documentos'} sin respuesta del SII hace más de 24 horas`,
    text: textoAviso(avisar, ahora, correo.url),
  });
  await prisma.dteEvento.createMany({
    data: avisar.map((p) => ({
      dteId: p.dteId,
      tipo: 'aviso_pendiente',
      actorTipo: 'sistema' as const,
      payload: { para },
    })),
  });
  return { avisados: avisar.length };
}
