import type { PrismaClient } from '@emite-dte/database';
import { raizXml } from '@emite-dte/dte-core';
import { ImapFlow } from 'imapflow';
import { simpleParser, type Attachment } from 'mailparser';
import type { ObtenerSalida } from '../correo/salida';
import { correspondeAcuse, direccionRespuesta } from './recepcion.core';
import type { RecepcionService } from './recepcion.service';

export interface ConfigCasilla {
  host: string;
  port: number;
  user: string;
  pass: string;
  carpeta: string;
  /** Primera lectura: desde esta fecha (AAAA-MM-DD). Sin ella, los últimos 30 días. */
  desde?: string;
}

export interface ResultadoLectura {
  mensajes: number;
  sobres: number;
  documentos: {
    nuevos: number;
    repetidos: number;
    ajenos: number;
    otroAmbiente: number;
    conError: number;
  };
  acuses: { enviados: number; fallidos: number };
  /** Respuestas de nuestros clientes (RespuestaDTE, EnvioRecibos): se cuentan, no se procesan aún. */
  respuestas: number;
  /** Mensajes que fallaron al procesarse: se registran y se saltan, la lectura sigue. */
  conError: number;
  /** Quedan mensajes por leer: la próxima pasada sigue. */
  pendientes: boolean;
}

/** Acuses por dirección y por hora: un envío legítimo no necesita más. */
const MAX_ACUSES_POR_HORA = 20;

/** Mensajes por pasada: acota memoria y tiempo; el resto queda para la siguiente. */
const MENSAJES_POR_PASADA = 50;
/** Adjuntos de más de esto no son un sobre de DTE razonable. */
const MAX_ADJUNTO = 10_000_000;

/**
 * Lee la casilla de intercambio por IMAP (ADR-018): guarda los DTE recibidos verificados y devuelve
 * el acuse de recibo de cada sobre nuevo. Lee por UID sin marcar ni mover nada: la casilla la usan
 * también personas y otras instalaciones (certificación y producción leen la misma).
 */
export class LectorCasilla {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly recepcion: RecepcionService,
    private readonly config: ConfigCasilla,
    /** Correo de salida vigente (app o .env), para los acuses de recibo. */
    private readonly salida: ObtenerSalida,
  ) {}

  private get clave(): string {
    return `${this.config.user}@${this.config.host}/${this.config.carpeta}`;
  }

  async leer(ahora: Date = new Date()): Promise<ResultadoLectura> {
    const resultado: ResultadoLectura = {
      mensajes: 0,
      sobres: 0,
      documentos: { nuevos: 0, repetidos: 0, ajenos: 0, otroAmbiente: 0, conError: 0 },
      acuses: { enviados: 0, fallidos: 0 },
      respuestas: 0,
      conError: 0,
      pendientes: false,
    };
    let mensajes: Array<{ uid: number; fuente: Buffer; fecha: Date }>;
    let uidValidity: bigint;
    try {
      ({ mensajes, uidValidity } = await this.traer(ahora, resultado));
    } catch (error) {
      await this.prisma.casillaLeida.updateMany({
        where: { casilla: this.clave },
        data: { ultimoError: String(error).slice(0, 500) },
      });
      throw error;
    }

    for (const m of mensajes) {
      let error: string | null = null;
      try {
        await this.procesar(m.fuente, m.fecha, ahora, resultado);
      } catch (e) {
        // Un mensaje que no se puede procesar no detiene la casilla: queda anotado y se sigue.
        error = `UID ${m.uid}: ${String(e)}`.slice(0, 500);
        resultado.conError += 1;
      }
      resultado.mensajes += 1;
      // Avanza mensaje a mensaje: si el proceso cae, no se repite lo ya hecho (y repetirlo tampoco
      // duplicaría: un documento repetido no genera otro acuse).
      await this.prisma.casillaLeida.upsert({
        where: { casilla: this.clave },
        update: { uidValidity, ultimoUid: BigInt(m.uid), leidaEn: new Date(), ultimoError: error },
        create: { casilla: this.clave, uidValidity, ultimoUid: BigInt(m.uid), ultimoError: error },
      });
    }
    if (mensajes.length === 0) {
      await this.prisma.casillaLeida.upsert({
        where: { casilla: this.clave },
        update: { leidaEn: new Date(), ultimoError: null },
        create: { casilla: this.clave, uidValidity, ultimoUid: 0n },
      });
    }
    return resultado;
  }

  /** Mensajes nuevos desde el último UID leído (o desde la fecha inicial), sólo lectura. */
  private async traer(
    ahora: Date,
    resultado: ResultadoLectura,
  ): Promise<{
    mensajes: Array<{ uid: number; fuente: Buffer; fecha: Date }>;
    uidValidity: bigint;
  }> {
    const cliente = new ImapFlow({
      host: this.config.host,
      port: this.config.port,
      secure: this.config.port === 993,
      auth: { user: this.config.user, pass: this.config.pass },
      logger: false,
    });
    await cliente.connect();
    try {
      const candado = await cliente.getMailboxLock(this.config.carpeta, { readOnly: true });
      try {
        const buzon = cliente.mailbox;
        if (!buzon) throw new Error(`No se pudo abrir ${this.config.carpeta}`);
        const estado = await this.prisma.casillaLeida.findUnique({
          where: { casilla: this.clave },
        });
        // Con otro UIDVALIDITY los UID anteriores no significan nada: se relee desde la fecha
        // inicial (lo ya guardado queda como repetido).
        const continuar = estado && estado.uidValidity === buzon.uidValidity;
        const uids = continuar
          ? (
              (await cliente.search({ uid: `${estado.ultimoUid + 1n}:*` }, { uid: true })) || []
            ).filter((u) => BigInt(u) > estado.ultimoUid)
          : (await cliente.search({ since: this.fechaInicial(ahora) }, { uid: true })) || [];
        uids.sort((a, b) => a - b);
        const lote = uids.slice(0, MENSAJES_POR_PASADA);
        resultado.pendientes = uids.length > lote.length;
        const mensajes: Array<{ uid: number; fuente: Buffer; fecha: Date }> = [];
        if (lote.length > 0) {
          for await (const m of cliente.fetch(
            lote,
            { uid: true, source: true, internalDate: true },
            { uid: true },
          )) {
            if (!m.source) continue;
            const interna = m.internalDate ? new Date(m.internalDate) : ahora;
            mensajes.push({ uid: m.uid, fuente: m.source, fecha: interna });
          }
        }
        mensajes.sort((a, b) => a.uid - b.uid);
        return { mensajes, uidValidity: buzon.uidValidity };
      } finally {
        candado.release();
      }
    } finally {
      await cliente.logout().catch(() => undefined);
    }
  }

  private fechaInicial(ahora: Date): Date {
    if (this.config.desde) return new Date(`${this.config.desde}T00:00:00-03:00`);
    return new Date(ahora.getTime() - 30 * 86_400_000);
  }

  private async procesar(
    fuente: Buffer,
    llegada: Date,
    ahora: Date,
    resultado: ResultadoLectura,
  ): Promise<void> {
    const correo = await simpleParser(fuente, { skipHtmlToText: true, skipTextToHtml: true });
    // La fecha en que llegó a la casilla (INTERNALDATE), no la que declara el remitente.
    const recibidoEn = llegada;
    const de = correo.from?.text;
    // El remitente, no el Reply-To: así nadie desvía el acuse a otra dirección con un encabezado.
    const remitente = direccionRespuesta(undefined, correo.from?.value[0]?.address);
    for (const adjunto of correo.attachments.filter(esXml)) {
      const raiz = raizXml(adjunto.content);
      if (raiz === 'RespuestaDTE' || raiz === 'EnvioRecibos') {
        resultado.respuestas += 1;
        continue;
      }
      if (raiz !== 'EnvioDTE') continue;
      resultado.sobres += 1;
      const r = await this.recepcion.recibirArchivo(adjunto.content, {
        origen: 'correo',
        recibidoEn,
        mensajeId: correo.messageId,
        de,
      });
      for (const d of r.documentos) {
        if (d.resultado === 'nuevo') resultado.documentos.nuevos += 1;
        else if (d.resultado === 'repetido') resultado.documentos.repetidos += 1;
        else if (d.resultado === 'ajeno') resultado.documentos.ajenos += 1;
        else if (d.resultado === 'otro_ambiente') resultado.documentos.otroAmbiente += 1;
        else resultado.documentos.conError += 1;
      }
      if (r.error) resultado.documentos.conError += 1;

      // Acuse sólo si hay a quién, a tiempo y sin respondernos a nosotros mismos.
      const smtp = await this.salida.actual();
      const propio = smtp.from?.toLowerCase();
      if (!smtp.transporter || !propio) continue;
      if (!correspondeAcuse(recibidoEn, ahora)) continue;
      const nombre = (adjunto.filename ?? 'EnvioDTE.xml').slice(0, 80);
      const acuse = await this.recepcion.acuseDe(r, nombre);
      if (!acuse) continue;
      // A la casilla que el SII registra para el proveedor si la conocemos; si no, al remitente.
      const respuestaA = acuse.casillaRegistrada ?? remitente;
      if (!respuestaA || respuestaA === propio) continue;
      const haceUnaHora = new Date(ahora.getTime() - 3_600_000);
      if ((await this.recepcion.acusesRecientes(respuestaA, haceUnaHora)) >= MAX_ACUSES_POR_HORA) {
        continue;
      }
      try {
        await smtp.transporter.sendMail({
          from: smtp.from,
          to: respuestaA,
          subject: `Acuse de recibo: ${nombre}`,
          text: `Se adjunta el acuse de recibo (RespuestaDTE) del envío ${nombre}.`,
          inReplyTo: correo.messageId,
          references: correo.messageId,
          attachments: [
            {
              filename: `RespuestaDTE_${nombre.replace(/\.xml$/i, '')}.xml`,
              content: Buffer.from(acuse.xml, 'latin1'),
              contentType: 'application/xml; charset=ISO-8859-1',
            },
          ],
        });
        await this.recepcion.registrarAcuse(acuse.dteRecibidoIds, acuse.xml, {
          a: respuestaA,
          enviadoEn: new Date(),
        });
        resultado.acuses.enviados += 1;
      } catch (error) {
        await this.recepcion.registrarAcuse(acuse.dteRecibidoIds, acuse.xml, {
          error: String(error),
        });
        resultado.acuses.fallidos += 1;
      }
    }
  }
}

function esXml(a: Attachment): boolean {
  if (a.size > MAX_ADJUNTO) return false;
  return /\.xml$/i.test(a.filename ?? '') || /xml/i.test(a.contentType);
}
