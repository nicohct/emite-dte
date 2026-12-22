import { BadRequestException, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { auditar } from '../comun/auditoria';
import { ConfigService, PrismaService } from '../comun/comun.module';
import { CorreoSalidaService } from '../correo/correo-salida.service';
import { hashClave, hashToken, problemaDeClave, tokenSesion } from './claves';
import { LimitadorIntentos } from './limitador';

/** El enlace vale 30 minutos y una sola vez. */
export const VIGENCIA_RECUPERACION_MS = 30 * 60 * 1000;
/** Correos de recuperación por usuario en una hora: frena a quien llena la casilla de otro. */
export const MAX_RECUPERACIONES_HORA = 3;
const HORA_MS = 60 * 60 * 1000;
/** Las filas viejas (usadas o vencidas) se borran pasada una semana. */
const RETENCION_MS = 7 * 24 * HORA_MS;

export const esquemaSolicitudRecuperacion = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
});

export const esquemaRestablecer = z.object({
  token: z.string().min(20).max(200),
  nueva: z.string().min(1).max(200),
});

/** La misma respuesta exista o no la cuenta: no revela qué correos tienen usuario. */
export const MENSAJE_SOLICITUD =
  'Si el correo corresponde a un usuario activo, le enviamos un enlace para elegir una contraseña nueva. Vale por 30 minutos.';

export type ResultadoSolicitud =
  'enviado' | 'sin_usuario' | 'inactivo' | 'limite' | 'sin_correo' | 'error_envio';

function escapar(v: string): string {
  return v
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Texto y HTML del correo con el enlace. */
export function mensajeRecuperacion(nombre: string, email: string, enlace: string) {
  const lineas = [
    `Hola ${nombre}:`,
    '',
    `Recibimos una solicitud para restablecer la contraseña de su cuenta de Emite DTE (${email}).`,
    '',
    'Para elegir una contraseña nueva, abra este enlace. Vale por 30 minutos y sirve una sola vez:',
    enlace,
    '',
    'Si usted no lo pidió, ignore este correo: su contraseña no cambia.',
  ];
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1f2937">${lineas
    .map((l) =>
      l === enlace
        ? `<p style="margin:8px 0"><a href="${escapar(enlace)}">Elegir una contraseña nueva</a></p>`
        : l
          ? `<p style="margin:0 0 4px">${escapar(l)}</p>`
          : '<br>',
    )
    .join('')}</div>`;
  return { asunto: 'Restablecer su contraseña de Emite DTE', texto: lineas.join('\n'), html };
}

/**
 * «Olvidé mi contraseña»: un enlace de un solo uso por correo. Se guarda sólo el hash del token,
 * que viaja en el fragmento de la URL (`#token=…`), así no queda en registros de acceso ni en el
 * Referer. La respuesta a la solicitud es siempre la misma y el trabajo se hace después de
 * responder, para que ni el texto ni el tiempo digan si la cuenta existe.
 */
@Injectable()
export class RecuperacionService {
  /** Solicitudes por IP: 5 cada 15 minutos. */
  private readonly solicitudes = new LimitadorIntentos(5, 15 * 60 * 1000);
  /** Enlaces inválidos por IP: 20 cada 15 minutos. */
  private readonly canjes = new LimitadorIntentos(20, 15 * 60 * 1000);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly correo: CorreoSalidaService,
  ) {}

  async disponible(): Promise<boolean> {
    return (await this.correo.recuperacion()).disponible;
  }

  /** Responde de inmediato; el correo (si corresponde) sale después. */
  solicitar(email: string, ip: string | undefined): void {
    const clave = ip ?? 'desconocida';
    const espera = this.solicitudes.esperaSegundos(clave);
    if (espera > 0) throw demasiadas(espera);
    this.solicitudes.registrarFallo(clave);
    setImmediate(() => {
      this.procesar(email, ip).catch((e: unknown) =>
        console.error(
          JSON.stringify({ nivel: 'error', origen: 'recuperacion', msg: String(e).slice(0, 300) }),
        ),
      );
    });
  }

  async procesar(
    email: string,
    ip: string | undefined,
    ahora: Date = new Date(),
  ): Promise<ResultadoSolicitud> {
    const base = this.config.valores.PUBLIC_URL;
    if (!base || !(await this.disponible())) return 'sin_correo';
    const db = this.prisma.cliente;
    const usuario = await db.usuario.findUnique({ where: { email: email.trim().toLowerCase() } });
    if (!usuario) return 'sin_usuario';
    if (!usuario.activo) return 'inactivo';
    const recientes = await db.recuperacionClave.count({
      where: { usuarioId: usuario.id, creadaEn: { gt: new Date(ahora.getTime() - HORA_MS) } },
    });
    if (recientes >= MAX_RECUPERACIONES_HORA) return 'limite';

    const token = tokenSesion();
    const fila = await db.$transaction(async (tx) => {
      // Un enlace nuevo invalida los anteriores sin usar (se conservan para contar el límite).
      await tx.recuperacionClave.updateMany({
        where: { usuarioId: usuario.id, usadaEn: null, expiraEn: { gt: ahora } },
        data: { expiraEn: ahora },
      });
      await tx.recuperacionClave.deleteMany({
        where: { creadaEn: { lt: new Date(ahora.getTime() - RETENCION_MS) } },
      });
      return tx.recuperacionClave.create({
        data: {
          usuarioId: usuario.id,
          tokenHash: hashToken(token),
          creadaEn: ahora,
          expiraEn: new Date(ahora.getTime() + VIGENCIA_RECUPERACION_MS),
          ip: ip?.slice(0, 64),
        },
      });
    });
    const enlace = `${base.replace(/\/+$/, '')}/recuperar-clave#token=${token}`;
    const m = mensajeRecuperacion(usuario.nombre, usuario.email, enlace);
    try {
      const enviado = await this.correo.enviarSistema({ para: usuario.email, ...m });
      if (!enviado) throw new Error('sin correo de salida');
    } catch (e) {
      await db.recuperacionClave.update({ where: { id: fila.id }, data: { expiraEn: ahora } });
      console.error(
        JSON.stringify({
          nivel: 'error',
          origen: 'recuperacion',
          msg: 'no se pudo enviar el correo de recuperación',
          error: String(e).slice(0, 300),
        }),
      );
      return 'error_envio';
    }
    return 'enviado';
  }

  /**
   * Canjea el enlace por una contraseña nueva: lo marca usado (una sola vez, aunque lleguen dos
   * peticiones juntas), desbloquea la cuenta y cierra todas sus sesiones.
   */
  async restablecer(
    token: string,
    nueva: string,
    ip: string | undefined,
    ahora: Date = new Date(),
  ): Promise<void> {
    const clave = ip ?? 'desconocida';
    const espera = this.canjes.esperaSegundos(clave);
    if (espera > 0) throw demasiadas(espera);
    const db = this.prisma.cliente;
    const fila = await db.recuperacionClave.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { usuario: { select: { id: true, activo: true, email: true, nombre: true } } },
    });
    if (!fila || fila.usadaEn || fila.expiraEn <= ahora || !fila.usuario.activo) {
      this.canjes.registrarFallo(clave);
      throw enlaceInvalido();
    }
    const problema = problemaDeClave(nueva);
    if (problema)
      throw new BadRequestException({ error: { code: 'CLAVE_DEBIL', message: problema } });
    const passwordHash = await hashClave(nueva);
    await db.$transaction(async (tx) => {
      const marcado = await tx.recuperacionClave.updateMany({
        where: { id: fila.id, usadaEn: null, expiraEn: { gt: ahora } },
        data: { usadaEn: ahora },
      });
      if (marcado.count === 0) throw enlaceInvalido();
      await tx.recuperacionClave.updateMany({
        where: { usuarioId: fila.usuarioId, usadaEn: null, expiraEn: { gt: ahora } },
        data: { expiraEn: ahora },
      });
      await tx.usuario.update({
        where: { id: fila.usuarioId },
        data: { passwordHash, debeCambiarClave: false, intentosFallidos: 0, bloqueadoHasta: null },
      });
      await tx.sesion.deleteMany({ where: { usuarioId: fila.usuarioId } });
      await auditar(tx, 'usuarios', fila.usuarioId, 'actualizar', null, {
        recuperoClavePorCorreo: true,
      });
    });
    this.canjes.limpiar(clave);
    // Aviso al dueño de la cuenta, por si no fue él. Fuera de la respuesta.
    const u = fila.usuario;
    setImmediate(() => {
      this.correo
        .enviarSistema({
          para: u.email,
          asunto: 'Su contraseña de Emite DTE cambió',
          texto: [
            `Hola ${u.nombre}:`,
            '',
            'La contraseña de su cuenta de Emite DTE se cambió con un enlace de recuperación y se cerraron sus sesiones abiertas.',
            '',
            'Si no fue usted, avise de inmediato a un administrador.',
          ].join('\n'),
          html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1f2937"><p>Hola ${escapar(u.nombre)}:</p><p>La contraseña de su cuenta de Emite DTE se cambió con un enlace de recuperación y se cerraron sus sesiones abiertas.</p><p>Si no fue usted, avise de inmediato a un administrador.</p></div>`,
        })
        .catch(() => undefined);
    });
  }
}

function enlaceInvalido(): BadRequestException {
  return new BadRequestException({
    error: {
      code: 'ENLACE_INVALIDO',
      message:
        'El enlace no es válido, ya se usó o venció. Pida uno nuevo desde «¿Olvidó su contraseña?».',
    },
  });
}

function demasiadas(segundos: number): HttpException {
  return new HttpException(
    {
      error: {
        code: 'DEMASIADOS_INTENTOS',
        message: `Demasiados intentos. Intente de nuevo en ${Math.ceil(segundos / 60)} minutos.`,
      },
    },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}
