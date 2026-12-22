import type { CorreoSalida, PrismaClient } from '@emite-dte/database';
import nodemailer, { type Transporter } from 'nodemailer';
import type { Cifrador } from '../comun/cifrado';

/** Servidor SMTP: el del .env o el que guardó un Administrador en la app. */
export interface ConfigSmtp {
  host?: string;
  port: number;
  user?: string;
  pass?: string;
  from?: string;
  /** Nombre visible del remitente en los correos del sistema. */
  nombre?: string;
  /** auto (por omisión): TLS directo en el 465; ssl: siempre TLS directo; starttls: lo exige. */
  seguridad?: SeguridadSmtp;
}

export const SEGURIDADES_SMTP = ['auto', 'ssl', 'starttls'] as const;
export type SeguridadSmtp = (typeof SEGURIDADES_SMTP)[number];

export type OrigenCorreo = 'app' | 'env' | 'ninguno';

/** El correo de salida vigente al momento de enviar. */
export interface SalidaCorreo {
  transporter?: Transporter;
  from?: string;
  nombre?: string;
  origen: OrigenCorreo;
  /** Destinatarios de los avisos de operación configurados en la app; vacío: los del .env. */
  avisosPara: string[];
}

/** Quien entrega el correo de salida vigente. La implementación real es `FuenteCorreo`. */
export interface ObtenerSalida {
  actual(): Promise<SalidaCorreo>;
}

export function transporteSmtp(smtp: ConfigSmtp): Transporter {
  const seguridad = smtp.seguridad ?? 'auto';
  return nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: seguridad === 'ssl' || (seguridad === 'auto' && smtp.port === 465),
    ...(seguridad === 'starttls' ? { requireTLS: true } : {}),
    ...(smtp.user ? { auth: { user: smtp.user, pass: smtp.pass } } : {}),
    // Un servidor que no responde no debe colgar un trabajo de la cola ni la prueba.
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
}

/** El correo de salida fijo de un .env (pruebas, scripts). */
export function salidaFija(
  smtp: ConfigSmtp,
  crear: (smtp: ConfigSmtp) => Transporter = transporteSmtp,
): ObtenerSalida {
  const salida: SalidaCorreo = smtp.host
    ? {
        transporter: crear(smtp),
        from: smtp.from,
        nombre: smtp.nombre,
        origen: 'env',
        avisosPara: [],
      }
    : { origen: 'ninguno', avisosPara: [] };
  return { actual: async () => salida };
}

type FilaCorreo = Pick<
  CorreoSalida,
  | 'activo'
  | 'host'
  | 'puerto'
  | 'seguridad'
  | 'usuario'
  | 'claveCifrada'
  | 'remitente'
  | 'nombreRemitente'
  | 'avisosPara'
  | 'updatedAt'
>;

/** Convierte la fila guardada en la app en un servidor SMTP (descifra la contraseña). */
export function smtpDeFila(fila: FilaCorreo, cifrador: Cifrador | null): ConfigSmtp {
  let pass: string | undefined;
  if (fila.claveCifrada) {
    if (!cifrador) throw new Error('Falta MASTER_KEY para descifrar la contraseña del correo');
    pass = cifrador.descifrarTexto(Buffer.from(fila.claveCifrada));
  }
  return {
    host: fila.host,
    port: fila.puerto,
    user: fila.usuario ?? undefined,
    pass,
    from: fila.remitente,
    nombre: fila.nombreRemitente ?? undefined,
    seguridad: (SEGURIDADES_SMTP as readonly string[]).includes(fila.seguridad)
      ? (fila.seguridad as SeguridadSmtp)
      : 'auto',
  };
}

/**
 * Correo de salida vigente para la API y el worker: el que un Administrador guardó en la app y, si
 * no hay o está apagado, el SMTP del .env (respaldo). Lee la fila en cada envío (una consulta por
 * id) y rehace el transporte sólo cuando la fila cambió, así un cambio en la app vale en el worker
 * sin reiniciarlo.
 */
export class FuenteCorreo implements ObtenerSalida {
  private cache?: { clave: string; salida: SalidaCorreo };
  private readonly respaldo: ObtenerSalida;

  constructor(
    private readonly prisma: Pick<PrismaClient, 'correoSalida'>,
    private readonly cifrador: () => Cifrador | null,
    env: ConfigSmtp,
    private readonly crear: (smtp: ConfigSmtp) => Transporter = transporteSmtp,
  ) {
    this.respaldo = salidaFija(env, crear);
  }

  async actual(): Promise<SalidaCorreo> {
    const fila = await this.prisma.correoSalida.findUnique({ where: { id: 1 } });
    if (!fila || !fila.activo) {
      this.cache = undefined;
      return this.respaldo.actual();
    }
    const clave = fila.updatedAt.toISOString();
    if (this.cache?.clave === clave) return this.cache.salida;
    const smtp = smtpDeFila(fila, this.cifrador());
    const salida: SalidaCorreo = {
      transporter: this.crear(smtp),
      from: smtp.from,
      nombre: smtp.nombre,
      origen: 'app',
      avisosPara: fila.avisosPara,
    };
    this.cache = { clave, salida };
    return salida;
  }
}

/** Mensaje para quien lee un correo omitido: dónde se configura el correo de salida. */
export const SIN_CORREO =
  'Correo de salida no configurado (Configuración > Correo de salida, o SMTP_HOST y SMTP_FROM)';
