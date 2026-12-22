import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  type Importacion,
  type OrdenCompra,
  type OrdenCompraItem,
} from '@emite-dte/database';
import { fechaChile } from '@emite-dte/dte-core';
import { actorActual, exigirEmisor } from '../auth/contexto';
import { auditar } from '../comun/auditoria';
import { PrismaService } from '../comun/comun.module';
import { escribirCsv, fechaCsv, numeroCsvSalida } from '../comun/csv';
import { GastosService, gastoPublico } from '../gastos/gastos.service';
import { costosDeCompra } from '../inventario/calculos';
import { InventarioService } from '../inventario/inventario.service';
import type { ProveedorSnapshot } from '../ordenes-compra/ordenes-compra.service';
import {
  costear,
  ErrorCosteo,
  type GastoCosteo,
  type LineaCosteo,
  type ResultadoLinea,
} from './costeo';
import type {
  DatosEdicionImportacion,
  DatosGastoImportacion,
  DatosImportacion,
  DatosPesos,
  FiltroImportaciones,
} from './importaciones.schemas';

type Tx = Prisma.TransactionClient;
type OrdenConItems = OrdenCompra & { items: OrdenCompraItem[] };

/** Una OC entra a la carpeta mientras no esté anulada. */
const ESTADOS_NO_IMPORTABLES = ['anulada'];

/** Para cerrar el costeo, cada OC terminó de llegar o se cerró con lo que llegó. */
const ESTADOS_LISTOS = ['recibida', 'cerrada'];

/** Línea del costeo cerrado tal como queda guardada en `importaciones.costeo`. */
export interface LineaCosteada extends ResultadoLinea {
  ordenCompraItemId: string;
  ordenCompraId: string;
  numeroOrden: number;
  productoId: string | null;
  codigo: string | null;
  nombre: string;
  /** Pesos con que entró al inventario en las recepciones (costo provisional). */
  provisional: number | null;
  /** Lo que se cargó al valor del stock al cerrar. */
  ajuste: number | null;
}

/**
 * Carpetas de importación (ADR-026, etapa 3): agrupan OC a un proveedor extranjero, la DIN y los
 * gastos que se prorratean para llegar al costo final; al cerrar, ajustan el valor del inventario
 * que entró al costo provisional de las recepciones.
 */
@Injectable()
export class ImportacionesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gastos: GastosService,
    private readonly inventario: InventarioService,
  ) {}

  async listar(filtro: FiltroImportaciones) {
    exigirEmisor(filtro.emisorId);
    const numero = filtro.q && /^\d+$/.test(filtro.q) ? Number(filtro.q) : null;
    const filas = await this.prisma.cliente.importacion.findMany({
      where: {
        emisorId: filtro.emisorId,
        ...(filtro.estado ? { estado: filtro.estado } : {}),
        ...(filtro.q
          ? {
              OR: [
                ...(numero !== null && numero < 2 ** 31 ? [{ numero }] : []),
                { nombre: { contains: filtro.q, mode: 'insensitive' as const } },
                { dinNumero: { contains: filtro.q } },
              ],
            }
          : {}),
      },
      include: {
        ordenes: {
          select: { id: true, numero: true, proveedorSnapshot: true },
          orderBy: { numero: 'asc' },
        },
        gastos: { select: { monto: true } },
      },
      orderBy: [{ numero: 'desc' }],
      take: 500,
    });
    return filas.map(({ ordenes, gastos, costeo: _costeo, ...i }) => ({
      ...carpetaPublica(i),
      ordenes: ordenes.map((o) => ({
        id: o.id,
        numero: o.numero,
        proveedor: (o.proveedorSnapshot as unknown as ProveedorSnapshot).razonSocial,
      })),
      totalGastos: gastos.reduce((s, g) => s + Number(g.monto), 0),
    }));
  }

  /** Las carpetas del listado en CSV (`;`, UTF-8 con BOM): una fila por carpeta. */
  async exportarCsv(filtro: FiltroImportaciones): Promise<Buffer> {
    const carpetas = await this.listar(filtro);
    const cabecera = [
      'numero',
      'nombre',
      'estado',
      'moneda',
      'tipo_cambio',
      'din_numero',
      'din_fecha',
      'din_iva',
      'ordenes_compra',
      'proveedores',
      'total_gastos',
      'cerrada_en',
      'creada_en',
    ];
    return escribirCsv(
      cabecera,
      carpetas.map((c) => [
        String(c.numero),
        c.nombre ?? '',
        c.estado,
        c.moneda,
        numeroCsvSalida(c.tipoCambio),
        c.dinNumero ?? '',
        fechaCsv(c.dinFecha),
        numeroCsvSalida(c.dinIva),
        c.ordenes.map((o) => o.numero).join(','),
        [...new Set(c.ordenes.map((o) => o.proveedor))].join(', '),
        numeroCsvSalida(c.totalGastos),
        c.cerradaEn ? c.cerradaEn.toISOString() : '',
        c.createdAt.toISOString(),
      ]),
    );
  }

  async crear(datos: DatosImportacion) {
    exigirEmisor(datos.emisorId);
    const { ordenCompraIds, ...campos } = datos;
    const creada = await this.prisma.cliente.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM emisores WHERE id = ${datos.emisorId}::uuid FOR UPDATE`;
      const ultimo = await tx.importacion.aggregate({
        where: { emisorId: datos.emisorId },
        _max: { numero: true },
      });
      const importacion = await tx.importacion.create({
        data: {
          ...campos,
          ...fechas(campos),
          dinIva:
            campos.dinIva === undefined || campos.dinIva === null ? null : BigInt(campos.dinIva),
          numero: (ultimo._max.numero ?? 0) + 1,
          createdByTipo: actorActual().actorTipo,
          createdById: actorActual().actorId,
        },
      });
      for (const ordenId of ordenCompraIds ?? [])
        await this.agregarOrdenEn(tx, importacion, ordenId);
      await auditar(tx, 'importaciones', importacion.id, 'crear', null, importacion);
      return importacion;
    });
    return this.detalle(creada.id);
  }

  async editar(id: string, datos: DatosEdicionImportacion) {
    const antes = await this.abierta(id);
    await this.prisma.cliente.$transaction(async (tx) => {
      const despues = await tx.importacion.update({
        where: { id },
        data: {
          ...datos,
          ...fechas(datos),
          ...(datos.dinIva !== undefined
            ? { dinIva: datos.dinIva === null ? null : BigInt(datos.dinIva) }
            : {}),
        },
      });
      await auditar(tx, 'importaciones', id, 'actualizar', antes, despues);
    });
    return this.detalle(id);
  }

  /** Borra una carpeta abierta: sus OC quedan libres y los gastos sin DTE siguen existiendo. */
  async eliminar(id: string): Promise<void> {
    const antes = await this.abierta(id);
    await this.prisma.cliente.$transaction(async (tx) => {
      await tx.ordenCompra.updateMany({
        where: { importacionId: id },
        data: { importacionId: null },
      });
      await tx.importacion.delete({ where: { id } });
      await auditar(tx, 'importaciones', id, 'actualizar', antes, null);
    });
  }

  async agregarOrden(id: string, ordenCompraId: string) {
    const importacion = await this.abierta(id);
    await this.prisma.cliente.$transaction((tx) =>
      this.agregarOrdenEn(tx, importacion, ordenCompraId),
    );
    return this.detalle(id);
  }

  async quitarOrden(id: string, ordenCompraId: string) {
    await this.abierta(id);
    const directos = await this.prisma.cliente.importacionGasto.count({
      where: { importacionId: id, ordenCompraItem: { ordenCompraId } },
    });
    if (directos > 0) {
      throw new ConflictException({
        error: {
          code: 'GASTO_DIRECTO_EN_ORDEN',
          message: 'Hay gastos asignados directo a líneas de esa orden: cámbialos primero',
        },
      });
    }
    const r = await this.prisma.cliente.ordenCompra.updateMany({
      where: { id: ordenCompraId, importacionId: id },
      data: { importacionId: null },
    });
    if (r.count === 0) throw new NotFoundException(`La orden no está en la importación`);
    return this.detalle(id);
  }

  /** Peso de cada línea, para los gastos que se reparten por peso. */
  async pesos(id: string, datos: DatosPesos) {
    await this.abierta(id);
    await this.prisma.cliente.$transaction(async (tx) => {
      for (const l of datos.lineas) {
        const r = await tx.ordenCompraItem.updateMany({
          where: { id: l.ordenCompraItemId, ordenCompra: { importacionId: id } },
          data: { pesoKg: l.pesoKg },
        });
        if (r.count === 0) {
          throw new BadRequestException({
            error: {
              code: 'LINEA_NO_EXISTE',
              message: `La línea ${l.ordenCompraItemId} no es de esta importación`,
            },
          });
        }
      }
    });
    return this.detalle(id);
  }

  async agregarGasto(id: string, datos: DatosGastoImportacion) {
    const importacion = await this.abierta(id);
    await this.prisma.cliente.$transaction(async (tx) => {
      if (datos.ordenCompraItemId) {
        const linea = await tx.ordenCompraItem.count({
          where: { id: datos.ordenCompraItemId, ordenCompra: { importacionId: id } },
        });
        if (linea === 0) {
          throw new BadRequestException({
            error: { code: 'LINEA_NO_EXISTE', message: 'La línea no es de esta importación' },
          });
        }
      }
      let monto: number;
      let concepto = datos.concepto;
      let recibidoId: string | undefined;
      let gastoId: string | undefined;
      if (datos.origen === 'recibido') {
        const recibido = await tx.dteRecibido.findFirst({
          where: { id: datos.recibidoId, emisorId: importacion.emisorId },
        });
        if (!recibido) throw new NotFoundException(`Recibido ${datos.recibidoId} no existe`);
        // Una factura del agente puede cubrir dos carpetas: entre todas no pasan de su neto y exento.
        const disponible = Number(recibido.montoNeto) + Number(recibido.montoExento);
        monto = await this.asignable(tx, { recibidoId: recibido.id }, disponible, datos.monto);
        concepto ??= `${recibido.razonSocialEmisor} · folio ${recibido.folio}`;
        recibidoId = recibido.id;
      } else if (datos.origen === 'gasto') {
        const gasto = datos.gasto
          ? await this.gastos.crearEn(tx, { ...datos.gasto, emisorId: importacion.emisorId })
          : await tx.gasto.findFirst({
              where: { id: datos.gastoId, emisorId: importacion.emisorId },
            });
        if (!gasto) throw new NotFoundException(`Gasto ${datos.gastoId} no existe`);
        monto = await this.asignable(tx, { gastoId: gasto.id }, Number(gasto.monto), datos.monto);
        concepto ??= gasto.descripcion;
        gastoId = gasto.id;
      } else {
        monto = datos.monto!;
      }
      const creado = await tx.importacionGasto.create({
        data: {
          importacionId: id,
          origen: datos.origen,
          concepto: concepto!,
          monto: BigInt(monto),
          metodo: datos.metodo,
          ordenCompraItemId: datos.metodo === 'directo' ? datos.ordenCompraItemId : null,
          recibidoId,
          gastoId,
        },
      });
      await auditar(tx, 'importaciones', id, 'actualizar', null, { gasto: creado });
    });
    return this.detalle(id);
  }

  async quitarGasto(id: string, gastoId: string) {
    await this.abierta(id);
    await this.prisma.cliente.$transaction(async (tx) => {
      const gasto = await tx.importacionGasto.findFirst({
        where: { id: gastoId, importacionId: id },
      });
      if (!gasto) throw new NotFoundException(`Gasto ${gastoId} no está en la importación`);
      await tx.importacionGasto.delete({ where: { id: gastoId } });
      await auditar(tx, 'importaciones', id, 'actualizar', { gasto }, null);
    });
    return this.detalle(id);
  }

  /**
   * Cierra el costeo: con todas las OC recibidas (o cerradas con lo que llegó) y el tipo de
   * cambio de la DIN, calcula el costo final de cada línea y carga la diferencia con el costo
   * provisional al valor del stock.
   */
  async cerrar(id: string) {
    await this.abierta(id);
    await this.prisma.cliente.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM importaciones WHERE id = ${id}::uuid FOR UPDATE`;
        const importacion = await tx.importacion.findUniqueOrThrow({ where: { id } });
        if (importacion.estado !== 'abierta') throw cerrada();
        const { ordenes, gastos } = await this.contenido(tx, id);
        const pendientes = ordenes.filter((o) => !ESTADOS_LISTOS.includes(o.estado));
        if (ordenes.length === 0 || pendientes.length > 0) {
          throw new ConflictException({
            error: {
              code: 'ORDENES_PENDIENTES',
              message:
                ordenes.length === 0
                  ? 'La carpeta no tiene órdenes de compra'
                  : `Falta recibir (o cerrar) la OC ${pendientes.map((o) => o.numero).join(', ')}`,
            },
          });
        }
        const lineas = calcularCosteo(importacion, ordenes, gastos);
        const fecha = new Date(`${fechaChile()}T00:00:00Z`);
        const costeadas: LineaCosteada[] = [];
        for (const l of lineas) {
          let provisional: number | null = null;
          let ajuste: number | null = null;
          const producto = l.productoId
            ? await tx.producto.findUnique({ where: { id: l.productoId } })
            : null;
          const entradas = await tx.movimientoInventario.findMany({
            where: {
              ordenCompraItemId: l.ordenCompraItemId,
              tipo: 'entrada_compra',
              reversadoPor: null,
            },
          });
          if (producto && entradas.length > 0) {
            // Lo que entró al costo provisional, revaluado al costo final.
            const cantidad = entradas.reduce((s, m) => s + Number(m.cantidad), 0);
            provisional = round2(
              entradas.reduce((s, m) => s + Number(m.cantidad) * Number(m.costoUnitario), 0),
            );
            ajuste = round2(cantidad * l.costoUnitario - provisional);
            await this.inventario.ajustarCosto(tx, {
              emisorId: importacion.emisorId,
              productoId: entradas[0]!.productoId,
              fecha,
              valor: ajuste,
              importacionId: id,
              ordenCompraItemId: l.ordenCompraItemId,
              nota: `Importación ${importacion.numero}: costo final ${l.costoUnitario}`,
            });
          }
          costeadas.push({ ...l, provisional, ajuste });
        }
        const despues = await tx.importacion.update({
          where: { id },
          data: {
            estado: 'cerrada',
            cerradaEn: new Date(),
            costeo: costeadas as unknown as Prisma.InputJsonValue,
          },
        });
        await auditar(tx, 'importaciones', id, 'actualizar', importacion, despues);
      },
      { timeout: 30_000 },
    );
    return this.detalle(id);
  }

  /** Reabre el costeo: revierte los ajustes de valor; el kardex conserva ambos. */
  async reabrir(id: string) {
    const antes = await this.obtener(id);
    if (antes.estado !== 'cerrada') {
      throw new ConflictException({
        error: { code: 'IMPORTACION_ABIERTA', message: 'La importación ya está abierta' },
      });
    }
    await this.prisma.cliente.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM importaciones WHERE id = ${id}::uuid FOR UPDATE`;
      await this.inventario.revertirCosteo(tx, id, new Date(`${fechaChile()}T00:00:00Z`));
      const despues = await tx.importacion.update({
        where: { id },
        data: { estado: 'abierta', cerradaEn: null, costeo: Prisma.DbNull },
      });
      await auditar(tx, 'importaciones', id, 'actualizar', antes, despues);
    });
    return this.detalle(id);
  }

  async detalle(id: string) {
    const importacion = await this.obtener(id);
    const { ordenes, gastos } = await this.contenido(this.prisma.cliente, id);
    let costeo: LineaCosteada[] | null = null;
    let errorCosteo: { code: string; message: string } | null = null;
    if (importacion.estado === 'cerrada') {
      costeo = importacion.costeo as unknown as LineaCosteada[];
    } else {
      try {
        costeo = calcularCosteo(importacion, ordenes, gastos).map((l) => ({
          ...l,
          provisional: null,
          ajuste: null,
        }));
      } catch (e) {
        if (!(e instanceof BadRequestException)) throw e;
        const r = e.getResponse() as { error: { code: string; message: string } };
        errorCosteo = r.error;
      }
    }
    const registro = await this.filaDin(importacion);
    const { costeo: _guardado, ...campos } = importacion;
    return {
      ...carpetaPublica(campos),
      ordenes: ordenes.map((o) => ({
        id: o.id,
        numero: o.numero,
        estado: o.estado,
        fechaEmision: o.fechaEmision,
        moneda: o.moneda,
        tipoCambio: o.tipoCambio === null ? null : Number(o.tipoCambio),
        proveedor: (o.proveedorSnapshot as unknown as ProveedorSnapshot).razonSocial,
        montoTotal: Number(o.montoTotal),
        items: o.items.map((i) => ({
          id: i.id,
          nroLinea: i.nroLinea,
          productoId: i.productoId,
          codigo: i.codigo,
          nombre: i.nombre,
          cantidad: Number(i.cantidad),
          cantidadRecibida: Number(i.cantidadRecibida),
          monto: Number(i.monto),
          pesoKg: i.pesoKg === null ? null : Number(i.pesoKg),
        })),
      })),
      gastos: gastos.map((g) => ({
        id: g.id,
        origen: g.origen,
        concepto: g.concepto,
        monto: Number(g.monto),
        metodo: g.metodo,
        ordenCompraItemId: g.ordenCompraItemId,
        recibido: g.recibido
          ? {
              id: g.recibido.id,
              tipoDte: g.recibido.tipoDte,
              folio: g.recibido.folio,
              razonSocialEmisor: g.recibido.razonSocialEmisor,
              fechaEmision: g.recibido.fechaEmision,
            }
          : null,
        gasto: g.gasto ? gastoPublico(g.gasto) : null,
      })),
      registroDin: registro,
      costeo,
      errorCosteo,
    };
  }

  private async obtener(id: string): Promise<Importacion> {
    const i = await this.prisma.cliente.importacion.findUnique({ where: { id } });
    if (!i) throw new NotFoundException(`Importación ${id} no existe`);
    exigirEmisor(i.emisorId);
    return i;
  }

  private async abierta(id: string): Promise<Importacion> {
    const i = await this.obtener(id);
    if (i.estado !== 'abierta') throw cerrada();
    return i;
  }

  private contenido(tx: Tx, id: string) {
    return Promise.all([
      tx.ordenCompra.findMany({
        where: { importacionId: id },
        include: { items: { orderBy: { nroLinea: 'asc' } } },
        orderBy: { numero: 'asc' },
      }),
      tx.importacionGasto.findMany({
        where: { importacionId: id },
        include: { recibido: true, gasto: true },
        orderBy: { createdAt: 'asc' },
      }),
    ]).then(([ordenes, gastos]) => ({ ordenes, gastos }));
  }

  private async agregarOrdenEn(tx: Tx, importacion: Importacion, ordenCompraId: string) {
    const orden = await tx.ordenCompra.findFirst({
      where: { id: ordenCompraId, emisorId: importacion.emisorId },
    });
    if (!orden) throw new NotFoundException(`Orden de compra ${ordenCompraId} no existe`);
    if (ESTADOS_NO_IMPORTABLES.includes(orden.estado)) {
      throw new ConflictException({
        error: { code: 'ORDEN_ANULADA', message: `La OC ${orden.numero} está anulada` },
      });
    }
    if (orden.importacionId && orden.importacionId !== importacion.id) {
      throw new ConflictException({
        error: {
          code: 'ORDEN_EN_OTRA_IMPORTACION',
          message: `La OC ${orden.numero} ya está en otra importación`,
        },
      });
    }
    const otras = await tx.ordenCompra.findMany({
      where: { importacionId: importacion.id, id: { not: orden.id } },
      select: { moneda: true },
    });
    if (otras.some((o) => o.moneda !== orden.moneda)) {
      throw new BadRequestException({
        error: {
          code: 'MONEDA_DISTINTA',
          message: `La OC ${orden.numero} es en ${orden.moneda} y la carpeta en ${importacion.moneda}`,
        },
      });
    }
    await tx.ordenCompra.update({
      where: { id: orden.id },
      data: { importacionId: importacion.id },
    });
    // La primera OC fija la moneda de la carpeta y propone su tipo de cambio.
    if (otras.length === 0) {
      await tx.importacion.update({
        where: { id: importacion.id },
        data: {
          moneda: orden.moneda,
          ...(importacion.tipoCambio === null && orden.tipoCambio !== null
            ? { tipoCambio: orden.tipoCambio }
            : {}),
        },
      });
    }
  }

  /** Lo que se asigna de un recibido o un gasto: lo pedido o lo que queda, sin pasarse. */
  private async asignable(
    tx: Tx,
    donde: { recibidoId: string } | { gastoId: string },
    disponible: number,
    pedido?: number,
  ): Promise<number> {
    const usado = await tx.importacionGasto.aggregate({ where: donde, _sum: { monto: true } });
    const queda = disponible - Number(usado._sum.monto ?? 0);
    const monto = pedido ?? queda;
    if (monto <= 0 || monto > queda) {
      throw new ConflictException({
        error: {
          code: 'MONTO_EXCEDIDO',
          message: `Quedan $${queda} por asignar de ese documento`,
        },
      });
    }
    return monto;
  }

  /** La fila 914 del Registro de compras con el número de la DIN, si ya se cargó el CSV. */
  private async filaDin(importacion: Importacion) {
    const numero =
      importacion.dinNumero && /^\d+$/.test(importacion.dinNumero)
        ? Number(importacion.dinNumero)
        : null;
    if (numero === null || numero >= 2 ** 31) return null;
    const fila = await this.prisma.cliente.rcvDocumento.findFirst({
      where: { emisorId: importacion.emisorId, operacion: 'compras', tipoDte: 914, folio: numero },
      orderBy: { createdAt: 'desc' },
    });
    return fila
      ? {
          periodo: fila.periodo,
          fechaEmision: fila.fechaEmision,
          iva: Number(fila.iva),
          montoTotal: Number(fila.montoTotal),
        }
      : null;
  }
}

/**
 * Líneas con producto que llegaron, a su valor en la moneda de la OC (con el descuento de la línea
 * y su parte del global); las líneas libres que llegaron (embalaje, flete del proveedor) se reparten
 * como un gasto más, por FOB.
 */
function calcularCosteo(
  importacion: Importacion,
  ordenes: OrdenConItems[],
  gastos: Array<{
    id: string;
    monto: bigint;
    metodo: GastoCosteo['metodo'];
    ordenCompraItemId: string | null;
  }>,
): Array<ResultadoLinea & Omit<LineaCosteada, keyof ResultadoLinea | 'provisional' | 'ajuste'>> {
  if (ordenes.length === 0) {
    throw new BadRequestException({
      error: { code: 'SIN_LINEAS', message: 'Agrega las órdenes de compra de la importación' },
    });
  }
  const tipoCambio = importacion.moneda === 'CLP' ? 1 : Number(importacion.tipoCambio ?? 0);
  if (!(tipoCambio > 0)) {
    throw new BadRequestException({
      error: { code: 'TIPO_CAMBIO_REQUERIDO', message: 'Falta el tipo de cambio de la DIN' },
    });
  }
  const lineas: Array<LineaCosteo & { item: OrdenCompraItem; orden: OrdenCompra }> = [];
  const libres: GastoCosteo[] = [];
  for (const orden of ordenes) {
    const unitarios = costosDeCompra(
      orden.items.map((i) => ({
        cantidad: Number(i.cantidad),
        monto: Number(i.monto),
        exento: i.exento,
      })),
      Number(orden.descuentoGlobalMonto ?? 0),
      1,
    );
    orden.items.forEach((item, n) => {
      const recibida = Number(item.cantidadRecibida);
      if (recibida <= 0) return;
      const valorMoneda = unitarios[n]! * recibida;
      if (item.productoId) {
        lineas.push({
          id: item.id,
          cantidad: recibida,
          valorMoneda,
          pesoKg: item.pesoKg === null ? null : Number(item.pesoKg),
          item,
          orden,
        });
      } else {
        libres.push({ id: item.id, monto: Math.round(valorMoneda * tipoCambio), metodo: 'fob' });
      }
    });
  }
  try {
    const resultado = costear(
      lineas,
      [
        ...gastos.map((g) => ({
          id: g.id,
          monto: Number(g.monto),
          metodo: g.metodo,
          lineaId: g.ordenCompraItemId,
        })),
        ...libres,
      ],
      tipoCambio,
    );
    return resultado.map((r, i) => {
      const { item, orden } = lineas[i]!;
      return {
        ...r,
        ordenCompraItemId: item.id,
        ordenCompraId: orden.id,
        numeroOrden: orden.numero,
        productoId: item.productoId,
        codigo: item.codigo,
        nombre: item.nombre,
      };
    });
  } catch (e) {
    if (e instanceof ErrorCosteo) {
      throw new BadRequestException({ error: { code: e.codigo, message: e.message } });
    }
    throw e;
  }
}

function carpetaPublica(i: Omit<Importacion, 'costeo'>) {
  return {
    ...i,
    tipoCambio: i.tipoCambio === null ? null : Number(i.tipoCambio),
    dinIva: i.dinIva === null ? null : Number(i.dinIva),
  };
}

function fechas(d: { dinFecha?: string | null }) {
  return d.dinFecha === undefined
    ? {}
    : { dinFecha: d.dinFecha === null ? null : new Date(`${d.dinFecha}T00:00:00Z`) };
}

function cerrada() {
  return new ConflictException({
    error: {
      code: 'IMPORTACION_CERRADA',
      message: 'La importación está cerrada: reábrela para cambiarla',
    },
  });
}

const round2 = (n: number): number => Math.round(n * 100) / 100;
