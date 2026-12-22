import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { ApiKey, Usuario } from '@emite-dte/database';
import { ConfigService, PrismaService } from '../comun/comun.module';
import {
  PREFIJO_API_KEY,
  hashClave,
  hashParaComparacionFicticia,
  hashToken,
  igualesSinFugaDeTiempo,
  problemaDeClave,
  tokenSesion,
  verificarClave,
} from './claves';
import { ALCANCES_API_KEY, type AlcanceApiKey, type Principal } from './contexto';
import { LimitadorIntentos } from './limitador';
import { ROLES_BASE, ROL_BASE_DE_ROL_ANTIGUO } from '@emite-dte/shared';
import { concesionDeUsuario, esPermisoDeApiKey } from './permisos';

/** Una sesión vence tras 12 horas sin uso y, en todo caso, 7 días después de iniciada. */
export const INACTIVIDAD_MS = 12 * 60 * 60 * 1000;
export const DURACION_MAXIMA_MS = 7 * 24 * 60 * 60 * 1000;
/** Tras 5 contraseñas erradas seguidas la cuenta se bloquea 15 minutos. */
const FALLOS_PARA_BLOQUEO = 5;
const BLOQUEO_MS = 15 * 60 * 1000;
/** Para no escribir en la base en cada petición: el uso se registra como mucho una vez por minuto. */
const REGISTRO_USO_MS = 60 * 1000;

export type UsuarioPublico = Pick<
  Usuario,
  | 'id'
  | 'email'
  | 'nombre'
  | 'rol'
  | 'activo'
  | 'debeCambiarClave'
  | 'bloqueadoHasta'
  | 'ultimoAcceso'
  | 'createdAt'
>;

export function usuarioPublico(u: Usuario): UsuarioPublico {
  return {
    id: u.id,
    email: u.email,
    nombre: u.nombre,
    rol: u.rol,
    activo: u.activo,
    debeCambiarClave: u.debeCambiarClave,
    bloqueadoHasta: u.bloqueadoHasta,
    ultimoAcceso: u.ultimoAcceso,
    createdAt: u.createdAt,
  };
}

export interface SesionIniciada {
  token: string;
  expiraEn: Date;
  usuario: UsuarioPublico;
}

@Injectable()
export class AuthService {
  /** Fallos de inicio de sesión por IP: 20 cada 15 minutos. */
  private readonly limitador = new LimitadorIntentos(20, 15 * 60 * 1000);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  /** `Authorization: Bearer …`: la clave de operación del entorno o una API key de emisor. */
  async autenticarBearer(token: string, ip?: string): Promise<Principal | null> {
    const admin = this.config.valores.API_KEY_ADMIN;
    if (admin && igualesSinFugaDeTiempo(token, admin)) return { tipo: 'admin' };
    if (!token.startsWith(PREFIJO_API_KEY)) return null;
    const fila = await this.prisma.cliente.apiKey.findUnique({
      where: { keyHash: hashToken(token) },
    });
    if (!fila || !fila.activo || fila.revocadaEn) return null;
    await this.registrarUso(fila, ip);
    return {
      tipo: 'api_key',
      id: fila.id,
      emisorId: fila.emisorId,
      nombre: fila.nombre,
      alcances: fila.alcances.filter((a): a is AlcanceApiKey =>
        (ALCANCES_API_KEY as readonly string[]).includes(a),
      ),
      permisos: fila.alcances.filter(esPermisoDeApiKey),
    };
  }

  /** Cookie de sesión: válida, no vencida y de un usuario activo. Extiende el vencimiento por uso. */
  async autenticarSesion(token: string): Promise<Principal | null> {
    const sesion = await this.prisma.cliente.sesion.findUnique({
      where: { tokenHash: hashToken(token) },
      include: {
        usuario: {
          include: { rolAsignado: true, emisoresPermitidos: { select: { emisorId: true } } },
        },
      },
    });
    const ahora = Date.now();
    if (!sesion || sesion.expiraEn.getTime() <= ahora || !sesion.usuario.activo) return null;
    if (ahora - sesion.ultimoUsoEn.getTime() > REGISTRO_USO_MS) {
      await this.prisma.cliente.sesion.update({
        where: { id: sesion.id },
        data: { ultimoUsoEn: new Date(ahora), expiraEn: vencimiento(sesion.creadaEn, ahora) },
      });
    }
    const u = sesion.usuario;
    return {
      tipo: 'usuario',
      id: u.id,
      email: u.email,
      nombre: u.nombre,
      rol: u.rol,
      sesionId: sesion.id,
      debeCambiarClave: u.debeCambiarClave,
      concesion: concesionDeUsuario(u.rol, u.rolAsignado),
      rolNombre: u.rolAsignado?.nombre ?? ROLES_BASE[ROL_BASE_DE_ROL_ANTIGUO[u.rol]].nombre,
      emisores: u.emisoresPermitidos.length ? u.emisoresPermitidos.map((e) => e.emisorId) : null,
    };
  }

  /**
   * Inicio de sesión. Siempre responde lo mismo ante correo inexistente o contraseña errada, y tarda
   * lo mismo (se verifica contra un hash ficticio). Bloquea la cuenta tras varios fallos seguidos.
   */
  async iniciarSesion(
    email: string,
    clave: string,
    ip: string | undefined,
    userAgent: string | undefined,
  ): Promise<SesionIniciada> {
    const claveLimite = ip ?? 'desconocida';
    const espera = this.limitador.esperaSegundos(claveLimite);
    if (espera > 0) throw demasiadosIntentos(espera);

    const usuario = await this.prisma.cliente.usuario.findUnique({
      where: { email: email.trim().toLowerCase() },
    });
    const valida = await verificarClave(
      clave,
      usuario?.passwordHash ?? (await hashParaComparacionFicticia()),
    );
    const ahora = new Date();
    if (usuario?.bloqueadoHasta && usuario.bloqueadoHasta > ahora) {
      this.limitador.registrarFallo(claveLimite);
      throw demasiadosIntentos(
        Math.ceil((usuario.bloqueadoHasta.getTime() - ahora.getTime()) / 1000),
      );
    }
    if (!usuario || !valida || !usuario.activo) {
      this.limitador.registrarFallo(claveLimite);
      if (usuario && !valida) {
        const intentos = usuario.intentosFallidos + 1;
        await this.prisma.cliente.usuario.update({
          where: { id: usuario.id },
          data: {
            intentosFallidos: intentos >= FALLOS_PARA_BLOQUEO ? 0 : intentos,
            ...(intentos >= FALLOS_PARA_BLOQUEO
              ? { bloqueadoHasta: new Date(ahora.getTime() + BLOQUEO_MS) }
              : {}),
          },
        });
      }
      throw new UnauthorizedException({
        error: { code: 'CREDENCIALES_INVALIDAS', message: 'Correo o contraseña incorrectos' },
      });
    }

    this.limitador.limpiar(claveLimite);
    const token = tokenSesion();
    const expiraEn = vencimiento(ahora, ahora.getTime());
    const actualizado = await this.prisma.cliente.$transaction(async (tx) => {
      await tx.sesion.create({
        data: {
          usuarioId: usuario.id,
          tokenHash: hashToken(token),
          expiraEn,
          ip: ip?.slice(0, 64),
          userAgent: userAgent?.slice(0, 300),
        },
      });
      // Limpieza de sesiones vencidas del mismo usuario: la tabla no crece sin límite.
      await tx.sesion.deleteMany({ where: { usuarioId: usuario.id, expiraEn: { lt: ahora } } });
      return tx.usuario.update({
        where: { id: usuario.id },
        data: { intentosFallidos: 0, bloqueadoHasta: null, ultimoAcceso: ahora },
      });
    });
    return { token, expiraEn, usuario: usuarioPublico(actualizado) };
  }

  async cerrarSesion(sesionId: string): Promise<void> {
    await this.prisma.cliente.sesion.deleteMany({ where: { id: sesionId } });
  }

  /** Cambia la contraseña propia; cierra las demás sesiones del usuario. */
  async cambiarClave(
    usuarioId: string,
    sesionId: string,
    actual: string,
    nueva: string,
  ): Promise<UsuarioPublico> {
    const usuario = await this.prisma.cliente.usuario.findUniqueOrThrow({
      where: { id: usuarioId },
    });
    if (!(await verificarClave(actual, usuario.passwordHash))) {
      throw new BadRequestException({
        error: { code: 'CLAVE_ACTUAL_INCORRECTA', message: 'La contraseña actual no es correcta' },
      });
    }
    const problema = problemaDeClave(nueva);
    if (problema)
      throw new BadRequestException({ error: { code: 'CLAVE_DEBIL', message: problema } });
    if (nueva === actual) {
      throw new BadRequestException({
        error: {
          code: 'CLAVE_DEBIL',
          message: 'La contraseña nueva debe ser distinta de la actual',
        },
      });
    }
    const actualizado = await this.prisma.cliente.$transaction(async (tx) => {
      await tx.sesion.deleteMany({ where: { usuarioId, id: { not: sesionId } } });
      return tx.usuario.update({
        where: { id: usuarioId },
        data: { passwordHash: await hashClave(nueva), debeCambiarClave: false },
      });
    });
    return usuarioPublico(actualizado);
  }

  private async registrarUso(fila: ApiKey, ip?: string): Promise<void> {
    const ahora = Date.now();
    if (
      fila.ultimoUsoEn &&
      ahora - fila.ultimoUsoEn.getTime() < REGISTRO_USO_MS &&
      fila.ultimoUsoIp === (ip ?? null)
    ) {
      return;
    }
    await this.prisma.cliente.apiKey.update({
      where: { id: fila.id },
      data: { ultimoUsoEn: new Date(ahora), ultimoUsoIp: ip?.slice(0, 64) ?? null },
    });
  }
}

export function vencimiento(creada: Date, ahora: number): Date {
  return new Date(Math.min(ahora + INACTIVIDAD_MS, creada.getTime() + DURACION_MAXIMA_MS));
}

function demasiadosIntentos(segundos: number): HttpException {
  return new HttpException(
    {
      error: {
        code: 'DEMASIADOS_INTENTOS',
        message: `Demasiados intentos fallidos. Intente de nuevo en ${Math.ceil(segundos / 60)} minutos.`,
      },
    },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}
