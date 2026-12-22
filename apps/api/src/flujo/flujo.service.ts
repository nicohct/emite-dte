import { Injectable } from '@nestjs/common';
import { TIPOS_DTE } from '@emite-dte/shared';
import { fechaChile } from '@emite-dte/dte-core';
import { exigirEmisor } from '../auth/contexto';
import { PrismaService } from '../comun/comun.module';
import { generarExcel } from '../registro/excel';
import { RegistroService } from '../registro/registro.service';
import { EmisoresService } from '../emisores/emisores.service';
import { PagosService } from '../pagos/pagos.service';
import {
  periodoDe,
  periodoMas,
  proyectar,
  proyectarRecurrentes,
  semanasDesde,
  type Movimiento,
} from './calculos';

const ESTADOS_FUERA = ['borrador', 'descartado', 'rechazado', 'folio_anulado', 'anulado'] as const;
const VENTAS = [33, 34, 39, 41, 56];
const COMPRAS = [33, 34, 46, 56];
const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const finDeMes = (periodo: string) =>
  iso(new Date(Date.UTC(+periodo.slice(0, 4), +periodo.slice(5, 7), 0)));

/**
 * Flujo de caja: lo cobrado y pagado por mes, la proyección por semana con lo
 * que vence, el IVA del F29 y los gastos recurrentes, la pantalla «Esto tienes» y la exportación
 * para el contador. Todo sale de lo registrado: la conciliación con el banco va en el módulo de bancos.
 */
@Injectable()
export class FlujoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly emisores: EmisoresService,
    private readonly pagos: PagosService,
    private readonly registro: RegistroService,
  ) {}

  /** Por mes: lo cobrado, lo pagado a proveedores y los gastos sin DTE, en los últimos `meses`. */
  async real(emisorId: string, meses: number) {
    exigirEmisor(emisorId);
    const hasta = periodoDe(fechaChile());
    const desde = periodoMas(hasta, -(meses - 1));
    const [pagos, gastos] = await Promise.all([
      this.prisma.cliente.$queryRaw<Array<{ periodo: string; sentido: string; monto: number }>>`
        SELECT to_char(fecha, 'YYYY-MM') AS periodo, sentido::text AS sentido,
               COALESCE(SUM(monto), 0)::float8 AS monto
        FROM pagos
        WHERE emisor_id = ${emisorId}::uuid AND anulado_en IS NULL
          AND fecha >= ${dia(`${desde}-01`)} AND fecha <= ${dia(finDeMes(hasta))}
        GROUP BY 1, 2`,
      this.prisma.cliente.$queryRaw<Array<{ periodo: string; monto: number }>>`
        SELECT to_char(fecha, 'YYYY-MM') AS periodo, COALESCE(SUM(monto), 0)::float8 AS monto
        FROM gastos
        WHERE emisor_id = ${emisorId}::uuid
          AND fecha >= ${dia(`${desde}-01`)} AND fecha <= ${dia(finDeMes(hasta))}
        GROUP BY 1`,
    ]);
    const filas = Array.from({ length: meses }, (_, i) => {
      const periodo = periodoMas(desde, i);
      const de = (s: string) =>
        Math.round(pagos.find((p) => p.periodo === periodo && p.sentido === s)?.monto ?? 0);
      const gasto = Math.round(gastos.find((g) => g.periodo === periodo)?.monto ?? 0);
      const cobrado = de('cobro');
      const pagado = de('pago');
      return { periodo, cobrado, pagado, gastos: gasto, neto: cobrado - pagado - gasto };
    });
    return {
      meses: filas,
      totales: filas.reduce(
        (t, f) => ({
          cobrado: t.cobrado + f.cobrado,
          pagado: t.pagado + f.pagado,
          gastos: t.gastos + f.gastos,
          neto: t.neto + f.neto,
        }),
        { cobrado: 0, pagado: 0, gastos: 0, neto: 0 },
      ),
    };
  }

  /**
   * Proyección de `semanas` semanas: parte del saldo de las cuentas activas y suma lo que vence por
   * cobrar, resta lo que vence por pagar, el IVA a pagar en el F29 y los gastos recurrentes.
   */
  async proyeccion(emisorId: string, semanas: number) {
    const hoy = fechaChile();
    const rango = semanasDesde(hoy, semanas);
    const hasta = rango[rango.length - 1]!.hasta;
    const avisos: string[] = [];
    const [cuentas, cobros, pagos, recurrentes, iva] = await Promise.all([
      this.pagos.cuentas(emisorId),
      this.pagos.documentos({ emisorId, sentido: 'cobro', estado: 'abiertos' }),
      this.pagos.documentos({ emisorId, sentido: 'pago', estado: 'abiertos' }),
      this.prisma.cliente.gasto.findMany({
        where: { emisorId, recurrente: true },
        select: { descripcion: true, categoria: true, fecha: true, monto: true },
      }),
      this.ivaPorPagar(emisorId, hoy, hasta, avisos),
    ]);
    if (cobros.truncado || pagos.truncado) {
      avisos.push(
        'Hay más de 1.000 documentos abiertos: la proyección considera los 1.000 primeros.',
      );
    }
    const activas = cuentas.filter((c) => c.activa);
    const saldoInicial = activas.reduce((s, c) => s + c.saldo, 0);
    if (activas.length === 0) {
      avisos.push('No hay cuentas de tesorería: la proyección parte de $0.');
    }
    const nombre = (d: { tipoDte: number; folio: number; contraparte: { razonSocial: string } }) =>
      `${d.contraparte.razonSocial} · ${(TIPOS_DTE as Record<number, string>)[d.tipoDte] ?? d.tipoDte} N° ${d.folio}`;
    const movimientos: Movimiento[] = [
      ...cobros.data.map((d) => ({
        fecha: d.vencimiento,
        monto: d.saldo,
        categoria: 'cobro' as const,
        concepto: nombre(d),
      })),
      ...pagos.data.map((d) => ({
        fecha: d.vencimiento,
        monto: d.saldo,
        categoria: 'pago' as const,
        concepto: nombre(d),
      })),
      ...iva,
      ...proyectarRecurrentes(
        recurrentes.map((g) => ({ ...g, fecha: iso(g.fecha), monto: Number(g.monto) })),
        hoy,
        hasta,
      ),
    ];
    const vencidoCobro = cobros.data.filter((d) => d.vencimiento < rango[0]!.desde);
    if (vencidoCobro.length > 0) {
      avisos.push(
        `${vencidoCobro.length} documento(s) por cobrar ya vencido(s) se cuentan en la primera semana, como si se cobraran ya.`,
      );
    }
    const r = proyectar(hoy, semanas, saldoInicial, movimientos);
    return {
      hoy,
      saldoInicial,
      cuentas: activas.map((c) => ({ id: c.id, nombre: c.nombre, saldo: c.saldo })),
      ...r,
      avisos,
    };
  }

  /** «Esto tienes»: por cobrar, por pagar, IVA, saldo en cuentas y el resultado del mes y del año. */
  async resumen(emisorId: string) {
    const hoy = fechaChile();
    const periodo = periodoDe(hoy);
    const emisor = await this.emisores.obtener(emisorId);
    const avisos: string[] = [];
    const [cuentas, cobros, pagos, mes, anio, ivaMes, ivaAnterior] = await Promise.all([
      this.pagos.cuentas(emisorId),
      this.pagos.documentos({ emisorId, sentido: 'cobro', estado: 'abiertos' }),
      this.pagos.documentos({ emisorId, sentido: 'pago', estado: 'abiertos' }),
      this.resultado(emisor, `${periodo}-01`, hoy),
      this.resultado(emisor, `${periodo.slice(0, 4)}-01-01`, hoy),
      this.registro.iva(emisorId, periodo).catch(() => null),
      this.registro.iva(emisorId, periodoMas(periodo, -1)).catch(() => null),
    ]);
    if (!ivaMes) avisos.push('No se pudo calcular el IVA del mes.');
    return {
      hoy,
      porCobrar: {
        total: cobros.totales.saldo,
        vencido: cobros.totales.vencido,
        documentos: cobros.totales.documentos,
      },
      porPagar: {
        total: pagos.totales.saldo,
        vencido: pagos.totales.vencido,
        documentos: pagos.totales.documentos,
      },
      saldoCuentas: cuentas.filter((c) => c.activa).reduce((s, c) => s + c.saldo, 0),
      cuentas: cuentas
        .filter((c) => c.activa)
        .map((c) => ({ id: c.id, nombre: c.nombre, saldo: c.saldo })),
      iva: {
        mes: ivaMes
          ? { periodo, aPagar: ivaMes.totalAPagar, fechaPago: ivaMes.fechaPago, enCurso: true }
          : null,
        anterior:
          ivaAnterior && ivaAnterior.fechaPago >= hoy
            ? {
                periodo: ivaAnterior.periodo,
                aPagar: ivaAnterior.totalAPagar,
                fechaPago: ivaAnterior.fechaPago,
              }
            : null,
      },
      resultado: { mes, anio },
      avisos,
    };
  }

  /** Libro para el contador: cobros, pagos y gastos del mes, y lo abierto a la fecha. */
  async exportarContador(emisorId: string, periodo: string): Promise<Buffer> {
    exigirEmisor(emisorId);
    const desde = dia(`${periodo}-01`);
    const hasta = dia(finDeMes(periodo));
    const [pagos, gastos, cobros, porPagar] = await Promise.all([
      this.prisma.cliente.pago.findMany({
        where: { emisorId, fecha: { gte: desde, lte: hasta } },
        include: {
          cuenta: { select: { nombre: true } },
          empresa: { select: { rut: true, razonSocial: true } },
          asignaciones: {
            include: {
              dte: { select: { tipoDte: true, folio: true } },
              recibido: { select: { tipoDte: true, folio: true } },
            },
          },
        },
        orderBy: [{ fecha: 'asc' }, { createdAt: 'asc' }],
      }),
      this.prisma.cliente.gasto.findMany({
        where: { emisorId, fecha: { gte: desde, lte: hasta } },
        include: { cuenta: { select: { nombre: true } } },
        orderBy: [{ fecha: 'asc' }, { id: 'asc' }],
      }),
      this.pagos.documentos({ emisorId, sentido: 'cobro', estado: 'abiertos' }),
      this.pagos.documentos({ emisorId, sentido: 'pago', estado: 'abiertos' }),
    ]);
    const filaPago = (p: (typeof pagos)[number]) => [
      iso(p.fecha),
      p.empresa?.rut ?? '',
      p.empresa?.razonSocial ?? '',
      p.asignaciones
        .map((a) => {
          const d = a.dte ?? a.recibido;
          return d ? `${d.tipoDte}-${d.folio ?? ''} (${Number(a.monto)})` : '';
        })
        .filter(Boolean)
        .join(', '),
      p.medio,
      p.cuenta?.nombre ?? '',
      p.referencia ?? '',
      Number(p.monto),
      p.anuladoEn ? `Anulado: ${p.anuladoMotivo ?? ''}` : '',
    ];
    const cabPago = [
      'Fecha',
      'RUT',
      'Razón social',
      'Documentos (tipo-folio y monto)',
      'Medio',
      'Cuenta',
      'Referencia',
      'Monto',
      'Anulado',
    ];
    const cabAbierto = [
      'Tipo',
      'Folio',
      'RUT',
      'Razón social',
      'Emisión',
      'Vencimiento',
      'Total',
      'Saldo',
      'Días vencido',
    ];
    const filaAbierto = (d: (typeof cobros.data)[number]) => [
      d.tipoDte,
      d.folio,
      d.contraparte.rut ?? '',
      d.contraparte.razonSocial,
      d.fechaEmision,
      d.vencimiento,
      d.total,
      d.saldo,
      d.diasVencido,
    ];
    return generarExcel([
      {
        nombre: 'Cobros',
        cabecera: cabPago,
        filas: pagos.filter((p) => p.sentido === 'cobro').map(filaPago),
      },
      {
        nombre: 'Pagos',
        cabecera: cabPago,
        filas: pagos.filter((p) => p.sentido === 'pago').map(filaPago),
      },
      {
        nombre: 'Gastos sin DTE',
        cabecera: [
          'Fecha',
          'Descripción',
          'Categoría',
          'Proveedor',
          'Documento',
          'Moneda',
          'Monto en moneda',
          'Monto en pesos',
          'Cuenta',
        ],
        filas: gastos.map((g) => [
          iso(g.fecha),
          g.descripcion,
          g.categoria ?? '',
          g.proveedor ?? '',
          g.documento ?? '',
          g.moneda,
          Number(g.montoMoneda),
          Number(g.monto),
          g.cuenta?.nombre ?? '',
        ]),
      },
      {
        nombre: `Por cobrar al ${fechaChile()}`,
        cabecera: cabAbierto,
        filas: cobros.data.map(filaAbierto),
      },
      {
        nombre: `Por pagar al ${fechaChile()}`,
        cabecera: cabAbierto,
        filas: porPagar.data.map(filaAbierto),
      },
    ]);
  }

  /** IVA a pagar en el horizonte: el F29 del mes anterior (si aún no vence) y el del mes en curso (estimado). */
  private async ivaPorPagar(
    emisorId: string,
    hoy: string,
    hasta: string,
    avisos: string[],
  ): Promise<Movimiento[]> {
    const periodo = periodoDe(hoy);
    const salida: Movimiento[] = [];
    for (const [p, estimado] of [
      [periodoMas(periodo, -1), false],
      [periodo, true],
    ] as const) {
      try {
        const c = await this.registro.iva(emisorId, p);
        if (c.totalAPagar > 0 && c.fechaPago >= hoy && c.fechaPago <= hasta) {
          salida.push({
            fecha: c.fechaPago,
            monto: c.totalAPagar,
            categoria: 'iva',
            concepto: `F29 de ${p}${estimado ? ' (con lo emitido y recibido hasta hoy)' : ''}`,
            estimado,
          });
        }
      } catch {
        avisos.push(`No se pudo calcular el IVA de ${p}: no entra en la proyección.`);
      }
    }
    return salida;
  }

  /**
   * Resultado aproximado: ventas netas (neto + exento, menos notas de crédito) menos compras netas
   * y gastos sin DTE. Sin costo de ventas ni contabilidad: es una referencia, no un estado de resultados.
   */
  private async resultado(emisor: { id: string; ambiente: string }, desde: string, hasta: string) {
    const ambiente = emisor.ambiente as 'certificacion' | 'produccion';
    const fechaEmision = { gte: dia(desde), lte: dia(hasta) };
    const [ventas, compras, gastos] = await Promise.all([
      this.prisma.cliente.dte.groupBy({
        by: ['tipoDte'],
        where: {
          emisorId: emisor.id,
          ambiente,
          tipoDte: { in: [...VENTAS, 61] },
          estado: { notIn: [...ESTADOS_FUERA] },
          fechaEmision,
        },
        _sum: { montoNeto: true, montoExento: true },
      }),
      this.prisma.cliente.dteRecibido.groupBy({
        by: ['tipoDte'],
        where: {
          emisorId: emisor.id,
          ambiente,
          tipoDte: { in: [...COMPRAS, 61] },
          estado: { not: 'reclamado' },
          fechaEmision,
        },
        _sum: { montoNeto: true, montoExento: true },
      }),
      this.prisma.cliente.gasto.aggregate({
        where: { emisorId: emisor.id, fecha: fechaEmision },
        _sum: { monto: true },
      }),
    ]);
    const neto = (
      filas: Array<{
        tipoDte: number;
        _sum: { montoNeto: bigint | null; montoExento: bigint | null };
      }>,
    ) =>
      filas.reduce(
        (s, f) =>
          s +
          (f.tipoDte === 61 ? -1 : 1) *
            (Number(f._sum.montoNeto ?? 0) + Number(f._sum.montoExento ?? 0)),
        0,
      );
    const v = neto(ventas);
    const c = neto(compras);
    const g = Number(gastos._sum.monto ?? 0);
    return { desde, hasta, ventas: v, compras: c, gastos: g, resultado: v - c - g };
  }
}
