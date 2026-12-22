import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  Injectable,
  Logger,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  type OnModuleInit,
} from '@nestjs/common';
import {
  PERMISOS,
  ROLES_BASE,
  type ClaveRolBase,
  type Permiso as NombrePermiso,
} from '@emite-dte/shared';
import type { Rol } from '@emite-dte/database';
import { z } from 'zod';
import { auditar } from '../comun/auditoria';
import { PrismaService } from '../comun/comun.module';
import { validar } from '../comun/validacion';
import { principalActual } from './contexto';
import { Permiso } from './decoradores';
import { administradorActual, exigirCubreUsuariosDelRol, exigirPuedeDar } from './escalada';

const permisos = z
  .array(z.enum(PERMISOS as [NombrePermiso, ...NombrePermiso[]]))
  .transform((p) => PERMISOS.filter((x) => p.includes(x)));

export const esquemaRol = z.object({
  nombre: z.string().trim().min(1).max(60),
  descripcion: z.string().trim().max(200).default(''),
  /** «área:acción»; un rol propio nunca es «todo» (ese es el Administrador). */
  permisos,
});

export const esquemaRolParcial = esquemaRol.partial();

export interface RolPublico {
  id: string;
  clave: string | null;
  nombre: string;
  descripcion: string;
  todo: boolean;
  permisos: string[];
  /** Base: viene con la instalación y no se edita. */
  base: boolean;
  usuarios: number;
}

function publico(
  r: Rol & { _count?: { usuarios: number } },
  usuarios = r._count?.usuarios ?? 0,
): RolPublico {
  return {
    id: r.id,
    clave: r.clave,
    nombre: r.nombre,
    descripcion: r.descripcion,
    todo: r.todo,
    permisos: r.permisos,
    base: r.clave !== null,
    usuarios,
  };
}

/**
 * Roles de la matriz de permisos (ADR-033). Al arrancar deja los roles base como dice
 * `ROLES_BASE` (la migración los siembra; una versión nueva puede ajustar sus permisos). Los roles
 * propios del administrador no se tocan, y los base no se editan ni se borran.
 */
@Injectable()
export class RolesService implements OnModuleInit {
  private readonly registro = new Logger(RolesService.name);

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.asegurarRolesBase();
    } catch (e) {
      // Sin la tabla (migración pendiente) la API arranca igual: los usuarios usan su rol fijo.
      this.registro.warn(`No se pudieron actualizar los roles base: ${(e as Error).message}`);
    }
  }

  async asegurarRolesBase(): Promise<void> {
    for (const [clave, rol] of Object.entries(ROLES_BASE) as [
      ClaveRolBase,
      (typeof ROLES_BASE)[ClaveRolBase],
    ][]) {
      const datos = {
        nombre: rol.nombre,
        descripcion: rol.descripcion,
        todo: rol.todo,
        permisos: [...rol.permisos],
      };
      await this.prisma.cliente.rol.upsert({
        where: { clave },
        create: { clave, ...datos },
        update: datos,
      });
    }
  }

  /**
   * Base primero (en el orden de `ROLES_BASE`), luego los propios por nombre. `usuarios` cuenta a
   * quienes lo tienen asignado y, en los tres base equivalentes, a quienes siguen con su rol fijo.
   */
  async listar(): Promise<RolPublico[]> {
    const [roles, fijos] = await Promise.all([
      this.prisma.cliente.rol.findMany({ include: { _count: { select: { usuarios: true } } } }),
      this.prisma.cliente.usuario.groupBy({ by: ['rol'], where: { rolId: null }, _count: true }),
    ]);
    const deFijo: Record<string, number> = {};
    for (const f of fijos) {
      const clave = { admin: 'administrador', emisor: 'emisor', consulta: 'consulta' }[f.rol];
      deFijo[clave] = (deFijo[clave] ?? 0) + f._count;
    }
    const orden = Object.keys(ROLES_BASE);
    return roles
      .map((r) => publico(r, r._count.usuarios + (r.clave ? (deFijo[r.clave] ?? 0) : 0)))
      .sort((a, b) =>
        a.base && b.base
          ? orden.indexOf(a.clave!) - orden.indexOf(b.clave!)
          : a.base !== b.base
            ? a.base
              ? -1
              : 1
            : a.nombre.localeCompare(b.nombre, 'es'),
      );
  }

  async crear(datos: z.infer<typeof esquemaRol>): Promise<RolPublico> {
    exigirPuedeDar(administradorActual(), { todo: false, permisos: datos.permisos });
    await this.nombreLibre(datos.nombre);
    return this.prisma.cliente.$transaction(async (tx) => {
      const r = await tx.rol.create({ data: { ...datos, todo: false } });
      await auditar(tx, 'roles', r.id, 'crear', null, publico(r));
      return publico(r, 0);
    });
  }

  async actualizar(id: string, datos: z.infer<typeof esquemaRolParcial>): Promise<RolPublico> {
    const antes = await this.propio(id);
    await this.exigirPuedeEditar(antes);
    if (datos.permisos)
      exigirPuedeDar(administradorActual(), { todo: false, permisos: datos.permisos });
    if (datos.nombre && datos.nombre !== antes.nombre) await this.nombreLibre(datos.nombre);
    return this.prisma.cliente.$transaction(async (tx) => {
      const r = await tx.rol.update({
        where: { id },
        data: datos,
        include: { _count: { select: { usuarios: true } } },
      });
      await auditar(tx, 'roles', id, 'actualizar', publico(antes), publico(r));
      return publico(r);
    });
  }

  async eliminar(id: string): Promise<void> {
    const r = await this.propio(id);
    await this.exigirPuedeEditar(r);
    const usuarios = await this.prisma.cliente.usuario.count({ where: { rolId: id } });
    if (usuarios > 0) {
      throw new ConflictException({
        error: {
          code: 'ROL_EN_USO',
          message: `El rol «${r.nombre}» está asignado a ${usuarios} usuario(s): cámbielos antes de borrarlo`,
        },
      });
    }
    await this.prisma.cliente.$transaction(async (tx) => {
      await tx.rol.delete({ where: { id } });
      await auditar(tx, 'roles', id, 'eliminar', publico(r), null);
    });
  }

  private async propio(id: string): Promise<Rol> {
    const r = await this.prisma.cliente.rol.findUnique({ where: { id } });
    if (!r) throw new NotFoundException(`Rol ${id} no existe`);
    if (r.clave) {
      throw new BadRequestException({
        error: {
          code: 'ROL_BASE',
          message: `«${r.nombre}» es un rol base y no se edita; duplíquelo para armar uno a su medida`,
        },
      });
    }
    return r;
  }

  /**
   * Regla de no escalar: quien no es Administrador no edita su propio rol (se daría permisos) ni un
   * rol con permisos que él no tiene (cambiaría lo que pueden otros con más acceso), ni uno que
   * tienen usuarios de empresas que él no ve.
   */
  private async exigirPuedeEditar(r: Rol): Promise<void> {
    const yo = administradorActual();
    if (yo.concesion.todo) return;
    exigirPuedeDar(yo, { todo: r.todo, permisos: r.permisos });
    if (yo.emisores !== null) {
      const conEsteRol = await this.prisma.cliente.usuario.findMany({
        where: { rolId: r.id },
        select: { emisoresPermitidos: { select: { emisorId: true } } },
      });
      exigirCubreUsuariosDelRol(
        yo,
        conEsteRol.map((u) =>
          u.emisoresPermitidos.length ? u.emisoresPermitidos.map((e) => e.emisorId) : null,
        ),
      );
    }
    const p = principalActual();
    if (p?.tipo === 'usuario') {
      const propio = await this.prisma.cliente.usuario.findFirst({
        where: { id: p.id, rolId: r.id },
        select: { id: true },
      });
      if (propio) {
        throw new BadRequestException({
          error: {
            code: 'NO_SOBRE_SI_MISMO',
            message: 'No puede modificar el rol que usted tiene',
          },
        });
      }
    }
  }

  private async nombreLibre(nombre: string): Promise<void> {
    const existe = await this.prisma.cliente.rol.findFirst({
      where: { nombre: { equals: nombre, mode: 'insensitive' } },
    });
    if (existe) {
      throw new ConflictException({
        error: { code: 'ROL_DUPLICADO', message: `Ya existe un rol «${existe.nombre}»` },
      });
    }
  }
}

@Controller('roles')
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Get()
  @Permiso('administracion:ver')
  listar() {
    return this.roles.listar();
  }

  @Post()
  @Permiso('administracion:crear')
  crear(@Body() cuerpo: unknown) {
    return this.roles.crear(validar(esquemaRol, cuerpo));
  }

  @Patch(':id')
  @Permiso('administracion:modificar')
  actualizar(@Param('id', ParseUUIDPipe) id: string, @Body() cuerpo: unknown) {
    return this.roles.actualizar(id, validar(esquemaRolParcial, cuerpo));
  }

  @Delete(':id')
  @Permiso('administracion:modificar')
  @HttpCode(204)
  async eliminar(@Param('id', ParseUUIDPipe) id: string) {
    await this.roles.eliminar(id);
  }
}
