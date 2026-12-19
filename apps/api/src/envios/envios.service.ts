import type { EnvioSii, EstadoDte, EstadoEnvio, Prisma, PrismaClient } from '@emite-dte/database';
import {
  SiiError,
  SiiGatewayDevlas,
  cargarCertificado,
  esEstadoFinal,
  type Ambiente,
  type CertificadoCargado,
  type EstadisticaEnvio,
  type EstadoEnvioSii,
  type SiiGateway,
} from '@emite-dte/dte-core';
import type PgBoss from 'pg-boss';
import type { Cifrador } from '../comun/cifrado';
import { COLAS, OPCIONES_CONSULTA, OPCIONES_CORREO } from '../comun/cola';
import type { EventoWebhook, Notificador } from '../webhooks/webhooks.core';
import { decidirPorEstadisticas, detalleRechazoEnSobre } from './documentos-del-sobre';

const MAX_CONSULTAS = 40;

/**
 * Lógica de los trabajos de envío al SII y consulta de estado. Es una clase sin Nest para que el
 * worker y la API la compartan tal cual.
 */
export class EnviosService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly cifrador: Cifrador,
    private readonly cola: PgBoss,
    private readonly notificador?: Notificador,
    private readonly crearGateway: (cert: CertificadoCargado, ambiente: Ambiente) => SiiGateway = (
      cert,
      ambiente,
    ) => new SiiGatewayDevlas(cert, ambiente),
  ) {}

  /** Toma un DTE emitido, crea (o reutiliza) su envío y lo sube al SII. Lanza si el SII falla. */
  async enviarDte(dteId: string): Promise<EnvioSii> {
    const dte = await this.prisma.dte.findUniqueOrThrow({
      where: { id: dteId },
      include: { emisor: true },
    });
    if (!dte.xmlSobreSii || dte.folio === null) throw new Error(`El DTE ${dteId} no está emitido`);
    // El historial importado ya lo envió el sistema que lo emitió (ADR-016).
    if (dte.origen !== 'propio')
      throw new Error(`El DTE ${dteId} es importado: no se envía al SII`);
    if (dte.estado === 'aceptado' || dte.estado === 'aceptado_reparos') {
      return this.ultimoEnvio(dteId);
    }

    let envio = await this.prisma.envioSii.findFirst({
      where: { dtes: { some: { dteId } }, estado: { in: ['pendiente', 'error_red'] } },
      orderBy: { createdAt: 'desc' },
    });
    envio ??= await this.prisma.envioSii.create({
      data: {
        emisorId: dte.emisorId,
        ambiente: dte.ambiente,
        xmlEnvio: dte.xmlSobreSii,
        estado: 'pendiente',
        dtes: { create: { dteId } },
      },
    });

    const gateway = await this.gatewayPara(dte.emisorId, dte.ambiente);
    try {
      const resultado = await gateway.enviarSobre(
        envio.xmlEnvio,
        dte.emisor.rut,
        this.rutEnvia(envio.xmlEnvio),
      );
      const actualizado = await this.prisma.envioSii.update({
        where: { id: envio.id },
        data: {
          trackId: resultado.trackId,
          estado: 'enviado',
          enviadoEn: new Date(),
          intentos: { increment: 1 },
          respuestaUpload: { texto: resultado.respuesta },
          ultimoError: null,
        },
      });
      await this.prisma.dte.update({
        where: { id: dteId },
        data: { estado: 'enviado_sii', trackId: resultado.trackId },
      });
      await this.evento(dteId, 'enviado_sii', { envioId: envio.id, trackId: resultado.trackId });
      await this.notificar(dteId, 'dte.enviado_sii');
      await this.cola.send(
        COLAS.CONSULTAR_ESTADO,
        { envioId: envio.id },
        { ...OPCIONES_CONSULTA, startAfter: 10 },
      );
      return actualizado;
    } catch (error) {
      const mensaje = error instanceof Error ? error.message : String(error);
      await this.prisma.envioSii.update({
        where: { id: envio.id },
        data: {
          estado: 'error_red',
          intentos: { increment: 1 },
          ultimoError: mensaje.slice(0, 2000),
          respuestaUpload:
            error instanceof SiiError && error.respuesta ? { texto: error.respuesta } : undefined,
        },
      });
      await this.evento(dteId, 'error_envio', { envioId: envio.id, error: mensaje.slice(0, 500) });
      throw error;
    }
  }

  /** Consulta QueryEstUp; si el estado es final lo propaga al DTE, si no, reprograma la consulta. */
  async consultarEstado(envioId: string): Promise<void> {
    const envio = await this.prisma.envioSii.findUniqueOrThrow({
      where: { id: envioId },
      include: { emisor: true, dtes: true },
    });
    if (!envio.trackId) throw new Error(`El envío ${envioId} no tiene TrackID`);
    if (envio.resueltoEn) return;

    const gateway = await this.gatewayPara(envio.emisorId, envio.ambiente);
    const consultas =
      (
        await this.prisma.envioSii.findUnique({
          where: { id: envioId },
          select: { intentos: true },
        })
      )?.intentos ?? 0;

    let estado: EstadoEnvioSii;
    let glosa: string;
    let respuesta: string;
    let estadisticas: EstadisticaEnvio[] | undefined;
    try {
      ({ estado, glosa, respuesta, estadisticas } = await gateway.consultarEnvio(
        envio.trackId,
        envio.emisor.rut,
      ));
    } catch (error) {
      // Un error de consulta no es un rechazo: se reintenta más tarde.
      const mensaje = error instanceof Error ? error.message : String(error);
      await this.prisma.envioSii.update({
        where: { id: envioId },
        data: { intentos: { increment: 1 }, ultimoError: mensaje.slice(0, 2000) },
      });
      await this.reprogramar(envioId, consultas + 1);
      return;
    }

    if (!esEstadoFinal(estado)) {
      await this.prisma.envioSii.update({
        where: { id: envioId },
        data: { intentos: { increment: 1 }, respuestaEstado: { estado, glosa, texto: respuesta } },
      });
      await this.reprogramar(envioId, consultas + 1);
      return;
    }

    // El estado del sobre no es el de cada documento: un sobre EPR puede traer documentos
    // rechazados (CAF vencido, firma…). La estadística de QueryEstUp lo dice; si no alcanza, se
    // pregunta por cada documento con QueryEstDte. Si esa consulta falla, el envío queda sin
    // resolver y se vuelve a intentar: nunca se da por aceptado lo que no se pudo confirmar.
    const decision = decidirPorEstadisticas(estado, estadisticas, envio.dtes.length);
    const porDocumento = new Map<string, { estado: string; glosa: string; recibido: boolean }>();
    if (decision === 'consultar_cada_uno') {
      try {
        for (const relacion of envio.dtes) {
          porDocumento.set(relacion.dteId, await this.confirmarDocumento(gateway, relacion.dteId));
        }
      } catch (error) {
        const mensaje = error instanceof Error ? error.message : String(error);
        await this.prisma.envioSii.update({
          where: { id: envioId },
          data: {
            intentos: { increment: 1 },
            ultimoError: `Sobre ${estado}; falta confirmar cada documento: ${mensaje}`.slice(
              0,
              2000,
            ),
            respuestaEstado: respuestaEstadoJson(estado, glosa, respuesta, estadisticas),
          },
        });
        await this.reprogramar(envioId, consultas + 1);
        return;
      }
    }

    await this.prisma.envioSii.update({
      where: { id: envioId },
      data: {
        estado: estado as EstadoEnvio,
        resueltoEn: new Date(),
        respuestaEstado: respuestaEstadoJson(estado, glosa, respuesta, estadisticas),
        ultimoError: null,
      },
    });
    for (const relacion of envio.dtes) {
      const documento = porDocumento.get(relacion.dteId);
      const rechazadoEnSobre =
        decision === 'todos_rechazados'
          ? estado === 'EPR' || estado === 'RPR'
          : documento !== undefined && !documento.recibido;
      const estadoDte: EstadoDte = rechazadoEnSobre ? 'rechazado' : aEstadoDte(estado);
      const estadoSii = rechazadoEnSobre ? (documento?.estado ?? 'RCH') : estado;
      const detalle = rechazadoEnSobre
        ? detalleRechazoEnSobre(glosa, documento)
        : documento
          ? `${glosa} · documento ${documento.estado}: ${documento.glosa}`
          : glosa;
      await this.prisma.envioSiiDte.update({
        where: { envioId_dteId: { envioId, dteId: relacion.dteId } },
        data: { estadoDte: estadoSii, glosa: detalle },
      });
      await this.prisma.dte.update({
        where: { id: relacion.dteId },
        data: { estado: estadoDte, estadoSii, estadoSiiDetalle: detalle },
      });
      await this.evento(relacion.dteId, 'estado_sii', {
        envioId,
        estado,
        glosa,
        ...(estadisticas ? { estadisticas: estadisticas as unknown as Prisma.InputJsonArray } : {}),
        ...(documento ? { documento } : {}),
        ...(rechazadoEnSobre ? { rechazadoEnSobre: true } : {}),
      });
      if (estadoDte === 'aceptado' || estadoDte === 'aceptado_reparos') {
        await this.notificar(relacion.dteId, 'dte.aceptado', { conReparos: estado === 'RPR' });
      } else if (estadoDte === 'rechazado') {
        await this.notificar(relacion.dteId, 'dte.rechazado');
      }
      // Aceptado (con o sin reparos): el receptor recibe XML y PDF. El correo nunca bloquea al SII.
      if (estadoDte === 'aceptado' || estadoDte === 'aceptado_reparos') {
        await this.cola.send(COLAS.ENVIAR_CORREO, { dteId: relacion.dteId }, OPCIONES_CORREO);
      }
    }
  }

  /**
   * QueryEstDte con los datos reales del documento. Lanza si el SII no responde o devuelve un
   * estado que no dice si lo tiene (quien llama reintenta más tarde).
   */
  async confirmarDocumento(
    gateway: SiiGateway,
    dteId: string,
  ): Promise<{ estado: string; glosa: string; recibido: boolean }> {
    const dte = await this.prisma.dte.findUniqueOrThrow({
      where: { id: dteId },
      include: { emisor: true },
    });
    const receptor = dte.receptorSnapshot as { rut?: string } | null;
    if (dte.folio === null || !receptor?.rut) {
      throw new Error(`El DTE ${dteId} no tiene folio o receptor para consultar al SII`);
    }
    const r = await gateway.consultarDocumento({
      rutEmisor: dte.emisor.rut,
      rutReceptor: receptor.rut,
      tipoDte: dte.tipoDte,
      folio: dte.folio,
      fechaEmision: dte.fechaEmision.toISOString().slice(0, 10),
      montoTotal: Number(dte.montoTotal),
    });
    if (r.recibido === null) {
      throw new SiiError(`Estado ${r.estado} (${r.glosa}) no dice si el SII tiene el documento`);
    }
    return { estado: r.estado, glosa: r.glosa, recibido: r.recibido };
  }

  /** Los webhooks nunca detienen el flujo del SII: un error queda en el log. */
  private async notificar(
    dteId: string,
    evento: EventoWebhook,
    extra?: Record<string, unknown>,
  ): Promise<void> {
    try {
      await this.notificador?.dte(dteId, evento, extra);
    } catch (error) {
      console.error(
        JSON.stringify({ nivel: 'error', origen: 'webhooks', dteId, evento, msg: String(error) }),
      );
    }
  }

  private async reprogramar(envioId: string, consultas: number): Promise<void> {
    if (consultas >= MAX_CONSULTAS) {
      await this.prisma.envioSii.update({
        where: { id: envioId },
        data: { ultimoError: `Sin estado final tras ${consultas} consultas; revisar a mano` },
      });
      return;
    }
    const espera = Math.min(600, 15 * consultas);
    await this.cola.send(
      COLAS.CONSULTAR_ESTADO,
      { envioId },
      { ...OPCIONES_CONSULTA, startAfter: espera },
    );
  }

  private async gatewayPara(emisorId: string, ambiente: Ambiente): Promise<SiiGateway> {
    const fila = await this.prisma.certificado.findFirst({ where: { emisorId, activo: true } });
    if (!fila) throw new Error(`El emisor ${emisorId} no tiene certificado activo`);
    const cert = cargarCertificado(
      this.cifrador.descifrar(fila.pfxCifrado),
      this.cifrador.descifrarTexto(fila.pfxPasswordCifrado),
    );
    return this.crearGateway(cert, ambiente);
  }

  private rutEnvia(sobreXml: string): string {
    const m = /<RutEnvia>([^<]+)<\/RutEnvia>/.exec(sobreXml);
    if (!m) throw new Error('El sobre no tiene RutEnvia');
    return m[1]!;
  }

  private async ultimoEnvio(dteId: string): Promise<EnvioSii> {
    return this.prisma.envioSii.findFirstOrThrow({
      where: { dtes: { some: { dteId } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  private evento(dteId: string, tipo: string, payload: Prisma.InputJsonObject): Promise<unknown> {
    return this.prisma.dteEvento.create({ data: { dteId, tipo, actorTipo: 'sistema', payload } });
  }
}

/** Lo que se guarda de la respuesta de QueryEstUp, con la estadística por tipo si vino. */
function respuestaEstadoJson(
  estado: EstadoEnvioSii,
  glosa: string,
  texto: string,
  estadisticas: EstadisticaEnvio[] | undefined,
): Prisma.InputJsonObject {
  return {
    estado,
    glosa,
    texto,
    estadisticas: (estadisticas ?? null) as unknown as Prisma.InputJsonValue,
  };
}

export function aEstadoDte(estado: EstadoEnvioSii): EstadoDte {
  switch (estado) {
    case 'EPR':
      return 'aceptado';
    case 'RPR':
      return 'aceptado_reparos';
    case 'RCT':
    case 'RCH':
    case 'RSC':
    case 'RFR':
    case 'RCR':
      return 'rechazado';
    default:
      return 'enviado_sii';
  }
}
