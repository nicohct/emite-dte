import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Injectable,
  Module,
  Post,
  Query,
} from '@nestjs/common';
import type { Prisma } from '@emite-dte/database';
import { z } from 'zod';
import { actorActual } from '../auth/contexto';
import { Alcance, Permiso } from '../auth/decoradores';
import { auditar } from '../comun/auditoria';
import { ConfigService, PrismaService } from '../comun/comun.module';
import { argsPagina, esquemaPaginacion, pagina } from '../comun/paginacion';
import { validar } from '../comun/validacion';
import { EmisoresModule } from '../emisores/emisores.module';
import { EmisoresService } from '../emisores/emisores.service';
import { leerRcvVentas, type FilaRcv } from './rcv';

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato AAAA-MM-DD');

export const esquemaImportacionSinXml = z.object({
  emisorId: z.string().uuid(),
  /** Uno o más CSV del detalle de ventas del RCV, ya como texto. */
  archivos: z
    .array(
      z.object({
        nombre: z.string().trim().min(1).max(255),
        contenido: z.string().min(1).max(5_000_000),
      }),
    )
    .min(1)
    .max(60),
  /** Qué sistema emitió esos documentos (se muestra junto a cada uno). */
  etiqueta: z.string().trim().min(1).max(40),
  /** true: lee y compara sin guardar nada. */
  simular: z.boolean().default(false),
});

export const esquemaFiltroSinXml = esquemaPaginacion.extend({
  emisorId: z.string().uuid(),
  tipoDte: z.coerce.number().int().optional(),
  q: z.string().trim().max(100).optional(),
  desde: fecha.optional(),
  hasta: fecha.optional(),
});

type Clave = `${number}-${number}`;
const clave = (tipo: number, folio: number): Clave => `${tipo}-${folio}`;

/**
 * Documentos emitidos que el SII registra pero cuyo XML no existe (ADR-020): se cargan desde el
 * detalle de ventas del RCV y quedan aparte de `dtes`. Un folio que ya tiene XML no se toca.
 */
@Injectable()
export class SinXmlService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly emisores: EmisoresService,
    private readonly config: ConfigService,
  ) {}

  async importar(datos: z.infer<typeof esquemaImportacionSinXml>) {
    const emisor = await this.emisores.obtener(datos.emisorId);
    if (this.config.valores.AMBIENTE === 'certificacion') {
      throw new BadRequestException({
        error: {
          code: 'SOLO_PRODUCCION',
          message: 'El registro de ventas del SII es de producción: se importa en esa instalación',
        },
      });
    }
    // El RCV sólo existe en producción; en desarrollo se admite con un emisor de certificación.
    const ambiente = 'produccion' as const;

    const archivos = datos.archivos.map((a) => ({
      nombre: a.nombre,
      ...leerRcvVentas(a.contenido),
    }));
    const vistos = new Map<Clave, FilaRcv & { archivo: string }>();
    let duplicados = 0;
    for (const a of archivos) {
      for (const f of a.filas) {
        if (vistos.has(clave(f.tipoDte, f.folio))) duplicados++;
        else vistos.set(clave(f.tipoDte, f.folio), { ...f, archivo: a.nombre });
      }
    }
    const filas = [...vistos.values()];
    const dondeFolios = {
      emisorId: emisor.id,
      ambiente,
      OR: filas.map((f) => ({ tipoDte: f.tipoDte, folio: f.folio })),
    };
    const [conXml, sinXml] = filas.length
      ? await Promise.all([
          this.prisma.cliente.dte.findMany({
            where: dondeFolios,
            select: { tipoDte: true, folio: true, montoTotal: true },
          }),
          this.prisma.cliente.dteSinXml.findMany({
            where: dondeFolios,
            select: { tipoDte: true, folio: true },
          }),
        ])
      : [[], []];
    const totalConXml = new Map(conXml.map((d) => [clave(d.tipoDte, d.folio!), d.montoTotal]));
    const yaSinXml = new Set(sinXml.map((d) => clave(d.tipoDte, d.folio)));

    const avisos: string[] = [];
    const nuevos: typeof filas = [];
    let yaConXmlN = 0;
    let yaSinXmlN = 0;
    for (const f of filas) {
      const k = clave(f.tipoDte, f.folio);
      const total = totalConXml.get(k);
      if (total !== undefined) {
        yaConXmlN++;
        if (Number(total) !== f.montoTotal) {
          avisos.push(
            `Tipo ${f.tipoDte} folio ${f.folio}: ya está con XML, pero el RCV informa un total de ${f.montoTotal} y el XML ${total}`,
          );
        }
        continue;
      }
      if (yaSinXml.has(k)) yaSinXmlN++;
      else nuevos.push(f);
    }

    if (!datos.simular && nuevos.length > 0) {
      const actor = actorActual();
      await this.prisma.cliente.$transaction(async (tx) => {
        await tx.dteSinXml.createMany({
          data: nuevos.map((f) => ({
            emisorId: emisor.id,
            ambiente,
            tipoDte: f.tipoDte,
            folio: f.folio,
            fechaEmision: new Date(`${f.fechaEmision}T00:00:00Z`),
            receptorRut: f.receptorRut,
            receptorRazonSocial: f.receptorRazonSocial,
            montoExento: BigInt(f.montoExento),
            montoNeto: BigInt(f.montoNeto),
            iva: BigInt(f.iva),
            montoTotal: BigInt(f.montoTotal),
            fuente: 'RCV',
            etiqueta: datos.etiqueta,
            datosFuente: f.original as Prisma.InputJsonValue,
            createdByTipo: actor.actorTipo,
            createdById: actor.actorId,
          })),
          skipDuplicates: true,
        });
        await auditar(tx, 'dtes_sin_xml', emisor.id, 'importar', null, {
          etiqueta: datos.etiqueta,
          archivos: datos.archivos.map((a) => a.nombre),
          documentos: nuevos.length,
        });
      });
    }

    const porTipo: Record<string, { nuevos: number; desde: number; hasta: number }> = {};
    for (const f of nuevos) {
      const t = (porTipo[f.tipoDte] ??= { nuevos: 0, desde: f.folio, hasta: f.folio });
      t.nuevos++;
      t.desde = Math.min(t.desde, f.folio);
      t.hasta = Math.max(t.hasta, f.folio);
    }
    return {
      simulado: datos.simular,
      archivos: archivos.map((a) => ({
        nombre: a.nombre,
        documentos: a.filas.length,
        omitidas: a.omitidas.length,
        errores: a.errores,
      })),
      nuevos: nuevos.length,
      yaConXml: yaConXmlN,
      yaSinXml: yaSinXmlN,
      duplicados,
      porTipo,
      avisos,
    };
  }

  async listar(filtro: z.infer<typeof esquemaFiltroSinXml>) {
    await this.emisores.obtener(filtro.emisorId);
    const q = filtro.q;
    const filas = await this.prisma.cliente.dteSinXml.findMany({
      where: {
        emisorId: filtro.emisorId,
        ...(filtro.tipoDte ? { tipoDte: filtro.tipoDte } : {}),
        ...(filtro.desde || filtro.hasta
          ? {
              fechaEmision: {
                ...(filtro.desde ? { gte: new Date(`${filtro.desde}T00:00:00Z`) } : {}),
                ...(filtro.hasta ? { lte: new Date(`${filtro.hasta}T00:00:00Z`) } : {}),
              },
            }
          : {}),
        ...(q
          ? {
              OR: [
                { receptorRazonSocial: { contains: q, mode: 'insensitive' as const } },
                { receptorRut: { contains: q.replace(/\./g, '').toUpperCase() } },
                ...(/^\d+$/.test(q) ? [{ folio: Number(q) }] : []),
              ],
            }
          : {}),
      },
      orderBy: [{ fechaEmision: 'desc' }, { tipoDte: 'asc' }, { folio: 'desc' }, { id: 'asc' }],
      ...argsPagina(filtro),
    });
    return pagina(filas, filtro);
  }
}

@Controller('dtes-sin-xml')
export class SinXmlController {
  constructor(private readonly servicio: SinXmlService) {}

  @Get()
  @Permiso('ventas:ver')
  @Alcance('dte:leer')
  listar(@Query() query: unknown) {
    return this.servicio.listar(validar(esquemaFiltroSinXml, query));
  }

  /** Sin `@Alcance`: sólo administradores, como el resto de la importación del historial. */
  @Post('importar')
  @Permiso('administracion:modificar')
  importar(@Body() cuerpo: unknown) {
    return this.servicio.importar(validar(esquemaImportacionSinXml, cuerpo));
  }
}

@Module({
  imports: [EmisoresModule],
  controllers: [SinXmlController],
  providers: [SinXmlService],
})
export class SinXmlModule {}
