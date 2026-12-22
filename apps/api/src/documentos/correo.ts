import type { Dte, Emisor, PrismaClient } from '@emite-dte/database';
import { TIPOS_DTE, formatearRut } from '@emite-dte/shared';
import type { Transporter } from 'nodemailer';
import {
  SIN_CORREO,
  salidaFija,
  transporteSmtp,
  type ConfigSmtp,
  type ObtenerSalida,
} from '../correo/salida';
import type { DocumentosService } from './documentos.service';

export { transporteSmtp, type ConfigSmtp } from '../correo/salida';

export interface OpcionesCorreo {
  /** Destinatarios explícitos; si no vienen, el correo DTE del receptor. */
  para?: string[];
  /** Enviar aunque ya se haya enviado antes (reenvío manual). */
  forzar?: boolean;
}

export type ResultadoCorreo =
  { enviado: true; para: string[]; messageId: string } | { enviado: false; motivo: string };

export interface MensajeDte {
  asunto: string;
  texto: string;
  html: string;
  nombreXml: string;
  nombrePdf: string;
}

const PESOS = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP' });

function escapar(v: string): string {
  return v
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Asunto normalizado (docs/06): «Factura electrónica N° 1042 - Empresa SpA», y el cuerpo. */
export function armarMensaje(
  dte: Pick<
    Dte,
    'tipoDte' | 'folio' | 'fechaEmision' | 'montoTotal' | 'ambiente' | 'receptorSnapshot'
  >,
  emisor: Pick<Emisor, 'rut' | 'razonSocial' | 'email' | 'telefono'>,
): MensajeDte {
  const tipo = (TIPOS_DTE as Record<number, string>)[dte.tipoDte] ?? `DTE ${dte.tipoDte}`;
  const prueba = dte.ambiente === 'certificacion' ? '[Certificación] ' : '';
  const fecha = dte.fechaEmision.toISOString().slice(0, 10).split('-').reverse().join('-');
  const receptor = (dte.receptorSnapshot as { razonSocial?: string }).razonSocial ?? '';
  const total = PESOS.format(Number(dte.montoTotal));
  const base = `${formatearRut(emisor.rut).replace('-', '')}_T${dte.tipoDte}F${dte.folio}`;
  const lineas = [
    `Estimados ${receptor}:`,
    '',
    `${emisor.razonSocial} (RUT ${formatearRut(emisor.rut, true)}) les envía la ${tipo.toLowerCase()} N° ${dte.folio}, emitida el ${fecha}, por un total de ${total}.`,
    '',
    'Se adjuntan el XML, que es el documento tributario válido ante el SII, y su representación impresa en PDF.',
    ...(dte.ambiente === 'certificacion'
      ? [
          '',
          'Documento de prueba del ambiente de certificación del SII: no tiene validez tributaria.',
        ]
      : []),
    '',
    'Saludos cordiales,',
    emisor.razonSocial,
    ...[emisor.email, emisor.telefono].filter((v): v is string => !!v),
  ];
  return {
    asunto: `${prueba}${tipo} N° ${dte.folio} - ${emisor.razonSocial}`,
    texto: lineas.join('\n'),
    html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1f2937">${lineas
      .map((l) => (l ? `<p style="margin:0 0 4px">${escapar(l)}</p>` : '<br>'))
      .join('')}</div>`,
    nombreXml: `${base}.xml`,
    nombrePdf: `${base}.pdf`,
  };
}

/**
 * Envío del DTE al receptor: sobre EnvioDTE para el cliente (XML) y PDF, desde la casilla de
 * intercambio. Clase sin Nest para compartirla con el worker. Un error de SMTP se lanza para que la
 * cola reintente; la falta de destinatario o de SMTP no es un error: queda como evento.
 */
/**
 * A quién va un DTE si no se indica: todos los correos DTE activos del cliente en el catálogo (los
 * vigentes hoy, aunque el documento se haya emitido antes de un cambio de casilla). Sin ninguno, el
 * correo que quedó en el documento.
 */
export function destinatariosPorOmision(activos: string[], delDocumento?: string): string[] {
  if (activos.length > 0) return [...new Set(activos)];
  return delDocumento ? [delDocumento] : [];
}

export class CorreoService {
  private readonly fuente: ObtenerSalida;

  /**
   * `smtp`: el correo de salida vigente (`FuenteCorreo`: el de la app o, sin él, el del .env) o un
   * servidor fijo (pruebas).
   */
  constructor(
    private readonly prisma: PrismaClient,
    private readonly documentos: DocumentosService,
    smtp: ConfigSmtp | ObtenerSalida,
    crearTransporte?: (smtp: ConfigSmtp) => Transporter,
  ) {
    this.fuente = 'actual' in smtp ? smtp : salidaFija(smtp, crearTransporte ?? transporteSmtp);
  }

  /** Transporte y remitente vigentes; sin ambos, el correo se omite. */
  private async salida(): Promise<{ transporte: Transporter; from: string } | null> {
    const s = await this.fuente.actual();
    return s.transporter && s.from ? { transporte: s.transporter, from: s.from } : null;
  }

  async enviarDte(dteId: string, opciones: OpcionesCorreo = {}): Promise<ResultadoCorreo> {
    const dte = await this.prisma.dte.findUniqueOrThrow({
      where: { id: dteId },
      include: {
        emisor: true,
        receptor: {
          select: {
            correosDte: {
              where: { activo: true },
              orderBy: { createdAt: 'asc' },
              select: { email: true },
            },
          },
        },
      },
    });
    if (!dte.xmlSobreCliente || dte.folio === null) {
      return this.omitir(dteId, 'El documento no está emitido');
    }
    if (dte.origen !== 'propio') return this.omitir(dteId, 'Documento importado: no se envía');
    if (dte.enviadoReceptorEn && !opciones.forzar) {
      return { enviado: false, motivo: 'Ya enviado' };
    }
    const snapshot = dte.receptorSnapshot as { correo?: string };
    const para = opciones.para?.length
      ? opciones.para
      : destinatariosPorOmision(
          dte.receptor?.correosDte.map((c) => c.email) ?? [],
          snapshot.correo,
        );
    if (para.length === 0) return this.omitir(dteId, 'El receptor no tiene correo DTE');
    const salida = await this.salida();
    if (!salida) return this.omitir(dteId, SIN_CORREO);

    const mensaje = armarMensaje(dte, dte.emisor);
    const pdf = await this.documentos.pdf(dteId);
    try {
      const info = (await salida.transporte.sendMail({
        from: { name: dte.emisor.razonSocial, address: salida.from },
        to: para,
        ...(dte.emisor.email ? { replyTo: dte.emisor.email } : {}),
        subject: mensaje.asunto,
        text: mensaje.texto,
        html: mensaje.html,
        attachments: [
          {
            filename: mensaje.nombreXml,
            content: Buffer.from(dte.xmlSobreCliente, 'latin1'),
            contentType: 'application/xml; charset=ISO-8859-1',
          },
          { filename: mensaje.nombrePdf, content: pdf, contentType: 'application/pdf' },
        ],
      })) as { messageId: string };
      await this.prisma.dte.update({
        where: { id: dteId },
        data: { enviadoReceptorEn: new Date() },
      });
      await this.evento(dteId, 'correo_enviado', { para, messageId: info.messageId });
      return { enviado: true, para, messageId: info.messageId };
    } catch (error) {
      const texto = error instanceof Error ? error.message : String(error);
      await this.evento(dteId, 'correo_error', { para, error: texto.slice(0, 500) });
      throw error;
    }
  }

  /**
   * Un correo ya armado (estado de cuenta, recordatorio de cobro), desde la casilla del sistema con
   * respuesta a la del emisor. Sin SMTP lo omite y lo dice.
   */
  async enviarMensaje(m: {
    emisorId: string;
    para: string[];
    asunto: string;
    texto: string;
    html: string;
  }): Promise<ResultadoCorreo> {
    if (m.para.length === 0) return { enviado: false, motivo: 'Sin destinatarios' };
    const salida = await this.salida();
    if (!salida) return { enviado: false, motivo: SIN_CORREO };
    const emisor = await this.prisma.emisor.findUniqueOrThrow({ where: { id: m.emisorId } });
    const info = (await salida.transporte.sendMail({
      from: { name: emisor.razonSocial, address: salida.from },
      to: m.para,
      ...(emisor.email ? { replyTo: emisor.email } : {}),
      subject: m.asunto,
      text: m.texto,
      html: m.html,
    })) as { messageId: string };
    return { enviado: true, para: m.para, messageId: info.messageId };
  }

  /**
   * Cotización al cliente: sólo el PDF, desde la misma casilla. Va a `para` o, si no, al correo
   * del contacto que quedó en la cotización y, sin él, a los correos DTE del cliente. Al enviarla,
   * un borrador pasa a `enviada`.
   */
  async enviarCotizacion(
    cotizacionId: string,
    opciones: { para?: string[] } = {},
  ): Promise<ResultadoCorreo> {
    const c = await this.prisma.cotizacion.findUniqueOrThrow({
      where: { id: cotizacionId },
      include: {
        emisor: true,
        receptor: {
          select: {
            correosDte: {
              where: { activo: true },
              orderBy: { createdAt: 'asc' },
              select: { email: true },
            },
          },
        },
      },
    });
    const snapshot = c.receptorSnapshot as { correo?: string; razonSocial?: string };
    const para = opciones.para?.length
      ? opciones.para
      : snapshot.correo
        ? [snapshot.correo]
        : destinatariosPorOmision(c.receptor.correosDte.map((x) => x.email));
    const omitir = async (motivo: string): Promise<ResultadoCorreo> => {
      await this.auditarCotizacion(c.id, { correo: 'omitido', motivo });
      return { enviado: false, motivo };
    };
    if (para.length === 0) return omitir('El cliente no tiene correo');
    const salida = await this.salida();
    if (!salida) return omitir(SIN_CORREO);
    const pdf = await this.documentos.pdfCotizacion(c.id);
    const fecha = c.fechaEmision.toISOString().slice(0, 10).split('-').reverse().join('-');
    const vigente = c.vigenteHasta
      ? c.vigenteHasta.toISOString().slice(0, 10).split('-').reverse().join('-')
      : null;
    const lineas = [
      `Estimados ${snapshot.razonSocial ?? ''}:`,
      '',
      `${c.emisor.razonSocial} les envía la cotización N° ${c.numero} del ${fecha}, por un total de ${PESOS.format(Number(c.montoTotal))}${vigente ? `, válida hasta el ${vigente}` : ''}.`,
      '',
      'Se adjunta en PDF. Quedamos atentos a sus comentarios.',
      '',
      'Saludos cordiales,',
      c.emisor.razonSocial,
      ...[c.emisor.email, c.emisor.telefono].filter((v): v is string => !!v),
    ];
    try {
      const info = (await salida.transporte.sendMail({
        from: { name: c.emisor.razonSocial, address: salida.from },
        to: para,
        ...(c.emisor.email ? { replyTo: c.emisor.email } : {}),
        subject: `Cotización N° ${c.numero} - ${c.emisor.razonSocial}`,
        text: lineas.join('\n'),
        html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1f2937">${lineas
          .map((l) => (l ? `<p style="margin:0 0 4px">${escapar(l)}</p>` : '<br>'))
          .join('')}</div>`,
        attachments: [
          { filename: `cotizacion-${c.numero}.pdf`, content: pdf, contentType: 'application/pdf' },
        ],
      })) as { messageId: string };
      await this.prisma.cotizacion.update({
        where: { id: c.id },
        data: {
          enviadaEn: new Date(),
          ...(c.estado === 'borrador' ? { estado: 'enviada', estadoEn: new Date() } : {}),
        },
      });
      await this.auditarCotizacion(c.id, { correo: 'enviado', para, messageId: info.messageId });
      return { enviado: true, para, messageId: info.messageId };
    } catch (error) {
      const texto = error instanceof Error ? error.message : String(error);
      await this.auditarCotizacion(c.id, { correo: 'error', para, error: texto.slice(0, 500) });
      throw error;
    }
  }

  /**
   * Orden de compra al proveedor: sólo el PDF. Va a `para` o, si no, al correo del contacto que
   * quedó en la orden y, sin él, a los correos de la empresa. Un borrador pasa a `enviada`.
   */
  async enviarOrdenCompra(
    ordenCompraId: string,
    opciones: { para?: string[] } = {},
  ): Promise<ResultadoCorreo> {
    const o = await this.prisma.ordenCompra.findUniqueOrThrow({
      where: { id: ordenCompraId },
      include: {
        emisor: true,
        proveedor: {
          select: {
            correosDte: {
              where: { activo: true },
              orderBy: { createdAt: 'asc' },
              select: { email: true },
            },
          },
        },
      },
    });
    const snapshot = o.proveedorSnapshot as { correo?: string; razonSocial?: string };
    const para = opciones.para?.length
      ? opciones.para
      : snapshot.correo
        ? [snapshot.correo]
        : destinatariosPorOmision(o.proveedor.correosDte.map((x) => x.email));
    const auditarOrden = (despues: Record<string, unknown>) =>
      this.prisma.auditoria.create({
        data: {
          tabla: 'ordenes_compra',
          registroId: o.id,
          accion: 'actualizar',
          despues: despues as object,
          actorTipo: 'sistema',
        },
      });
    const omitir = async (motivo: string): Promise<ResultadoCorreo> => {
      await auditarOrden({ correo: 'omitido', motivo });
      return { enviado: false, motivo };
    };
    if (para.length === 0) return omitir('El proveedor no tiene correo');
    const salida = await this.salida();
    if (!salida) return omitir(SIN_CORREO);
    const pdf = await this.documentos.pdfOrdenCompra(o.id);
    const fecha = o.fechaEmision.toISOString().slice(0, 10).split('-').reverse().join('-');
    const entrega = o.fechaEntrega
      ? o.fechaEntrega.toISOString().slice(0, 10).split('-').reverse().join('-')
      : null;
    const lineas = [
      `Estimados ${snapshot.razonSocial ?? ''}:`,
      '',
      `${o.emisor.razonSocial} les envía la orden de compra N° ${o.numero} del ${fecha}${entrega ? `, con entrega el ${entrega}` : ''}.`,
      'Les pedimos citar este número en su factura y en la guía de despacho.',
      '',
      'Se adjunta en PDF. Agradeceremos confirmar su recepción.',
      '',
      'Saludos cordiales,',
      o.emisor.razonSocial,
      ...[o.emisor.email, o.emisor.telefono].filter((v): v is string => !!v),
    ];
    try {
      const info = (await salida.transporte.sendMail({
        from: { name: o.emisor.razonSocial, address: salida.from },
        to: para,
        ...(o.emisor.email ? { replyTo: o.emisor.email } : {}),
        subject: `Orden de compra N° ${o.numero} - ${o.emisor.razonSocial}`,
        text: lineas.join('\n'),
        html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1f2937">${lineas
          .map((l) => (l ? `<p style="margin:0 0 4px">${escapar(l)}</p>` : '<br>'))
          .join('')}</div>`,
        attachments: [
          {
            filename: `orden-compra-${o.numero}.pdf`,
            content: pdf,
            contentType: 'application/pdf',
          },
        ],
      })) as { messageId: string };
      await this.prisma.ordenCompra.update({
        where: { id: o.id },
        data: {
          enviadaEn: new Date(),
          ...(o.estado === 'borrador' ? { estado: 'enviada', estadoEn: new Date() } : {}),
        },
      });
      await auditarOrden({ correo: 'enviado', para, messageId: info.messageId });
      return { enviado: true, para, messageId: info.messageId };
    } catch (error) {
      const texto = error instanceof Error ? error.message : String(error);
      await auditarOrden({ correo: 'error', para, error: texto.slice(0, 500) });
      throw error;
    }
  }

  private auditarCotizacion(id: string, despues: Record<string, unknown>): Promise<unknown> {
    return this.prisma.auditoria.create({
      data: {
        tabla: 'cotizaciones',
        registroId: id,
        accion: 'actualizar',
        despues: despues as object,
        actorTipo: 'sistema',
      },
    });
  }

  private async omitir(dteId: string, motivo: string): Promise<ResultadoCorreo> {
    await this.evento(dteId, 'correo_omitido', { motivo });
    return { enviado: false, motivo };
  }

  private evento(dteId: string, tipo: string, payload: Record<string, unknown>): Promise<unknown> {
    return this.prisma.dteEvento.create({
      data: { dteId, tipo, actorTipo: 'sistema', payload: payload as object },
    });
  }
}
