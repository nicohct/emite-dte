import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import type { Emisor, TareaSii } from '@emite-dte/database';
import {
  PortalSiiError,
  conTimbrajeSii,
  fechaChile,
  type RangoSinUsarSii,
  type SesionTimbrajeSii,
  type TopeTimbraje,
} from '@emite-dte/dte-core';
import { ConfigService, PrismaService } from '../comun/comun.module';
import { EmisoresService, verificarAmbiente } from '../emisores/emisores.service';
import { unirTramos } from '../folios/continuidad';
import { FoliosService } from '../folios/folios.service';
import type { ParametrosAnulacion, ParametrosTimbraje } from './sii.schemas';

/** Lo que el SII dice de los folios de un tipo, con lo que Emite DTE puede anular de cada rango. */
export interface FoliosSii {
  tipoDte: number;
  ambiente: Emisor['ambiente'];
  tope: TopeTimbraje;
  sinUsar: Array<
    RangoSinUsarSii & {
      anulables: Array<{ desde: number; hasta: number }>;
      /**
       * El rango tiene folios que no son de un CAF cargado aquí (timbrado con otro sistema): la
       * base no sabe cuáles se usaron y anular exige `confirmaOtroSistema`.
       */
      otroSistema: boolean;
    }
  >;
  /** Folios anulados de este tipo en los últimos 6 meses: el SII los cuenta contra el cupo. */
  anuladosSemestre: number;
}

export interface AvanceTimbraje {
  timbraje?: {
    modo: 'solicitar' | 'recuperar';
    tipoDte: number;
    pedidos: number | null;
    otorgados: number;
    cafs: Array<{ cafId: string; desde: number; hasta: number }>;
  };
  anulacion?: {
    tipoDte: number;
    desde: number;
    hasta: number;
    anulados: number;
    yaAnulados: number;
    rechazados: number;
  };
}

export interface DetalleTimbraje {
  etapa: 'timbraje' | 'anulacion';
  referencia: string;
  mensaje: string;
}

/** Motivos de rechazo de la anulación según la biblioteca, en palabras. */
const MOTIVO_RECHAZO: Record<string, string> = {
  recepcionado:
    'El SII ya recibió un documento con ese folio: no se anula. Importe ese documento al historial.',
  'ya-anulado': 'El SII ya lo tenía anulado.',
  'error-red': 'Sin conexión estable con el SII: no se sabe si quedó anulado; revise en sii.cl.',
  'error-sii-500': 'El SII respondió con un error interno: revise en sii.cl.',
};

/**
 * Timbraje de folios con el certificado (ADR-028): consultar, pedir, recuperar y anular. La consulta
 * es síncrona y no cambia nada; lo demás son tareas del worker sin reintento (`tareas_sii`).
 */
@Injectable()
export class TimbrajeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly emisores: EmisoresService,
    private readonly folios: FoliosService,
  ) {}

  async consultar(emisorId: string, tipoDte: number): Promise<FoliosSii> {
    const emisor = await this.emisores.obtener(emisorId);
    verificarAmbiente(emisor.ambiente, this.config.valores.AMBIENTE);
    // Una sesión del certificado a la vez: no consultar mientras el worker usa el portal.
    const activa = await this.prisma.cliente.tareaSii.findFirst({
      where: { emisorId, estado: { in: ['pendiente', 'en_curso'] } },
      select: { id: true },
    });
    if (activa) {
      throw new ConflictException({
        error: {
          code: 'TAREA_SII_EN_CURSO',
          message: 'Hay una tarea con el SII en curso para este emisor; espere a que termine',
          details: [activa.id],
        },
      });
    }
    const { tope, rangos } = await this.sesion(emisor, async (s) => ({
      tope: await s.consultarTope(tipoDte),
      rangos: await s.rangosSinUsar(tipoDte),
    })).catch((error: unknown) => {
      throw errorHttp(error);
    });
    const sinUsar = [];
    for (const r of rangos) {
      sinUsar.push({
        ...r,
        anulables: await this.folios.tramosAnulables(
          emisor.id,
          emisor.ambiente,
          tipoDte,
          r.desde,
          r.hasta,
        ),
        otroSistema:
          (await this.folios.foliosDeOtroSistema(
            emisor.id,
            emisor.ambiente,
            tipoDte,
            r.desde,
            r.hasta,
          )) > 0,
      });
    }
    const seisMeses = new Date(`${fechaChile()}T00:00:00Z`);
    seisMeses.setUTCMonth(seisMeses.getUTCMonth() - 6);
    const anuladosSemestre = await this.prisma.cliente.folioAnulado.count({
      where: {
        emisorId,
        ambiente: emisor.ambiente,
        tipoDte,
        fechaAnulacionSii: { gte: seisMeses },
      },
    });
    return { tipoDte, ambiente: emisor.ambiente, tope, sinUsar, anuladosSemestre };
  }

  /** Antes de crear la tarea: lo que se puede revisar sin el SII. */
  async validarTimbraje(emisor: Emisor, p: ParametrosTimbraje): Promise<void> {
    verificarAmbiente(emisor.ambiente, this.config.valores.AMBIENTE);
    if (p.modo === 'solicitar' && p.minCantidad && p.minCantidad > p.cantidad) {
      throw new BadRequestException({
        error: { code: 'VALIDACION', message: '`minCantidad` no puede superar `cantidad`' },
      });
    }
  }

  async validarAnulacion(emisor: Emisor, p: ParametrosAnulacion): Promise<void> {
    verificarAmbiente(emisor.ambiente, this.config.valores.AMBIENTE);
    await this.folios.verificarAnulable(emisor.id, emisor.ambiente, p);
    // Folios timbrados con otro sistema: «sin documento» aquí no es «sin usar» en el SII.
    const ajenos = await this.folios.foliosDeOtroSistema(
      emisor.id,
      emisor.ambiente,
      p.tipoDte,
      p.desde,
      p.hasta,
    );
    if (ajenos > 0 && !p.confirmaOtroSistema) {
      throw new ConflictException({
        error: {
          code: 'FOLIOS_DE_OTRO_SISTEMA',
          message:
            'El tramo tiene folios que no se timbraron desde Emite DTE: aquí sólo se conoce lo importado y alguno puede estar usado en el SII. Importe primero todo lo emitido con el otro sistema y repita con `confirmaOtroSistema: true`',
          details: [`${ajenos} de ${p.hasta - p.desde + 1} folios no son de un CAF cargado`],
        },
      });
    }
  }

  // --- Worker -------------------------------------------------------------------------------

  /** Ejecuta una tarea `timbraje` o `anulacion`; los errores salen como `PortalSiiError`. */
  async ejecutar(
    tarea: TareaSii,
    emisor: Emisor,
    avance: AvanceTimbraje,
    detalle: Pick<DetalleTimbraje[], 'push'>,
    guardar: () => Promise<unknown>,
  ): Promise<void> {
    if (tarea.tipo === 'timbraje') {
      const p = tarea.parametros as unknown as ParametrosTimbraje;
      const a = (avance.timbraje = {
        modo: p.modo,
        tipoDte: p.tipoDte,
        pedidos: p.modo === 'solicitar' ? p.cantidad : null,
        otorgados: 0,
        cafs: [] as Array<{ cafId: string; desde: number; hasta: number }>,
      });
      await guardar();
      await this.sesion(emisor, async (s) => {
        if (p.modo === 'solicitar') {
          const caf = await s.solicitar(p.tipoDte, p.cantidad, p.minCantidad);
          await this.cargar(emisor, caf, a, detalle);
        } else {
          await this.recuperar(s, emisor, p.tipoDte, a, detalle);
        }
      });
      return;
    }
    const p = tarea.parametros as unknown as ParametrosAnulacion;
    const a = (avance.anulacion = {
      tipoDte: p.tipoDte,
      desde: p.desde,
      hasta: p.hasta,
      anulados: 0,
      yaAnulados: 0,
      rechazados: 0,
    });
    await guardar();
    // Otra vez, ahora sí antes de tocar el SII: entre la petición y el worker pudo emitirse algo.
    await this.folios.verificarAnulable(emisor.id, emisor.ambiente, p);
    const r = await this.sesion(emisor, (s) => s.anular(p.tipoDte, p.desde, p.hasta, p.motivo));
    const actor = { actorTipo: tarea.creadoPorTipo, actorId: tarea.creadoPorId };
    const ya = r.rechazados.filter((x) => x.motivo === 'ya-anulado');
    for (const t of unirTramos(r.anulados)) {
      await this.folios.anular(
        emisor.id,
        { ...t, tipoDte: p.tipoDte, motivo: p.motivo, fechaAnulacionSii: fechaChile() },
        actor,
      );
      a.anulados += t.hasta - t.desde + 1;
    }
    for (const t of unirTramos(ya)) {
      // Ya anulado en el SII, sin fecha conocida: se registra para que la emisión no lo use.
      await this.folios.anular(emisor.id, { ...t, tipoDte: p.tipoDte, motivo: p.motivo }, actor);
      a.yaAnulados += t.hasta - t.desde + 1;
    }
    for (const x of r.rechazados.filter((x) => x.motivo !== 'ya-anulado')) {
      a.rechazados += x.hasta - x.desde + 1;
      detalle.push({
        etapa: 'anulacion',
        referencia: tramo(x.desde, x.hasta),
        mensaje: MOTIVO_RECHAZO[x.motivo] ?? `El SII no lo anuló (${x.motivo}).`,
      });
    }
    if (r.anulados.length === 0 && r.rechazados.length === 0) {
      detalle.push({
        etapa: 'anulacion',
        referencia: tramo(p.desde, p.hasta),
        mensaje:
          'El SII no lista esos folios como sin usar: o ya recibió documentos con ellos, o ya están anulados. Revise en sii.cl antes de registrarlos.',
      });
    }
  }

  /** Carga el CAF recién bajado con la misma validación que un archivo subido. */
  private async cargar(
    emisor: Emisor,
    caf: { xml: string; desde: number; hasta: number },
    a: NonNullable<AvanceTimbraje['timbraje']>,
    detalle: Pick<DetalleTimbraje[], 'push'>,
  ): Promise<void> {
    try {
      const fila = await this.folios.cargarCaf(emisor.id, caf.xml);
      a.otorgados += caf.hasta - caf.desde + 1;
      a.cafs.push({ cafId: fila.id, desde: caf.desde, hasta: caf.hasta });
    } catch (error) {
      // El SII ya autorizó: el rango no se pierde, se recupera más tarde o se carga a mano.
      detalle.push({
        etapa: 'timbraje',
        referencia: `${caf.desde}–${caf.hasta}`,
        mensaje: `El SII autorizó el rango pero no se pudo cargar: ${mensajeHttp(error)}`,
      });
      throw new PortalSiiError(
        'INDETERMINADO',
        `El SII autorizó los folios ${caf.desde}–${caf.hasta} pero no se pudieron cargar`,
      );
    }
  }

  /**
   * Vuelve a bajar el CAF que autorizó una solicitud fallida. El SII numera hacia arriba, así que
   * es el rango por sobre todo lo conocido del tipo (CAF, documentos, anulaciones). Si hay más de
   * uno, no se adivina: se listan para cargarlos a mano.
   */
  private async recuperar(
    s: SesionTimbrajeSii,
    emisor: Emisor,
    tipoDte: number,
    a: NonNullable<AvanceTimbraje['timbraje']>,
    detalle: Pick<DetalleTimbraje[], 'push'>,
  ): Promise<void> {
    const donde = { emisorId: emisor.id, ambiente: emisor.ambiente, tipoDte };
    const [caf, dte, sinXml, anulado] = await Promise.all([
      this.prisma.cliente.caf.aggregate({ where: donde, _max: { folioHasta: true } }),
      this.prisma.cliente.dte.aggregate({ where: donde, _max: { folio: true } }),
      this.prisma.cliente.dteSinXml.aggregate({ where: donde, _max: { folio: true } }),
      this.prisma.cliente.folioAnulado.aggregate({ where: donde, _max: { folio: true } }),
    ]);
    const conocido = Math.max(
      caf._max.folioHasta ?? 0,
      dte._max.folio ?? 0,
      sinXml._max.folio ?? 0,
      anulado._max.folio ?? 0,
    );
    const nuevos = (await s.reobtenibles(tipoDte)).filter((r) => !r.anulado && r.desde > conocido);
    if (nuevos.length === 0) {
      detalle.push({
        etapa: 'timbraje',
        referencia: `sobre el ${conocido}`,
        mensaje:
          'El SII no tiene un rango autorizado por sobre lo conocido: no hay nada que recuperar.',
      });
      return;
    }
    if (nuevos.length > 1) {
      for (const r of nuevos) {
        detalle.push({
          etapa: 'timbraje',
          referencia: `${r.desde}–${r.hasta}`,
          mensaje:
            'Rango autorizado sin cargar. Hay más de uno: bájelo en sii.cl y cárguelo a mano.',
        });
      }
      return;
    }
    await this.cargar(emisor, await s.reobtener(tipoDte, nuevos[0]!), a, detalle);
  }

  private async sesion<T>(emisor: Emisor, fn: (s: SesionTimbrajeSii) => Promise<T>): Promise<T> {
    const { pfx, clave } = await this.emisores.pfxActivo(emisor.id);
    return conTimbrajeSii({ pfx, clave, rutEmisor: emisor.rut, ambiente: emisor.ambiente }, fn);
  }
}

const tramo = (desde: number, hasta: number) =>
  desde === hasta ? `${desde}` : `${desde}–${hasta}`;

function mensajeHttp(error: unknown): string {
  const r = (error as { getResponse?: () => unknown }).getResponse?.() as
    { error?: { message?: string } } | undefined;
  return r?.error?.message ?? (error instanceof Error ? error.message : String(error));
}

/** Errores del portal como respuesta HTTP: el texto del SII tal cual (docs/05). */
function errorHttp(error: unknown): unknown {
  if (!(error instanceof PortalSiiError)) return error;
  return new BadGatewayException({
    error: {
      code: `SII_${error.codigo}`,
      message: error.mensajePortal ?? error.message,
      details: error.reintentable ? ['Se puede reintentar en unos minutos'] : [],
    },
  });
}
