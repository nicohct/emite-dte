import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type F29Periodo, type RcvDocumento } from '@emite-dte/database';
import { fechaChile, type ResumenRegistroSii } from '@emite-dte/dte-core';
import { createHash } from 'node:crypto';
import { actorActual } from '../auth/contexto';
import { auditar } from '../comun/auditoria';
import { ConfigService, PrismaService } from '../comun/comun.module';
import { escribirCsv, fechaCsv, numeroCsvSalida } from '../comun/csv';
import { argsPagina, pagina } from '../comun/paginacion';
import { EmisoresService } from '../emisores/emisores.service';
import {
  claveCompra,
  claveVenta,
  cuadrarCompras,
  cuadrarVentas,
  type CompraPropia,
  type ResultadoCuadratura,
  type VentaPropia,
} from './cuadratura';
import { pasosCierre, type CierreMes } from './cierre';
import { generarExcel, type HojaExcel } from './excel';
import {
  CONFIG_IVA_POR_OMISION,
  calcularIva,
  mesAnterior,
  type CalculoIva,
  type ConfigIva,
  type FuenteIva,
  type TotalesTipo,
} from './iva';
import {
  datosDelNombre,
  leerRcvDetalle,
  type EstadoRcv,
  type FilaRcvDetalle,
  type OperacionRcv,
} from './rcv-csv';
import type { CargaRcv, ConfigIvaEntrada, DatosF29, FiltroRcvDocumentos } from './registro.schemas';
import { normalizarResumenSii } from './resumen-sii';

/** El RCV es de producción: lo propio con que se cuadra es lo de ese ambiente. */
const AMBIENTE = 'produccion' as const;
const ESTADOS: EstadoRcv[] = ['REGISTRO', 'PENDIENTE', 'NO_INCLUIR', 'RECLAMADO'];

export interface SeccionVista {
  id: string | null;
  operacion: OperacionRcv;
  estado: EstadoRcv;
  resumenSii: TotalesTipo[] | null;
  resumenEn: Date | null;
  detalleEn: Date | null;
  archivoNombre: string | null;
  filas: number;
  filasConError: number;
  /** Totales del detalle cargado, por tipo. */
  detalle: TotalesTipo[];
  cuadratura: { coincide: number; monto_distinto: number; solo_sii: number };
}

export interface VentaSoloPropia {
  id: string;
  fuente: 'dte' | 'sin_xml';
  tipoDte: number;
  folio: number;
  fechaEmision: Date;
  receptorRut: string;
  receptorRazonSocial: string;
  montoTotal: bigint;
  estado: string;
}

export interface CompraSoloPropia {
  id: string;
  rutEmisor: string;
  razonSocialEmisor: string;
  tipoDte: number;
  folio: number;
  fechaEmision: Date;
  recibidoEn: Date;
  montoTotal: bigint;
  estado: string;
}

export interface PeriodoRcv {
  periodo: string;
  secciones: SeccionVista[];
  propios: { ventas: TotalesTipo[]; compras: TotalesTipo[] };
  soloPropio: { ventas: VentaSoloPropia[]; compras: CompraSoloPropia[] };
  f29: F29Periodo | null;
  config: ConfigIva;
}

export interface ResultadoCargaArchivo {
  nombre: string;
  periodo: string | null;
  operacion: OperacionRcv | null;
  estado: EstadoRcv | null;
  filas: number;
  repetidas: number;
  errores: Array<{ linea: number; motivo: string }>;
  cuadratura: { coincide: number; monto_distinto: number; solo_sii: number } | null;
  /** Filas que había antes en la sección (se reemplazan). */
  filasAnteriores: number;
  avisos: string[];
}

interface TotalesAcumulados extends TotalesTipo {
  _tipo: true;
}

function acumular(filas: Array<Partial<TotalesTipo> & { tipoDte: number }>): TotalesTipo[] {
  const porTipo = new Map<number, TotalesAcumulados>();
  for (const f of filas) {
    const t =
      porTipo.get(f.tipoDte) ??
      ({
        _tipo: true,
        tipoDte: f.tipoDte,
        documentos: 0,
        montoExento: 0,
        montoNeto: 0,
        iva: 0,
        ivaNoRecuperable: 0,
        ivaUsoComun: 0,
        ivaActivoFijo: 0,
        montoTotal: 0,
      } satisfies TotalesAcumulados);
    t.documentos += f.documentos ?? 1;
    t.montoExento += Number(f.montoExento ?? 0);
    t.montoNeto += Number(f.montoNeto ?? 0);
    t.iva += Number(f.iva ?? 0);
    t.ivaNoRecuperable += Number(f.ivaNoRecuperable ?? 0);
    t.ivaUsoComun += Number(f.ivaUsoComun ?? 0);
    t.ivaActivoFijo += Number(f.ivaActivoFijo ?? 0);
    t.montoTotal += Number(f.montoTotal ?? 0);
    porTipo.set(f.tipoDte, t);
  }
  return [...porTipo.values()]
    .map(({ _tipo: _omitido, ...t }) => t)
    .sort((a, b) => a.tipoDte - b.tipoDte);
}

function rangoDelMes(periodo: string): { desde: Date; hasta: Date } {
  const [a, m] = periodo.split('-').map(Number) as [number, number];
  return {
    desde: new Date(`${periodo}-01T00:00:00Z`),
    hasta: new Date(
      `${periodo}-${String(new Date(Date.UTC(a, m, 0)).getUTCDate()).padStart(2, '0')}T00:00:00Z`,
    ),
  };
}

/** Límites del mes en hora de Chile (la del proceso), para los timestamps de recepción. */
function rangoDelMesLocal(periodo: string): { desde: Date; hasta: Date } {
  const [a, m] = periodo.split('-').map(Number) as [number, number];
  return { desde: new Date(a, m - 1, 1), hasta: new Date(a, m, 1) };
}

const fechaLocal = (iso: string | null): Date | null => (iso ? new Date(iso) : null);

/**
 * Registro de Compras y Ventas del SII por período, cuadrado con lo propio, e IVA del F29
 * (ADR-024). Las secciones se cargan desde el CSV del SII (detalle) y el worker trae los totales
 * oficiales con el certificado.
 */
@Injectable()
export class RegistroService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly emisores: EmisoresService,
  ) {}

  private soloProduccion(): void {
    if (this.config.valores.AMBIENTE === 'certificacion') {
      throw new BadRequestException({
        error: {
          code: 'SOLO_PRODUCCION',
          message: 'El Registro de Compras y Ventas es de producción: se usa en esa instalación',
        },
      });
    }
  }

  // --- Consulta -------------------------------------------------------------------------------

  async periodos(emisorId: string) {
    await this.emisores.obtener(emisorId);
    const [secciones, f29] = await Promise.all([
      this.prisma.cliente.rcvSeccion.findMany({
        where: { emisorId },
        select: {
          periodo: true,
          operacion: true,
          estado: true,
          resumenEn: true,
          detalleEn: true,
          filas: true,
        },
      }),
      this.prisma.cliente.f29Periodo.findMany({
        where: { emisorId },
        select: { periodo: true, propuestaSii: true, declarado: true },
      }),
    ]);
    const porPeriodo = new Map<
      string,
      {
        periodo: string;
        secciones: Array<{
          operacion: OperacionRcv;
          estado: EstadoRcv;
          resumenEn: Date | null;
          detalleEn: Date | null;
          filas: number;
        }>;
        f29: { propuestaSii: boolean; declarado: boolean } | null;
      }
    >();
    const de = (p: string) => {
      const v = porPeriodo.get(p) ?? { periodo: p, secciones: [], f29: null };
      porPeriodo.set(p, v);
      return v;
    };
    for (const { periodo, ...seccion } of secciones) de(periodo).secciones.push(seccion);
    for (const f of f29) {
      de(f.periodo).f29 = {
        propuestaSii: f.propuestaSii !== null,
        declarado: f.declarado !== null,
      };
    }
    return [...porPeriodo.values()].sort((a, b) => b.periodo.localeCompare(a.periodo));
  }

  async obtenerPeriodo(emisorId: string, periodo: string): Promise<PeriodoRcv> {
    const emisor = await this.emisores.obtener(emisorId);
    const [secciones, agregados, cuadraturas, f29, ventasPropias, comprasPropias, clavesRcv] =
      await Promise.all([
        this.prisma.cliente.rcvSeccion.findMany({ where: { emisorId, periodo } }),
        this.prisma.cliente.rcvDocumento.groupBy({
          by: ['seccionId', 'tipoDte'],
          where: { emisorId, periodo },
          _count: { _all: true },
          _sum: {
            montoExento: true,
            montoNeto: true,
            iva: true,
            ivaNoRecuperable: true,
            ivaUsoComun: true,
            ivaActivoFijo: true,
            montoTotal: true,
          },
        }),
        this.prisma.cliente.rcvDocumento.groupBy({
          by: ['seccionId', 'cuadratura'],
          where: { emisorId, periodo },
          _count: { _all: true },
        }),
        this.prisma.cliente.f29Periodo.findUnique({
          where: { emisorId_periodo: { emisorId, periodo } },
        }),
        this.ventasDelMes(emisorId, periodo),
        this.comprasDelMes(emisorId, periodo),
        this.prisma.cliente.rcvDocumento.findMany({
          where: { emisorId, periodo },
          select: { operacion: true, tipoDte: true, folio: true, rutContraparte: true },
        }),
      ]);
    const vistas: SeccionVista[] = [];
    for (const operacion of ['ventas', 'compras'] as const) {
      for (const estado of operacion === 'ventas' ? (['REGISTRO'] as EstadoRcv[]) : ESTADOS) {
        const s = secciones.find((x) => x.operacion === operacion && x.estado === estado);
        const detalle = s
          ? acumular(
              agregados
                .filter((a) => a.seccionId === s.id)
                .map((a) => ({
                  tipoDte: a.tipoDte,
                  documentos: a._count._all,
                  montoExento: Number(a._sum.montoExento ?? 0),
                  montoNeto: Number(a._sum.montoNeto ?? 0),
                  iva: Number(a._sum.iva ?? 0),
                  ivaNoRecuperable: Number(a._sum.ivaNoRecuperable ?? 0),
                  ivaUsoComun: Number(a._sum.ivaUsoComun ?? 0),
                  ivaActivoFijo: Number(a._sum.ivaActivoFijo ?? 0),
                  montoTotal: Number(a._sum.montoTotal ?? 0),
                })),
            )
          : [];
        const cuadratura = { coincide: 0, monto_distinto: 0, solo_sii: 0 };
        for (const c of cuadraturas.filter((x) => s && x.seccionId === s.id)) {
          cuadratura[c.cuadratura] = c._count._all;
        }
        vistas.push({
          id: s?.id ?? null,
          operacion,
          estado,
          resumenSii: (s?.resumenSii as TotalesTipo[] | null) ?? null,
          resumenEn: s?.resumenEn ?? null,
          detalleEn: s?.detalleEn ?? null,
          archivoNombre: s?.archivoNombre ?? null,
          filas: s?.filas ?? 0,
          filasConError: s?.filasConError ?? 0,
          detalle,
          cuadratura,
        });
      }
    }
    const enRcvVentas = new Set(
      clavesRcv.filter((c) => c.operacion === 'ventas').map((c) => claveVenta(c.tipoDte, c.folio)),
    );
    const enRcvCompras = new Set(
      clavesRcv
        .filter((c) => c.operacion === 'compras')
        .map((c) => claveCompra(c.rutContraparte, c.tipoDte, c.folio)),
    );
    const hayVentasRcv = vistas.some((v) => v.operacion === 'ventas' && v.detalleEn);
    const hayComprasRcv = vistas.some((v) => v.operacion === 'compras' && v.detalleEn);
    return {
      periodo,
      secciones: vistas,
      propios: { ventas: acumular(ventasPropias), compras: acumular(comprasPropias) },
      soloPropio: {
        ventas: hayVentasRcv
          ? ventasPropias
              .filter((v) => !enRcvVentas.has(claveVenta(v.tipoDte, v.folio)))
              .map((v) => v.vista)
          : [],
        compras: hayComprasRcv
          ? comprasPropias
              .filter((c) => !enRcvCompras.has(claveCompra(c.rutEmisor, c.tipoDte, c.folio)))
              .map((c) => c.vista)
          : [],
      },
      f29,
      config: this.configDe(emisor.configIva),
    };
  }

  async documentos(filtro: FiltroRcvDocumentos) {
    await this.emisores.obtener(filtro.emisorId);
    const q = filtro.q;
    const filas = await this.prisma.cliente.rcvDocumento.findMany({
      where: {
        emisorId: filtro.emisorId,
        periodo: filtro.periodo,
        operacion: filtro.operacion,
        ...(filtro.estado ? { estado: filtro.estado } : {}),
        ...(filtro.cuadratura ? { cuadratura: filtro.cuadratura } : {}),
        ...(filtro.tipoDte ? { tipoDte: filtro.tipoDte } : {}),
        ...(q
          ? {
              OR: [
                { razonSocial: { contains: q, mode: 'insensitive' as const } },
                { rutContraparte: { contains: q.replace(/\./g, '').toUpperCase() } },
                ...(/^\d+$/.test(q) ? [{ folio: Number(q) }] : []),
              ],
            }
          : {}),
      },
      orderBy: [{ fechaEmision: 'asc' }, { tipoDte: 'asc' }, { folio: 'asc' }, { id: 'asc' }],
      ...argsPagina(filtro),
    });
    return pagina(filas, filtro);
  }

  // --- Carga del CSV --------------------------------------------------------------------------

  async cargar(datos: CargaRcv): Promise<{ simulado: boolean; archivos: ResultadoCargaArchivo[] }> {
    const emisor = await this.emisores.obtener(datos.emisorId);
    this.soloProduccion();
    const rutEmisor = emisor.rut.replace(/\./g, '').toUpperCase();
    const resultados: ResultadoCargaArchivo[] = [];
    for (const archivo of datos.archivos) {
      const nombre = datosDelNombre(archivo.nombre);
      const periodo = datos.periodo ?? nombre?.periodo ?? null;
      const operacion = datos.operacion ?? nombre?.operacion ?? null;
      const estado = datos.estado ?? nombre?.estado ?? (operacion === 'ventas' ? 'REGISTRO' : null);
      const base: ResultadoCargaArchivo = {
        nombre: archivo.nombre,
        periodo,
        operacion,
        estado,
        filas: 0,
        repetidas: 0,
        errores: [],
        cuadratura: null,
        filasAnteriores: 0,
        avisos: [],
      };
      if (!periodo || !operacion || !estado) {
        base.errores.push({
          linea: 0,
          motivo:
            'El nombre del archivo no dice período, operación y estado (RCV_VENTA_<rut>_<AAAAMM>.csv o RCV_COMPRA_<ESTADO>_<rut>_<AAAAMM>.csv): indíquelos a mano',
        });
        resultados.push(base);
        continue;
      }
      if (nombre && nombre.rut !== rutEmisor) {
        base.errores.push({
          linea: 0,
          motivo: `El archivo es del RUT ${nombre.rut}, no del emisor ${rutEmisor}`,
        });
        resultados.push(base);
        continue;
      }
      if (operacion === 'ventas' && estado !== 'REGISTRO') {
        base.errores.push({
          linea: 0,
          motivo: 'El registro de ventas no tiene estados: use REGISTRO',
        });
        resultados.push(base);
        continue;
      }
      const lectura = leerRcvDetalle(archivo.contenido, operacion);
      base.errores.push(...lectura.errores);
      if (
        lectura.filas.length === 0 &&
        lectura.errores.length > 0 &&
        lectura.errores[0]!.linea === 1
      ) {
        resultados.push(base);
        continue;
      }
      const fueraDelPeriodo = lectura.filas.filter(
        (f) => !f.fechaEmision.startsWith(periodo),
      ).length;
      if (operacion === 'ventas' && fueraDelPeriodo > 0) {
        base.avisos.push(
          `${fueraDelPeriodo} documento(s) con fecha de emisión fuera de ${periodo}`,
        );
      }
      // Filas repetidas en el archivo (misma clave): se guarda la primera.
      const vistas = new Set<string>();
      const filas: FilaRcvDetalle[] = [];
      for (const f of lectura.filas) {
        const k = `${f.tipoDte}|${f.folio}|${f.rutContraparte}`;
        if (vistas.has(k)) base.repetidas++;
        else {
          vistas.add(k);
          filas.push(f);
        }
      }
      const cuadratura =
        operacion === 'ventas'
          ? cuadrarVentas(filas, await this.ventasPorClave(emisor.id, filas))
          : cuadrarCompras(filas, await this.comprasPorClave(emisor.id, filas));
      base.filas = filas.length;
      base.cuadratura = { coincide: 0, monto_distinto: 0, solo_sii: 0 };
      for (const c of cuadratura) base.cuadratura[c.cuadratura]++;
      const anterior = await this.prisma.cliente.rcvSeccion.findUnique({
        where: {
          emisorId_periodo_operacion_estado: { emisorId: emisor.id, periodo, operacion, estado },
        },
        select: { id: true, filas: true },
      });
      base.filasAnteriores = anterior?.filas ?? 0;
      if (!datos.simular) {
        await this.guardarDetalle(
          emisor.id,
          periodo,
          operacion,
          estado,
          archivo,
          filas,
          cuadratura,
          lectura.errores.length,
        );
      }
      resultados.push(base);
    }
    return { simulado: datos.simular, archivos: resultados };
  }

  private async guardarDetalle(
    emisorId: string,
    periodo: string,
    operacion: OperacionRcv,
    estado: EstadoRcv,
    archivo: { nombre: string; contenido: string },
    filas: FilaRcvDetalle[],
    cuadratura: ResultadoCuadratura[],
    filasConError: number,
  ): Promise<void> {
    const actor = actorActual();
    const ahora = new Date();
    await this.prisma.cliente.$transaction(async (tx) => {
      const seccion = await tx.rcvSeccion.upsert({
        where: { emisorId_periodo_operacion_estado: { emisorId, periodo, operacion, estado } },
        create: { emisorId, periodo, operacion, estado },
        update: {},
      });
      await tx.rcvDocumento.deleteMany({ where: { seccionId: seccion.id } });
      await tx.rcvDocumento.createMany({
        data: filas.map((f, i) => {
          const c = cuadratura[i]!;
          return {
            seccionId: seccion.id,
            emisorId,
            periodo,
            operacion,
            estado,
            tipoDte: f.tipoDte,
            folio: f.folio,
            rutContraparte: f.rutContraparte,
            razonSocial: f.razonSocial,
            fechaEmision: new Date(`${f.fechaEmision}T00:00:00Z`),
            fechaRecepcionSii: fechaLocal(f.fechaRecepcionSii),
            fechaAcuse: fechaLocal(f.fechaAcuse),
            fechaReclamo: fechaLocal(f.fechaReclamo),
            tipoTransaccion: f.tipoTransaccion,
            montoExento: BigInt(f.montoExento),
            montoNeto: BigInt(f.montoNeto),
            iva: BigInt(f.iva),
            ivaNoRecuperable: BigInt(f.ivaNoRecuperable),
            codigoIvaNoRecuperable: f.codigoIvaNoRecuperable,
            ivaUsoComun: BigInt(f.ivaUsoComun),
            netoActivoFijo: BigInt(f.netoActivoFijo),
            ivaActivoFijo: BigInt(f.ivaActivoFijo),
            ivaRetenido: BigInt(f.ivaRetenido),
            otrosImpuestos: f.otrosImpuestos as unknown as Prisma.InputJsonValue,
            montoTotal: BigInt(f.montoTotal),
            refTipo: f.refTipo,
            refFolio: f.refFolio,
            datosFuente: f.original as Prisma.InputJsonValue,
            dteId: c.dteId,
            dteSinXmlId: c.dteSinXmlId,
            dteRecibidoId: c.dteRecibidoId,
            cuadratura: c.cuadratura,
            diferencias: (c.diferencias as Prisma.InputJsonValue | null) ?? undefined,
          };
        }),
      });
      await tx.rcvSeccion.update({
        where: { id: seccion.id },
        data: {
          detalleEn: ahora,
          archivoNombre: archivo.nombre.slice(0, 255),
          archivoSha256: createHash('sha256').update(archivo.contenido, 'utf8').digest('hex'),
          cargadoPorTipo: actor.actorTipo,
          cargadoPorId: actor.actorId,
          filas: filas.length,
          filasConError,
        },
      });
      await auditar(tx, 'rcv_secciones', seccion.id, 'importar', null, {
        periodo,
        operacion,
        estado,
        archivo: archivo.nombre,
        filas: filas.length,
      });
    });
  }

  /** Totales oficiales que trajo el worker (`resumenRegistro`). */
  async guardarResumen(
    emisorId: string,
    periodo: string,
    operacion: OperacionRcv,
    estado: EstadoRcv,
    resumen: ResumenRegistroSii,
  ): Promise<TotalesTipo[]> {
    const totales = normalizarResumenSii(resumen);
    await this.prisma.cliente.rcvSeccion.upsert({
      where: { emisorId_periodo_operacion_estado: { emisorId, periodo, operacion, estado } },
      create: {
        emisorId,
        periodo,
        operacion,
        estado,
        resumenSii: totales as unknown as Prisma.InputJsonValue,
        resumenEn: new Date(),
      },
      update: { resumenSii: totales as unknown as Prisma.InputJsonValue, resumenEn: new Date() },
    });
    return totales;
  }

  // --- Lo propio ------------------------------------------------------------------------------

  private async ventasPorClave(emisorId: string, filas: FilaRcvDetalle[]): Promise<VentaPropia[]> {
    const claves = [
      ...new Map(
        filas.map((f) => [claveVenta(f.tipoDte, f.folio), { tipoDte: f.tipoDte, folio: f.folio }]),
      ).values(),
    ];
    if (claves.length === 0) return [];
    const [dtes, sinXml] = await Promise.all([
      this.prisma.cliente.dte.findMany({
        where: {
          emisorId,
          ambiente: AMBIENTE,
          estado: { notIn: ['borrador', 'descartado'] },
          OR: claves,
        },
        select: {
          id: true,
          tipoDte: true,
          folio: true,
          montoNeto: true,
          montoExento: true,
          iva: true,
          montoTotal: true,
        },
      }),
      this.prisma.cliente.dteSinXml.findMany({
        where: { emisorId, ambiente: AMBIENTE, OR: claves },
        select: {
          id: true,
          tipoDte: true,
          folio: true,
          montoNeto: true,
          montoExento: true,
          iva: true,
          montoTotal: true,
        },
      }),
    ]);
    return [
      ...dtes.map((d) => ({
        ...aMontos(d),
        id: d.id,
        fuente: 'dte' as const,
        tipoDte: d.tipoDte,
        folio: d.folio!,
      })),
      ...sinXml.map((d) => ({
        ...aMontos(d),
        id: d.id,
        fuente: 'sin_xml' as const,
        tipoDte: d.tipoDte,
        folio: d.folio,
      })),
    ];
  }

  private async comprasPorClave(
    emisorId: string,
    filas: FilaRcvDetalle[],
  ): Promise<CompraPropia[]> {
    const claves = [
      ...new Map(
        filas
          .filter((f) => f.rutContraparte)
          .map((f) => [
            claveCompra(f.rutContraparte, f.tipoDte, f.folio),
            { rutEmisor: f.rutContraparte, tipoDte: f.tipoDte, folio: f.folio },
          ]),
      ).values(),
    ];
    if (claves.length === 0) return [];
    const recibidos = await this.prisma.cliente.dteRecibido.findMany({
      where: { emisorId, ambiente: AMBIENTE, OR: claves },
      select: {
        id: true,
        rutEmisor: true,
        tipoDte: true,
        folio: true,
        montoNeto: true,
        montoExento: true,
        iva: true,
        montoTotal: true,
      },
    });
    return recibidos.map((r) => ({
      ...aMontos(r),
      id: r.id,
      rutEmisor: r.rutEmisor,
      tipoDte: r.tipoDte,
      folio: r.folio,
    }));
  }

  /**
   * Ventas propias del mes (con y sin XML), para los totales y lo que el SII no tiene. Sin guías
   * de despacho (52): el registro de ventas del SII no las lista.
   */
  private async ventasDelMes(emisorId: string, periodo: string) {
    const { desde, hasta } = rangoDelMes(periodo);
    const fechaEmision = { gte: desde, lte: hasta };
    const [dtes, sinXml] = await Promise.all([
      this.prisma.cliente.dte.findMany({
        where: {
          emisorId,
          ambiente: AMBIENTE,
          folio: { not: null },
          tipoDte: { not: 52 },
          estado: { notIn: ['borrador', 'descartado'] },
          fechaEmision,
        },
        select: {
          id: true,
          tipoDte: true,
          folio: true,
          fechaEmision: true,
          receptorSnapshot: true,
          montoNeto: true,
          montoExento: true,
          iva: true,
          montoTotal: true,
          estado: true,
        },
      }),
      this.prisma.cliente.dteSinXml.findMany({
        where: { emisorId, ambiente: AMBIENTE, fechaEmision },
        select: {
          id: true,
          tipoDte: true,
          folio: true,
          fechaEmision: true,
          receptorRut: true,
          receptorRazonSocial: true,
          montoNeto: true,
          montoExento: true,
          iva: true,
          montoTotal: true,
          etiqueta: true,
        },
      }),
    ]);
    const vistaDte = (d: (typeof dtes)[number]): VentaSoloPropia => {
      const r = (d.receptorSnapshot ?? {}) as { rut?: string; razonSocial?: string };
      return {
        id: d.id,
        fuente: 'dte',
        tipoDte: d.tipoDte,
        folio: d.folio!,
        fechaEmision: d.fechaEmision,
        receptorRut: r.rut ?? '',
        receptorRazonSocial: r.razonSocial ?? '',
        montoTotal: d.montoTotal,
        estado: d.estado,
      };
    };
    return [
      ...dtes.map((d) => ({
        ...aMontos(d),
        tipoDte: d.tipoDte,
        folio: d.folio!,
        vista: vistaDte(d),
      })),
      ...sinXml.map((d) => ({
        ...aMontos(d),
        tipoDte: d.tipoDte,
        folio: d.folio,
        vista: {
          id: d.id,
          fuente: 'sin_xml' as const,
          tipoDte: d.tipoDte,
          folio: d.folio,
          fechaEmision: d.fechaEmision,
          receptorRut: d.receptorRut,
          receptorRazonSocial: d.receptorRazonSocial,
          montoTotal: d.montoTotal,
          estado: `sin XML (${d.etiqueta})`,
        } satisfies VentaSoloPropia,
      })),
    ];
  }

  /** Recibidos del mes por fecha de recepción (el SII asigna la compra al mes en que la recibió). */
  private async comprasDelMes(emisorId: string, periodo: string) {
    const { desde, hasta } = rangoDelMesLocal(periodo);
    const recibidos = await this.prisma.cliente.dteRecibido.findMany({
      where: { emisorId, ambiente: AMBIENTE, recibidoEn: { gte: desde, lt: hasta } },
      select: {
        id: true,
        rutEmisor: true,
        razonSocialEmisor: true,
        tipoDte: true,
        folio: true,
        fechaEmision: true,
        recibidoEn: true,
        montoNeto: true,
        montoExento: true,
        iva: true,
        montoTotal: true,
        estado: true,
      },
    });
    return recibidos.map((r) => ({
      ...aMontos(r),
      rutEmisor: r.rutEmisor,
      tipoDte: r.tipoDte,
      folio: r.folio,
      vista: {
        id: r.id,
        rutEmisor: r.rutEmisor,
        razonSocialEmisor: r.razonSocialEmisor,
        tipoDte: r.tipoDte,
        folio: r.folio,
        fechaEmision: r.fechaEmision,
        recibidoEn: r.recibidoEn,
        montoTotal: r.montoTotal,
        estado: r.estado,
      } satisfies CompraSoloPropia,
    }));
  }

  // --- IVA ------------------------------------------------------------------------------------

  /** Asistente «Cerrar mes»: el estado de cada paso del cierre del período (sólo producción). */
  async cierre(emisorId: string, periodo: string): Promise<CierreMes> {
    const { desde, hasta } = rangoDelMes(periodo);
    const local = rangoDelMesLocal(periodo);
    const hoy = new Date(`${fechaChile()}T00:00:00Z`);
    const [p, calculo, estados, porDecidir, vencidos] = await Promise.all([
      this.obtenerPeriodo(emisorId, periodo),
      this.iva(emisorId, periodo),
      this.prisma.cliente.dte.groupBy({
        by: ['estado'],
        where: { emisorId, ambiente: AMBIENTE, fechaEmision: { gte: desde, lte: hasta } },
        _count: { _all: true },
      }),
      this.prisma.cliente.dteRecibido.count({
        where: {
          emisorId,
          ambiente: AMBIENTE,
          estado: 'pendiente',
          recibidoEn: { gte: local.desde, lt: local.hasta },
          plazoReclamo: { gte: hoy },
        },
      }),
      this.prisma.cliente.dteRecibido.count({
        where: {
          emisorId,
          ambiente: AMBIENTE,
          estado: 'pendiente',
          recibidoEn: { gte: local.desde, lt: local.hasta },
          plazoReclamo: { lt: hoy },
        },
      }),
    ]);
    const cuenta = (...e: string[]) =>
      estados.filter((x) => e.includes(x.estado)).reduce((s, x) => s + x._count._all, 0);
    const ventasSii = p.secciones.find((s) => s.operacion === 'ventas' && s.estado === 'REGISTRO');
    const declarado = p.f29?.declarado as { total?: number; fecha?: string } | null | undefined;
    return pasosCierre({
      periodo,
      ventas: {
        cargado: !!ventasSii && (!!ventasSii.detalleEn || !!ventasSii.resumenSii),
        descuadres: ventasSii
          ? ventasSii.cuadratura.monto_distinto + ventasSii.cuadratura.solo_sii
          : 0,
        soloPropios: p.soloPropio.ventas.length,
        enProceso: cuenta('emitido', 'enviado_sii'),
        rechazados: cuenta('rechazado'),
        borradores: cuenta('borrador'),
      },
      compras: {
        cargado: calculo.fuentes.compras !== 'ninguna',
        pendientes: calculo.porDecidir.documentos,
        ivaPendiente: calculo.porDecidir.iva,
      },
      recibidos: { porDecidir, vencidos },
      iva: calculo,
      declarado: declarado
        ? { total: declarado.total ?? null, fecha: declarado.fecha ?? null }
        : null,
    });
  }

  async iva(emisorId: string, periodo: string): Promise<CalculoIva> {
    const emisor = await this.emisores.obtener(emisorId);
    return this.calcular(emisorId, periodo, this.configDe(emisor.configIva), 0);
  }

  private async calcular(
    emisorId: string,
    periodo: string,
    config: ConfigIva,
    profundidad: number,
  ): Promise<CalculoIva> {
    const [secciones, agregados] = await Promise.all([
      this.prisma.cliente.rcvSeccion.findMany({ where: { emisorId, periodo } }),
      this.prisma.cliente.rcvDocumento.groupBy({
        by: ['seccionId', 'tipoDte'],
        where: { emisorId, periodo },
        _count: { _all: true },
        _sum: {
          montoExento: true,
          montoNeto: true,
          iva: true,
          ivaNoRecuperable: true,
          ivaUsoComun: true,
          ivaActivoFijo: true,
          montoTotal: true,
        },
      }),
    ]);
    const totalesDe = (
      operacion: OperacionRcv,
      estado: EstadoRcv,
    ): { fuente: FuenteIva; totales: TotalesTipo[] } => {
      const s = secciones.find((x) => x.operacion === operacion && x.estado === estado);
      if (!s) return { fuente: 'ninguna', totales: [] };
      if (s.detalleEn) {
        return {
          fuente: 'detalle',
          totales: acumular(
            agregados
              .filter((a) => a.seccionId === s.id)
              .map((a) => ({
                tipoDte: a.tipoDte,
                documentos: a._count._all,
                montoExento: Number(a._sum.montoExento ?? 0),
                montoNeto: Number(a._sum.montoNeto ?? 0),
                iva: Number(a._sum.iva ?? 0),
                ivaNoRecuperable: Number(a._sum.ivaNoRecuperable ?? 0),
                ivaUsoComun: Number(a._sum.ivaUsoComun ?? 0),
                ivaActivoFijo: Number(a._sum.ivaActivoFijo ?? 0),
                montoTotal: Number(a._sum.montoTotal ?? 0),
              })),
          ),
        };
      }
      if (s.resumenSii)
        return { fuente: 'resumen', totales: s.resumenSii as unknown as TotalesTipo[] };
      return { fuente: 'ninguna', totales: [] };
    };
    let ventas = totalesDe('ventas', 'REGISTRO');
    if (ventas.fuente === 'ninguna') {
      const propias = acumular(await this.ventasDelMes(emisorId, periodo));
      if (propias.length > 0) ventas = { fuente: 'propio', totales: propias };
    }
    const compras = totalesDe('compras', 'REGISTRO');
    const pendientes = totalesDe('compras', 'PENDIENTE');
    const remanenteAnterior = await this.remanenteAnterior(emisorId, periodo, config, profundidad);
    const { desde, hasta } = rangoDelMesLocal(periodo);
    const bandeja = await this.prisma.cliente.dteRecibido.aggregate({
      where: {
        emisorId,
        ambiente: AMBIENTE,
        estado: 'pendiente',
        plazoReclamo: { gte: new Date(`${fechaChile()}T00:00:00Z`) },
        recibidoEn: { gte: desde, lt: hasta },
        tipoDte: { in: [33, 46, 56] },
      },
      _count: { _all: true },
      _sum: { iva: true },
    });
    return calcularIva({
      periodo,
      ventas: { fuente: ventas.fuente, porTipo: ventas.totales },
      compras: {
        fuente: compras.fuente,
        registro: compras.totales,
        pendientes: pendientes.totales,
      },
      remanenteAnterior,
      config,
      porDecidirBandeja: { documentos: bandeja._count._all, iva: Number(bandeja._sum.iva ?? 0) },
    });
  }

  /**
   * Remanente con que parte el mes: lo declarado el mes anterior; si no, el remanente inicial de la
   * configuración; si no, lo que el sistema estimó para el mes anterior (hasta 12 meses atrás).
   */
  private async remanenteAnterior(
    emisorId: string,
    periodo: string,
    config: ConfigIva,
    profundidad: number,
  ): Promise<CalculoIva['remanenteAnterior']> {
    const anterior = mesAnterior(periodo);
    const f29 = await this.prisma.cliente.f29Periodo.findUnique({
      where: { emisorId_periodo: { emisorId, periodo: anterior } },
    });
    const declarado = (f29?.declarado ?? null) as { remanenteSiguiente?: number | null } | null;
    if (declarado && typeof declarado.remanenteSiguiente === 'number') {
      return { monto: declarado.remanenteSiguiente, origen: 'declarado' };
    }
    if (config.remanenteInicial && config.remanenteInicial.periodo === anterior) {
      return { monto: config.remanenteInicial.monto, origen: 'configuracion' };
    }
    if (profundidad >= 12) return { monto: 0, origen: 'ninguno' };
    const hayDatos = await this.prisma.cliente.rcvSeccion.count({
      where: { emisorId, periodo: anterior },
    });
    if (hayDatos === 0) return { monto: 0, origen: 'ninguno' };
    const calculo = await this.calcular(emisorId, anterior, config, profundidad + 1);
    return { monto: calculo.remanenteSiguiente, origen: 'estimado' };
  }

  // --- F29 y configuración --------------------------------------------------------------------

  async guardarF29(periodo: string, datos: DatosF29): Promise<F29Periodo> {
    await this.emisores.obtener(datos.emisorId);
    const where = { emisorId_periodo: { emisorId: datos.emisorId, periodo } };
    return this.prisma.cliente.$transaction(async (tx) => {
      const antes = await tx.f29Periodo.findUnique({ where });
      const cambios: Prisma.F29PeriodoUncheckedUpdateInput = {};
      if (datos.propuestaSii !== undefined) {
        cambios.propuestaSii =
          datos.propuestaSii === null
            ? Prisma.DbNull
            : (datos.propuestaSii as Prisma.InputJsonValue);
      }
      if (datos.declarado !== undefined) {
        cambios.declarado =
          datos.declarado === null ? Prisma.DbNull : (datos.declarado as Prisma.InputJsonValue);
      }
      if (datos.nota !== undefined) cambios.nota = datos.nota;
      const fila = await tx.f29Periodo.upsert({
        where,
        create: {
          ...(cambios as Prisma.F29PeriodoUncheckedCreateInput),
          emisorId: datos.emisorId,
          periodo,
        },
        update: cambios,
      });
      await auditar(tx, 'f29_periodos', fila.id, antes ? 'actualizar' : 'crear', antes, fila);
      return fila;
    });
  }

  async configIva(emisorId: string): Promise<ConfigIva> {
    const emisor = await this.emisores.obtener(emisorId);
    return this.configDe(emisor.configIva);
  }

  async guardarConfigIva(datos: ConfigIvaEntrada): Promise<ConfigIva> {
    const emisor = await this.emisores.obtener(datos.emisorId);
    const nueva: ConfigIva = {
      diaPago: datos.diaPago,
      ppmTasa: datos.ppmTasa,
      remanenteInicial: datos.remanenteInicial,
    };
    await this.prisma.cliente.$transaction(async (tx) => {
      await tx.emisor.update({
        where: { id: emisor.id },
        data: { configIva: nueva as unknown as Prisma.InputJsonValue },
      });
      await auditar(
        tx,
        'emisores',
        emisor.id,
        'actualizar',
        { configIva: emisor.configIva },
        { configIva: nueva },
      );
    });
    return nueva;
  }

  private configDe(json: unknown): ConfigIva {
    const c = (json ?? {}) as Partial<ConfigIva>;
    return {
      diaPago: c.diaPago === 20 ? 20 : CONFIG_IVA_POR_OMISION.diaPago,
      ppmTasa: typeof c.ppmTasa === 'number' ? c.ppmTasa : null,
      remanenteInicial:
        c.remanenteInicial &&
        typeof c.remanenteInicial.monto === 'number' &&
        typeof c.remanenteInicial.periodo === 'string'
          ? { periodo: c.remanenteInicial.periodo, monto: c.remanenteInicial.monto }
          : null,
    };
  }

  // --- Exportación ----------------------------------------------------------------------------

  private async documentosParaExportar(
    emisorId: string,
    periodo: string,
    operacion?: OperacionRcv,
  ) {
    await this.emisores.obtener(emisorId);
    const filas = await this.prisma.cliente.rcvDocumento.findMany({
      where: { emisorId, periodo, ...(operacion ? { operacion } : {}) },
      orderBy: [
        { operacion: 'asc' },
        { estado: 'asc' },
        { fechaEmision: 'asc' },
        { tipoDte: 'asc' },
        { folio: 'asc' },
      ],
      take: 20_000,
    });
    if (filas.length === 0)
      throw new NotFoundException(`No hay detalle del RCV cargado para ${periodo}`);
    return filas;
  }

  async exportarCsv(emisorId: string, periodo: string, operacion?: OperacionRcv): Promise<Buffer> {
    const filas = await this.documentosParaExportar(emisorId, periodo, operacion);
    return escribirCsv(
      CABECERA_EXPORT,
      filas.map((f) =>
        filaExport(f).map((v) =>
          v === null ? '' : typeof v === 'number' ? numeroCsvSalida(v) : v,
        ),
      ),
    );
  }

  async exportarExcel(
    emisorId: string,
    periodo: string,
    operacion?: OperacionRcv,
  ): Promise<Buffer> {
    const filas = await this.documentosParaExportar(emisorId, periodo, operacion);
    const hojas: HojaExcel[] = [];
    for (const op of ['ventas', 'compras'] as const) {
      for (const estado of ESTADOS) {
        const de = filas.filter((f) => f.operacion === op && f.estado === estado);
        if (de.length === 0) continue;
        hojas.push({
          nombre: op === 'ventas' ? 'Ventas' : `Compras ${estado.toLowerCase().replace('_', ' ')}`,
          cabecera: CABECERA_EXPORT,
          filas: de.map(filaExport),
        });
      }
    }
    const emisor = await this.emisores.obtener(emisorId);
    const iva = await this.calcular(emisorId, periodo, this.configDe(emisor.configIva), 0);
    hojas.push({
      nombre: 'IVA',
      cabecera: ['concepto', 'tipo', 'documentos', 'monto'],
      filas: [
        ...iva.debito.lineas.map(
          (l) => ['Débito fiscal', l.tipoDte, l.documentos, l.monto] as HojaExcel['filas'][number],
        ),
        ['Débito fiscal total', null, null, iva.debito.total],
        ...iva.credito.lineas.map(
          (l) => ['Crédito fiscal', l.tipoDte, l.documentos, l.monto] as HojaExcel['filas'][number],
        ),
        ['Crédito fiscal total', null, null, iva.credito.total],
        ['IVA no recuperable (excluido)', null, null, iva.credito.ivaNoRecuperable],
        ['IVA uso común (no sumado)', null, null, iva.credito.ivaUsoComun],
        [
          `Remanente mes anterior (${iva.remanenteAnterior.origen})`,
          null,
          null,
          iva.remanenteAnterior.monto,
        ],
        ['IVA determinado', null, null, iva.ivaDeterminado],
        ['IVA a pagar', null, null, iva.ivaAPagar],
        ['Remanente para el mes siguiente', null, null, iva.remanenteSiguiente],
        ...(iva.ppm
          ? [[`PPM ${iva.ppm.tasa} %`, null, null, iva.ppm.monto] as HojaExcel['filas'][number]]
          : []),
        ['Total estimado a pagar', null, null, iva.totalAPagar],
        ['Fecha de pago', null, null, iva.fechaPago],
        ['Texto', null, null, iva.texto],
        ...iva.avisos.map((a) => ['Aviso', null, null, a] as HojaExcel['filas'][number]),
      ],
    });
    return generarExcel(hojas);
  }
}

const CABECERA_EXPORT = [
  'operacion',
  'estado_rcv',
  'tipo',
  'folio',
  'fecha_emision',
  'rut',
  'razon_social',
  'tipo_transaccion',
  'exento',
  'neto',
  'iva',
  'iva_no_recuperable',
  'codigo_iva_no_rec',
  'iva_uso_comun',
  'neto_activo_fijo',
  'iva_activo_fijo',
  'iva_retenido',
  'otros_impuestos',
  'total',
  'ref_tipo',
  'ref_folio',
  'recepcion_sii',
  'acuse',
  'reclamo',
  'cuadratura',
  'diferencias',
];

function filaExport(f: RcvDocumento): Array<string | number | null> {
  const otros =
    (f.otrosImpuestos as Array<{ codigo: string; valor: number; tasa: number | null }> | null) ??
    [];
  const dif = (f.diferencias as Record<string, { sii: number; propio: number }> | null) ?? null;
  return [
    f.operacion,
    f.estado,
    f.tipoDte,
    f.folio,
    fechaCsv(f.fechaEmision),
    f.rutContraparte,
    f.razonSocial,
    f.tipoTransaccion ?? '',
    Number(f.montoExento),
    Number(f.montoNeto),
    Number(f.iva),
    Number(f.ivaNoRecuperable),
    f.codigoIvaNoRecuperable ?? '',
    Number(f.ivaUsoComun),
    Number(f.netoActivoFijo),
    Number(f.ivaActivoFijo),
    Number(f.ivaRetenido),
    otros
      .map((o) => `${o.codigo}: ${o.valor}${o.tasa !== null ? ` (${o.tasa} %)` : ''}`)
      .join('; '),
    Number(f.montoTotal),
    f.refTipo,
    f.refFolio,
    f.fechaRecepcionSii ? f.fechaRecepcionSii.toISOString() : '',
    f.fechaAcuse ? f.fechaAcuse.toISOString() : '',
    f.fechaReclamo ? f.fechaReclamo.toISOString() : '',
    f.cuadratura,
    dif
      ? Object.entries(dif)
          .map(([k, v]) => `${k}: SII ${v.sii} / propio ${v.propio}`)
          .join('; ')
      : '',
  ];
}

function aMontos(d: { montoNeto: bigint; montoExento: bigint; iva: bigint; montoTotal: bigint }) {
  return {
    montoNeto: Number(d.montoNeto),
    montoExento: Number(d.montoExento),
    iva: Number(d.iva),
    montoTotal: Number(d.montoTotal),
  };
}
