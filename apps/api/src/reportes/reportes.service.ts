import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@emite-dte/database';
import { fechaChile } from '@emite-dte/dte-core';
import { exigirEmisor } from '../auth/contexto';
import { PrismaService } from '../comun/comun.module';
import { EmisoresService } from '../emisores/emisores.service';
import {
  AMBIENTE_VENTAS,
  ESTADOS_SIN_VENTA,
  TIPOS_BRUTOS,
  TIPOS_RESTAN,
  TIPOS_VENTA,
  mesesDelAnio,
  rangosDelAnio,
  rangosDelPeriodo,
  type FilaMes,
  type MesComparado,
  type Montos,
  type Rango,
} from './calculos';

export interface PeriodoReporte {
  anio: number;
  actual: Rango;
  /** El mismo tramo del año anterior, para comparar. */
  anterior: Rango;
}

export interface ClienteVentas extends Montos {
  empresaId: string | null;
  rut: string;
  razonSocial: string;
  ultimaVez: Date;
}

export interface ProductoVentas {
  productoId: string;
  codigo: string;
  nombre: string;
  documentos: number;
  cantidad: number;
  /** Neto de las líneas (las de boleta, sin IVA); sin el descuento global del documento. */
  monto: number;
  ultimaVez: Date;
  /**
   * Costo de lo vendido según el kardex (sólo productos que llevan inventario); null si el
   * producto no lleva inventario. Sólo en el panel.
   */
  costo?: number | null;
}

/** Margen bruto de lo vendido que lleva inventario: venta neta menos su costo según el kardex. */
export interface MargenVentas {
  /** Neto de las líneas con productos que llevan inventario (las notas de crédito restan). */
  ventas: number;
  /** Costo de las salidas por venta del período, menos lo devuelto o revertido. */
  costo: number;
  margen: number;
  /** Margen sobre la venta, en porcentaje con un decimal; null sin ventas. */
  porcentaje: number | null;
}

export interface PanelVentas extends PeriodoReporte {
  /** El período pedido (`AAAA-MM` o `AAAA-Tn`), o null si es el año. */
  periodo: string | null;
  margen: MargenVentas;
  totales: { actual: Montos; anterior: Montos; clientes: number };
  meses: MesComparado[];
  clientes: ClienteVentas[];
  productos: ProductoVentas[];
  /** Neto de las líneas sin producto del catálogo en el año (no entran en `productos`). */
  lineasSinProducto: number;
  /** Documentos propios del año por estado ante el SII. */
  estados: Record<string, number>;
  pendientesSii: number;
  recibidosPorVencer: {
    cantidad: number;
    montoTotal: number;
    proximos: Array<{
      id: string;
      tipoDte: number;
      folio: number;
      razonSocialEmisor: string;
      plazoReclamo: Date;
      montoTotal: number;
    }>;
  };
}

export interface DocumentoVenta {
  fuente: 'dte' | 'sin_xml';
  id: string;
  tipoDte: number;
  folio: number | null;
  fechaEmision: Date;
  fechaVencimiento: Date | null;
  estado: string;
  montoTotal: number;
}

export interface Resumen extends Montos {
  primera: Date | null;
  ultima: Date | null;
}

export interface FichaCliente extends PeriodoReporte {
  empresa: { id: string; rut: string; razonSocial: string; giro: string | null };
  /** El año (hasta hoy si está en curso) y el mismo tramo del anterior. */
  totales: { actual: Montos; anterior: Montos };
  resumen: Resumen;
  porAnio: Array<Montos & { anio: number }>;
  meses: MesComparado[];
  productos: ProductoVentas[];
  recientes: DocumentoVenta[];
  /** Facturas a crédito que vencen desde hoy (el sistema aún no registra los pagos). */
  porVencer: DocumentoVenta[];
}

export interface CantidadMonto {
  documentos: number;
  cantidad: number;
  monto: number;
}

export interface FichaProducto extends PeriodoReporte {
  producto: {
    id: string;
    codigo: string;
    nombre: string;
    unidad: string;
    precioNeto: number;
    exento: boolean;
    activo: boolean;
  };
  totales: { actual: CantidadMonto; anterior: CantidadMonto };
  resumen: CantidadMonto & { clientes: number; primera: Date | null; ultima: Date | null };
  porAnio: Array<CantidadMonto & { anio: number }>;
  meses: Array<
    CantidadMonto & { mes: string; precioPromedio: number | null; anterior: CantidadMonto }
  >;
  clientes: Array<
    CantidadMonto & { empresaId: string | null; rut: string; razonSocial: string; ultimaVez: Date }
  >;
  precios: Array<{ precioNeto: number; vigenteDesde: Date }>;
}

/** Sumas con signo (las notas de crédito restan) sobre las filas de `ventas`. */
const MONTOS = Prisma.sql`
  COUNT(*)::int AS documentos,
  COALESCE(SUM(signo * monto_neto), 0)::float8 AS "montoNeto",
  COALESCE(SUM(signo * monto_exento), 0)::float8 AS "montoExento",
  COALESCE(SUM(signo * iva), 0)::float8 AS iva,
  COALESCE(SUM(signo * monto_total), 0)::float8 AS "montoTotal"`;

/** Neto de una línea con signo: la de boleta afecta trae el IVA incluido. */
const MONTO_LINEA = Prisma.sql`
  v.signo * CASE WHEN v.tipo_dte = ANY(${TIPOS_BRUTOS}::int[]) AND NOT di.exento
                 THEN ROUND(di.monto / (1 + v.tasa_iva / 100))
                 ELSE di.monto END`;

const entre = (r: Rango) => Prisma.sql`fecha_emision BETWEEN ${r.desde}::date AND ${r.hasta}::date`;

const CERO_CANTIDAD: CantidadMonto = { documentos: 0, cantidad: 0, monto: 0 };

const VENTAS = Prisma.sql`ventas`;
const LINEAS = Prisma.sql`lineas`;

/**
 * Historial e inteligencia de negocios (ADR-022, fase 6): agregados en SQL sobre lo emitido, el
 * historial importado y lo emitido sin XML, que cuenta por cliente pero no por producto.
 */
@Injectable()
export class ReportesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly emisores: EmisoresService,
  ) {}

  async panel(emisorId: string, anio?: number, filtro?: string): Promise<PanelVentas> {
    await this.emisores.obtener(emisorId);
    const hoy = fechaChile();
    const periodo = (filtro && rangosDelPeriodo(filtro, hoy)) || this.periodo(anio, hoy);
    const { actual } = periodo;
    const sql = this.prisma.cliente;
    const ventas = this.ventas(emisorId);

    const [
      meses,
      totales,
      clientes,
      nClientes,
      productos,
      sinProducto,
      estados,
      pendientes,
      costos,
      ventasConCosto,
    ] = await Promise.all([
      this.meses(ventas, periodo.anio),
      this.tramos<Montos>(Prisma.sql`WITH ventas AS (${ventas})`, VENTAS, MONTOS, periodo),
      this.clientes(ventas, Prisma.sql`${entre(actual)}`, 10),
      sql.$queryRaw<Array<{ n: number }>>`
          WITH ventas AS (${ventas})
          SELECT COUNT(DISTINCT rut)::int AS n FROM ventas WHERE ${entre(actual)}`,
      this.productos(ventas, Prisma.sql`${entre(actual)}`, 10),
      sql.$queryRaw<Array<{ monto: number }>>`
          WITH ventas AS (${ventas})
          SELECT COALESCE(SUM(${MONTO_LINEA}), 0)::float8 AS monto
          FROM ventas v JOIN dte_items di ON di.dte_id = v.id
          WHERE v.fuente = 'dte' AND di.producto_id IS NULL AND ${entre(actual)}`,
      sql.$queryRaw<Array<{ estado: string; n: number }>>`
          SELECT estado::text AS estado, COUNT(*)::int AS n FROM dtes
          WHERE emisor_id = ${emisorId}::uuid AND ambiente::text = ${AMBIENTE_VENTAS}
            AND origen = 'propio' AND estado::text NOT IN ('borrador', 'descartado')
            AND ${entre(actual)}
          GROUP BY estado`,
      sql.dte.count({
        where: {
          emisorId,
          ambiente: AMBIENTE_VENTAS,
          estado: { in: ['emitido', 'enviado_sii'] },
        },
      }),
      // Costo de lo vendido: salidas por venta (facturas, boletas y guías que trasladan) y lo que
      // volvió con notas de crédito o reversos, de los documentos del período.
      sql.$queryRaw<Array<{ productoId: string; costo: number }>>`
          SELECT m.producto_id AS "productoId",
                 COALESCE(SUM(-m.cantidad * m.costo_unitario), 0)::float8 AS costo
          FROM movimientos_inventario m JOIN dtes d ON d.id = m.dte_id
          WHERE d.emisor_id = ${emisorId}::uuid AND d.ambiente::text = ${AMBIENTE_VENTAS}
            AND m.tipo::text IN ('salida_venta', 'reverso', 'devolucion_venta')
            AND d.fecha_emision BETWEEN ${actual.desde}::date AND ${actual.hasta}::date
          GROUP BY m.producto_id`,
      sql.$queryRaw<Array<{ monto: number }>>`
          WITH ventas AS (${ventas})
          SELECT COALESCE(SUM(${MONTO_LINEA}), 0)::float8 AS monto
          FROM ventas v
            JOIN dte_items di ON di.dte_id = v.id
            JOIN productos p ON p.id = di.producto_id
          WHERE v.fuente = 'dte' AND p.controla_stock AND ${entre(actual)}`,
    ]);
    const costoDe = new Map(costos.map((c) => [c.productoId, Math.round(c.costo)]));
    const costoTotal = costos.reduce((a, c) => a + c.costo, 0);
    const ventaConCosto = Math.round(ventasConCosto[0]?.monto ?? 0);

    const porVencer = {
      emisorId,
      ambiente: AMBIENTE_VENTAS,
      estado: 'pendiente' as const,
      plazoReclamo: { gte: new Date(`${hoy}T00:00:00Z`) },
    };
    const [recibidos, proximos] = await Promise.all([
      sql.dteRecibido.aggregate({
        where: porVencer,
        _count: { _all: true },
        _sum: { montoTotal: true },
      }),
      sql.dteRecibido.findMany({
        where: porVencer,
        orderBy: [{ plazoReclamo: 'asc' }, { recibidoEn: 'asc' }],
        take: 8,
        select: {
          id: true,
          tipoDte: true,
          folio: true,
          razonSocialEmisor: true,
          plazoReclamo: true,
          montoTotal: true,
        },
      }),
    ]);

    const margen = ventaConCosto - Math.round(costoTotal);
    return {
      ...periodo,
      periodo: filtro && rangosDelPeriodo(filtro, hoy) ? filtro : null,
      margen: {
        ventas: ventaConCosto,
        costo: Math.round(costoTotal),
        margen,
        porcentaje: ventaConCosto !== 0 ? Math.round((margen / ventaConCosto) * 1000) / 10 : null,
      },
      totales: {
        actual: sinTramo(totales.actual),
        anterior: sinTramo(totales.anterior),
        clientes: nClientes[0]?.n ?? 0,
      },
      meses,
      clientes,
      productos: productos.map((p) => ({ ...p, costo: costoDe.get(p.productoId) ?? null })),
      lineasSinProducto: sinProducto[0]?.monto ?? 0,
      estados: Object.fromEntries(estados.map((e) => [e.estado, e.n])),
      pendientesSii: pendientes,
      recibidosPorVencer: {
        cantidad: recibidos._count._all,
        montoTotal: Number(recibidos._sum.montoTotal ?? 0),
        proximos: proximos.map((r) => ({ ...r, montoTotal: Number(r.montoTotal) })),
      },
    };
  }

  async fichaCliente(empresaId: string, anio?: number): Promise<FichaCliente> {
    const empresa = await this.prisma.cliente.empresa.findUnique({ where: { id: empresaId } });
    if (!empresa) throw new NotFoundException(`Empresa ${empresaId} no existe`);
    exigirEmisor(empresa.emisorId);
    const hoy = fechaChile();
    const periodo = this.periodo(anio, hoy);
    const sql = this.prisma.cliente;
    // Por RUT también: el historial sin receptor enlazado y lo emitido sin XML.
    const ventas = Prisma.sql`
      SELECT * FROM (${this.ventas(empresa.emisorId)}) t
      WHERE empresa_id = ${empresa.id}::uuid OR rut = ${empresa.rut}`;

    const [totales, resumen, porAnio, meses, productos, recientes, porVencer] = await Promise.all([
      this.tramos<Montos>(Prisma.sql`WITH ventas AS (${ventas})`, VENTAS, MONTOS, periodo),
      sql.$queryRaw<Resumen[]>`
        WITH ventas AS (${ventas})
        SELECT ${MONTOS}, MIN(fecha_emision) AS primera, MAX(fecha_emision) AS ultima FROM ventas`,
      sql.$queryRaw<Array<Montos & { anio: number }>>`
        WITH ventas AS (${ventas})
        SELECT EXTRACT(YEAR FROM fecha_emision)::int AS anio, ${MONTOS}
        FROM ventas GROUP BY 1 ORDER BY 1 DESC`,
      this.meses(ventas, periodo.anio),
      this.productos(ventas, Prisma.sql`TRUE`, 30),
      sql.$queryRaw<DocumentoVenta[]>`
        WITH ventas AS (${ventas})
        SELECT ${COLUMNAS_DOCUMENTO} FROM ventas
        ORDER BY fecha_emision DESC, folio DESC NULLS LAST LIMIT 15`,
      sql.$queryRaw<DocumentoVenta[]>`
        WITH ventas AS (${ventas})
        SELECT ${COLUMNAS_DOCUMENTO} FROM ventas
        WHERE fuente = 'dte' AND forma_pago = 2 AND fecha_vencimiento >= ${hoy}::date
        ORDER BY fecha_vencimiento, folio`,
    ]);

    return {
      ...periodo,
      empresa: {
        id: empresa.id,
        rut: empresa.rut ?? '',
        razonSocial: empresa.razonSocial,
        giro: empresa.giro,
      },
      totales: { actual: sinTramo(totales.actual), anterior: sinTramo(totales.anterior) },
      resumen: resumen[0] ?? { ...sinTramo(undefined), primera: null, ultima: null },
      porAnio,
      meses,
      productos,
      recientes,
      porVencer,
    };
  }

  async fichaProducto(productoId: string, anio?: number): Promise<FichaProducto> {
    const producto = await this.prisma.cliente.producto.findUnique({
      where: { id: productoId },
      include: { precios: { orderBy: { vigenteDesde: 'desc' } } },
    });
    if (!producto) throw new NotFoundException(`Producto ${productoId} no existe`);
    exigirEmisor(producto.emisorId);
    const periodo = this.periodo(anio, fechaChile());
    const sql = this.prisma.cliente;
    const lineas = Prisma.sql`
      SELECT v.id, v.fecha_emision, v.rut, v.razon_social, v.empresa_id,
             v.signo * di.cantidad AS cantidad, ${MONTO_LINEA} AS monto
      FROM (${this.ventas(producto.emisorId)}) v JOIN dte_items di ON di.dte_id = v.id
      WHERE v.fuente = 'dte' AND di.producto_id = ${producto.id}::uuid`;
    const SUMAS = Prisma.sql`
      COUNT(DISTINCT id)::int AS documentos,
      COALESCE(SUM(cantidad), 0)::float8 AS cantidad,
      COALESCE(SUM(monto), 0)::float8 AS monto`;

    const [totales, resumen, porAnio, meses, clientes] = await Promise.all([
      this.tramos<CantidadMonto>(Prisma.sql`WITH lineas AS (${lineas})`, LINEAS, SUMAS, periodo),
      sql.$queryRaw<FichaProducto['resumen'][]>`
        WITH lineas AS (${lineas})
        SELECT ${SUMAS}, COUNT(DISTINCT rut)::int AS clientes,
               MIN(fecha_emision) AS primera, MAX(fecha_emision) AS ultima
        FROM lineas`,
      sql.$queryRaw<Array<CantidadMonto & { anio: number }>>`
        WITH lineas AS (${lineas})
        SELECT EXTRACT(YEAR FROM fecha_emision)::int AS anio, ${SUMAS}
        FROM lineas GROUP BY 1 ORDER BY 1 DESC`,
      sql.$queryRaw<Array<CantidadMonto & { mes: string }>>`
        WITH lineas AS (${lineas})
        SELECT to_char(fecha_emision, 'YYYY-MM') AS mes, ${SUMAS}
        FROM lineas
        WHERE fecha_emision BETWEEN ${`${periodo.anio - 1}-01-01`}::date
                                AND ${`${periodo.anio}-12-31`}::date
        GROUP BY 1`,
      sql.$queryRaw<FichaProducto['clientes']>`
        WITH lineas AS (${lineas})
        SELECT (array_agg(empresa_id) FILTER (WHERE empresa_id IS NOT NULL))[1] AS "empresaId",
               rut, MAX(razon_social) AS "razonSocial", ${SUMAS},
               MAX(fecha_emision) AS "ultimaVez"
        FROM lineas GROUP BY rut ORDER BY monto DESC LIMIT 30`,
    ]);

    const porMes = new Map(meses.map((m) => [m.mes, m]));
    const del = (mes: string): CantidadMonto => {
      const m = porMes.get(mes);
      return m ? { documentos: m.documentos, cantidad: m.cantidad, monto: m.monto } : CERO_CANTIDAD;
    };
    return {
      ...periodo,
      producto: {
        id: producto.id,
        codigo: producto.codigo,
        nombre: producto.nombre,
        unidad: producto.unidad,
        precioNeto: Number(producto.precioNeto),
        exento: producto.exento,
        activo: producto.activo,
      },
      totales: {
        actual: totales.actual ?? CERO_CANTIDAD,
        anterior: totales.anterior ?? CERO_CANTIDAD,
      },
      resumen: resumen[0] ?? { ...CERO_CANTIDAD, clientes: 0, primera: null, ultima: null },
      porAnio,
      meses: Array.from({ length: 12 }, (_, i) => {
        const mm = String(i + 1).padStart(2, '0');
        const actual = del(`${periodo.anio}-${mm}`);
        return {
          mes: `${periodo.anio}-${mm}`,
          ...actual,
          precioPromedio:
            actual.cantidad > 0 ? Math.round((actual.monto / actual.cantidad) * 100) / 100 : null,
          anterior: del(`${periodo.anio - 1}-${mm}`),
        };
      }),
      clientes,
      precios: producto.precios.map((p) => ({
        precioNeto: Number(p.precioNeto),
        vigenteDesde: p.vigenteDesde,
      })),
    };
  }

  /** Las sumas del año (hasta hoy si está en curso) y del mismo tramo del año anterior. */
  private async tramos<T>(
    con: Prisma.Sql,
    tabla: Prisma.Sql,
    sumas: Prisma.Sql,
    { actual, anterior }: PeriodoReporte,
  ): Promise<{ actual?: T; anterior?: T }> {
    const filas = await this.prisma.cliente.$queryRaw<Array<T & { tramo: string }>>`
      ${con}
      SELECT 'actual' AS tramo, ${sumas} FROM ${tabla} WHERE ${entre(actual)}
      UNION ALL
      SELECT 'anterior', ${sumas} FROM ${tabla} WHERE ${entre(anterior)}`;
    const de = (t: string): T | undefined => {
      const f = filas.find((x) => x.tramo === t);
      if (!f) return undefined;
      const { tramo: _, ...resto } = f;
      return resto as T;
    };
    return { actual: de('actual'), anterior: de('anterior') };
  }

  private periodo(anio: number | undefined, hoy: string): PeriodoReporte {
    const a = anio ?? Number(hoy.slice(0, 4));
    return { anio: a, ...rangosDelAnio(a, hoy) };
  }

  /**
   * Las ventas del emisor como una sola tabla: lo emitido o importado con XML y lo emitido sin
   * XML. Un XML importado reemplaza al registro sin XML del mismo folio, así que no se repiten.
   */
  private ventas(emisorId: string): Prisma.Sql {
    const signo = (col: Prisma.Sql) =>
      Prisma.sql`CASE WHEN ${col} = ANY(${TIPOS_RESTAN}::int[]) THEN -1 ELSE 1 END`;
    return Prisma.sql`
      SELECT 'dte'::text AS fuente, d.id, d.tipo_dte, d.folio, d.fecha_emision,
             d.fecha_vencimiento, d.forma_pago, d.estado::text AS estado,
             COALESCE(e.rut, d.receptor_snapshot->>'rut') AS rut,
             COALESCE(e.razon_social, d.receptor_snapshot->>'razonSocial') AS razon_social,
             d.receptor_id AS empresa_id, d.tasa_iva, ${signo(Prisma.sql`d.tipo_dte`)} AS signo,
             d.monto_neto, d.monto_exento, d.iva, d.monto_total
      FROM dtes d LEFT JOIN empresas e ON e.id = d.receptor_id
      WHERE d.emisor_id = ${emisorId}::uuid AND d.ambiente::text = ${AMBIENTE_VENTAS}
        AND d.tipo_dte = ANY(${TIPOS_VENTA}::int[])
        AND d.estado::text <> ALL(${ESTADOS_SIN_VENTA}::text[])
      UNION ALL
      SELECT 'sin_xml', s.id, s.tipo_dte, s.folio, s.fecha_emision, NULL::date, NULL::int,
             'importado', s.receptor_rut, COALESCE(e.razon_social, s.receptor_razon_social), e.id,
             19::numeric, ${signo(Prisma.sql`s.tipo_dte`)},
             s.monto_neto, s.monto_exento, s.iva, s.monto_total
      FROM dtes_sin_xml s
        LEFT JOIN empresas e ON e.emisor_id = s.emisor_id AND e.rut = s.receptor_rut
      WHERE s.emisor_id = ${emisorId}::uuid AND s.ambiente::text = ${AMBIENTE_VENTAS}
        AND s.tipo_dte = ANY(${TIPOS_VENTA}::int[])`;
  }

  /** Los doce meses del año con el año anterior al lado. */
  private async meses(ventas: Prisma.Sql, anio: number): Promise<MesComparado[]> {
    const filas = await this.prisma.cliente.$queryRaw<FilaMes[]>`
      WITH ventas AS (${ventas})
      SELECT to_char(fecha_emision, 'YYYY-MM') AS mes, ${MONTOS}
      FROM ventas
      WHERE fecha_emision BETWEEN ${`${anio - 1}-01-01`}::date AND ${`${anio}-12-31`}::date
      GROUP BY 1`;
    return mesesDelAnio(anio, filas);
  }

  /** Clientes por venta neta (afecto más exento), de mayor a menor. */
  private clientes(ventas: Prisma.Sql, donde: Prisma.Sql, limite: number) {
    return this.prisma.cliente.$queryRaw<ClienteVentas[]>`
      WITH ventas AS (${ventas})
      SELECT (array_agg(empresa_id) FILTER (WHERE empresa_id IS NOT NULL))[1] AS "empresaId",
             rut, MAX(razon_social) AS "razonSocial", ${MONTOS},
             MAX(fecha_emision) AS "ultimaVez"
      FROM ventas WHERE ${donde}
      GROUP BY rut
      ORDER BY SUM(signo * (monto_neto + monto_exento)) DESC
      LIMIT ${limite}`;
  }

  /** Productos del catálogo por neto vendido en sus líneas, de mayor a menor. */
  private productos(ventas: Prisma.Sql, donde: Prisma.Sql, limite: number) {
    return this.prisma.cliente.$queryRaw<ProductoVentas[]>`
      WITH ventas AS (${ventas})
      SELECT p.id AS "productoId", p.codigo, p.nombre,
             COUNT(DISTINCT v.id)::int AS documentos,
             COALESCE(SUM(v.signo * di.cantidad), 0)::float8 AS cantidad,
             COALESCE(SUM(${MONTO_LINEA}), 0)::float8 AS monto,
             MAX(v.fecha_emision) AS "ultimaVez"
      FROM ventas v
        JOIN dte_items di ON di.dte_id = v.id
        JOIN productos p ON p.id = di.producto_id
      WHERE v.fuente = 'dte' AND ${donde}
      GROUP BY p.id, p.codigo, p.nombre
      ORDER BY monto DESC
      LIMIT ${limite}`;
  }
}

const COLUMNAS_DOCUMENTO = Prisma.sql`
  fuente, id, tipo_dte AS "tipoDte", folio, fecha_emision AS "fechaEmision",
  fecha_vencimiento AS "fechaVencimiento", estado, (signo * monto_total)::float8 AS "montoTotal"`;

function sinTramo(f: (Montos & { tramo?: string }) | undefined): Montos {
  return {
    documentos: f?.documentos ?? 0,
    montoNeto: f?.montoNeto ?? 0,
    montoExento: f?.montoExento ?? 0,
    iva: f?.iva ?? 0,
    montoTotal: f?.montoTotal ?? 0,
  };
}
