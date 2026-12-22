import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { ConfigService } from '../comun/config.service';
import { AuthService } from './auth.service';
import { leerCookie } from './claves';
import type { Permiso } from '@emite-dte/shared';
import { autorizado, contextoActual, type Alcance, type Principal } from './contexto';
import { CLAVE_ALCANCE, CLAVE_PERMISO, CLAVE_PUBLICO } from './decoradores';

export const COOKIE_SESION = 'emite_sesion';

/**
 * Guard global. Autentica con `Authorization: Bearer` (API key de emisor o API_KEY_ADMIN) o con la
 * cookie de sesión, exige el permiso de la ruta (`@Permiso`; ver `autorizado`) y, para una
 * API key, acota la petición a su emisor: un `emisorId` distinto en la ruta, el query o el cuerpo
 * se rechaza, y si falta se completa con el de la clave.
 */
@Injectable()
export class AutenticacionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
    private readonly config: ConfigService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const destinos = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(CLAVE_PUBLICO, destinos)) return true;

    const contexto = contextoActual();
    if (!contexto) throw new Error('Petición sin contexto de autenticación (falta el middleware)');
    const req = ctx.switchToHttp().getRequest<Request>();
    const principal = await this.autenticar(req);
    if (!principal) {
      throw new UnauthorizedException({
        error: { code: 'NO_AUTENTICADO', message: 'Credencial inválida o ausente' },
      });
    }
    contexto.principal = principal;

    if (
      principal.tipo === 'usuario' &&
      esEscritura(req.method) &&
      !origenPermitido(req, this.config)
    ) {
      throw new ForbiddenException({
        error: { code: 'ORIGEN_INVALIDO', message: 'Petición desde un origen no permitido' },
      });
    }
    const requeridos = this.reflector.getAllAndOverride<Alcance[]>(CLAVE_ALCANCE, destinos) ?? [
      'admin',
    ];
    if (
      principal.tipo === 'usuario' &&
      principal.debeCambiarClave &&
      !requeridos.includes('sesion')
    ) {
      throw new ForbiddenException({
        error: { code: 'CAMBIAR_CLAVE', message: 'Debe cambiar su contraseña temporal' },
      });
    }
    const permisos = this.reflector.getAllAndOverride<Permiso[] | undefined>(
      CLAVE_PERMISO,
      destinos,
    );
    if (!autorizado(principal, requeridos, permisos)) {
      throw new ForbiddenException({
        error: {
          code: 'SIN_PERMISO',
          message: permisos
            ? `Esta acción requiere el permiso ${permisos.join(' o ')}`
            : 'Esta acción es sólo para administradores',
        },
      });
    }
    if (principal.tipo === 'api_key') acotarAlEmisor(req, principal.emisorId);
    if (principal.tipo === 'usuario' && principal.emisores) {
      verificarEmisores(req, principal.emisores);
    }
    return true;
  }

  private async autenticar(req: Request): Promise<Principal | null> {
    const autorizacion = req.headers.authorization;
    if (autorizacion !== undefined) {
      // Con Bearer no se cae a la cookie: una clave inválida es un error, no una sesión.
      const token = /^Bearer\s+(.+)$/i.exec(autorizacion)?.[1]?.trim();
      return token ? this.auth.autenticarBearer(token, req.ip) : null;
    }
    const cookie = leerCookie(req.headers.cookie, COOKIE_SESION);
    return cookie ? this.auth.autenticarSesion(cookie) : null;
  }
}

function esEscritura(metodo: string): boolean {
  return !['GET', 'HEAD', 'OPTIONS'].includes(metodo.toUpperCase());
}

/**
 * Defensa contra CSRF además de SameSite=Lax: una escritura con cookie debe venir del mismo origen
 * (el host de la petición o PUBLIC_URL). Sin Origin ni Referer no es un navegador: se permite.
 */
export function origenPermitido(req: Request, config: ConfigService): boolean {
  const origen = req.headers.origin ?? req.headers.referer;
  if (!origen) return true;
  let host: string;
  try {
    host = new URL(origen).host;
  } catch {
    return false;
  }
  const permitidos = [req.headers['x-forwarded-host'], req.headers.host]
    .flat()
    .filter((h): h is string => !!h);
  const publica = config.valores.PUBLIC_URL;
  if (publica) permitidos.push(new URL(publica).host);
  return permitidos.includes(host);
}

function acotarAlEmisor(req: Request, emisorId: string): void {
  const params = req.params as Record<string, string | undefined>;
  if (params.emisorId && params.emisorId !== emisorId) {
    throw new NotFoundException({
      error: {
        code: 'NO_ENCONTRADO',
        message: 'El recurso no existe o no pertenece a este emisor',
      },
    });
  }
  const noPermitido = () =>
    new ForbiddenException({
      error: { code: 'EMISOR_NO_PERMITIDO', message: 'La API key es de otro emisor' },
    });
  const query = req.query as Record<string, unknown>;
  if (query.emisorId !== undefined && query.emisorId !== emisorId) throw noPermitido();
  query.emisorId = emisorId;
  const cuerpo = req.body as unknown;
  if (cuerpo && typeof cuerpo === 'object' && !Array.isArray(cuerpo) && !Buffer.isBuffer(cuerpo)) {
    const objeto = cuerpo as Record<string, unknown>;
    if (objeto.emisorId !== undefined && objeto.emisorId !== emisorId) throw noPermitido();
    if (req.method.toUpperCase() === 'POST') objeto.emisorId = emisorId;
  }
}

/**
 * Usuario limitado a algunas empresas (ADR-033): un `emisorId` de otra en la ruta responde 404 y
 * en el query o el cuerpo 403. Sin `emisorId` no se completa (puede ver varias): los servicios
 * acotan sus listados con `condicionEmisor` y sus fichas con `exigirEmisor`.
 */
function verificarEmisores(req: Request, permitidos: readonly string[]): void {
  const params = req.params as Record<string, string | undefined>;
  if (params.emisorId && !permitidos.includes(params.emisorId)) {
    throw new NotFoundException({
      error: {
        code: 'NO_ENCONTRADO',
        message: 'El recurso no existe o no pertenece a este emisor',
      },
    });
  }
  const pedidos = [(req.query as Record<string, unknown>).emisorId];
  const cuerpo = req.body as unknown;
  if (cuerpo && typeof cuerpo === 'object' && !Array.isArray(cuerpo) && !Buffer.isBuffer(cuerpo)) {
    pedidos.push((cuerpo as Record<string, unknown>).emisorId);
  }
  for (const pedido of pedidos) {
    if (pedido !== undefined && (typeof pedido !== 'string' || !permitidos.includes(pedido))) {
      throw new ForbiddenException({
        error: { code: 'EMISOR_NO_PERMITIDO', message: 'No tiene acceso a esta empresa' },
      });
    }
  }
}
