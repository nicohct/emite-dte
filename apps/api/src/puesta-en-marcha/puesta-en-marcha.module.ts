import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Injectable,
  Module,
  Post,
  Req,
  Res,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { dejarCookieSesion } from '../auth/auth.controller';
import { origenPermitido } from '../auth/auth.guard';
import { condicionEmisor } from '../auth/contexto';
import { AuthService, usuarioPublico, type SesionIniciada } from '../auth/auth.service';
import { hashClave, problemaDeClave } from '../auth/claves';
import { LimitadorIntentos } from '../auth/limitador';
import { Publico, Permiso } from '../auth/decoradores';
import { auditar } from '../comun/auditoria';
import { ConfigService, PrismaService } from '../comun/comun.module';
import { validar } from '../comun/validacion';
import { CodigoUnSoloUso } from './codigo';

export const esquemaPrimerAdministrador = z.object({
  codigo: z.string().trim().min(1).max(100),
  email: z.string().trim().toLowerCase().email().max(200),
  nombre: z.string().trim().min(1).max(100),
  clave: z.string().min(1).max(200),
});

function log(msg: string, extra: Record<string, unknown> = {}): void {
  console.log(JSON.stringify({ nivel: 'info', origen: 'puesta-en-marcha', msg, ...extra }));
}

const yaConfigurada = () =>
  new ConflictException({
    error: {
      code: 'YA_CONFIGURADA',
      message: 'La instalación ya tiene usuarios: ingrese con su cuenta',
    },
  });

/**
 * Puesta en marcha de una instalación nueva (ADR-019). Mientras no exista ningún usuario, la API
 * escribe en su log un código de un solo uso; con él, el primer administrador se crea desde la web.
 * Sin acceso a los logs del servidor nadie puede tomar la instalación. Después, el asistente de la
 * web guía el emisor, el certificado, los CAF y la plantilla con las rutas de siempre.
 */
@Injectable()
export class PuestaEnMarchaService implements OnApplicationBootstrap {
  private readonly codigo = new CodigoUnSoloUso();
  /** Códigos errados por IP: 10 cada 15 minutos. */
  private readonly limitador = new LimitadorIntentos(10, 15 * 60 * 1000);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (await this.necesitaAdministrador()) this.emitirCodigo();
  }

  async necesitaAdministrador(): Promise<boolean> {
    return (await this.prisma.cliente.usuario.count()) === 0;
  }

  private emitirCodigo(): void {
    log(
      'Instalación sin usuarios. Para crear el primer administrador abra la aplicación en el navegador e ingrese este código (sirve una vez; si la API se reinicia, se escribe otro)',
      { codigo: this.codigo.emitir() },
    );
  }

  async crearPrimerAdministrador(
    datos: z.infer<typeof esquemaPrimerAdministrador>,
    ip: string | undefined,
    userAgent: string | undefined,
  ): Promise<SesionIniciada> {
    const claveLimite = ip ?? 'desconocida';
    const espera = this.limitador.esperaSegundos(claveLimite);
    if (espera > 0) {
      throw new HttpException(
        {
          error: {
            code: 'DEMASIADOS_INTENTOS',
            message: `Demasiados códigos incorrectos. Intente de nuevo en ${Math.ceil(espera / 60)} minutos.`,
          },
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    // Todo lo que puede fallar por los datos se revisa antes de gastar el código.
    const problema = problemaDeClave(datos.clave);
    if (problema) {
      throw new BadRequestException({ error: { code: 'CLAVE_DEBIL', message: problema } });
    }
    if (!(await this.necesitaAdministrador())) throw yaConfigurada();
    if (!this.codigo.consumir(datos.codigo)) {
      this.limitador.registrarFallo(claveLimite);
      throw new ForbiddenException({
        error: {
          code: 'CODIGO_INVALIDO',
          message:
            'El código no es correcto o ya se usó. Está en el log de la API (línea con «codigo»); al reiniciarla se escribe uno nuevo.',
        },
      });
    }
    this.limitador.limpiar(claveLimite);

    const passwordHash = await hashClave(datos.clave);
    try {
      await this.prisma.cliente.$transaction(async (tx) => {
        // Serializa con cualquier otra creación simultánea: el conteo y el alta van juntos.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('emite-dte:puesta-en-marcha'))`;
        if ((await tx.usuario.count()) > 0) throw yaConfigurada();
        const u = await tx.usuario.create({
          data: {
            email: datos.email,
            nombre: datos.nombre,
            rol: 'admin',
            passwordHash,
            debeCambiarClave: false,
          },
        });
        await auditar(tx, 'usuarios', u.id, 'crear', null, {
          ...usuarioPublico(u),
          puestaEnMarcha: true,
        });
      });
    } catch (e) {
      // Si no se creó y sigue sin usuarios, hace falta un código nuevo (el anterior ya se gastó).
      if (await this.necesitaAdministrador()) this.emitirCodigo();
      throw e;
    }
    log('Primer administrador creado desde la web; el código ya no sirve', { email: datos.email });
    return this.auth.iniciarSesion(datos.email, datos.clave, ip, userAgent);
  }

  /** Qué falta configurar en cada emisor, para los pasos del asistente. */
  async pasos() {
    const permitidos = condicionEmisor();
    const emisores = await this.prisma.cliente.emisor.findMany({
      ...(permitidos ? { where: { id: permitidos } } : {}),
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        rut: true,
        razonSocial: true,
        ambiente: true,
        plantillas: { select: { capacidad: true } },
        certificados: {
          where: { activo: true },
          select: { nombreTitular: true, vigenteHasta: true },
        },
        cafs: { where: { estado: 'activo' }, select: { tipoDte: true, ambiente: true } },
      },
    });
    return {
      emisores: emisores.map((e) => {
        const cert = e.certificados[0];
        return {
          id: e.id,
          rut: e.rut,
          razonSocial: e.razonSocial,
          ambiente: e.ambiente,
          certificado: cert
            ? { nombreTitular: cert.nombreTitular, vigenteHasta: cert.vigenteHasta }
            : null,
          tiposConCaf: [
            ...new Set(e.cafs.filter((c) => c.ambiente === e.ambiente).map((c) => c.tipoDte)),
          ].sort((a, b) => a - b),
          // Guardada en el editor: la medición de capacidad sólo existe tras guardarla.
          plantillaGuardada: e.plantillas.some((p) => p.capacidad !== null),
        };
      }),
    };
  }
}

@Controller('puesta-en-marcha')
export class PuestaEnMarchaController {
  constructor(
    private readonly servicio: PuestaEnMarchaService,
    private readonly config: ConfigService,
  ) {}

  /** Público: la pantalla de ingreso decide si muestra el alta del primer administrador. */
  @Get()
  @Publico()
  async estado() {
    return {
      ambiente: this.config.valores.AMBIENTE,
      necesitaAdministrador: await this.servicio.necesitaAdministrador(),
    };
  }

  @Post('administrador')
  @Publico()
  @HttpCode(201)
  async administrador(
    @Body() cuerpo: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!origenPermitido(req, this.config)) {
      throw new ForbiddenException({
        error: { code: 'ORIGEN_INVALIDO', message: 'Petición desde un origen no permitido' },
      });
    }
    const datos = validar(esquemaPrimerAdministrador, cuerpo);
    const sesion = await this.servicio.crearPrimerAdministrador(
      datos,
      req.ip,
      req.headers['user-agent'],
    );
    dejarCookieSesion(req, res, this.config, sesion);
    return { usuario: sesion.usuario, expiraEn: sesion.expiraEn };
  }

  @Get('pasos')
  @Permiso('administracion:ver')
  pasos() {
    return this.servicio.pasos();
  }
}

@Module({
  controllers: [PuestaEnMarchaController],
  providers: [PuestaEnMarchaService],
})
export class PuestaEnMarchaModule {}
