import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { ConfigService } from '../comun/config.service';
import { validar } from '../comun/validacion';
import { COOKIE_SESION, origenPermitido } from './auth.guard';
import { AuthService, DURACION_MAXIMA_MS, type SesionIniciada } from './auth.service';
import { alcancesDe, principalActual, type Principal } from './contexto';
import { Alcance, Publico } from './decoradores';
import {
  MENSAJE_SOLICITUD,
  RecuperacionService,
  esquemaRestablecer,
  esquemaSolicitudRecuperacion,
} from './recuperacion';

export const esquemaInicio = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  clave: z.string().min(1).max(200),
});

export const esquemaCambio = z.object({
  actual: z.string().min(1).max(200),
  nueva: z.string().min(1).max(200),
});

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService,
    private readonly recuperacion: RecuperacionService,
  ) {}

  @Post('iniciar-sesion')
  @Publico()
  @HttpCode(200)
  async iniciar(
    @Body() cuerpo: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!origenPermitido(req, this.config)) {
      throw new ForbiddenException({
        error: { code: 'ORIGEN_INVALIDO', message: 'Petición desde un origen no permitido' },
      });
    }
    const datos = validar(esquemaInicio, cuerpo);
    const sesion = await this.auth.iniciarSesion(
      datos.email,
      datos.clave,
      req.ip,
      req.headers['user-agent'],
    );
    dejarCookieSesion(req, res, this.config, sesion);
    return { usuario: sesion.usuario, expiraEn: sesion.expiraEn };
  }

  @Post('cerrar-sesion')
  @Alcance('sesion')
  @HttpCode(204)
  async cerrar(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    const p = principalActual();
    if (p?.tipo === 'usuario') await this.auth.cerrarSesion(p.sesionId);
    res.clearCookie(COOKIE_SESION, {
      httpOnly: true,
      sameSite: 'lax',
      secure: cookieSegura(req, this.config),
      path: '/',
    });
  }

  /** Quién está autenticado y qué puede hacer (la UI decide qué mostrar con esto). */
  @Get('yo')
  @Alcance('sesion')
  yo() {
    return describir(principalActual()!, this.conConector());
  }

  @Post('cambiar-clave')
  @Alcance('sesion')
  @HttpCode(200)
  async cambiarClave(@Body() cuerpo: unknown) {
    const p = principalActual();
    if (p?.tipo !== 'usuario') {
      throw new ForbiddenException({
        error: { code: 'SOLO_USUARIOS', message: 'Sólo un usuario puede cambiar su contraseña' },
      });
    }
    const datos = validar(esquemaCambio, cuerpo);
    const usuario = await this.auth.cambiarClave(p.id, p.sesionId, datos.actual, datos.nueva);
    return describir({ ...p, debeCambiarClave: usuario.debeCambiarClave }, this.conConector());
  }

  /** Si la pantalla de ingreso ofrece «¿Olvidó su contraseña?» (hay correo de salida y PUBLIC_URL). */
  @Get('recuperar-clave')
  @Publico()
  async recuperacionDisponible() {
    return { disponible: await this.recuperacion.disponible() };
  }

  /** Pide el enlace de recuperación. Responde lo mismo exista o no la cuenta. */
  @Post('recuperar-clave')
  @Publico()
  @HttpCode(200)
  solicitarRecuperacion(@Body() cuerpo: unknown, @Req() req: Request) {
    this.exigirOrigen(req);
    const datos = validar(esquemaSolicitudRecuperacion, cuerpo);
    this.recuperacion.solicitar(datos.email, req.ip);
    return { mensaje: MENSAJE_SOLICITUD };
  }

  /** Canjea el enlace del correo por una contraseña nueva; cierra todas las sesiones del usuario. */
  @Post('restablecer-clave')
  @Publico()
  @HttpCode(200)
  async restablecerClave(@Body() cuerpo: unknown, @Req() req: Request) {
    this.exigirOrigen(req);
    const datos = validar(esquemaRestablecer, cuerpo);
    await this.recuperacion.restablecer(datos.token, datos.nueva, req.ip);
    return { ok: true };
  }

  private exigirOrigen(req: Request): void {
    if (!origenPermitido(req, this.config)) {
      throw new ForbiddenException({
        error: { code: 'ORIGEN_INVALIDO', message: 'Petición desde un origen no permitido' },
      });
    }
  }

  /** Si la sección «Conector» existe (CONECTOR_URL); la UI la muestra sólo a admin. */
  private conConector(): boolean {
    return !!this.config.valores.CONECTOR_URL;
  }
}

function cookieSegura(req: Request, config: ConfigService): boolean {
  return req.secure || (config.valores.PUBLIC_URL?.startsWith('https://') ?? false);
}

/** Deja la cookie de una sesión recién iniciada (ingreso o primer administrador). */
export function dejarCookieSesion(
  req: Request,
  res: Response,
  config: ConfigService,
  sesion: SesionIniciada,
): void {
  res.cookie(COOKIE_SESION, sesion.token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: cookieSegura(req, config),
    path: '/',
    maxAge: DURACION_MAXIMA_MS,
  });
}

function describir(p: Principal, conector: boolean) {
  const alcances = alcancesDe(p);
  if (p.tipo === 'usuario') {
    return {
      tipo: p.tipo,
      usuario: { id: p.id, email: p.email, nombre: p.nombre, rol: p.rol, rolNombre: p.rolNombre },
      debeCambiarClave: p.debeCambiarClave,
      alcances,
      /** ADR-033: permisos por área y acción, y empresas que ve (null = todas). */
      permisos: { todo: p.concesion.todo, lista: p.concesion.permisos },
      emisores: p.emisores,
      conector: conector && alcances.includes('admin'),
    };
  }
  if (p.tipo === 'api_key') {
    return {
      tipo: p.tipo,
      apiKey: { id: p.id, nombre: p.nombre, emisorId: p.emisorId },
      alcances,
      permisos: { todo: false, lista: p.permisos },
    };
  }
  return { tipo: p.tipo, alcances };
}
