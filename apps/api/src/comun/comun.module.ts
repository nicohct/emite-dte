import {
  Global,
  Injectable,
  Module,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { obtenerPrisma, type PrismaClient } from '@emite-dte/database';
import type PgBoss from 'pg-boss';
import { ConfigService } from './config.service';

export { ConfigService } from './config.service';
import { Cifrador, cifradorDesdeEnv } from './cifrado';
import {
  COLAS,
  OPCIONES_CONSULTA,
  OPCIONES_CORREO,
  OPCIONES_ENVIO,
  OPCIONES_PDF,
  OPCIONES_TAREA_SII,
  OPCIONES_WEBHOOK,
  crearCola,
  type TrabajoEnviarCorreo,
  type TrabajoEnviarCotizacion,
  type TrabajoEnviarOrdenCompra,
  type TrabajoEnviarMensaje,
} from './cola';

@Injectable()
export class PrismaService implements OnModuleDestroy {
  readonly cliente: PrismaClient = obtenerPrisma();

  async onModuleDestroy(): Promise<void> {
    await this.cliente.$disconnect();
  }
}

/** Cifrador perezoso: sólo exige MASTER_KEY cuando algo lo usa. */
@Injectable()
export class CifradorService {
  private instancia?: Cifrador;

  constructor(private readonly config: ConfigService) {}

  get(): Cifrador {
    if (!this.instancia) this.instancia = cifradorDesdeEnv(this.config.valores.MASTER_KEY);
    return this.instancia;
  }
}

/** Productor de trabajos para el worker. */
@Injectable()
export class ColaService implements OnModuleInit, OnModuleDestroy {
  private boss?: PgBoss;

  constructor(private readonly config: ConfigService) {}

  /** Fuera de Nest (el worker): usa la cola que el proceso ya abrió. */
  static conCola(config: ConfigService, boss: PgBoss): ColaService {
    const cola = new ColaService(config);
    cola.boss = boss;
    return cola;
  }

  async onModuleInit(): Promise<void> {
    if (this.config.valores.DATABASE_URL) {
      this.boss = await crearCola(this.config.valores.DATABASE_URL);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.boss?.stop({ graceful: true });
  }

  async encolarEnvio(dteId: string): Promise<void> {
    await this.requerir().send(COLAS.ENVIAR_SII, { dteId }, OPCIONES_ENVIO);
  }

  async encolarConsulta(envioId: string, segundos: number): Promise<void> {
    await this.requerir().send(
      COLAS.CONSULTAR_ESTADO,
      { envioId },
      { ...OPCIONES_CONSULTA, startAfter: segundos },
    );
  }

  async encolarPdf(dteId: string): Promise<void> {
    await this.requerir().send(COLAS.GENERAR_PDF, { dteId }, OPCIONES_PDF);
  }

  async encolarCorreo(trabajo: TrabajoEnviarCorreo): Promise<void> {
    await this.requerir().send(COLAS.ENVIAR_CORREO, trabajo, OPCIONES_CORREO);
  }

  async encolarCorreoCotizacion(trabajo: TrabajoEnviarCotizacion): Promise<void> {
    await this.requerir().send(COLAS.ENVIAR_COTIZACION, trabajo, OPCIONES_CORREO);
  }

  async encolarMensaje(trabajo: TrabajoEnviarMensaje): Promise<void> {
    await this.requerir().send(COLAS.ENVIAR_MENSAJE, trabajo, OPCIONES_CORREO);
  }

  async encolarCorreoOrdenCompra(trabajo: TrabajoEnviarOrdenCompra): Promise<void> {
    await this.requerir().send(COLAS.ENVIAR_ORDEN_COMPRA, trabajo, OPCIONES_CORREO);
  }

  async encolarTareaSii(tareaId: string): Promise<void> {
    await this.requerir().send(COLAS.TAREA_SII, { tareaId }, OPCIONES_TAREA_SII);
  }

  async encolarWebhook(entregaId: string): Promise<void> {
    await this.requerir().send(COLAS.ENTREGAR_WEBHOOK, { entregaId }, OPCIONES_WEBHOOK);
  }

  private requerir(): PgBoss {
    if (!this.boss) throw new Error('La cola no está disponible: falta DATABASE_URL');
    return this.boss;
  }
}

@Global()
@Module({
  providers: [ConfigService, PrismaService, CifradorService, ColaService],
  exports: [ConfigService, PrismaService, CifradorService, ColaService],
})
export class ComunModule {}
