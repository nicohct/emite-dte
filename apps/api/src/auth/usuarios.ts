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
import { ROL_BASE_DE_ROL_ANTIGUO, type Concesion } from '@emite-dte/shared';
import { principalActual } from './contexto';
import {
  administradorActual,
  cubreEmpresas,
  exigirPuedeAdministrar,
  exigirPuedeDar,
  exigirPuedeDarEmpresas,
} from './escalada';
import { concesionDeUsuario } from './permisos';
import { Permiso } from './decoradores';

const rol = z.enum(['admin', 'emisor', 'consulta']);

const asignacion = {
  /** Rol de la matriz (ADR-033); manda sobre `rol`. null vuelve al rol base de `rol`. */
  rolId: z.string().uuid().nullable(),
  /** Empresas que puede ver; vacío = todas las de la instalación. */
  emisorIds: z
    .array(z.string().uuid())
    .max(500)
    .transform((ids) => [...new Set(ids)]),
};

export const esquemaUsuario = z
  .object({
    email: z.string().trim().toLowerCase().email().max(200),
    nombre: z.string().trim().min(1).max(100),
    rol: rol.optional(),
    rolId: asignacion.rolId.optional(),
    emisorIds: asignacion.emisorIds.optional(),
  })
  .refine((u) => u.rol || u.rolId, 'Falta el rol (rol o rolId)');

export const esquemaUsuarioParcial = z
  .object({
    nombre: z.string().trim().min(1).max(100),
    rol,
    activo: z.boolean(),
    ...asignacion,
  })
  .partial();

/** Usuario con su rol de la matriz y sus empresas (null = todas). */
export type UsuarioConPermisos = UsuarioPublico & {
  rolId: string | null;
  rolNombre: string;
  emisorIds: string[] | null;
};

/**
 * Rol fijo que se guarda junto al de la matriz, para que una vuelta atrás de la API deje a cada
 * usuario con un acceso igual o menor: «todo» es admin, quien emite es emisor y el resto consulta.
 */
function rolFijoDe(r: { todo: boolean; permisos: string[] }): RolUsuario {
  if (r.todo) return 'admin';
  return r.permisos.includes('ventas:sensible') ? 'emisor' : 'consulta';
}

const NOMBRE_ROL_FIJO: Record<RolUsuario, string> = {
  admin: 'Administrador',
  emisor: 'Emisor',
  consulta: 'Consulta',
};

const CON_PERMISOS = {
  rolAsignado: { select: { nombre: true, todo: true, permisos: true } },
  emisoresPermitidos: { select: { emisorId: true } },
} as const;

type FilaUsuario = Prisma.UsuarioGetPayload<{ include: typeof CON_PERMISOS }>;

function conPermisos(u: FilaUsuario): UsuarioConPermisos {
  return {
    ...usuarioPublico(u),
    rolId: u.rolId,
    rolNombre: u.rolAsignado?.nombre ?? NOMBRE_ROL_FIJO[u.rol],
    emisorIds: u.emisoresPermitidos.length ? u.emisoresPermitidos.map((e) => e.emisorId) : null,
  };
}

/** Permisos y empresas actuales de un usuario, para la regla de no escalar. */
function objetivoDe(u: FilaUsuario) {
  return {
    concesion: concesionDeUsuario(u.rol, u.rolAsignado),
    emisores: u.emisoresPermitidos.length ? u.emisoresPermitidos.map((e) => e.emisorId) : null,
  };
}

/** Usuarios de la interfaz. Sólo administradores. Las contraseñas iniciales son temporales. */
@Injectable()
export class UsuariosService {
  constructor(private readonly prisma: PrismaService) {}

  async listar(): Promise<UsuarioConPermisos[]> {
    const filas = await this.prisma.cliente.usuario.findMany({
      orderBy: { email: 'asc' },
      include: CON_PERMISOS,
    });
    // Quien ve sólo algunas empresas no ve a los usuarios de otras (ni a los que ven todas).
    const yo = administradorActual();
    return filas.filter((u) => cubreEmpresas(yo.emisores, objetivoDe(u).emisores)).map(conPermisos);
  }

  /** Rol fijo y rol de la matriz que corresponden a lo pedido; valida rol y empresas. */
  private async resolver(
    tx: Prisma.TransactionClient,
    datos: { rol?: RolUsuario; rolId?: string | null; emisorIds?: string[] },
  ): Promise<{ rol?: RolUsuario; rolId?: string | null; concesion?: Concesion }> {
    if (datos.emisorIds?.length) {
      const existen = await tx.emisor.count({ where: { id: { in: datos.emisorIds } } });
      if (existen !== datos.emisorIds.length) {
        throw new BadRequestException({
          error: { code: 'EMISOR_INEXISTENTE', message: 'Alguna de las empresas no existe' },
        });
      }
    }
    if (datos.rolId) {
      const r = await tx.rol.findUnique({ where: { id: datos.rolId } });
      if (!r) {
        throw new BadRequestException({
          error: { code: 'ROL_INEXISTENTE', message: 'El rol no existe' },
        });
      }
      // Un rol base equivalente a un rol fijo se guarda como ese rol fijo (rolId null).
      const fijo = Object.entries(ROL_BASE_DE_ROL_ANTIGUO).find(([, clave]) => clave === r.clave);
      const concesion = concesionDeUsuario('consulta', r);
      if (fijo) return { rol: fijo[0] as RolUsuario, rolId: null, concesion };
      return { rol: rolFijoDe(r), rolId: r.id, concesion };
    }
    if (datos.rol) {
      return { rol: datos.rol, rolId: null, concesion: concesionDeUsuario(datos.rol, null) };
    }
    return datos.rolId === null ? { rolId: null } : {};
  }

  private async fijarEmpresas(
    tx: Prisma.TransactionClient,
    usuarioId: string,
    emisorIds: string[] | undefined,
  ): Promise<void> {
    if (emisorIds === undefined) return;
    await tx.usuarioEmisor.deleteMany({ where: { usuarioId } });
    if (emisorIds.length) {
      await tx.usuarioEmisor.createMany({
        data: emisorIds.map((emisorId) => ({ usuarioId, emisorId })),
      });
    }
  }

  async crear(
    datos: z.infer<typeof esquemaUsuario>,
  ): Promise<{ usuario: UsuarioConPermisos; claveTemporal: string }> {
    const existente = await this.prisma.cliente.usuario.findUnique({
      where: { email: datos.email },
    });
    if (existente) {
      throw new ConflictException({
        error: { code: 'USUARIO_DUPLICADO', message: `Ya existe un usuario ${datos.email}` },
      });
    }
    const yo = administradorActual();
    exigirPuedeDarEmpresas(yo, datos.emisorIds ?? null);
    const clave = claveTemporal();
    const passwordHash = await hashClave(clave);
    const creado = await this.prisma.cliente.$transaction(async (tx) => {
      const { rol: rolFijo, rolId, concesion } = await this.resolver(tx, datos);
      exigirPuedeDar(yo, concesion ?? concesionDeUsuario('consulta', null));
      const u = await tx.usuario.create({
        data: {
          email: datos.email,
          nombre: datos.nombre,
          rol: rolFijo ?? 'consulta',
          rolId: rolId ?? null,
          passwordHash,
          debeCambiarClave: true,
        },
      });
      await this.fijarEmpresas(tx, u.id, datos.emisorIds);
      const fila = await tx.usuario.findUniqueOrThrow({
        where: { id: u.id },
        include: CON_PERMISOS,
      });
      await auditar(tx, 'usuarios', u.id, 'crear', null, conPermisos(fila));
      return fila;
    });
    return { usuario: conPermisos(creado), claveTemporal: clave };
  }

  async actualizar(
    id: string,
    datos: z.infer<typeof esquemaUsuarioParcial>,
  ): Promise<UsuarioConPermisos> {
    const antes = await this.obtener(id);
    const yo = principalActual();
    const cambiaRol = datos.rol !== undefined || datos.rolId !== undefined;
    if (
      yo?.tipo === 'usuario' &&
      yo.id === id &&
      (cambiaRol || datos.activo === false || datos.emisorIds !== undefined)
    ) {
      throw new BadRequestException({
        error: {
          code: 'NO_SOBRE_SI_MISMO',
          message: 'No puede cambiar su propio rol ni sus empresas, ni desactivarse',
        },
      });
    }
    const admin = administradorActual();
    exigirPuedeAdministrar(admin, objetivoDe(antes));
    if (datos.emisorIds !== undefined) exigirPuedeDarEmpresas(admin, datos.emisorIds);
    return this.prisma.cliente.$transaction(async (tx) => {
      const { concesion, ...rol } = cambiaRol ? await this.resolver(tx, datos) : {};
      // rolId null sin rol vuelve al rol fijo guardado, que puede ser admin.
      if (cambiaRol) exigirPuedeDar(admin, concesion ?? concesionDeUsuario(antes.rol, null));
      await tx.usuario.update({
        where: { id },
        data: {
          ...(datos.nombre !== undefined ? { nombre: datos.nombre } : {}),
          ...(datos.activo !== undefined ? { activo: datos.activo } : {}),
          ...rol,
        },
      });
      await this.fijarEmpresas(tx, id, datos.emisorIds);
      await this.verificarQuedaAdmin(tx);
      const despues = await tx.usuario.findUniqueOrThrow({ where: { id }, include: CON_PERMISOS });
      // Las sesiones leen rol y empresas en cada petición; desactivar las cierra.
      if (datos.activo === false) await tx.sesion.deleteMany({ where: { usuarioId: id } });
      await auditar(tx, 'usuarios', id, 'actualizar', conPermisos(antes), conPermisos(despues));
      return conPermisos(despues);
    });
  }

  /** Nueva contraseña temporal; cierra las sesiones abiertas del usuario. */
  async restablecerClave(id: string): Promise<{ claveTemporal: string }> {
    const objetivo = await this.obtener(id);
    exigirPuedeAdministrar(administradorActual(), objetivoDe(objetivo));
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
    const u = await this.prisma.cliente.usuario.findUnique({
      where: { id },
      include: CON_PERMISOS,
    });
    if (!u) throw new NotFoundException(`Usuario ${id} no existe`);
    return u;
  }

  /** Nunca queda la instalación sin un administrador activo. */
  private async verificarQuedaAdmin(tx: Prisma.TransactionClient): Promise<void> {
    // Administrador: rol de la matriz con «todo» o, sin rol asignado, el rol fijo admin.
    const admins = await tx.usuario.count({
      where: {
        activo: true,
        OR: [{ rolId: null, rol: 'admin' satisfies RolUsuario }, { rolAsignado: { todo: true } }],
      },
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
  @Permiso('administracion:ver')
  listar() {
    return this.usuarios.listar();
  }

  /** Responde la contraseña temporal una sola vez. */
  @Post()
  @Permiso('administracion:crear')
  crear(@Body() cuerpo: unknown) {
    return this.usuarios.crear(validar(esquemaUsuario, cuerpo));
  }

  @Patch(':id')
  @Permiso('administracion:modificar')
  actualizar(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.usuarios.actualizar(id, validar(esquemaUsuarioParcial, cuerpo));
  }

  @Post(':id/restablecer-clave')
  @Permiso('administracion:modificar')
  @HttpCode(200)
  restablecer(@Param('id') id: string) {
    return this.usuarios.restablecerClave(id);
  }
}
