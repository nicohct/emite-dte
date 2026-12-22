import { Controller, Get, Injectable, Module, Query } from '@nestjs/common';
import type { Prisma } from '@emite-dte/database';
import { z } from 'zod';
import { Permiso } from '../auth/decoradores';
import { exigirTodo } from '../auth/escalada';
import { PrismaService } from '../comun/comun.module';
import { argsPagina, esquemaPaginacion, pagina, type Pagina } from '../comun/paginacion';
import { validar } from '../comun/validacion';

const dia = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato AAAA-MM-DD');

export const esquemaFiltroAuditoria = z.object({
  /** Tabla del cambio (`productos`, `empresas`, `cotizaciones`…). */
  tabla: z.string().trim().max(60).optional(),
  registroId: z.string().trim().max(100).optional(),
  accion: z.enum(['crear', 'actualizar', 'eliminar', 'importar', 'fusionar']).optional(),
  actorTipo: z.enum(['usuario', 'api_key', 'sistema']).optional(),
  actorId: z.string().trim().max(100).optional(),
  desde: dia.optional(),
  hasta: dia.optional(),
});

export type FiltroAuditoria = z.infer<typeof esquemaFiltroAuditoria>;

/** Campos que cambian en cada guardado y no dicen nada. */
const IGNORADOS = new Set(['updatedAt', 'createdAt']);

export interface RegistroAuditoria {
  id: string;
  en: Date;
  tabla: string;
  registroId: string;
  accion: string;
  actorTipo: string;
  actorId: string | null;
  /** Nombre del usuario o de la API key, si se encuentra. */
  actor: string | null;
  /** Campos de primer nivel que cambiaron (en un alta, los que trae). */
  campos: string[];
  antes: unknown;
  despues: unknown;
}

/** Campos de primer nivel distintos entre `antes` y `despues`. */
export function camposCambiados(antes: unknown, despues: unknown): string[] {
  const a = (antes && typeof antes === 'object' ? antes : {}) as Record<string, unknown>;
  const d = (despues && typeof despues === 'object' ? despues : {}) as Record<string, unknown>;
  const claves = new Set([...Object.keys(a), ...Object.keys(d)]);
  // Vacío (ausente o null) en ambos lados no es un cambio: un alta lista sólo lo que trae.
  const texto = (v: unknown) => (v === undefined || v === null ? 'null' : JSON.stringify(v));
  return [...claves].filter((k) => !IGNORADOS.has(k) && texto(a[k]) !== texto(d[k])).sort();
}

/**
 * Lectura de la tabla `auditoria` (append-only): los cambios de catálogo y configuración con quién
 * los hizo. La tabla no guarda el emisor, así que es de toda la instalación: sólo administración.
 */
@Injectable()
export class AuditoriaService {
  constructor(private readonly prisma: PrismaService) {}

  async listar(
    filtro: FiltroAuditoria,
    paginacion: z.infer<typeof esquemaPaginacion>,
  ): Promise<Pagina<RegistroAuditoria>> {
    const where: Prisma.AuditoriaWhereInput = {
      ...(filtro.tabla ? { tabla: filtro.tabla } : {}),
      ...(filtro.registroId ? { registroId: filtro.registroId } : {}),
      ...(filtro.accion ? { accion: filtro.accion } : {}),
      ...(filtro.actorTipo ? { actorTipo: filtro.actorTipo } : {}),
      ...(filtro.actorId ? { actorId: filtro.actorId } : {}),
      ...(filtro.desde || filtro.hasta
        ? {
            en: {
              ...(filtro.desde ? { gte: new Date(`${filtro.desde}T00:00:00-03:00`) } : {}),
              ...(filtro.hasta ? { lte: new Date(`${filtro.hasta}T23:59:59.999-03:00`) } : {}),
            },
          }
        : {}),
    };
    const filas = await this.prisma.cliente.auditoria.findMany({
      where,
      orderBy: [{ en: 'desc' }, { id: 'desc' }],
      ...argsPagina(paginacion),
    });
    const resultado = pagina(filas, paginacion);
    const nombres = await this.nombresDe(resultado.data);
    return {
      ...resultado,
      data: resultado.data.map((f) => ({
        id: f.id,
        en: f.en,
        tabla: f.tabla,
        registroId: f.registroId,
        accion: f.accion,
        actorTipo: f.actorTipo,
        actorId: f.actorId,
        actor: f.actorId ? (nombres.get(`${f.actorTipo}:${f.actorId}`) ?? null) : null,
        campos: camposCambiados(f.antes, f.despues),
        antes: f.antes,
        despues: f.despues,
      })),
    };
  }

  /** Tablas con registros, para el filtro. */
  async tablas(): Promise<string[]> {
    const filas = await this.prisma.cliente.auditoria.groupBy({ by: ['tabla'] });
    return filas.map((f) => f.tabla).sort();
  }

  private async nombresDe(
    filas: Array<{ actorTipo: string; actorId: string | null }>,
  ): Promise<Map<string, string>> {
    const uuid = /^[0-9a-f-]{36}$/i;
    const ids = (tipo: string) => [
      ...new Set(
        filas
          .filter((f) => f.actorTipo === tipo && f.actorId && uuid.test(f.actorId))
          .map((f) => f.actorId!),
      ),
    ];
    const [usuarios, claves] = await Promise.all([
      ids('usuario').length
        ? this.prisma.cliente.usuario.findMany({
            where: { id: { in: ids('usuario') } },
            select: { id: true, nombre: true, email: true },
          })
        : [],
      ids('api_key').length
        ? this.prisma.cliente.apiKey.findMany({
            where: { id: { in: ids('api_key') } },
            select: { id: true, nombre: true },
          })
        : [],
    ]);
    return new Map([
      ...usuarios.map((u) => [`usuario:${u.id}`, `${u.nombre} (${u.email})`] as [string, string]),
      ...claves.map((k) => [`api_key:${k.id}`, `API key «${k.nombre}»`] as [string, string]),
      ['api_key:admin', 'API_KEY_ADMIN'],
    ]);
  }
}

@Controller('auditoria')
export class AuditoriaController {
  constructor(private readonly auditoria: AuditoriaService) {}

  /** `?tabla=&registroId=&accion=&actorTipo=&actorId=&desde=&hasta=&limit=&cursor=` */
  @Get()
  @Permiso('administracion:ver')
  listar(@Query() query: Record<string, string>) {
    // Es de toda la instalación (no guarda la empresa): sólo un Administrador que ve todas.
    exigirTodo();
    return this.auditoria.listar(
      validar(esquemaFiltroAuditoria, query),
      validar(esquemaPaginacion, query),
    );
  }

  @Get('tablas')
  @Permiso('administracion:ver')
  tablas() {
    exigirTodo();
    return this.auditoria.tablas();
  }
}

@Module({
  controllers: [AuditoriaController],
  providers: [AuditoriaService],
})
export class AuditoriaModule {}
