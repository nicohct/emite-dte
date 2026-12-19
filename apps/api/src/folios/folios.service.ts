import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, type Ambiente, type Caf } from '@emite-dte/database';
import { cargarCaf, type CafCargado } from '@emite-dte/dte-core';
import { actorActual } from '../auth/contexto';
import { CifradorService, PrismaService } from '../comun/comun.module';
import { EmisoresService } from '../emisores/emisores.service';
import {
  calcularContinuidad,
  foliosSinCaf,
  inicioEsperado,
  resumirFolios,
  tramosLibres,
  type AnulacionFolio,
  type Continuidad,
} from './continuidad';
import { MESES_VIGENCIA_CAF, cafVigente, vencimientoCaf } from '@emite-dte/shared';
import type { DatosAnulacion } from './folios.schemas';

export interface CafPublico {
  id: string;
  tipoDte: number;
  folioDesde: number;
  folioHasta: number;
  folioSiguiente: number;
  /** Folios que aún se pueden usar: 0 si el CAF no está activo o si ya venció para el SII. */
  disponibles: number;
  fechaAutorizacion: Date;
  /** Último día en que el SII acepta un DTE firmado con este CAF (6 meses desde la autorización). */
  venceEl: Date;
  /** true: más de 6 meses desde la autorización; el SII rechaza lo que se firme con él (CAF-3-517). */
  vencido: boolean;
  estado: string;
}

export interface ResumenFolios {
  tipoDte: number;
  disponibles: number;
  cafs: CafPublico[];
}

export interface FolioAsignado {
  folio: number;
  cafId: string;
}

export class SinFoliosError extends ConflictException {
  constructor(tipoDte: number) {
    super({
      error: {
        code: 'SIN_FOLIOS',
        message: `No quedan folios disponibles para el tipo ${tipoDte}`,
      },
    });
  }
}

/**
 * Quedan folios, pero el CAF tiene más de 6 meses y el SII rechaza todo lo que se firme con él
 * (rechazo CAF-3-517, visto el 30-10-2026). Hay que pedir un CAF nuevo y anular el sobrante.
 */
export class CafVencidoError extends ConflictException {
  constructor(tipoDte: number, fechaAutorizacion: Date) {
    super({
      error: {
        code: 'CAF_VENCIDO',
        message:
          `El CAF de tipo ${tipoDte} autorizado el ${fechaAutorizacion.toISOString().slice(0, 10)} ` +
          `tiene más de ${MESES_VIGENCIA_CAF} meses: el SII rechaza los documentos firmados con él. ` +
          'Pida folios nuevos al SII y anule los que sobran.',
      },
    });
  }
}

export interface ContinuidadTipo extends Continuidad {
  tipoDte: number;
}

type Tx = Prisma.TransactionClient;

/** Por qué un folio no se puede anular en el SII (ADR-028). */
export type MotivoNoAnulable = 'documento' | 'asignado' | 'anulado' | 'caf_activo';

const TEXTO_NO_ANULABLE: Record<MotivoNoAnulable, string> = {
  documento: 'tienen documento',
  asignado: 'están asignados a una emisión',
  anulado: 'ya están anulados',
  caf_activo: 'son de un CAF activo y se emitirán',
};

const dia = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);

@Injectable()
export class FoliosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cifrador: CifradorService,
    private readonly emisores: EmisoresService,
  ) {}

  /** Valida el CAF contra el emisor y su ambiente, lo cifra y lo registra como activo. */
  async cargarCaf(emisorId: string, xml: string, folioInicial?: number): Promise<CafPublico> {
    const emisor = await this.emisores.obtener(emisorId);
    let cargado: CafCargado;
    try {
      cargado = cargarCaf(xml);
    } catch (error) {
      throw new BadRequestException({ error: { code: 'CAF_INVALIDO', message: String(error) } });
    }
    if (cargado.rutEmisor !== emisor.rut) {
      throw new BadRequestException({
        error: {
          code: 'CAF_DE_OTRO_RUT',
          message: `El CAF es de ${cargado.rutEmisor}, no de ${emisor.rut}`,
        },
      });
    }
    if (cargado.esCertificacion !== (emisor.ambiente === 'certificacion')) {
      throw new BadRequestException({
        error: {
          code: 'CAF_DE_OTRO_AMBIENTE',
          message: 'El CAF no corresponde al ambiente del emisor',
        },
      });
    }
    const siguiente = folioInicial ?? cargado.folioDesde;
    if (siguiente < cargado.folioDesde || siguiente > cargado.folioHasta) {
      throw new BadRequestException({
        error: {
          code: 'FOLIO_INICIAL_FUERA_DE_RANGO',
          message: `folioInicial debe estar entre ${cargado.folioDesde} y ${cargado.folioHasta}`,
        },
      });
    }
    const duplicado = await this.prisma.cliente.caf.findUnique({
      where: {
        emisorId_ambiente_tipoDte_folioDesde: {
          emisorId,
          ambiente: emisor.ambiente,
          tipoDte: cargado.tipo,
          folioDesde: cargado.folioDesde,
        },
      },
    });
    if (duplicado)
      throw new ConflictException({
        error: { code: 'CAF_DUPLICADO', message: 'Ese rango ya está cargado' },
      });

    const fila = await this.prisma.cliente.caf.create({
      data: {
        emisorId,
        ambiente: emisor.ambiente,
        tipoDte: cargado.tipo,
        folioDesde: cargado.folioDesde,
        folioHasta: cargado.folioHasta,
        fechaAutorizacion: new Date(`${cargado.fechaAutorizacion ?? '1970-01-01'}T00:00:00Z`),
        xmlCifrado: this.cifrador.get().cifrarTexto(xml),
        folioSiguiente: siguiente,
        estado: 'activo',
      },
    });
    return publico(fila);
  }

  async resumen(emisorId: string): Promise<ResumenFolios[]> {
    await this.emisores.obtener(emisorId);
    const filas = await this.prisma.cliente.caf.findMany({
      where: { emisorId },
      orderBy: [{ tipoDte: 'asc' }, { folioDesde: 'asc' }],
    });
    const porTipo = new Map<number, ResumenFolios>();
    for (const fila of filas) {
      const entrada = porTipo.get(fila.tipoDte) ?? {
        tipoDte: fila.tipoDte,
        disponibles: 0,
        cafs: [],
      };
      const caf = publico(fila);
      entrada.cafs.push(caf);
      if (fila.estado === 'activo') entrada.disponibles += caf.disponibles;
      porTipo.set(fila.tipoDte, entrada);
    }
    return [...porTipo.values()];
  }

  /**
   * Continuidad de folios por tipo: los números sin documento entre `desde` y el último folio
   * usado o anulado, con los documentos vecinos y si están anulados en el SII.
   */
  async continuidad(
    emisorId: string,
    filtro: { tipoDte?: number; desde?: number } = {},
  ): Promise<ContinuidadTipo[]> {
    const emisor = await this.emisores.obtener(emisorId);
    const donde = {
      emisorId,
      ambiente: emisor.ambiente,
      ...(filtro.tipoDte ? { tipoDte: filtro.tipoDte } : {}),
    };
    const [dtes, sinXml, anulados, asignados, cafs] = await Promise.all([
      this.prisma.cliente.dte.findMany({
        where: { ...donde, folio: { not: null } },
        select: { tipoDte: true, folio: true, fechaEmision: true },
      }),
      this.prisma.cliente.dteSinXml.findMany({
        where: donde,
        select: { tipoDte: true, folio: true, fechaEmision: true },
      }),
      this.prisma.cliente.folioAnulado.findMany({ where: donde }),
      this.prisma.cliente.folioAsignado.findMany({
        where: { ...donde, dteId: null },
        select: { tipoDte: true, folio: true },
      }),
      this.prisma.cliente.caf.findMany({
        where: donde,
        select: { tipoDte: true, folioDesde: true },
      }),
    ]);
    const tipos = new Map<
      number,
      {
        usados: Map<number, string | null>;
        anulados: Map<number, AnulacionFolio>;
        asignadosSinDocumento: Set<number>;
      }
    >();
    const de = (tipoDte: number) => {
      let t = tipos.get(tipoDte);
      if (!t) {
        t = { usados: new Map(), anulados: new Map(), asignadosSinDocumento: new Set() };
        tipos.set(tipoDte, t);
      }
      return t;
    };
    for (const d of [...dtes, ...sinXml])
      de(d.tipoDte).usados.set(d.folio as number, dia(d.fechaEmision));
    for (const a of anulados)
      de(a.tipoDte).anulados.set(a.folio, {
        loteId: a.loteId,
        fechaAnulacionSii: dia(a.fechaAnulacionSii),
        motivo: a.motivo,
      });
    for (const a of asignados) de(a.tipoDte).asignadosSinDocumento.add(a.folio);
    const primerCaf = new Map<number, number>();
    for (const c of cafs)
      primerCaf.set(c.tipoDte, Math.min(primerCaf.get(c.tipoDte) ?? c.folioDesde, c.folioDesde));
    return [...tipos.entries()]
      .sort(([a], [b]) => a - b)
      .map(([tipoDte, t]) => ({
        tipoDte,
        ...calcularContinuidad({
          desde: filtro.desde ?? inicioEsperado(primerCaf.get(tipoDte), t),
          ...t,
        }),
      }));
  }

  /**
   * Registra un rango anulado en sii.cl. Rechaza el rango si algún folio tiene documento (con o
   * sin XML) o ya está anulado: anular un folio usado es un error que el SII también rechaza.
   */
  /**
   * Folios de `desde`–`hasta` que no se pueden anular en el SII: con documento (con o sin XML),
   * asignados, ya anulados, o en la parte sin usar de un CAF activo y vigente (esos se emiten). Lo
   * que queda son huecos, folios de rangos que nadie va a usar y el sobrante de un CAF vencido.
   */
  async noAnulables(
    emisorId: string,
    ambiente: Ambiente,
    tipoDte: number,
    desde: number,
    hasta: number,
  ): Promise<Map<number, MotivoNoAnulable>> {
    const donde = { emisorId, ambiente, tipoDte, folio: { gte: desde, lte: hasta } };
    const [dtes, sinXml, asignados, anulados, cafs] = await Promise.all([
      this.prisma.cliente.dte.findMany({ where: donde, select: { folio: true } }),
      this.prisma.cliente.dteSinXml.findMany({ where: donde, select: { folio: true } }),
      this.prisma.cliente.folioAsignado.findMany({ where: donde, select: { folio: true } }),
      this.prisma.cliente.folioAnulado.findMany({ where: donde, select: { folio: true } }),
      this.prisma.cliente.caf.findMany({
        where: {
          emisorId,
          ambiente,
          tipoDte,
          estado: 'activo',
          folioDesde: { lte: hasta },
          folioHasta: { gte: desde },
        },
        select: { folioSiguiente: true, folioHasta: true, fechaAutorizacion: true },
      }),
    ]);
    const motivos = new Map<number, MotivoNoAnulable>();
    const hoy = hoyChile();
    for (const c of cafs) {
      // El sobrante de un CAF vencido no se va a emitir: sí se anula.
      if (!cafVigente(c.fechaAutorizacion, hoy)) continue;
      for (let f = Math.max(c.folioSiguiente, desde); f <= Math.min(c.folioHasta, hasta); f++)
        motivos.set(f, 'caf_activo');
    }
    for (const a of anulados) motivos.set(a.folio, 'anulado');
    for (const a of asignados) motivos.set(a.folio, 'asignado');
    for (const d of [...dtes, ...sinXml]) motivos.set(d.folio as number, 'documento');
    return motivos;
  }

  /**
   * Cuántos folios de `desde`–`hasta` no son de un CAF cargado aquí: timbrados con otro sistema,
   * la base no sabe cuáles se usaron (sólo lo importado).
   */
  async foliosDeOtroSistema(
    emisorId: string,
    ambiente: Ambiente,
    tipoDte: number,
    desde: number,
    hasta: number,
  ): Promise<number> {
    const cafs = await this.prisma.cliente.caf.findMany({
      where: {
        emisorId,
        ambiente,
        tipoDte,
        folioDesde: { lte: hasta },
        folioHasta: { gte: desde },
      },
      select: { folioDesde: true, folioHasta: true },
    });
    return foliosSinCaf(desde, hasta, cafs);
  }

  /** Los tramos de `desde`–`hasta` que sí se pueden anular en el SII. */
  async tramosAnulables(
    emisorId: string,
    ambiente: Ambiente,
    tipoDte: number,
    desde: number,
    hasta: number,
  ): Promise<Array<{ desde: number; hasta: number }>> {
    const no = await this.noAnulables(emisorId, ambiente, tipoDte, desde, hasta);
    return tramosLibres(desde, hasta, new Set(no.keys()));
  }

  /** 409 `FOLIO_NO_ANULABLE` si algún folio del tramo no se puede anular en el SII. */
  async verificarAnulable(
    emisorId: string,
    ambiente: Ambiente,
    datos: { tipoDte: number; desde: number; hasta: number },
  ): Promise<void> {
    const no = await this.noAnulables(emisorId, ambiente, datos.tipoDte, datos.desde, datos.hasta);
    if (no.size === 0) return;
    const porMotivo = new Map<MotivoNoAnulable, number[]>();
    for (const [folio, motivo] of no)
      porMotivo.set(motivo, [...(porMotivo.get(motivo) ?? []), folio]);
    throw new ConflictException({
      error: {
        code: 'FOLIO_NO_ANULABLE',
        message: 'Hay folios del tramo que no se pueden anular en el SII',
        details: [...porMotivo].map(
          ([motivo, folios]) =>
            `${resumirFolios(folios.sort((a, b) => a - b))}: ${TEXTO_NO_ANULABLE[motivo]}`,
        ),
      },
    });
  }

  async anular(
    emisorId: string,
    datos: DatosAnulacion,
    /** Quién la pidió; el worker pasa el de la tarea. */
    actor = actorActual(),
  ): Promise<{ loteId: string; cantidad: number }> {
    const emisor = await this.emisores.obtener(emisorId);
    const donde = {
      emisorId,
      ambiente: emisor.ambiente,
      tipoDte: datos.tipoDte,
      folio: { gte: datos.desde, lte: datos.hasta },
    };
    const loteId = randomUUID();
    const cantidad = datos.hasta - datos.desde + 1;
    await this.prisma.cliente.$transaction(async (tx) => {
      const usados = [
        ...(await tx.dte.findMany({ where: donde, select: { folio: true } })),
        ...(await tx.dteSinXml.findMany({ where: donde, select: { folio: true } })),
      ]
        .map((d) => d.folio as number)
        .sort((a, b) => a - b);
      if (usados.length)
        throw new ConflictException({
          error: {
            code: 'FOLIO_USADO',
            message: `Tienen documento: ${resumirFolios(usados)}`,
          },
        });
      const ya = (await tx.folioAnulado.findMany({ where: donde, select: { folio: true } }))
        .map((a) => a.folio)
        .sort((a, b) => a - b);
      if (ya.length)
        throw new ConflictException({
          error: {
            code: 'FOLIO_YA_ANULADO',
            message: `Ya están anulados: ${resumirFolios(ya)}`,
          },
        });
      await tx.folioAnulado.createMany({
        data: Array.from({ length: cantidad }, (_, i) => ({
          emisorId,
          ambiente: emisor.ambiente,
          tipoDte: datos.tipoDte,
          folio: datos.desde + i,
          loteId,
          fechaAnulacionSii: datos.fechaAnulacionSii
            ? new Date(`${datos.fechaAnulacionSii}T00:00:00Z`)
            : null,
          motivo: datos.motivo,
          createdByTipo: actor.actorTipo,
          createdById: actor.actorId,
        })),
      });
      // Si el tramo cubre lo que le quedaba a un CAF activo (el sobrante de uno vencido), el CAF
      // queda agotado: esos folios ya no existen para emitir.
      const cafs = await tx.caf.findMany({
        where: {
          emisorId,
          ambiente: emisor.ambiente,
          tipoDte: datos.tipoDte,
          estado: 'activo',
          folioSiguiente: { gte: datos.desde, lte: datos.hasta },
        },
      });
      for (const caf of cafs) {
        const siguiente = Math.max(caf.folioSiguiente, datos.hasta + 1);
        await tx.caf.update({
          where: { id: caf.id },
          data: {
            folioSiguiente: siguiente,
            ...(siguiente > caf.folioHasta ? { estado: 'agotado' } : {}),
          },
        });
      }
    });
    return { loteId, cantidad };
  }

  /** Quita un registro de anulación (por ejemplo, un rango mal escrito). No toca el SII. */
  async quitarAnulacion(emisorId: string, loteId: string): Promise<void> {
    await this.emisores.obtener(emisorId);
    const { count } = await this.prisma.cliente.folioAnulado.deleteMany({
      where: { emisorId, loteId },
    });
    if (count === 0) throw new NotFoundException(`No hay anulación ${loteId}`);
  }

  /**
   * Entrega el siguiente folio libre del tipo, dentro de la transacción del llamador.
   * Bloquea la fila del CAF (SELECT ... FOR UPDATE) para que dos emisiones simultáneas nunca
   * reciban el mismo folio. Salta los folios que ya tiene un documento del mismo tipo y ambiente
   * (el historial importado de otro sistema, si se carga el resto de un CAF que ese sistema usó).
   */
  async asignarFolio(
    tx: Tx,
    emisorId: string,
    ambiente: Ambiente,
    tipoDte: number,
  ): Promise<FolioAsignado> {
    for (;;) {
      const filas = await tx.$queryRaw<
        Array<{ id: string; folio_siguiente: number; folio_hasta: number }>
      >`
        SELECT id, folio_siguiente, folio_hasta
        FROM caf
        WHERE emisor_id = ${emisorId}::uuid
          AND ambiente = ${ambiente}::"Ambiente"
          AND tipo_dte = ${tipoDte}
          AND estado = 'activo'
          AND folio_siguiente <= folio_hasta
          AND fecha_autorizacion >= ${desdeCuandoVigente(hoyChile())}::date
        ORDER BY folio_desde
        LIMIT 1
        FOR UPDATE`;
      const caf = filas[0];
      if (!caf) {
        // Si hay folios pero en un CAF vencido, decirlo: «sin folios» llevaría a cargar otro
        // CAF igual de viejo en vez de pedir uno nuevo.
        const vencido = await tx.caf.findFirst({
          where: { emisorId, ambiente, tipoDte, estado: 'activo' },
          orderBy: { fechaAutorizacion: 'desc' },
        });
        if (vencido && vencido.folioSiguiente <= vencido.folioHasta) {
          throw new CafVencidoError(tipoDte, vencido.fechaAutorizacion);
        }
        throw new SinFoliosError(tipoDte);
      }

      // También los que el SII registra sin XML (ADR-020) y los anulados en el SII.
      const rango = { gte: caf.folio_siguiente, lte: caf.folio_hasta };
      const ocupados = new Set([
        ...(
          await tx.dte.findMany({
            where: { emisorId, ambiente, tipoDte, folio: rango },
            select: { folio: true },
          })
        ).map((d) => d.folio),
        ...(
          await tx.dteSinXml.findMany({
            where: { emisorId, ambiente, tipoDte, folio: rango },
            select: { folio: true },
          })
        ).map((d) => d.folio),
        ...(
          await tx.folioAnulado.findMany({
            where: { emisorId, ambiente, tipoDte, folio: rango },
            select: { folio: true },
          })
        ).map((d) => d.folio),
      ]);
      let folio = caf.folio_siguiente;
      while (folio <= caf.folio_hasta && ocupados.has(folio)) folio += 1;
      if (folio > caf.folio_hasta) {
        await tx.caf.update({
          where: { id: caf.id },
          data: { folioSiguiente: caf.folio_hasta + 1, estado: 'agotado' },
        });
        continue;
      }

      const agotado = folio >= caf.folio_hasta;
      await tx.caf.update({
        where: { id: caf.id },
        data: { folioSiguiente: folio + 1, ...(agotado ? { estado: 'agotado' } : {}) },
      });
      await tx.folioAsignado.create({
        data: { cafId: caf.id, emisorId, ambiente, tipoDte, folio, estado: 'usado' },
      });
      return { folio, cafId: caf.id };
    }
  }

  /** CAF descifrado en memoria (contiene la llave privada del timbre). */
  async cafDescifrado(tx: Tx, cafId: string): Promise<CafCargado> {
    const fila = await tx.caf.findUniqueOrThrow({ where: { id: cafId } });
    return cargarCaf(this.cifrador.get().descifrarTexto(fila.xmlCifrado));
  }
}

function publico(c: Caf): CafPublico {
  const vencido = !cafVigente(c.fechaAutorizacion, hoyChile());
  return {
    id: c.id,
    tipoDte: c.tipoDte,
    folioDesde: c.folioDesde,
    folioHasta: c.folioHasta,
    folioSiguiente: c.folioSiguiente,
    disponibles:
      c.estado === 'activo' && !vencido ? Math.max(0, c.folioHasta - c.folioSiguiente + 1) : 0,
    fechaAutorizacion: c.fechaAutorizacion,
    venceEl: vencimientoCaf(c.fechaAutorizacion),
    vencido,
    estado: c.estado,
  };
}

/** Fecha de Chile en AAAA-MM-DD (el proceso corre con TZ=America/Santiago). */
function hoyChile(): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Santiago' }).format(new Date());
}

/** Fecha de autorización mínima para que un CAF siga vigente hoy (seis meses atrás). */
export function desdeCuandoVigente(hoy: string): string {
  const [a, m, d] = hoy.slice(0, 10).split('-').map(Number);
  const base = new Date(Date.UTC(a!, m! - 1, 1));
  base.setUTCMonth(base.getUTCMonth() - MESES_VIGENCIA_CAF);
  const ultimo = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0)).getUTCDate();
  base.setUTCDate(Math.min(d!, ultimo));
  return base.toISOString().slice(0, 10);
}
