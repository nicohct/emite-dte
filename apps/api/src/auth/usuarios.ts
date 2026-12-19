import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Injectable,
  NotFoundException,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import type { Prisma, RolUsuario } from '@emite-dte/database';
import { z } from 'zod';
import { auditar } from '../comun/auditoria';
import { PrismaService } from '../comun/comun.module';
import { validar } from '../comun/validacion';
import { usuarioPublico, type UsuarioPublico } from './auth.service';
import { claveTemporal, hashClave } from './claves';
import { principalActual } from './contexto';

const rol = z.enum(['admin', 'emisor', 'consulta']);

export const esquemaUsuario = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  nombre: z.string().trim().min(1).max(100),
  rol,
});

export const esquemaUsuarioParcial = z
  .object({ nombre: z.string().trim().min(1).max(100), rol, activo: z.boolean() })
  .partial();

/** Usuarios de la interfaz. Sólo administradores. Las contraseñas iniciales son temporales. */
@Injectable()
export class UsuariosService {
  constructor(private readonly prisma: PrismaService) {}

  async listar(): Promise<UsuarioPublico[]> {
    const filas = await this.prisma.cliente.usuario.findMany({ orderBy: { email: 'asc' } });
    return filas.map(usuarioPublico);
  }

  async crear(
    datos: z.infer<typeof esquemaUsuario>,
  ): Promise<{ usuario: UsuarioPublico; claveTemporal: string }> {
    const existente = await this.prisma.cliente.usuario.findUnique({
      where: { email: datos.email },
    });
    if (existente) {
      throw new ConflictException({
        error: { code: 'USUARIO_DUPLICADO', message: `Ya existe un usuario ${datos.email}` },
      });
    }
    const clave = claveTemporal();
    const passwordHash = await hashClave(clave);
    const creado = await this.prisma.cliente.$transaction(async (tx) => {
      const u = await tx.usuario.create({
        data: { ...datos, passwordHash, debeCambiarClave: true },
      });
      await auditar(tx, 'usuarios', u.id, 'crear', null, usuarioPublico(u));
      return u;
    });
    return { usuario: usuarioPublico(creado), claveTemporal: clave };
  }

  async actualizar(
    id: string,
    datos: z.infer<typeof esquemaUsuarioParcial>,
  ): Promise<UsuarioPublico> {
    const antes = await this.obtener(id);
    const yo = principalActual();
    if (yo?.tipo === 'usuario' && yo.id === id && (datos.rol || datos.activo === false)) {
      throw new BadRequestException({
        error: {
          code: 'NO_SOBRE_SI_MISMO',
          message: 'No puede cambiar su propio rol ni desactivarse',
        },
      });
    }
    return this.prisma.cliente.$transaction(async (tx) => {
      const despues = await tx.usuario.update({ where: { id }, data: datos });
      await this.verificarQuedaAdmin(tx);
      if (datos.activo === false || (datos.rol && datos.rol !== antes.rol)) {
        await tx.sesion.deleteMany({ where: { usuarioId: id } });
      }
      await auditar(
        tx,
        'usuarios',
        id,
        'actualizar',
        usuarioPublico(antes),
        usuarioPublico(despues),
      );
      return usuarioPublico(despues);
    });
  }

  /** Nueva contraseña temporal; cierra las sesiones abiertas del usuario. */
  async restablecerClave(id: string): Promise<{ claveTemporal: string }> {
    await this.obtener(id);
    const clave = claveTemporal();
    const passwordHash = await hashClave(clave);
    await this.prisma.cliente.$transaction(async (tx) => {
      await tx.usuario.update({
        where: { id },
        data: { passwordHash, debeCambiarClave: true, intentosFallidos: 0, bloqueadoHasta: null },
      });
      await tx.sesion.deleteMany({ where: { usuarioId: id } });
      await auditar(tx, 'usuarios', id, 'actualizar', null, { restablecerClave: true });
    });
    return { claveTemporal: clave };
  }

  private async obtener(id: string) {
    const u = await this.prisma.cliente.usuario.findUnique({ where: { id } });
    if (!u) throw new NotFoundException(`Usuario ${id} no existe`);
    return u;
  }

  /** Nunca queda la instalación sin un administrador activo. */
  private async verificarQuedaAdmin(tx: Prisma.TransactionClient): Promise<void> {
    const admins = await tx.usuario.count({
      where: { rol: 'admin' satisfies RolUsuario, activo: true },
    });
    if (admins === 0) {
      throw new BadRequestException({
        error: { code: 'ULTIMO_ADMIN', message: 'Debe quedar al menos un administrador activo' },
      });
    }
  }
}

@Controller('usuarios')
export class UsuariosController {
  constructor(private readonly usuarios: UsuariosService) {}

  @Get()
  listar() {
    return this.usuarios.listar();
  }

  /** Responde la contraseña temporal una sola vez. */
  @Post()
  crear(@Body() cuerpo: unknown) {
    return this.usuarios.crear(validar(esquemaUsuario, cuerpo));
  }

  @Patch(':id')
  actualizar(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.usuarios.actualizar(id, validar(esquemaUsuarioParcial, cuerpo));
  }

  @Post(':id/restablecer-clave')
  @HttpCode(200)
  restablecer(@Param('id') id: string) {
    return this.usuarios.restablecerClave(id);
  }
}
