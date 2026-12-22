import {
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import type { Webhook, WebhookEntrega } from '@emite-dte/database';
import { z } from 'zod';
import { exigirEmisor, principalActual } from '../auth/contexto';
import { auditar } from '../comun/auditoria';
import { CifradorService, ColaService, PrismaService } from '../comun/comun.module';
import { validar } from '../comun/validacion';
import { EmisoresModule } from '../emisores/emisores.module';
import { EmisoresService } from '../emisores/emisores.service';
import { EVENTOS_WEBHOOK, Notificador, nuevoSecreto, type EventoWebhook } from './webhooks.core';
import { Permiso } from '../auth/decoradores';

const url = z
  .string()
  .trim()
  .max(2000)
  .url()
  .refine((u) => /^https?:$/.test(new URL(u).protocol), 'Sólo URLs http o https');
const eventos = z
  .array(z.enum(EVENTOS_WEBHOOK))
  .min(1)
  .transform((e) => [...new Set(e)]);

export const esquemaCrearWebhook = z.object({
  url,
  descripcion: z.string().trim().max(200).optional(),
  eventos,
});

export const esquemaEditarWebhook = z.object({
  url: url.optional(),
  descripcion: z.string().trim().max(200).nullable().optional(),
  eventos: eventos.optional(),
  activo: z.boolean().optional(),
});

export type WebhookPublico = Omit<Webhook, 'secretoCifrado'>;

function publico(w: Webhook): WebhookPublico {
  const { secretoCifrado: _secreto, ...resto } = w;
  return resto;
}

/**
 * Webhooks por emisor (sólo administradores). El secreto se entrega una vez, al crear o rotar;
 * se guarda cifrado con MASTER_KEY porque hace falta en claro para firmar.
 */
@Injectable()
export class WebhooksService {
  readonly notificador: Notificador;

  constructor(
    private readonly prisma: PrismaService,
    private readonly cifrador: CifradorService,
    private readonly emisores: EmisoresService,
    private readonly cola: ColaService,
  ) {
    this.notificador = new Notificador(prisma.cliente, (id) => cola.encolarWebhook(id));
  }

  /**
   * Evento de un DTE desde la API. Nunca hace fallar la operación que lo origina: el documento
   * ya quedó emitido; un error se registra y la entrega se pierde (limitación conocida).
   */
  async notificarDte(dteId: string, evento: EventoWebhook): Promise<void> {
    try {
      await this.notificador.dte(dteId, evento);
    } catch (error) {
      console.error(
        JSON.stringify({ nivel: 'error', origen: 'webhooks', dteId, evento, msg: String(error) }),
      );
    }
  }

  /** Evento de una cotización desde la API; como `notificarDte`, nunca hace fallar la operación. */
  async notificarCotizacion(
    cotizacionId: string,
    evento: EventoWebhook,
    dteId: string,
  ): Promise<void> {
    try {
      await this.notificador.cotizacion(cotizacionId, evento, dteId);
    } catch (error) {
      console.error(
        JSON.stringify({
          nivel: 'error',
          origen: 'webhooks',
          cotizacionId,
          evento,
          msg: String(error),
        }),
      );
    }
  }

  async listar(emisorId: string): Promise<WebhookPublico[]> {
    await this.emisores.obtener(emisorId);
    const filas = await this.prisma.cliente.webhook.findMany({
      where: { emisorId },
      orderBy: [{ activo: 'desc' }, { createdAt: 'desc' }],
    });
    return filas.map(publico);
  }

  async crear(
    emisorId: string,
    datos: z.infer<typeof esquemaCrearWebhook>,
  ): Promise<{ webhook: WebhookPublico; secreto: string }> {
    await this.emisores.obtener(emisorId);
    const secreto = nuevoSecreto();
    const yo = principalActual();
    const creado = await this.prisma.cliente.$transaction(async (tx) => {
      const w = await tx.webhook.create({
        data: {
          emisorId,
          url: datos.url,
          descripcion: datos.descripcion || null,
          eventos: datos.eventos,
          secretoCifrado: this.cifrador.get().cifrarTexto(secreto),
          creadoPorId: yo?.tipo === 'usuario' ? yo.id : null,
        },
      });
      await auditar(tx, 'webhooks', w.id, 'crear', null, publico(w));
      return w;
    });
    return { webhook: publico(creado), secreto };
  }

  async editar(id: string, datos: z.infer<typeof esquemaEditarWebhook>): Promise<WebhookPublico> {
    const antes = await this.obtener(id);
    return this.prisma.cliente.$transaction(async (tx) => {
      const despues = await tx.webhook.update({
        where: { id },
        data: {
          url: datos.url,
          descripcion: datos.descripcion === undefined ? undefined : datos.descripcion || null,
          eventos: datos.eventos,
          activo: datos.activo,
        },
      });
      await auditar(tx, 'webhooks', id, 'actualizar', publico(antes), publico(despues));
      return publico(despues);
    });
  }

  /** Secreto nuevo de inmediato; el anterior deja de valer para las entregas siguientes. */
  async rotarSecreto(id: string): Promise<{ secreto: string }> {
    await this.obtener(id);
    const secreto = nuevoSecreto();
    await this.prisma.cliente.$transaction(async (tx) => {
      await tx.webhook.update({
        where: { id },
        data: { secretoCifrado: this.cifrador.get().cifrarTexto(secreto) },
      });
      await auditar(tx, 'webhooks', id, 'actualizar', null, { secreto: 'rotado' });
    });
    return { secreto };
  }

  async probar(id: string): Promise<WebhookEntrega> {
    const w = await this.obtener(id);
    if (!w.activo) {
      throw new ConflictException({
        error: { code: 'WEBHOOK_INACTIVO', message: 'Active el webhook para probarlo' },
      });
    }
    const entregaId = await this.notificador.prueba(id);
    return this.prisma.cliente.webhookEntrega.findUniqueOrThrow({ where: { id: entregaId } });
  }

  /** Últimas entregas, más reciente primero; `estado` filtra (pendiente, entregada, fallida). */
  async entregas(id: string, estado?: string, limite = 50): Promise<WebhookEntrega[]> {
    await this.obtener(id);
    return this.prisma.cliente.webhookEntrega.findMany({
      where: {
        webhookId: id,
        ...(estado ? { estado: estado as WebhookEntrega['estado'] } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(limite, 1), 200),
    });
  }

  /** Reintento manual: un intento ahora; si falla y ya agotó el calendario, queda fallida. */
  async reintentar(entregaId: string): Promise<WebhookEntrega> {
    const entrega = await this.prisma.cliente.webhookEntrega.findUnique({
      where: { id: entregaId },
    });
    if (!entrega) throw new NotFoundException(`Entrega ${entregaId} no existe`);
    await this.obtener(entrega.webhookId);
    if (entrega.estado === 'entregada') {
      throw new ConflictException({
        error: { code: 'YA_ENTREGADA', message: 'La entrega ya fue recibida por el destino' },
      });
    }
    const actualizada = await this.prisma.cliente.webhookEntrega.update({
      where: { id: entregaId },
      data: { estado: 'pendiente', proximoIntentoEn: new Date() },
    });
    await this.cola.encolarWebhook(entregaId);
    return actualizada;
  }

  private async obtener(id: string): Promise<Webhook> {
    const w = await this.prisma.cliente.webhook.findUnique({ where: { id } });
    if (!w) throw new NotFoundException(`Webhook ${id} no existe`);
    // Un usuario limitado a algunas empresas no ve ni cambia webhooks de otra.
    exigirEmisor(w.emisorId);
    return w;
  }
}

@Controller()
export class WebhooksController {
  constructor(private readonly webhooks: WebhooksService) {}

  @Get('emisores/:emisorId/webhooks')
  @Permiso('administracion:ver')
  listar(@Param('emisorId') emisorId: string) {
    return this.webhooks.listar(emisorId);
  }

  @Post('emisores/:emisorId/webhooks')
  @Permiso('administracion:crear')
  crear(@Param('emisorId') emisorId: string, @Body() cuerpo: unknown) {
    return this.webhooks.crear(emisorId, validar(esquemaCrearWebhook, cuerpo));
  }

  @Patch('webhooks/:id')
  @Permiso('administracion:modificar')
  editar(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.webhooks.editar(id, validar(esquemaEditarWebhook, cuerpo));
  }

  @Post('webhooks/:id/rotar-secreto')
  @Permiso('administracion:modificar')
  @HttpCode(200)
  rotar(@Param('id') id: string) {
    return this.webhooks.rotarSecreto(id);
  }

  @Post('webhooks/:id/probar')
  @Permiso('administracion:modificar')
  @HttpCode(202)
  probar(@Param('id') id: string) {
    return this.webhooks.probar(id);
  }

  /** `?estado=pendiente|entregada|fallida&limit=50` */
  @Get('webhooks/:id/entregas')
  @Permiso('administracion:ver')
  entregas(
    @Param('id') id: string,
    @Query('estado') estado?: string,
    @Query('limit') limite?: string,
  ) {
    const filtro = validar(z.enum(['pendiente', 'entregada', 'fallida']).optional(), estado);
    return this.webhooks.entregas(id, filtro, limite ? Number(limite) || 50 : 50);
  }

  @Post('webhooks/entregas/:id/reintentar')
  @Permiso('administracion:modificar')
  @HttpCode(202)
  reintentar(@Param('id') id: string) {
    return this.webhooks.reintentar(id);
  }
}

@Module({
  imports: [EmisoresModule],
  controllers: [WebhooksController],
  providers: [WebhooksService],
  exports: [WebhooksService],
})
export class WebhooksModule {}
