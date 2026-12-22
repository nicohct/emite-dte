import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  Injectable,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { Prisma, type Plantilla } from '@emite-dte/database';
import { z } from 'zod';
import { exigirEmisor } from '../auth/contexto';
import { Alcance, Permiso } from '../auth/decoradores';
import { auditar } from '../comun/auditoria';
import { PrismaService } from '../comun/comun.module';
import { validar } from '../comun/validacion';
import { EmisoresService } from '../emisores/emisores.service';
import { lineasQueOcupa, type ContenidoDocumento } from './capacidad';
import { DocumentosProvider } from './documentos.provider';
import {
  BASES,
  PLANTILLA_VERSION,
  configDeBase,
  esquemaPlantillaConfig,
  plantillaConfigDesde,
  type PlantillaConfig,
} from './plantilla-config';

const nombre = z.string().trim().min(1).max(60);

export const esquemaCrearPlantilla = z
  .object({
    nombre,
    /** Partir de una base (sus valores de fábrica) o de una copia de otra plantilla. */
    base: z.enum(BASES).optional(),
    copiarDe: z.string().uuid().optional(),
    config: esquemaPlantillaConfig.optional(),
    /** Desde una base: usar el logo de la plantilla predeterminada (no hay que subirlo otra vez). */
    conLogo: z.boolean().default(true),
  })
  .refine((d) => [d.base, d.copiarDe, d.config].filter(Boolean).length <= 1, {
    message: 'Indique sólo uno: base, copiarDe o config',
  });

export const esquemaEditarPlantilla = z
  .object({ nombre, config: esquemaPlantillaConfig })
  .partial()
  .refine((d) => d.nombre !== undefined || d.config !== undefined, 'Nada que cambiar');

export const esquemaAsignacion = z.object({
  predeterminadaId: z.string().uuid(),
  /** Tipo de documento (0: cotización) → plantilla; `null` o ausente usa la predeterminada. */
  porTipo: z.record(z.string().regex(/^(0|\d{2,3})$/), z.string().uuid().nullable()).default({}),
});

/** Lo que la pantalla de emisión manda para saber cuántas líneas ocupa lo que se está escribiendo. */
export const esquemaEstimacion = z.object({
  tipoDte: z.number().int().min(1).max(999),
  items: z
    .array(
      z.object({
        nombre: z.string().max(80),
        descripcion: z.string().max(1000).optional(),
        descuento: z.boolean().optional(),
      }),
    )
    .max(500),
  referencias: z.number().int().min(0).max(40).default(0),
  descuentoGlobal: z.boolean().default(false),
});

/** Resultado de la estimación: con qué plantilla y papel se imprimirá, cuánto ocupa y cuánto cabe. */
export interface Estimacion {
  plantilla: { id: string; nombre: string } | null;
  papel: 'carta' | 'oficio';
  /** Líneas simples de detalle que ocupa el documento con esa plantilla. */
  ocupa: number;
  /** `null` sin medición vigente: la emisión no se limita. */
  capacidad: { carta: number; oficio: number } | null;
  /** `null` cuando no hay capacidad medida. */
  cabe: boolean | null;
}

export interface Capacidad {
  carta: number;
  oficio: number;
  /** Versión del HTML con que se midió: si cambia, hay que volver a medir. */
  version: string;
}

/** Lo que devuelve la API de una plantilla. */
function publica(p: Plantilla) {
  return {
    id: p.id,
    emisorId: p.emisorId,
    nombre: p.nombre,
    config: plantillaConfigDesde(p.config),
    capacidad: capacidadDe(p.capacidad),
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

export function capacidadDe(valor: unknown): Capacidad | null {
  const c = valor as Partial<Capacidad> | null;
  return c && typeof c.carta === 'number' && typeof c.oficio === 'number' && c.version
    ? { carta: c.carta, oficio: c.oficio, version: c.version }
    : null;
}

/**
 * Plantillas del PDF de un emisor (ADR-021): varias con nombre, una predeterminada y una por tipo
 * de documento si se quiere. Al guardar se mide cuántas líneas caben en una hoja.
 */
@Injectable()
export class PlantillasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly emisores: EmisoresService,
    private readonly documentos: DocumentosProvider,
  ) {}

  async listar(emisorId: string) {
    const emisor = await this.emisores.obtener(emisorId);
    await this.asegurarUna(emisorId);
    const [filas, actualizado] = await Promise.all([
      this.prisma.cliente.plantilla.findMany({ where: { emisorId }, orderBy: { nombre: 'asc' } }),
      this.prisma.cliente.emisor.findUniqueOrThrow({ where: { id: emisorId } }),
    ]);
    // Las que no tienen una medición vigente (migradas, o un HTML nuevo) se miden sin esperar.
    this.medirPendientes(
      emisor,
      filas.filter((p) => capacidadDe(p.capacidad)?.version !== PLANTILLA_VERSION),
    );
    return {
      predeterminadaId: actualizado.plantillaPredeterminadaId ?? filas[0]!.id,
      porTipo: (actualizado.plantillasPorTipo ?? {}) as Record<string, string>,
      plantillas: filas.map(publica),
      emisorId: emisor.id,
    };
  }

  async obtener(id: string) {
    return publica(await this.fila(id));
  }

  async crear(emisorId: string, datos: z.infer<typeof esquemaCrearPlantilla>) {
    const emisor = await this.emisores.obtener(emisorId);
    let config: PlantillaConfig;
    if (datos.copiarDe) {
      const origen = await this.fila(datos.copiarDe);
      if (origen.emisorId !== emisorId) throw new NotFoundException('Plantilla de otro emisor');
      config = plantillaConfigDesde(origen.config);
    } else if (datos.config) {
      config = datos.config;
    } else {
      config = configDeBase(datos.base ?? 'clasica');
      const logo = datos.conLogo ? await this.logoPredeterminado(emisor) : undefined;
      if (logo) config = { ...config, logo: { ...config.logo, dataUrl: logo } };
    }
    await this.verificarNombre(emisorId, datos.nombre);
    const capacidad = await this.medir(emisor, config);
    const creada = await this.prisma.cliente.$transaction(async (tx) => {
      const p = await tx.plantilla.create({
        data: {
          emisorId,
          nombre: datos.nombre,
          config: config as unknown as Prisma.InputJsonValue,
          capacidad: (capacidad ?? undefined) as Prisma.InputJsonValue | undefined,
        },
      });
      // La primera plantilla de un emisor queda como predeterminada.
      await tx.emisor.updateMany({
        where: { id: emisorId, plantillaPredeterminadaId: null },
        data: { plantillaPredeterminadaId: p.id },
      });
      await auditar(tx, 'plantillas', p.id, 'crear', null, { nombre: p.nombre, base: config.base });
      return p;
    });
    return publica(creada);
  }

  async editar(id: string, datos: z.infer<typeof esquemaEditarPlantilla>) {
    const antes = await this.fila(id);
    const emisor = await this.emisores.obtener(antes.emisorId);
    if (datos.nombre && datos.nombre !== antes.nombre) {
      await this.verificarNombre(antes.emisorId, datos.nombre);
    }
    const capacidad = datos.config ? await this.medir(emisor, datos.config) : undefined;
    const despues = await this.prisma.cliente.$transaction(async (tx) => {
      const p = await tx.plantilla.update({
        where: { id },
        data: {
          ...(datos.nombre ? { nombre: datos.nombre } : {}),
          ...(datos.config
            ? {
                config: datos.config as unknown as Prisma.InputJsonValue,
                capacidad: capacidad
                  ? (capacidad as unknown as Prisma.InputJsonValue)
                  : Prisma.DbNull,
              }
            : {}),
        },
      });
      await auditar(tx, 'plantillas', id, 'actualizar', resumen(antes), resumen(p));
      return p;
    });
    return publica(despues);
  }

  async eliminar(id: string): Promise<void> {
    const p = await this.fila(id);
    const emisor = await this.prisma.cliente.emisor.findUniqueOrThrow({
      where: { id: p.emisorId },
    });
    if (emisor.plantillaPredeterminadaId === id) {
      throw new ConflictException({
        error: {
          code: 'PLANTILLA_PREDETERMINADA',
          message:
            'Es la plantilla predeterminada: elija otra como predeterminada antes de eliminarla',
        },
      });
    }
    const porTipo = Object.fromEntries(
      Object.entries((emisor.plantillasPorTipo ?? {}) as Record<string, string>).filter(
        ([, v]) => v !== id,
      ),
    );
    await this.prisma.cliente.$transaction(async (tx) => {
      await tx.emisor.update({ where: { id: emisor.id }, data: { plantillasPorTipo: porTipo } });
      await tx.plantilla.delete({ where: { id } });
      await auditar(tx, 'plantillas', id, 'actualizar', resumen(p), { eliminada: true });
    });
  }

  async asignar(emisorId: string, datos: z.infer<typeof esquemaAsignacion>) {
    await this.emisores.obtener(emisorId);
    const ids = [datos.predeterminadaId, ...Object.values(datos.porTipo)].filter(
      (x): x is string => !!x,
    );
    const propias = await this.prisma.cliente.plantilla.count({
      where: { emisorId, id: { in: [...new Set(ids)] } },
    });
    if (propias !== new Set(ids).size) {
      throw new BadRequestException({
        error: { code: 'PLANTILLA_INVALIDA', message: 'Alguna plantilla no es de este emisor' },
      });
    }
    const porTipo = Object.fromEntries(
      Object.entries(datos.porTipo).filter((e): e is [string, string] => !!e[1]),
    );
    await this.prisma.cliente.$transaction(async (tx) => {
      await tx.emisor.update({
        where: { id: emisorId },
        data: { plantillaPredeterminadaId: datos.predeterminadaId, plantillasPorTipo: porTipo },
      });
      await auditar(tx, 'emisores', emisorId, 'actualizar', null, {
        plantillaPredeterminadaId: datos.predeterminadaId,
        plantillasPorTipo: porTipo,
      });
    });
    return this.listar(emisorId);
  }

  /** Vuelve a medir (por ejemplo, tras una versión nueva del HTML). */
  async volverAMedir(id: string) {
    const p = await this.fila(id);
    const emisor = await this.emisores.obtener(p.emisorId);
    const capacidad = await this.medir(emisor, plantillaConfigDesde(p.config));
    if (!capacidad) {
      throw new BadRequestException({
        error: { code: 'SIN_GOTENBERG', message: 'No se pudo generar el PDF para medir' },
      });
    }
    const actualizada = await this.prisma.cliente.plantilla.update({
      where: { id },
      data: { capacidad: capacidad as unknown as Prisma.InputJsonValue },
    });
    return publica(actualizada);
  }

  /**
   * Antes de emitir: el documento debe caber en una hoja con la plantilla de su tipo (SII, formato
   * DTE: «sólo la cantidad de ítems que se pueda imprimir en una hoja»). Sin medición vigente (sin
   * Gotenberg al guardar, o un HTML nuevo) no se limita.
   */
  async verificarQueCabe(
    emisor: Awaited<ReturnType<EmisoresService['obtener']>>,
    tipoDte: number,
    contenido: ContenidoDocumento,
  ): Promise<void> {
    const e = await this.estimacion(emisor, tipoDte, contenido);
    if (!e.plantilla || !e.capacidad || e.cabe) return;
    const otro = e.papel === 'carta' ? 'oficio' : 'carta';
    throw new BadRequestException({
      error: {
        code: 'NO_CABE_EN_HOJA',
        message:
          `El documento ocupa unas ${e.ocupa} líneas y la plantilla «${e.plantilla.nombre}» admite ${e.capacidad[e.papel]} en ${e.papel}` +
          (e.capacidad[otro] > e.capacidad[e.papel] ? ` (${e.capacidad[otro]} en ${otro})` : '') +
          '. El SII exige que quepa en una hoja: use papel oficio, una plantilla más compacta, descripciones más cortas o divida el documento.',
      },
    });
  }

  /** Para la pantalla de emisión: «ocupa N de M líneas» mientras se escribe, con la misma cuenta. */
  async estimar(emisorId: string, datos: z.infer<typeof esquemaEstimacion>): Promise<Estimacion> {
    const emisor = await this.emisores.obtener(emisorId);
    return this.estimacion(emisor, datos.tipoDte, {
      items: datos.items,
      referencias: datos.referencias,
      descuentoGlobal: datos.descuentoGlobal,
    });
  }

  private async estimacion(
    emisor: Awaited<ReturnType<EmisoresService['obtener']>>,
    tipoDte: number,
    contenido: ContenidoDocumento,
  ): Promise<Estimacion> {
    const config = await this.documentos.servicio.configPara(emisor, tipoDte);
    const fila = await this.plantillaDeTipo(emisor, tipoDte);
    const medida = capacidadDe(fila?.capacidad);
    const capacidad =
      fila && medida && medida.version === PLANTILLA_VERSION
        ? { carta: medida.carta, oficio: medida.oficio }
        : null;
    const ocupa = lineasQueOcupa(contenido, config);
    const papel = config.pagina.papel;
    return {
      plantilla: fila ? { id: fila.id, nombre: fila.nombre } : null,
      papel,
      ocupa,
      capacidad,
      cabe: capacidad ? ocupa <= capacidad[papel] : null,
    };
  }

  private async plantillaDeTipo(
    emisor: Awaited<ReturnType<EmisoresService['obtener']>>,
    tipoDte: number,
  ): Promise<Plantilla | null> {
    const porTipo = (emisor.plantillasPorTipo ?? {}) as Record<string, string>;
    for (const id of [porTipo[String(tipoDte)], emisor.plantillaPredeterminadaId]) {
      if (!id) continue;
      const p = await this.prisma.cliente.plantilla.findFirst({
        where: { id, emisorId: emisor.id },
      });
      if (p) return p;
    }
    return null;
  }

  /** La configuración predeterminada (rutas antiguas `GET/PATCH /emisores/{id}/plantilla`). */
  async predeterminada(emisorId: string) {
    const { predeterminadaId, plantillas } = await this.listar(emisorId);
    return plantillas.find((p) => p.id === predeterminadaId)!;
  }

  /**
   * Un emisor creado después de ADR-021 no tiene plantillas: se le crea «Mi plantilla» (clásica) la
   * primera vez que se consultan. Sin medir: la capacidad se calcula al guardarla.
   */
  private async asegurarUna(emisorId: string): Promise<void> {
    if ((await this.prisma.cliente.plantilla.count({ where: { emisorId } })) > 0) return;
    const emisor = await this.prisma.cliente.emisor.findUniqueOrThrow({ where: { id: emisorId } });
    const p = await this.prisma.cliente.plantilla.create({
      data: {
        emisorId,
        nombre: 'Mi plantilla',
        config: plantillaConfigDesde(emisor.plantillaConfig) as unknown as Prisma.InputJsonValue,
      },
    });
    await this.prisma.cliente.emisor.update({
      where: { id: emisorId },
      data: { plantillaPredeterminadaId: p.id },
    });
  }

  private readonly midiendo = new Set<string>();

  /** Mide en segundo plano, una vez por plantilla a la vez; el resultado aparece al recargar. */
  private medirPendientes(
    emisor: Awaited<ReturnType<EmisoresService['obtener']>>,
    pendientes: Plantilla[],
  ): void {
    for (const p of pendientes) {
      if (this.midiendo.has(p.id)) continue;
      this.midiendo.add(p.id);
      void this.medir(emisor, plantillaConfigDesde(p.config))
        .then((capacidad) =>
          capacidad
            ? this.prisma.cliente.plantilla.updateMany({
                // Sólo si nadie la cambió mientras tanto.
                where: { id: p.id, updatedAt: p.updatedAt },
                data: { capacidad: capacidad as unknown as Prisma.InputJsonValue },
              })
            : null,
        )
        .catch(() => undefined)
        .finally(() => this.midiendo.delete(p.id));
    }
  }

  private async medir(
    emisor: Awaited<ReturnType<EmisoresService['obtener']>>,
    config: PlantillaConfig,
  ): Promise<Capacidad | null> {
    try {
      const c = await this.documentos.servicio.medirCapacidad(emisor, config);
      return { ...c, version: PLANTILLA_VERSION };
    } catch (error) {
      // Sin Gotenberg la plantilla se guarda igual; la emisión no la limita hasta que se mida.
      console.log(
        JSON.stringify({
          nivel: 'error',
          msg: 'no se pudo medir la plantilla',
          error: (error as Error).message,
        }),
      );
      return null;
    }
  }

  /** El logo de la predeterminada o, si no tiene, el de cualquier otra plantilla del emisor. */
  private async logoPredeterminado(emisor: {
    id: string;
    plantillaPredeterminadaId: string | null;
  }) {
    const filas = await this.prisma.cliente.plantilla.findMany({
      where: { emisorId: emisor.id },
      select: { id: true, config: true },
    });
    const conLogo = filas
      .sort(
        (a, b) =>
          Number(b.id === emisor.plantillaPredeterminadaId) -
          Number(a.id === emisor.plantillaPredeterminadaId),
      )
      .map((f) => plantillaConfigDesde(f.config).logo.dataUrl)
      .find(Boolean);
    return conLogo;
  }

  private async fila(id: string): Promise<Plantilla> {
    const p = await this.prisma.cliente.plantilla.findUnique({ where: { id } });
    if (!p) throw new NotFoundException(`Plantilla ${id} no existe`);
    exigirEmisor(p.emisorId);
    return p;
  }

  private async verificarNombre(emisorId: string, n: string): Promise<void> {
    const repetida = await this.prisma.cliente.plantilla.findFirst({
      where: { emisorId, nombre: n },
      select: { id: true },
    });
    if (repetida) {
      throw new ConflictException({
        error: { code: 'NOMBRE_REPETIDO', message: `Ya hay una plantilla «${n}»` },
      });
    }
  }
}

/** Para la auditoría: sin el logo, que puede pesar cientos de KB. */
function resumen(p: Plantilla) {
  const c = plantillaConfigDesde(p.config);
  return {
    nombre: p.nombre,
    config: { ...c, logo: { ...c.logo, dataUrl: c.logo.dataUrl ? '(logo)' : undefined } },
  };
}

@Controller()
export class PlantillasController {
  constructor(private readonly plantillas: PlantillasService) {}

  @Get('plantillas/bases')
  @Permiso('configuracion:ver')
  @Alcance('dte:leer')
  bases() {
    return Object.fromEntries(BASES.map((b) => [b, configDeBase(b)]));
  }

  @Get('emisores/:emisorId/plantillas')
  @Permiso('configuracion:ver')
  @Alcance('dte:leer')
  listar(@Param('emisorId') emisorId: string) {
    return this.plantillas.listar(emisorId);
  }

  @Post('emisores/:emisorId/plantillas')
  @Permiso('configuracion:modificar')
  crear(@Param('emisorId') emisorId: string, @Body() cuerpo: unknown) {
    return this.plantillas.crear(emisorId, validar(esquemaCrearPlantilla, cuerpo));
  }

  @Put('emisores/:emisorId/plantillas/asignacion')
  @Permiso('configuracion:modificar')
  asignar(@Param('emisorId') emisorId: string, @Body() cuerpo: unknown) {
    return this.plantillas.asignar(emisorId, validar(esquemaAsignacion, cuerpo));
  }

  @Post('emisores/:emisorId/plantillas/estimacion')
  @Permiso('configuracion:ver')
  @HttpCode(200)
  @Alcance('dte:leer')
  estimar(@Param('emisorId') emisorId: string, @Body() cuerpo: unknown) {
    return this.plantillas.estimar(emisorId, validar(esquemaEstimacion, cuerpo));
  }

  @Get('plantillas/:id')
  @Permiso('configuracion:ver')
  @Alcance('dte:leer')
  obtener(@Param('id') id: string) {
    return this.plantillas.obtener(id);
  }

  @Patch('plantillas/:id')
  @Permiso('configuracion:modificar')
  editar(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.plantillas.editar(id, validar(esquemaEditarPlantilla, cuerpo));
  }

  @Delete('plantillas/:id')
  @Permiso('configuracion:modificar')
  @HttpCode(204)
  async eliminar(@Param('id') id: string): Promise<void> {
    await this.plantillas.eliminar(id);
  }

  @Post('plantillas/:id/medir')
  @Permiso('configuracion:modificar')
  @HttpCode(200)
  medir(@Param('id') id: string) {
    return this.plantillas.volverAMedir(id);
  }
}
