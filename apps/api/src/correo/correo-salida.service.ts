import { BadRequestException, Injectable } from '@nestjs/common';
import type { CorreoSalida } from '@emite-dte/database';
import { z } from 'zod';
import { principalActual } from '../auth/contexto';
import { auditar } from '../comun/auditoria';
import type { Cifrador } from '../comun/cifrado';
import { CifradorService, ConfigService, PrismaService } from '../comun/comun.module';
import { FuenteCorreo, SEGURIDADES_SMTP, SIN_CORREO, type SalidaCorreo } from './salida';

const opcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

export const esquemaCorreoSalida = z.object({
  host: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(/^[A-Za-z0-9.-]+$/, 'Servidor inválido: sólo el nombre, sin https:// ni puerto'),
  puerto: z.coerce.number().int().min(1).max(65535),
  seguridad: z.enum(SEGURIDADES_SMTP).default('auto'),
  usuario: opcional(200),
  /** Sin el campo se mantiene la guardada; vacía la borra. Nunca se devuelve. */
  clave: z.string().max(500).optional(),
  remitente: z.string().trim().toLowerCase().email().max(200),
  nombreRemitente: opcional(100),
  avisosPara: z.array(z.string().trim().toLowerCase().email().max(200)).max(10).default([]),
  activo: z.boolean().default(true),
});

export const esquemaPruebaCorreo = z.object({
  /** Sin él, al correo de quien prueba. */
  para: z.string().trim().toLowerCase().email().max(200).optional(),
});

export interface EstadoCorreoSalida {
  /** Cuál vale hoy: el de la app, el del .env o ninguno. */
  origen: SalidaCorreo['origen'];
  app: {
    activo: boolean;
    host: string;
    puerto: number;
    seguridad: string;
    usuario: string | null;
    tieneClave: boolean;
    remitente: string;
    nombreRemitente: string | null;
    avisosPara: string[];
    verificadoEn: Date | null;
    ultimoError: string | null;
    actualizadoPor: string | null;
    updatedAt: Date;
  } | null;
  /** El respaldo del .env, sin usuario ni contraseña. */
  env: {
    configurado: boolean;
    host: string | null;
    puerto: number;
    remitente: string | null;
    avisosPara: string[];
  };
  recuperacion: { disponible: boolean; motivo: string | null };
  /** Hay MASTER_KEY para guardar la contraseña cifrada. */
  cifrado: boolean;
}

export type ResultadoPrueba =
  | { enviado: true; para: string; origen: SalidaCorreo['origen'] }
  | { enviado: false; error: string; origen: SalidaCorreo['origen'] };

/**
 * Correo de salida configurable por un Administrador (Configuración > Correo de salida). La fila
 * de la app manda; sin ella vale SMTP_* del .env. El worker lee la misma fila con `FuenteCorreo`.
 */
@Injectable()
export class CorreoSalidaService {
  readonly fuente: FuenteCorreo;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly cifrador: CifradorService,
  ) {
    const v = config.valores;
    this.fuente = new FuenteCorreo(prisma.cliente, () => this.cifradorOpcional(), {
      host: v.SMTP_HOST,
      port: v.SMTP_PORT,
      user: v.SMTP_USER,
      pass: v.SMTP_PASS,
      from: v.SMTP_FROM,
    });
  }

  async estado(): Promise<EstadoCorreoSalida> {
    const v = this.config.valores;
    const fila = await this.prisma.cliente.correoSalida.findUnique({ where: { id: 1 } });
    const envConfigurado = !!(v.SMTP_HOST && v.SMTP_FROM);
    return {
      origen: fila?.activo ? 'app' : envConfigurado ? 'env' : 'ninguno',
      app: fila ? publica(fila) : null,
      env: {
        configurado: envConfigurado,
        host: v.SMTP_HOST ?? null,
        puerto: v.SMTP_PORT,
        remitente: v.SMTP_FROM ?? null,
        avisosPara: v.AVISO_CORREO ?? [],
      },
      recuperacion: await this.recuperacion(),
      cifrado: !!v.MASTER_KEY,
    };
  }

  async guardar(datos: z.infer<typeof esquemaCorreoSalida>): Promise<EstadoCorreoSalida> {
    const antes = await this.prisma.cliente.correoSalida.findUnique({ where: { id: 1 } });
    let claveCifrada: Buffer | null = antes?.claveCifrada ? Buffer.from(antes.claveCifrada) : null;
    if (datos.clave !== undefined) {
      if (datos.clave === '') claveCifrada = null;
      else {
        const cifrador = this.cifradorOpcional();
        if (!cifrador) {
          throw new BadRequestException({
            error: {
              code: 'SIN_MASTER_KEY',
              message: 'El servidor no tiene MASTER_KEY: no se puede guardar la contraseña cifrada',
            },
          });
        }
        claveCifrada = cifrador.cifrarTexto(datos.clave);
      }
    }
    const valores = {
      activo: datos.activo,
      host: datos.host.toLowerCase(),
      puerto: datos.puerto,
      seguridad: datos.seguridad,
      usuario: datos.usuario,
      claveCifrada,
      remitente: datos.remitente,
      nombreRemitente: datos.nombreRemitente,
      avisosPara: [...new Set(datos.avisosPara)],
      // Otro servidor: la prueba anterior ya no dice nada.
      verificadoEn: null,
      ultimoError: null,
      actualizadoPor: actor(),
    };
    await this.prisma.cliente.$transaction(async (tx) => {
      const despues = await tx.correoSalida.upsert({
        where: { id: 1 },
        create: { id: 1, ...valores },
        update: valores,
      });
      await auditar(
        tx,
        'correo_salida',
        '1',
        antes ? 'actualizar' : 'crear',
        antes ? publica(antes) : null,
        publica(despues),
      );
    });
    return this.estado();
  }

  /** Quita la configuración de la app: vuelve a valer el .env. */
  async quitar(): Promise<EstadoCorreoSalida> {
    const antes = await this.prisma.cliente.correoSalida.findUnique({ where: { id: 1 } });
    if (antes) {
      await this.prisma.cliente.$transaction(async (tx) => {
        await tx.correoSalida.delete({ where: { id: 1 } });
        await auditar(tx, 'correo_salida', '1', 'eliminar', publica(antes), null);
      });
    }
    return this.estado();
  }

  /** Correo de prueba con el correo de salida vigente; anota el resultado si es el de la app. */
  async probar(para: string | undefined): Promise<ResultadoPrueba> {
    const p = principalActual();
    const destino = para ?? (p?.tipo === 'usuario' ? p.email : undefined);
    if (!destino) {
      throw new BadRequestException({
        error: { code: 'VALIDACION', message: 'Indique a qué correo enviar la prueba' },
      });
    }
    let salida: SalidaCorreo;
    try {
      salida = await this.fuente.actual();
    } catch (e) {
      return { enviado: false, error: texto(e), origen: 'app' };
    }
    if (!salida.transporter || !salida.from) {
      return { enviado: false, error: SIN_CORREO, origen: salida.origen };
    }
    try {
      await salida.transporter.sendMail({
        from: { name: salida.nombre ?? 'Emite DTE', address: salida.from },
        to: destino,
        subject: 'Correo de prueba de Emite DTE',
        text: [
          'Este es un correo de prueba de Emite DTE.',
          '',
          'Si lo recibió, el correo de salida funciona: los documentos a clientes, los avisos y',
          'la recuperación de contraseña salen por este servidor.',
        ].join('\n'),
      });
      if (salida.origen === 'app') {
        await this.prisma.cliente.correoSalida.updateMany({
          where: { id: 1 },
          data: { verificadoEn: new Date(), ultimoError: null },
        });
      }
      return { enviado: true, para: destino, origen: salida.origen };
    } catch (e) {
      const error = texto(e);
      if (salida.origen === 'app') {
        await this.prisma.cliente.correoSalida.updateMany({
          where: { id: 1 },
          data: { ultimoError: error },
        });
      }
      return { enviado: false, error, origen: salida.origen };
    }
  }

  /** Correo del sistema (recuperación de contraseña): desde el remitente, a nombre de Emite DTE. */
  async enviarSistema(m: {
    para: string;
    asunto: string;
    texto: string;
    html: string;
  }): Promise<boolean> {
    const salida = await this.fuente.actual();
    if (!salida.transporter || !salida.from) return false;
    await salida.transporter.sendMail({
      from: { name: salida.nombre ?? 'Emite DTE', address: salida.from },
      to: m.para,
      subject: m.asunto,
      text: m.texto,
      html: m.html,
    });
    return true;
  }

  /** Si «olvidé mi contraseña» puede funcionar: hace falta correo de salida y PUBLIC_URL. */
  async recuperacion(): Promise<{ disponible: boolean; motivo: string | null }> {
    if (!this.config.valores.PUBLIC_URL) {
      return { disponible: false, motivo: 'Falta PUBLIC_URL en el .env para armar el enlace' };
    }
    try {
      const s = await this.fuente.actual();
      if (!s.transporter || !s.from) return { disponible: false, motivo: SIN_CORREO };
    } catch (e) {
      return { disponible: false, motivo: texto(e) };
    }
    return { disponible: true, motivo: null };
  }

  private cifradorOpcional(): Cifrador | null {
    if (!this.config.valores.MASTER_KEY) return null;
    return this.cifrador.get();
  }
}

function publica(fila: CorreoSalida): NonNullable<EstadoCorreoSalida['app']> {
  return {
    activo: fila.activo,
    host: fila.host,
    puerto: fila.puerto,
    seguridad: fila.seguridad,
    usuario: fila.usuario,
    tieneClave: !!fila.claveCifrada,
    remitente: fila.remitente,
    nombreRemitente: fila.nombreRemitente,
    avisosPara: fila.avisosPara,
    verificadoEn: fila.verificadoEn,
    ultimoError: fila.ultimoError,
    actualizadoPor: fila.actualizadoPor,
    updatedAt: fila.updatedAt,
  };
}

function actor(): string | null {
  const p = principalActual();
  if (p?.tipo === 'usuario') return p.email;
  if (p?.tipo === 'admin') return 'API_KEY_ADMIN';
  return null;
}

function texto(e: unknown): string {
  return (e instanceof Error ? e.message : String(e)).slice(0, 300);
}
