import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import {
  Prisma,
  type Dte,
  type DteItem,
  type DteReferencia,
  type Emisor,
} from '@emite-dte/database';
import {
  calcularTotales,
  construirSobre,
  emitirDte,
  fechaChile,
  type DatosTransporte,
  type DocumentoDte,
  type Receptor,
} from '@emite-dte/dte-core';
import {
  TIPOS_BOLETA,
  formatearRut,
  type CodigoReferencia,
  type ResultadoTotales,
  type FormaPago,
  type TipoDte,
} from '@emite-dte/shared';
import { actorActual, concedido, condicionEmisor, exigirEmisor } from '../auth/contexto';
import { ColaService, PrismaService } from '../comun/comun.module';
import { escribirCsv, fechaCsv, numeroCsvSalida } from '../comun/csv';
import { argsPagina, pagina, type Pagina, type Paginacion } from '../comun/paginacion';
import { EmisoresService } from '../emisores/emisores.service';
import { EmpresasService } from '../empresas/empresas.service';
import { FoliosService } from '../folios/folios.service';
import { ProductosService, type ItemResuelto } from '../productos/productos.service';
import { WebhooksService } from '../webhooks/webhooks.module';
import { unidadSiiAlEmitir } from '../documentos/documentos.service';
import { PlantillasService } from '../documentos/plantillas.module';
import { InventarioService } from '../inventario/inventario.service';
import type { DatosDte, DatosEdicion, FiltroDtes } from './dtes.schemas';
import { planEdicion } from './edicion';
import type { Ejecucion } from './idempotencia';

type DteCompleto = Dte & { items: DteItem[]; referencias: DteReferencia[] };

/** Columnas del listado: todo menos los XML, que pesan. */
const COLUMNAS_LISTADO = {
  id: true,
  emisorId: true,
  ambiente: true,
  origen: true,
  tipoDte: true,
  folio: true,
  fechaEmision: true,
  fechaVencimiento: true,
  formaPago: true,
  receptorId: true,
  receptorSnapshot: true,
  montoNeto: true,
  montoExento: true,
  iva: true,
  montoTotal: true,
  estado: true,
  estadoSii: true,
  estadoSiiDetalle: true,
  trackId: true,
  enviadoReceptorEn: true,
  createdAt: true,
} satisfies Prisma.DteSelect;

/**
 * Lo que el SII informa del cliente en el Registro de Ventas: acuse de recibo o reclamo. Sólo se
 * conoce tras cargar el Registro del período; mientras tanto va en null.
 */
export interface RespuestaCliente {
  acuseReciboEn: Date | null;
  reclamadoEn: Date | null;
}

export type DteListado = Prisma.DteGetPayload<{ select: typeof COLUMNAS_LISTADO }> &
  RespuestaCliente;

export interface ResumenDtes {
  documentos: number;
  porTipo: Record<string, number>;
  montoNeto: number;
  montoExento: number;
  iva: number;
  montoTotal: number;
}

/** Primer y último día de un mes AAAA-MM. */
function rangoDelMes(periodo: string): [string, string] {
  const [a, m] = periodo.split('-').map(Number);
  const ultimo = new Date(Date.UTC(a!, m!, 0)).getUTCDate();
  return [`${periodo}-01`, `${periodo}-${String(ultimo).padStart(2, '0')}`];
}

@Injectable()
export class DtesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cola: ColaService,
    private readonly emisores: EmisoresService,
    private readonly folios: FoliosService,
    private readonly empresas: EmpresasService,
    private readonly productos: ProductosService,
    private readonly webhooks: WebhooksService,
    private readonly plantillas: PlantillasService,
    private readonly inventario: InventarioService,
  ) {}

  /** Condición de un filtro del listado, compartida por el listado, el resumen y el CSV. */
  private condicion(filtro: FiltroDtes): Prisma.DteWhereInput {
    const [desde, hasta] = filtro.periodo
      ? rangoDelMes(filtro.periodo)
      : [filtro.desde, filtro.hasta];
    const emisorId = condicionEmisor(filtro.emisorId);
    return {
      ...(emisorId ? { emisorId } : {}),
      ...(filtro.tipo ? { tipoDte: filtro.tipo } : {}),
      ...(filtro.origen ? { origen: filtro.origen } : {}),
      // Sin filtro de estado no aparecen los borradores descartados.
      estado: filtro.estado
        ? { in: filtro.estado.split(',') as Array<Dte['estado']> }
        : { not: 'descartado' },
      ...(filtro.receptor_id ? { receptorId: filtro.receptor_id } : {}),
      ...(filtro.folio ? { folio: filtro.folio } : {}),
      ...(desde || hasta
        ? {
            fechaEmision: {
              ...(desde ? { gte: new Date(`${desde}T00:00:00Z`) } : {}),
              ...(hasta ? { lte: new Date(`${hasta}T00:00:00Z`) } : {}),
            },
          }
        : {}),
      ...(filtro.vence_desde || filtro.vence_hasta
        ? {
            fechaVencimiento: {
              ...(filtro.vence_desde ? { gte: new Date(`${filtro.vence_desde}T00:00:00Z`) } : {}),
              ...(filtro.vence_hasta ? { lte: new Date(`${filtro.vence_hasta}T00:00:00Z`) } : {}),
            },
          }
        : {}),
      ...(filtro.monto_min !== undefined || filtro.monto_max !== undefined
        ? {
            montoTotal: {
              ...(filtro.monto_min !== undefined
                ? { gte: BigInt(Math.round(filtro.monto_min)) }
                : {}),
              ...(filtro.monto_max !== undefined
                ? { lte: BigInt(Math.round(filtro.monto_max)) }
                : {}),
            },
          }
        : {}),
      ...(filtro.producto
        ? {
            items: {
              some: {
                OR: [
                  { codigo: { contains: filtro.producto, mode: 'insensitive' } },
                  { nombre: { contains: filtro.producto, mode: 'insensitive' } },
                ],
              },
            },
          }
        : {}),
      ...(filtro.creado_por ? { createdById: filtro.creado_por } : {}),
      ...(filtro.correo
        ? { enviadoReceptorEn: filtro.correo === 'si' ? { not: null } : null }
        : {}),
      ...(filtro.forma_pago ? { formaPago: filtro.forma_pago } : {}),
      ...(filtro.ref_tipo || filtro.ref_folio
        ? {
            referencias: {
              some: {
                ...(filtro.ref_tipo ? { tipoDocRef: filtro.ref_tipo.toUpperCase() } : {}),
                ...(filtro.ref_folio ? { folioRef: filtro.ref_folio } : {}),
              },
            },
          }
        : {}),
      ...(filtro.cotizacion_id ? { cotizacionId: filtro.cotizacion_id } : {}),
      ...(filtro.q ? filtroReceptor(filtro.q) : {}),
    };
  }

  private orden(filtro: FiltroDtes): Prisma.DteOrderByWithRelationInput[] {
    const d: Prisma.SortOrder = filtro.direccion;
    const por: Record<FiltroDtes['orden'], Prisma.DteOrderByWithRelationInput[]> = {
      // Por fecha de emisión: el historial importado se intercala donde corresponde.
      fecha: [{ fechaEmision: d }, { createdAt: d }],
      folio: [{ tipoDte: 'asc' }, { folio: d }],
      tipo: [{ tipoDte: d }, { fechaEmision: 'desc' }],
      receptor: [{ receptor: { razonSocial: d } }, { fechaEmision: 'desc' }],
      total: [{ montoTotal: d }],
      estado: [{ estado: d }, { fechaEmision: 'desc' }],
      creado: [{ createdAt: d }],
      vencimiento: [{ fechaVencimiento: { sort: d, nulls: 'last' } }, { fechaEmision: 'desc' }],
    };
    return [...por[filtro.orden], { id: 'desc' }];
  }

  /** Listado paginado; por omisión, fecha de emisión más reciente primero. `estado` acepta varios separados por coma. */
  async listar(filtro: FiltroDtes, paginacion: Paginacion): Promise<Pagina<DteListado>> {
    const filas = await this.prisma.cliente.dte.findMany({
      where: this.condicion(filtro),
      select: COLUMNAS_LISTADO,
      orderBy: this.orden(filtro),
      ...argsPagina(paginacion),
    });
    return pagina(await this.conRespuestaCliente(filas), paginacion);
  }

  /**
   * Guías de despacho emitidas a un cliente (traslados que son o serán venta: indicador 1, 2 o 3)
   * que ninguna factura del mismo ambiente cita aún. Una factura en borrador también cuenta como
   * citándola: así no se factura dos veces mientras se prepara. Las más antiguas primero.
   */
  async guiasPorFacturar(emisorId: string, receptorId: string): Promise<DteListado[]> {
    const emisor = await this.emisores.obtener(emisorId);
    const guias = await this.prisma.cliente.dte.findMany({
      where: {
        emisorId,
        receptorId,
        ambiente: emisor.ambiente,
        tipoDte: 52,
        folio: { not: null },
        indTraslado: { in: [1, 2, 3] },
        estado: { in: ['emitido', 'enviado_sii', 'aceptado', 'aceptado_reparos', 'importado'] },
      },
      select: COLUMNAS_LISTADO,
      orderBy: [{ fechaEmision: 'asc' }, { folio: 'asc' }],
      take: 200,
    });
    if (guias.length === 0) return [];
    const citadas = await this.prisma.cliente.dteReferencia.findMany({
      where: {
        tipoDocRef: '52',
        folioRef: { in: guias.map((g) => String(g.folio)) },
        dte: {
          emisorId,
          ambiente: emisor.ambiente,
          tipoDte: { in: [33, 34] },
          estado: { notIn: ['descartado', 'rechazado', 'anulado', 'folio_anulado'] },
        },
      },
      select: { folioRef: true },
    });
    const facturadas = new Set(citadas.map((c) => c.folioRef));
    return this.conRespuestaCliente(guias.filter((g) => !facturadas.has(String(g.folio))));
  }

  /** Agrega el acuse de recibo o el reclamo del cliente según el Registro de Ventas del SII. */
  private async conRespuestaCliente<
    T extends { emisorId: string; ambiente: string; tipoDte: number; folio: number | null },
  >(filas: T[]): Promise<Array<T & RespuestaCliente>> {
    // El Registro sólo existe en producción: un folio de certificación no se cruza con él.
    const buscables = filas.filter((f) => f.ambiente === 'produccion' && f.folio !== null);
    const registro =
      buscables.length === 0
        ? []
        : await this.prisma.cliente.rcvDocumento.findMany({
            where: {
              operacion: 'ventas',
              emisorId: { in: [...new Set(buscables.map((f) => f.emisorId))] },
              tipoDte: { in: [...new Set(buscables.map((f) => f.tipoDte))] },
              folio: { in: buscables.map((f) => f.folio!) },
              OR: [{ fechaAcuse: { not: null } }, { fechaReclamo: { not: null } }],
            },
            select: {
              emisorId: true,
              tipoDte: true,
              folio: true,
              fechaAcuse: true,
              fechaReclamo: true,
            },
          });
    const porClave = new Map(registro.map((r) => [`${r.emisorId}:${r.tipoDte}:${r.folio}`, r]));
    return filas.map((f) => {
      const r =
        f.ambiente === 'produccion'
          ? porClave.get(`${f.emisorId}:${f.tipoDte}:${f.folio}`)
          : undefined;
      return { ...f, acuseReciboEn: r?.fechaAcuse ?? null, reclamadoEn: r?.fechaReclamo ?? null };
    });
  }

  /** Totales de lo filtrado: las notas de crédito restan y las de débito suman. */
  async resumen(filtro: FiltroDtes): Promise<ResumenDtes> {
    const grupos = await this.prisma.cliente.dte.groupBy({
      by: ['tipoDte'],
      where: this.condicion(filtro),
      _count: { _all: true },
      _sum: { montoNeto: true, montoExento: true, iva: true, montoTotal: true },
    });
    const r: ResumenDtes = {
      documentos: 0,
      porTipo: {},
      montoNeto: 0,
      montoExento: 0,
      iva: 0,
      montoTotal: 0,
    };
    for (const g of grupos) {
      const signo = g.tipoDte === 61 ? -1 : 1;
      r.documentos += g._count._all;
      r.porTipo[String(g.tipoDte)] = g._count._all;
      r.montoNeto += signo * Number(g._sum.montoNeto ?? 0);
      r.montoExento += signo * Number(g._sum.montoExento ?? 0);
      r.iva += signo * Number(g._sum.iva ?? 0);
      r.montoTotal += signo * Number(g._sum.montoTotal ?? 0);
    }
    return r;
  }

  /** CSV de lo filtrado (hasta 20.000 filas), con el mismo orden que el listado. */
  async exportarCsv(filtro: FiltroDtes): Promise<Buffer> {
    const filas = await this.prisma.cliente.dte.findMany({
      where: this.condicion(filtro),
      select: {
        ...COLUMNAS_LISTADO,
        cotizacion: { select: { numero: true } },
        referencias: { select: { tipoDocRef: true, folioRef: true } },
      },
      orderBy: this.orden(filtro),
      take: 20_000,
    });
    const cabecera = [
      'tipo',
      'folio',
      'fecha_emision',
      'vencimiento',
      'forma_pago',
      'rut_receptor',
      'razon_social',
      'neto',
      'exento',
      'iva',
      'total',
      'estado',
      'estado_sii',
      'track_id',
      'correo_enviado',
      'origen',
      'cotizacion',
      'referencias',
    ];
    return escribirCsv(
      cabecera,
      filas.map((f) => {
        const r = f.receptorSnapshot as { rut?: string; razonSocial?: string };
        return [
          String(f.tipoDte),
          f.folio === null ? '' : String(f.folio),
          fechaCsv(f.fechaEmision),
          fechaCsv(f.fechaVencimiento),
          String(f.formaPago),
          r.rut ?? '',
          r.razonSocial ?? '',
          numeroCsvSalida(f.montoNeto),
          numeroCsvSalida(f.montoExento),
          numeroCsvSalida(f.iva),
          numeroCsvSalida(f.montoTotal),
          f.estado,
          f.estadoSii ?? '',
          f.trackId ?? '',
          f.enviadoReceptorEn ? f.enviadoReceptorEn.toISOString() : '',
          f.origen,
          f.cotizacion ? String(f.cotizacion.numero) : '',
          f.referencias.map((x) => `${x.tipoDocRef} ${x.folioRef}`).join(' | '),
        ];
      }),
    );
  }

  /** Detalle para la API: sin los XML (van por /xml), con los envíos al SII. */
  async detalle(id: string) {
    const dte = await this.prisma.cliente.dte.findUnique({
      where: { id },
      include: {
        items: { orderBy: { nroLinea: 'asc' } },
        referencias: { orderBy: { nroLinea: 'asc' } },
        cotizacion: { select: { id: true, numero: true } },
        envios: {
          include: {
            envio: {
              select: {
                id: true,
                trackId: true,
                estado: true,
                intentos: true,
                ultimoError: true,
                enviadoEn: true,
                resueltoEn: true,
                createdAt: true,
              },
            },
          },
        },
      },
    });
    if (!dte) throw new NotFoundException(`DTE ${id} no existe`);
    exigirEmisor(dte.emisorId);
    const { xmlDte, xmlSobreSii, xmlSobreCliente, ted, ...sinXml } = dte;
    const [resto] = await this.conRespuestaCliente([sinXml]);
    return {
      ...resto!,
      emitido: xmlDte !== null,
      tieneSobreSii: xmlSobreSii !== null,
      tieneSobreCliente: xmlSobreCliente !== null,
      tieneTed: ted !== null,
      descuentoGlobalPct:
        resto!.descuentoGlobalPct === null ? null : Number(resto!.descuentoGlobalPct),
      tasaIva: Number(resto!.tasaIva),
      items: resto!.items.map((i) => ({
        ...i,
        cantidad: Number(i.cantidad),
        precioUnitario: Number(i.precioUnitario),
        descuentoPct: i.descuentoPct === null ? null : Number(i.descuentoPct),
      })),
      envios: resto!.envios.map((e) => ({ ...e.envio, estadoDte: e.estadoDte, glosa: e.glosa })),
    };
  }

  async obtener(id: string): Promise<DteCompleto> {
    const dte = await this.prisma.cliente.dte.findUnique({
      where: { id },
      include: {
        items: { orderBy: { nroLinea: 'asc' } },
        referencias: { orderBy: { nroLinea: 'asc' } },
      },
    });
    if (!dte) throw new NotFoundException(`DTE ${id} no existe`);
    exigirEmisor(dte.emisorId);
    return dte;
  }

  async eventos(id: string) {
    await this.obtener(id);
    return this.prisma.cliente.dteEvento.findMany({
      where: { dteId: id },
      orderBy: { ocurridoEn: 'asc' },
    });
  }

  /**
   * Crea un borrador con totales calculados; si `emitir`, lo emite en seguida. Con `idempotencia`,
   * el borrador queda atado a la clave apenas existe: si la emisión falla, el reintento con la
   * misma clave retoma ese borrador en vez de crear otro.
   */
  async crear(datos: DatosDte, idempotencia?: Ejecucion): Promise<DteCompleto> {
    // `emitir: true` firma y envía al SII: exige lo mismo que POST /dtes/:id/emitir.
    if (datos.emitir) exigirPermisoEmitir();
    if (idempotencia?.dteIdPrevio) return this.retomar(idempotencia.dteIdPrevio, datos.emitir);
    const emisor = await this.emisores.obtener(datos.emisorId);
    const tipo = datos.tipoDte as TipoDte;
    const { empresa, snapshot: receptor } = await this.empresas.receptorParaDte(
      emisor.id,
      datos.receptor,
      tipo,
    );
    const items = await this.productos.resolverItems(emisor.id, datos.items);
    const calculo = calcularTotales(items, {
      descuentoGlobalPorcentaje: datos.descuentoGlobalPorcentaje,
    });

    // Condición de pago del cliente cuando el llamador no la indica (la guía no lleva forma de pago).
    const fechaEmision = datos.fechaEmision ?? fechaChile();
    const formaPago =
      datos.formaPago ?? (tipo !== 52 && empresa.condicionPago === 'credito' ? 2 : 1);
    const fechaVencimiento =
      datos.fechaVencimiento ??
      (formaPago === 2 && empresa.diasCredito > 0
        ? sumarDias(fechaEmision, empresa.diasCredito)
        : undefined);

    const creado = await this.prisma.cliente.dte.create({
      data: {
        emisorId: emisor.id,
        ambiente: emisor.ambiente,
        tipoDte: datos.tipoDte,
        fechaEmision: new Date(`${fechaEmision}T00:00:00Z`),
        fechaVencimiento: fechaVencimiento ? new Date(`${fechaVencimiento}T00:00:00Z`) : null,
        formaPago,
        receptorId: empresa.id,
        receptorSnapshot: receptor as unknown as Prisma.InputJsonValue,
        montoNeto: BigInt(calculo.totales.neto),
        montoExento: BigInt(calculo.totales.exento),
        iva: BigInt(calculo.totales.iva),
        montoTotal: BigInt(calculo.totales.total),
        descuentoGlobalPct: datos.descuentoGlobalPorcentaje,
        descuentoGlobalMonto: datos.descuentoGlobalPorcentaje
          ? BigInt(calculo.descuentoGlobalMonto)
          : null,
        indTraslado: datos.guia?.indTraslado,
        tipoDespacho: datos.guia?.tipoDespacho,
        ...(datos.transporte
          ? { transporte: datos.transporte as unknown as Prisma.InputJsonValue }
          : {}),
        observaciones: datos.observaciones,
        devuelveStock: datos.tipoDte === 61 && datos.devolucionStock === true,
        estado: 'borrador',
        items: { create: filasItems(items, calculo) },
        referencias: { create: filasReferencias(datos.referencias ?? []) },
        createdByTipo: actorActual().actorTipo,
        createdById: actorActual().actorId,
        eventos: { create: { tipo: 'creado', ...actorActual(), payload: { origen: 'api' } } },
      },
      include: { items: true, referencias: true },
    });
    await idempotencia?.vincular(creado.id);

    return datos.emitir ? this.emitir(creado.id) : creado;
  }

  /**
   * Edita un borrador (PATCH): lo que viene reemplaza, `null` limpia, `items` y `referencias`
   * reemplazan la lista. Los totales se recalculan siempre. Sólo en estado borrador: la fila se
   * bloquea para que una emisión simultánea no firme el contenido viejo ni el nuevo a medias.
   */
  async editar(id: string, datos: DatosEdicion): Promise<DteCompleto> {
    const actual = await this.obtener(id);
    exigirBorrador(actual.estado);
    if (datos.emisorId && datos.emisorId !== actual.emisorId) {
      throw new BadRequestException({
        error: { code: 'EMISOR_DISTINTO', message: 'Un borrador no cambia de emisor' },
      });
    }
    const plan = planEdicion(actual, datos);
    const tipo = plan.tipoDte as TipoDte;
    const receptor = datos.receptor
      ? await this.empresas.receptorParaDte(actual.emisorId, datos.receptor, tipo)
      : null;
    const snapshot = (receptor?.snapshot ?? actual.receptorSnapshot) as unknown as Receptor;
    if (!receptor && !TIPOS_BOLETA.includes(tipo)) {
      const faltan = (['giro', 'direccion', 'comuna'] as const).filter((c) => !snapshot[c]);
      if (faltan.length > 0) {
        throw new BadRequestException({
          error: {
            code: 'RECEPTOR_INCOMPLETO',
            message: `Al receptor ${snapshot.rut} le falta: ${faltan.join(', ')}`,
            details: faltan,
          },
        });
      }
    }
    const items = await this.productos.resolverItems(actual.emisorId, plan.items);
    const calculo = calcularTotales(items, {
      descuentoGlobalPorcentaje: plan.descuentoGlobalPorcentaje,
    });

    await this.prisma.cliente.$transaction(async (tx) => {
      const [fila] = await tx.$queryRaw<Array<{ estado: string }>>`
        SELECT estado::text AS estado FROM dtes WHERE id = ${id}::uuid FOR UPDATE`;
      exigirBorrador(fila?.estado ?? 'desconocido');
      await tx.dteItem.deleteMany({ where: { dteId: id } });
      await tx.dteReferencia.deleteMany({ where: { dteId: id } });
      await tx.dte.update({
        where: { id },
        data: {
          tipoDte: tipo,
          fechaEmision: new Date(`${plan.fechaEmision}T00:00:00Z`),
          fechaVencimiento: plan.fechaVencimiento
            ? new Date(`${plan.fechaVencimiento}T00:00:00Z`)
            : null,
          formaPago: plan.formaPago,
          ...(receptor
            ? {
                receptorId: receptor.empresa.id,
                receptorSnapshot: receptor.snapshot as unknown as Prisma.InputJsonValue,
              }
            : {}),
          montoNeto: BigInt(calculo.totales.neto),
          montoExento: BigInt(calculo.totales.exento),
          iva: BigInt(calculo.totales.iva),
          montoTotal: BigInt(calculo.totales.total),
          descuentoGlobalPct: plan.descuentoGlobalPorcentaje ?? null,
          descuentoGlobalMonto: plan.descuentoGlobalPorcentaje
            ? BigInt(calculo.descuentoGlobalMonto)
            : null,
          indTraslado: plan.guia?.indTraslado ?? null,
          tipoDespacho: plan.guia?.tipoDespacho ?? null,
          transporte: plan.transporte
            ? (plan.transporte as unknown as Prisma.InputJsonValue)
            : Prisma.DbNull,
          observaciones: plan.observaciones,
          devuelveStock: tipo === 61 && (datos.devolucionStock ?? actual.devuelveStock) === true,
          items: { create: filasItems(items, calculo) },
          referencias: { create: filasReferencias(plan.referencias) },
        },
      });
      await tx.dteEvento.create({
        data: {
          dteId: id,
          tipo: 'editado',
          ...actorActual(),
          payload: {
            campos: plan.campos,
            totalAntes: Number(actual.montoTotal),
            totalDespues: calculo.totales.total,
          },
        },
      });
    });
    return this.obtener(id);
  }

  /**
   * Descarta un borrador. No se borra: nunca se firmó, pero queda con su historial y su clave de
   * idempotencia (un reintento del `POST /dtes` que lo creó no crea otro). Un descartado no se
   * edita ni se emite y no aparece en el listado salvo que se pida `estado=descartado`.
   */
  async descartar(id: string, motivo?: string): Promise<DteCompleto> {
    await this.obtener(id);
    await this.prisma.cliente.$transaction(async (tx) => {
      const [fila] = await tx.$queryRaw<Array<{ estado: string }>>`
        SELECT estado::text AS estado FROM dtes WHERE id = ${id}::uuid FOR UPDATE`;
      exigirBorrador(fila?.estado ?? 'desconocido');
      await tx.dte.update({ where: { id }, data: { estado: 'descartado' } });
      await tx.dteEvento.create({
        data: {
          dteId: id,
          tipo: 'descartado',
          ...actorActual(),
          payload: { motivo: motivo ?? null },
        },
      });
    });
    return this.obtener(id);
  }

  /** Reintento de un `POST /dtes` que alcanzó a crear el borrador: se emite si faltaba. */
  private async retomar(id: string, emitir: boolean): Promise<DteCompleto> {
    const dte = await this.obtener(id);
    return emitir && dte.estado === 'borrador' ? this.emitir(id) : dte;
  }

  /**
   * Asigna folio, timbra y firma dentro de una transacción; el envío al SII queda encolado.
   * Es la única ruta que consume folios.
   */
  async emitir(id: string): Promise<DteCompleto> {
    const dte = await this.obtener(id);
    if (dte.estado !== 'borrador') {
      throw new ConflictException({
        error: { code: 'DTE_INMUTABLE', message: `El DTE está en estado ${dte.estado}` },
      });
    }
    const emisor = await this.emisores.obtener(dte.emisorId);
    const cert = await this.emisores.certificadoActivo(emisor.id);
    // Antes de consumir un folio: un documento que no cabe en una hoja no se puede corregir después.
    await this.plantillas.verificarQueCabe(emisor, dte.tipoDte, {
      items: dte.items.map((i) => ({ nombre: i.nombre, descripcion: i.descripcion })),
      referencias: dte.referencias.length,
      descuentoGlobal: dte.descuentoGlobalPct !== null || dte.descuentoGlobalMonto !== null,
    });

    const emitido = await this.prisma.cliente.$transaction(
      async (tx) => {
        // Dos emisiones simultáneas del mismo borrador (doble clic, dos claves distintas) no deben
        // consumir dos folios: la fila queda bloqueada y se vuelve a mirar su estado.
        const [actual] = await tx.$queryRaw<Array<{ estado: string }>>`
          SELECT estado::text AS estado FROM dtes WHERE id = ${dte.id}::uuid FOR UPDATE`;
        if (actual?.estado !== 'borrador') {
          throw new ConflictException({
            error: { code: 'DTE_INMUTABLE', message: `El DTE está en estado ${actual?.estado}` },
          });
        }
        // Con la fila bloqueada se vuelve a leer: una edición confirmada entre la lectura de
        // arriba y el bloqueo debe quedar firmada, no el contenido anterior.
        const vigente = await tx.dte.findUniqueOrThrow({
          where: { id: dte.id },
          include: {
            items: { orderBy: { nroLinea: 'asc' } },
            referencias: { orderBy: { nroLinea: 'asc' } },
          },
        });
        const { folio, cafId } = await this.folios.asignarFolio(
          tx,
          emisor.id,
          emisor.ambiente,
          vigente.tipoDte,
        );
        const caf = await this.folios.cafDescifrado(tx, cafId);
        // El código de barras del catálogo va como segundo CdgItem.
        const conBarras = await tx.producto.findMany({
          where: {
            id: { in: vigente.items.flatMap((i) => (i.productoId ? [i.productoId] : [])) },
            codigoBarras: { not: null },
          },
          select: { id: true, codigoBarras: true },
        });
        const barras = new Map(conBarras.map((p) => [p.id, p.codigoBarras!]));
        const documento = aDocumento(vigente, emisor, folio, barras);
        const resultado = emitirDte(documento, caf, cert);
        const resolucion = { numero: emisor.nroResolucion, fecha: aFecha(emisor.fechaResolucion) };
        const sobreSii = construirSobre([resultado], cert, {
          rutEmisor: emisor.rut,
          rutEnvia: cert.rut,
          resolucion,
        });
        const sobreCliente = construirSobre([resultado], cert, {
          rutEmisor: emisor.rut,
          rutEnvia: cert.rut,
          rutReceptor: documento.receptor.rut,
          resolucion,
        });

        await tx.folioAsignado.updateMany({
          where: { cafId, folio, dteId: null },
          data: { dteId: dte.id },
        });
        await tx.dteEvento.create({
          data: {
            dteId: dte.id,
            tipo: 'emitido',
            ...actorActual(),
            payload: {
              folio,
              total: resultado.firmado.totales.total,
              firmadoEn: resultado.firmado.firmadoEn,
            },
          },
        });
        // El stock se mueve al emitir, no al aceptar el SII: la emisión no espera al SII (ADR-026).
        await this.inventario.alEmitir(tx, vigente);
        return tx.dte.update({
          where: { id: dte.id },
          data: {
            folio,
            estado: 'emitido',
            xmlDte: resultado.firmado.xml,
            xmlSobreSii: sobreSii,
            xmlSobreCliente: sobreCliente,
            xmlSha256: createHash('sha256').update(resultado.firmado.xml, 'latin1').digest('hex'),
            ted: resultado.firmado.ted,
            // El recuadro rojo lleva la unidad del domicilio de hoy: si la empresa se muda, este
            // documento la conserva.
            oficinaSii: unidadSiiAlEmitir(emisor),
          },
          include: { items: true, referencias: true },
        });
      },
      { timeout: 30_000 },
    );

    await this.cola.encolarEnvio(emitido.id);
    await this.cola.encolarPdf(emitido.id);
    await this.prisma.cliente.dteEvento.create({
      data: {
        dteId: emitido.id,
        tipo: 'encolado',
        ...actorActual(),
        payload: { cola: 'enviar_sii' },
      },
    });
    await this.webhooks.notificarDte(emitido.id, 'dte.emitido');
    return emitido;
  }

  /** Reenvío manual del correo al receptor (siempre envía, aunque ya se haya enviado). */
  async encolarCorreo(id: string, para?: string[]): Promise<void> {
    const dte = await this.obtener(id);
    rechazarImportado(dte);
    if (!dte.xmlSobreCliente) {
      throw new ConflictException({
        error: { code: 'DTE_NO_EMITIDO', message: 'El documento todavía no está emitido' },
      });
    }
    await this.cola.encolarCorreo({ dteId: id, para, forzar: true });
  }

  /** Vuelve a encolar el envío de un documento emitido o rechazado (corrección o contingencia). */
  async reenviar(id: string): Promise<void> {
    const dte = await this.obtener(id);
    rechazarImportado(dte);
    if (!dte.xmlSobreSii || !['emitido', 'rechazado', 'enviado_sii'].includes(dte.estado)) {
      throw new ConflictException({
        error: { code: 'NO_REENVIABLE', message: `Estado ${dte.estado}` },
      });
    }
    await this.cola.encolarEnvio(dte.id);
    await this.prisma.cliente.dteEvento.create({
      data: {
        dteId: dte.id,
        tipo: 'encolado',
        ...actorActual(),
        payload: { cola: 'enviar_sii', reenvio: true },
      },
    });
  }
}

/** Sólo un borrador se edita o se descarta; lo emitido es inmutable. */
function exigirBorrador(estado: string): void {
  if (estado !== 'borrador') {
    throw new ConflictException({
      error: { code: 'DTE_INMUTABLE', message: `El DTE está en estado ${estado}` },
    });
  }
}

function filasItems(items: ItemResuelto[], calculo: ResultadoTotales) {
  return items.map((item, i) => ({
    nroLinea: i + 1,
    productoId: item.productoId,
    codigo: item.codigo,
    nombre: item.nombre,
    descripcion: item.descripcion,
    cantidad: item.cantidad,
    unidad: item.unidad,
    precioUnitario: item.precioUnitario,
    descuentoPct: item.descuentoPorcentaje,
    descuentoMonto:
      calculo.lineas[i]!.descuentoMonto > 0 ? BigInt(calculo.lineas[i]!.descuentoMonto) : null,
    monto: BigInt(calculo.lineas[i]!.monto),
    exento: item.exento ?? false,
  }));
}

function filasReferencias(referencias: NonNullable<DatosDte['referencias']>) {
  return referencias.map((ref, i) => ({
    nroLinea: i + 1,
    tipoDocRef: ref.tipoDocumento,
    folioRef: ref.folio,
    fechaRef: new Date(`${ref.fecha}T00:00:00Z`),
    codigoRef: ref.codigo,
    razon: ref.razon,
  }));
}

/** El historial importado sólo se consulta: ni correo ni envío al SII desde aquí (ADR-016). */
function rechazarImportado(dte: Dte): void {
  if (dte.origen !== 'propio') {
    throw new ConflictException({
      error: {
        code: 'DTE_IMPORTADO',
        message: `Documento importado desde ${dte.origen}: no se envía al SII ni por correo desde aquí`,
      },
    });
  }
}

function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** `q` del listado: un RUT (con o sin puntos) busca por RUT del receptor; otro texto, por razón social. */
function filtroReceptor(q: string): Prisma.DteWhereInput {
  if (/^[\d.]{3,}(-[\dkK])?$/.test(q)) {
    const cuerpo = q.replace(/-.*$/, '').replace(/\./g, '');
    return { receptorSnapshot: { path: ['rut'], string_starts_with: cuerpo } };
  }
  // Por el catálogo (sin distinguir mayúsculas) o por el snapshot, que cubre documentos sin receptorId.
  return {
    OR: [
      { receptor: { razonSocial: { contains: q, mode: 'insensitive' } } },
      { receptorSnapshot: { path: ['razonSocial'], string_contains: q } },
      { receptorSnapshot: { path: ['razonSocial'], string_contains: q.toUpperCase() } },
    ],
  };
}

function aFecha(valor: Date | null): string {
  if (!valor)
    throw new ConflictException({
      error: { code: 'EMISOR_SIN_RESOLUCION', message: 'El emisor no tiene fecha de resolución' },
    });
  return valor.toISOString().slice(0, 10);
}

/** Reconstruye el documento de negocio desde las filas; el XML sale sólo de aquí. */
function aDocumento(
  dte: DteCompleto,
  emisor: Emisor,
  folio: number,
  barras: Map<string, string> = new Map(),
): DocumentoDte {
  return {
    tipo: dte.tipoDte as TipoDte,
    folio,
    fechaEmision: dte.fechaEmision.toISOString().slice(0, 10),
    fechaVencimiento: dte.fechaVencimiento?.toISOString().slice(0, 10),
    formaPago: dte.tipoDte === 52 ? undefined : (dte.formaPago as FormaPago),
    emisor: {
      rut: emisor.rut,
      razonSocial: emisor.razonSocial,
      giro: emisor.giro,
      actecos: emisor.actecos,
      direccion: emisor.direccion,
      comuna: emisor.comuna,
      ciudad: emisor.ciudad,
      telefono: emisor.telefono ?? undefined,
      correo: emisor.email ?? undefined,
    },
    receptor: dte.receptorSnapshot as unknown as Receptor,
    items: dte.items.map((item) => ({
      codigo: item.codigo ?? undefined,
      codigoBarras: item.productoId ? barras.get(item.productoId) : undefined,
      nombre: item.nombre,
      descripcion: item.descripcion ?? undefined,
      cantidad: Number(item.cantidad),
      unidad: item.unidad ?? undefined,
      precioUnitario: Number(item.precioUnitario),
      descuentoPorcentaje: item.descuentoPct === null ? undefined : Number(item.descuentoPct),
      descuentoMonto: item.descuentoMonto === null ? undefined : Number(item.descuentoMonto),
      exento: item.exento,
    })),
    referencias: dte.referencias.map((ref) => ({
      tipoDocumento: ref.tipoDocRef,
      folio: ref.folioRef,
      fecha: ref.fechaRef.toISOString().slice(0, 10),
      codigo: (ref.codigoRef ?? undefined) as CodigoReferencia | undefined,
      razon: ref.razon ?? undefined,
    })),
    descuentoGlobalPorcentaje:
      dte.descuentoGlobalPct === null ? undefined : Number(dte.descuentoGlobalPct),
    guia: dte.indTraslado
      ? {
          indTraslado: dte.indTraslado as 1,
          tipoDespacho: (dte.tipoDespacho ?? undefined) as 1 | undefined,
        }
      : undefined,
    transporte: (dte.transporte ?? undefined) as DatosTransporte | undefined,
  };
}

/** Emitir al SII es «ventas:sensible» (ADR-033), también por `POST /dtes` con `emitir: true`. */
export function exigirPermisoEmitir(): void {
  if (!concedido('ventas:sensible')) {
    throw new ForbiddenException({
      error: { code: 'SIN_PERMISO', message: 'Emitir al SII requiere el permiso ventas:sensible' },
    });
  }
}
