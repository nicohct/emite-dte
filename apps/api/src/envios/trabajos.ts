import type { PrismaClient } from '@emite-dte/database';
import type PgBoss from 'pg-boss';
import type { Cifrador } from '../comun/cifrado';
import type { Transporter } from 'nodemailer';
import {
  COLAS,
  OPCIONES_CONSULTA,
  OPCIONES_ENVIO,
  OPCIONES_WEBHOOK,
  type TrabajoConsultarEstado,
  type TrabajoEntregarWebhook,
  type TrabajoEnviarCorreo,
  type TrabajoEnviarCotizacion,
  type TrabajoEnviarOrdenCompra,
  type TrabajoEnviarMensaje,
  type TrabajoEnviarSii,
  type TrabajoGenerarPdf,
} from '../comun/cola';
import type { CorreoService } from '../documentos/correo';
import type { DocumentosService } from '../documentos/documentos.service';
import { entregar, entregasAtrasadas, type Notificador } from '../webhooks/webhooks.core';
import { purgarIdempotencia } from '../dtes/idempotencia';
import { avisarVencimientos } from '../folios/vencimientos';
import { vencerCotizaciones } from '../cotizaciones/vencimiento';
import type { EnviosService } from './envios.service';
import { accionesBarrido, avisarPendientes, listarPendientes } from './pendientes';

function log(nivel: 'info' | 'error', msg: string, extra: Record<string, unknown> = {}): void {
  console.log(JSON.stringify({ nivel, origen: 'worker', msg, ...extra }));
}

/** Registra los procesadores de cola del worker. Un trabajo a la vez por cola: el SII no premia la concurrencia. */
export async function registrarTrabajos(
  boss: PgBoss,
  envios: EnviosService,
  documentos: DocumentosService,
  correo: CorreoService,
  notificador: Notificador,
  prisma: PrismaClient,
  cifrador: Cifrador,
): Promise<void> {
  await boss.work<TrabajoEnviarSii>(COLAS.ENVIAR_SII, { batchSize: 1 }, async (jobs) => {
    for (const job of jobs) {
      log('info', 'enviar_sii', { dteId: job.data.dteId, jobId: job.id });
      const envio = await envios.enviarDte(job.data.dteId);
      log('info', 'enviado', { dteId: job.data.dteId, trackId: envio.trackId });
    }
  });

  await boss.work<TrabajoConsultarEstado>(
    COLAS.CONSULTAR_ESTADO,
    { batchSize: 1 },
    async (jobs) => {
      for (const job of jobs) {
        log('info', 'consultar_estado', { envioId: job.data.envioId, jobId: job.id });
        await envios.consultarEstado(job.data.envioId);
      }
    },
  );

  await boss.work<TrabajoGenerarPdf>(COLAS.GENERAR_PDF, { batchSize: 1 }, async (jobs) => {
    for (const job of jobs) {
      log('info', 'generar_pdf', { dteId: job.data.dteId, jobId: job.id });
      await documentos.generarArchivos(job.data.dteId);
    }
  });

  await boss.work<TrabajoEnviarCorreo>(COLAS.ENVIAR_CORREO, { batchSize: 1 }, async (jobs) => {
    for (const job of jobs) {
      log('info', 'enviar_correo', { dteId: job.data.dteId, jobId: job.id });
      const resultado = await correo.enviarDte(job.data.dteId, {
        para: job.data.para,
        forzar: job.data.forzar,
      });
      log('info', resultado.enviado ? 'correo enviado' : 'correo omitido', {
        dteId: job.data.dteId,
        ...(resultado.enviado
          ? { destinatarios: resultado.para.length }
          : { motivo: resultado.motivo }),
      });
      if (resultado.enviado) {
        // Fuera del envío: un error aquí no debe hacer que la cola reenvíe el correo.
        await notificador
          .dte(job.data.dteId, 'dte.correo_enviado', { para: resultado.para })
          .catch((e: unknown) =>
            log('error', 'webhook', { dteId: job.data.dteId, msg: String(e) }),
          );
      }
    }
  });

  await boss.work<TrabajoEnviarCotizacion>(
    COLAS.ENVIAR_COTIZACION,
    { batchSize: 1 },
    async (jobs) => {
      for (const job of jobs) {
        log('info', 'enviar_cotizacion', { cotizacionId: job.data.cotizacionId, jobId: job.id });
        const resultado = await correo.enviarCotizacion(job.data.cotizacionId, {
          para: job.data.para,
        });
        log('info', resultado.enviado ? 'cotización enviada' : 'cotización omitida', {
          cotizacionId: job.data.cotizacionId,
          ...(resultado.enviado
            ? { destinatarios: resultado.para.length }
            : { motivo: resultado.motivo }),
        });
      }
    },
  );

  await boss.work<TrabajoEnviarOrdenCompra>(
    COLAS.ENVIAR_ORDEN_COMPRA,
    { batchSize: 1 },
    async (jobs) => {
      for (const job of jobs) {
        log('info', 'enviar_orden_compra', {
          ordenCompraId: job.data.ordenCompraId,
          jobId: job.id,
        });
        const resultado = await correo.enviarOrdenCompra(job.data.ordenCompraId, {
          para: job.data.para,
        });
        log('info', resultado.enviado ? 'orden de compra enviada' : 'orden de compra omitida', {
          ordenCompraId: job.data.ordenCompraId,
          ...(resultado.enviado
            ? { destinatarios: resultado.para.length }
            : { motivo: resultado.motivo }),
        });
      }
    },
  );

  await boss.work<TrabajoEnviarMensaje>(COLAS.ENVIAR_MENSAJE, { batchSize: 1 }, async (jobs) => {
    for (const job of jobs) {
      log('info', 'enviar_mensaje', { origen: job.data.origen, jobId: job.id });
      const resultado = await correo.enviarMensaje(job.data);
      log('info', resultado.enviado ? 'mensaje enviado' : 'mensaje omitido', {
        origen: job.data.origen,
        empresaId: job.data.empresaId,
        ...(resultado.enviado
          ? { destinatarios: resultado.para.length }
          : { motivo: resultado.motivo }),
      });
    }
  });

  await boss.work<TrabajoEntregarWebhook>(
    COLAS.ENTREGAR_WEBHOOK,
    // A diferencia del SII, los destinos son independientes: se entregan en paralelo para que un
    // destino lento (hasta 10 s) o una ráfaga de eventos no atrasen al resto.
    { batchSize: 10, pollingIntervalSeconds: 1 },
    async (jobs) => {
      await Promise.all(
        jobs.map(async (job) => {
          const r = await entregar(prisma, cifrador, job.data.entregaId);
          if (r.estado !== 'omitida') {
            log(r.estado === 'entregada' ? 'info' : 'error', `webhook ${r.estado}`, {
              entregaId: job.data.entregaId,
            });
          }
          if (r.estado === 'reintentar') {
            await boss.send(
              COLAS.ENTREGAR_WEBHOOK,
              { entregaId: job.data.entregaId },
              { ...OPCIONES_WEBHOOK, startAfter: r.segundos },
            );
          }
        }),
      );
    },
  );
}

/**
 * Barrido periódico del worker: vuelve a encolar entregas de webhooks cuyo trabajo se perdió,
 * borra las claves de idempotencia vencidas y vence las cotizaciones enviadas fuera de plazo.
 */
export async function barrer(boss: PgBoss, prisma: PrismaClient): Promise<void> {
  for (const entregaId of await entregasAtrasadas(prisma)) {
    await boss.send(COLAS.ENTREGAR_WEBHOOK, { entregaId }, OPCIONES_WEBHOOK);
  }
  const purgadas = await purgarIdempotencia(prisma);
  if (purgadas > 0) log('info', 'claves de idempotencia vencidas borradas', { purgadas });
  const vencidas = await vencerCotizaciones(prisma);
  if (vencidas > 0) log('info', 'cotizaciones vencidas por fecha', { vencidas });
}

/**
 * Barrido de envíos al SII (docs/procedimientos.md, «Contingencia»): reencola lo que quedó sin
 * trabajo en la cola (un envío que agotó sus reintentos, una consulta que llegó a su tope) y avisa
 * por correo lo que lleva más de 24 horas. El aviso se revisa a lo más cada 15 minutos.
 */
export async function barrerEnvios(
  boss: PgBoss,
  prisma: PrismaClient,
  correo: { transporter?: Transporter; from?: string; para: string[]; url?: string },
  estado: { ultimoAviso?: number } = {},
  ahora = new Date(),
): Promise<void> {
  const pendientes = await listarPendientes(prisma);
  for (const accion of accionesBarrido(pendientes, ahora)) {
    if (accion.tipo === 'reenviar') {
      await boss.send(COLAS.ENVIAR_SII, { dteId: accion.dteId }, OPCIONES_ENVIO);
    } else {
      await boss.send(COLAS.CONSULTAR_ESTADO, { envioId: accion.envioId }, OPCIONES_CONSULTA);
    }
    await prisma.dteEvento.create({
      data: {
        dteId: accion.dteId,
        tipo: 'encolado',
        actorTipo: 'sistema',
        payload: {
          cola: accion.tipo === 'reenviar' ? COLAS.ENVIAR_SII : COLAS.CONSULTAR_ESTADO,
          barrido: true,
        },
      },
    });
    log('info', 'barrido: reencolado', { ...accion });
  }

  if (estado.ultimoAviso && ahora.getTime() - estado.ultimoAviso < 15 * 60_000) return;
  estado.ultimoAviso = ahora.getTime();
  const aviso = await avisarPendientes(prisma, pendientes, ahora, correo);
  if (aviso.avisados > 0) log('info', 'aviso de pendientes enviado', { ...aviso });
  else if (aviso.motivo) log('error', 'pendientes de más de 24 h sin aviso', { ...aviso });
}

/**
 * Revisión de «Folios y certificado» (pocos folios, CAF por vencer, certificado por vencer): a lo
 * más una vez por hora; el correo sale sólo cuando hay algo nuevo o toca repetirlo.
 */
export async function barrerVencimientos(
  prisma: PrismaClient,
  correo: { transporter?: Transporter; from?: string; para: string[]; url?: string },
  estado: { ultimaRevision?: number } = {},
  ahora = new Date(),
): Promise<void> {
  if (estado.ultimaRevision && ahora.getTime() - estado.ultimaRevision < 3600_000) return;
  estado.ultimaRevision = ahora.getTime();
  const aviso = await avisarVencimientos(prisma, ahora, correo);
  if (aviso.avisados > 0) log('info', 'aviso de folios y certificado enviado', { ...aviso });
  else if (aviso.motivo) log('error', 'folios o certificado por vencer sin aviso', { ...aviso });
}
