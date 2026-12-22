import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { OrdenCompra, OrdenCompraItem, Prisma } from '@emite-dte/database';
import { fechaChile } from '@emite-dte/dte-core';
import { calcularTotalesCompra, TASA_IVA, type ResultadoTotales } from '@emite-dte/shared';
import { actorActual, concedido, exigirEmisor } from '../auth/contexto';
import { auditar } from '../comun/auditoria';
import { ColaService, PrismaService } from '../comun/comun.module';
import { escribirCsv, fechaCsv } from '../comun/csv';
import { argsPagina, pagina, type Paginacion } from '../comun/paginacion';
import { correosActivos, EmpresasService } from '../empresas/empresas.service';
import { InventarioService } from '../inventario/inventario.service';
import { ProductosService, type ItemResuelto } from '../productos/productos.service';
import type {
  DatosDesdeRecibido,
  DatosEdicionOrdenCompra,
  DatosEstadoOrdenCompra,
  DatosOrdenCompra,
  DatosRecepcion,
  EstadoOrdenCompra,
  FiltroOrdenesCompra,
  ItemCompra,
} from './ordenes-compra.schemas';
import { VINCULABLES } from './vinculo';

type Tx = Prisma.TransactionClient;
type OrdenCompleta = OrdenCompra & { items: OrdenCompraItem[] };

/** Lo que queda en la orden del proveedor al crearla: lo que el PDF imprime. */
export interface ProveedorSnapshot {
  rut?: string;
  idExtranjero?: string;
  codigoPais: string;
  razonSocial: string;
  giro?: string;
  direccion?: string;
  comuna?: string;
  ciudad?: string;
  contacto?: string;
  correo?: string;
}

/** Se edita sin recepciones en estos estados. */
const EDITABLES: EstadoOrdenCompra[] = ['borrador', 'enviada', 'confirmada'];

/** Llega mercadería mientras la orden sigue abierta. */
const RECIBEN: EstadoOrdenCompra[] = ['borrador', 'enviada', 'confirmada', 'recibida_parcial'];

/** Desde dónde se llega a cada estado manual. */
const TRANSICIONES: Record<DatosEstadoOrdenCompra['estado'], EstadoOrdenCompra[]> = {
  borrador: ['enviada', 'confirmada'],
  enviada: ['borrador', 'confirmada'],
  confirmada: ['borrador', 'enviada'],
  cerrada: ['enviada', 'confirmada', 'recibida_parcial', 'recibida'],
  anulada: ['borrador', 'enviada', 'confirmada'],
};

const INCLUIR_ITEMS = { items: { orderBy: { nroLinea: 'asc' as const } } };

const COLUMNAS_LISTADO = {
  id: true,
  emisorId: true,
  numero: true,
  fechaEmision: true,
  fechaEntrega: true,
  proveedorId: true,
  proveedorSnapshot: true,
  moneda: true,
  tipoCambio: true,
  montoNeto: true,
  montoExento: true,
  tasaIva: true,
  iva: true,
  montoTotal: true,
  descuentoGlobalPct: true,
  descuentoGlobalMonto: true,
  estado: true,
  estadoEn: true,
  enviadaEn: true,
  importacionId: true,
  createdAt: true,
  updatedAt: true,
  items: { select: { cantidad: true, cantidadRecibida: true } },
  _count: { select: { recibidos: true } },
} as const;

function dia(fecha: string): Date {
  return new Date(`${fecha}T00:00:00Z`);
}

function num(valor: Prisma.Decimal | bigint | number | null): number | null {
  return valor === null ? null : Number(valor);
}

/** Avance de lo recibido, de 0 a 1, sumando las cantidades de todas las líneas. */
export function avanceRecepcion(items: Array<{ cantidad: unknown; cantidadRecibida: unknown }>) {
  const pedido = items.reduce((a, i) => a + Number(i.cantidad), 0);
  const recibido = items.reduce(
    (a, i) => a + Math.min(Number(i.cantidadRecibida), Number(i.cantidad)),
    0,
  );
  return pedido > 0 ? recibido / pedido : 0;
}

/** Estado tras una recepción o al deshacerla, según lo que falte de cada línea. */
export function estadoPorRecepcion(
  items: Array<{ cantidad: unknown; cantidadRecibida: unknown }>,
): EstadoOrdenCompra {
  const nada = items.every((i) => Number(i.cantidadRecibida) <= 1e-9);
  if (nada) return 'confirmada';
  const todo = items.every((i) => Number(i.cantidadRecibida) >= Number(i.cantidad) - 1e-9);
  return todo ? 'recibida' : 'recibida_parcial';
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
      calculo.lineas[i]!.descuentoMonto > 0 ? calculo.lineas[i]!.descuentoMonto : null,
    monto: calculo.lineas[i]!.monto,
    exento: item.exento ?? false,
  }));
}

function totalesDe(
  calculo: ResultadoTotales,
  moneda: string,
  descuentoGlobalPorcentaje: number | undefined,
) {
  return {
    montoNeto: calculo.totales.neto,
    montoExento: calculo.totales.exento,
    tasaIva: moneda === 'CLP' ? TASA_IVA : 0,
    iva: calculo.totales.iva,
    montoTotal: calculo.totales.total,
    descuentoGlobalPct: descuentoGlobalPorcentaje ?? null,
    descuentoGlobalMonto: descuentoGlobalPorcentaje ? calculo.descuentoGlobalMonto : null,
  };
}

function publicoItem(i: OrdenCompraItem) {
  return {
    ...i,
    cantidad: Number(i.cantidad),
    precioUnitario: Number(i.precioUnitario),
    descuentoPct: num(i.descuentoPct),
    descuentoMonto: num(i.descuentoMonto),
    monto: Number(i.monto),
    cantidadRecibida: Number(i.cantidadRecibida),
    pesoKg: num(i.pesoKg),
  };
}

function montosPublicos<
  T extends Pick<
    OrdenCompra,
    | 'tipoCambio'
    | 'montoNeto'
    | 'montoExento'
    | 'tasaIva'
    | 'iva'
    | 'montoTotal'
    | 'descuentoGlobalPct'
    | 'descuentoGlobalMonto'
  >,
>(o: T) {
  return {
    ...o,
    tipoCambio: num(o.tipoCambio),
    montoNeto: Number(o.montoNeto),
    montoExento: Number(o.montoExento),
    tasaIva: Number(o.tasaIva),
    iva: Number(o.iva),
    montoTotal: Number(o.montoTotal),
    descuentoGlobalPct: num(o.descuentoGlobalPct),
    descuentoGlobalMonto: num(o.descuentoGlobalMonto),
  };
}

function lineasDesde(items: OrdenCompraItem[]): ItemCompra[] {
  return items.map((i) => ({
    productoId: i.productoId ?? undefined,
    codigo: i.codigo ?? undefined,
    nombre: i.nombre,
    descripcion: i.descripcion ?? undefined,
    cantidad: Number(i.cantidad),
    unidad: i.unidad ?? undefined,
    precioUnitario: Number(i.precioUnitario),
    descuentoPorcentaje: i.descuentoPct === null ? undefined : Number(i.descuentoPct),
    exento: i.exento,
  }));
}

@Injectable()
export class OrdenesCompraService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly empresas: EmpresasService,
    private readonly productos: ProductosService,
    private readonly cola: ColaService,
    private readonly inventario: InventarioService,
  ) {}

  private condicion(filtro: FiltroOrdenesCompra): Prisma.OrdenCompraWhereInput {
    return {
      emisorId: filtro.emisorId,
      ...(filtro.estado
        ? { estado: { in: filtro.estado.split(',') as EstadoOrdenCompra[] } }
        : { estado: { not: 'anulada' } }),
      ...(filtro.proveedor_id ? { proveedorId: filtro.proveedor_id } : {}),
      ...(filtro.moneda ? { moneda: filtro.moneda } : {}),
      ...(filtro.desde || filtro.hasta
        ? {
            fechaEmision: {
              ...(filtro.desde ? { gte: dia(filtro.desde) } : {}),
              ...(filtro.hasta ? { lte: dia(filtro.hasta) } : {}),
            },
          }
        : {}),
      ...(filtro.q ? filtroTexto(filtro.q) : {}),
    };
  }

  private orden(filtro: FiltroOrdenesCompra): Prisma.OrdenCompraOrderByWithRelationInput[] {
    const direccion: Prisma.SortOrder = filtro.direccion;
    const columnas: Record<
      FiltroOrdenesCompra['orden'],
      Prisma.OrdenCompraOrderByWithRelationInput
    > = {
      fecha: { fechaEmision: direccion },
      numero: { numero: direccion },
      total: { montoTotal: direccion },
      proveedor: { proveedor: { razonSocial: direccion } },
      entrega: { fechaEntrega: { sort: direccion, nulls: 'last' } },
    };
    return [columnas[filtro.orden], { numero: 'desc' }, { id: 'asc' }];
  }

  async listar(filtro: FiltroOrdenesCompra, paginacion: Paginacion) {
    exigirEmisor(filtro.emisorId);
    const where = this.condicion(filtro);
    const [filas, totales] = await Promise.all([
      this.prisma.cliente.ordenCompra.findMany({
        where,
        select: COLUMNAS_LISTADO,
        orderBy: this.orden(filtro),
        ...argsPagina(paginacion),
      }),
      // Totales de todo lo filtrado, por moneda: no se suman pesos con dólares.
      this.prisma.cliente.ordenCompra.groupBy({
        by: ['moneda'],
        where,
        _sum: { montoNeto: true, montoExento: true, iva: true, montoTotal: true },
        _count: { _all: true },
        orderBy: { moneda: 'asc' },
      }),
    ]);
    const resultado = pagina(filas, paginacion);
    return {
      ...resultado,
      data: resultado.data.map(({ _count, items, ...o }) => ({
        ...montosPublicos(o),
        avanceRecepcion: avanceRecepcion(items),
        facturas: _count.recibidos,
      })),
      totales: totales.map((t) => ({
        moneda: t.moneda,
        cantidad: t._count._all,
        neto: Number(t._sum.montoNeto ?? 0),
        exento: Number(t._sum.montoExento ?? 0),
        iva: Number(t._sum.iva ?? 0),
        total: Number(t._sum.montoTotal ?? 0),
      })),
    };
  }

  async exportarCsv(filtro: FiltroOrdenesCompra): Promise<Buffer> {
    exigirEmisor(filtro.emisorId);
    const filas = await this.prisma.cliente.ordenCompra.findMany({
      where: this.condicion(filtro),
      select: COLUMNAS_LISTADO,
      orderBy: this.orden(filtro),
      take: 20_000,
    });
    const decimal = (v: unknown) => String(Number(v)).replace('.', ',');
    return escribirCsv(
      [
        'numero',
        'fecha_emision',
        'fecha_entrega',
        'rut_proveedor',
        'id_extranjero',
        'proveedor',
        'moneda',
        'tipo_cambio',
        'neto',
        'exento',
        'iva',
        'total',
        'recibido_pct',
        'facturas',
        'estado',
      ],
      filas.map((f) => {
        const p = f.proveedorSnapshot as unknown as ProveedorSnapshot;
        return [
          String(f.numero),
          fechaCsv(f.fechaEmision),
          fechaCsv(f.fechaEntrega),
          p.rut ?? '',
          p.idExtranjero ?? '',
          p.razonSocial,
          f.moneda,
          f.tipoCambio === null ? '' : decimal(f.tipoCambio),
          decimal(f.montoNeto),
          decimal(f.montoExento),
          decimal(f.iva),
          decimal(f.montoTotal),
          String(Math.round(avanceRecepcion(f.items) * 100)),
          String(f._count.recibidos),
          f.estado,
        ];
      }),
    );
  }

  async detalle(id: string) {
    const o = await this.prisma.cliente.ordenCompra.findUnique({
      where: { id },
      include: {
        ...INCLUIR_ITEMS,
        recepciones: {
          orderBy: [{ fecha: 'asc' }, { createdAt: 'asc' }],
          include: { items: { select: { itemId: true, cantidad: true } } },
        },
        recibidos: {
          select: {
            id: true,
            tipoDte: true,
            folio: true,
            fechaEmision: true,
            montoNeto: true,
            montoExento: true,
            iva: true,
            montoTotal: true,
            estado: true,
          },
          orderBy: { fechaEmision: 'asc' },
        },
      },
    });
    if (!o) throw new NotFoundException(`Orden de compra ${id} no existe`);
    exigirEmisor(o.emisorId);
    const porItem = new Map(o.items.map((i) => [i.id, i.nroLinea]));
    const facturado = o.recibidos.reduce(
      (a, r) => a + Number(r.montoNeto) + Number(r.montoExento),
      0,
    );
    return {
      ...montosPublicos(o),
      items: o.items.map(publicoItem),
      recepciones: o.recepciones.map((r) => ({
        ...r,
        items: r.items.map((i) => ({
          nroLinea: porItem.get(i.itemId) ?? 0,
          cantidad: Number(i.cantidad),
        })),
      })),
      recibidos: o.recibidos.map((r) => ({
        ...r,
        montoNeto: Number(r.montoNeto),
        montoExento: Number(r.montoExento),
        iva: Number(r.iva),
        montoTotal: Number(r.montoTotal),
      })),
      avanceRecepcion: avanceRecepcion(o.items),
      // Neto más exento de las facturas vinculadas, frente al de la orden (sólo en pesos).
      facturado: o.moneda === 'CLP' ? facturado : null,
    };
  }

  /** Crea la orden con su número correlativo y los totales en su moneda. */
  async crear(datos: DatosOrdenCompra) {
    exigirEmisor(datos.emisorId);
    const proveedor = await this.proveedorPara(datos.emisorId, datos.proveedorId, datos.contacto);
    const items = await this.productos.resolverItems(datos.emisorId, datos.items);
    const calculo = calcularTotalesCompra(items, {
      moneda: datos.moneda,
      descuentoGlobalPorcentaje: datos.descuentoGlobalPorcentaje,
    });
    const formaPago = datos.formaPago ?? (proveedor.condicionPago === 'credito' ? 2 : 1);
    return this.prisma.cliente.$transaction(async (tx) => {
      if (!proveedor.esProveedor) {
        await tx.empresa.update({ where: { id: proveedor.id }, data: { esProveedor: true } });
      }
      const numero = await this.siguienteNumero(tx, datos.emisorId);
      const creada = await tx.ordenCompra.create({
        data: {
          emisorId: datos.emisorId,
          numero,
          fechaEmision: dia(datos.fechaEmision ?? fechaChile()),
          fechaEntrega: datos.fechaEntrega ? dia(datos.fechaEntrega) : null,
          lugarEntrega: datos.lugarEntrega,
          proveedorId: proveedor.id,
          proveedorSnapshot: proveedor.snapshot as unknown as Prisma.InputJsonValue,
          moneda: datos.moneda,
          tipoCambio: datos.moneda === 'CLP' ? null : datos.tipoCambio,
          incoterm: datos.incoterm,
          formaPago,
          ...totalesDe(calculo, datos.moneda, datos.descuentoGlobalPorcentaje),
          condiciones: datos.condiciones,
          observaciones: datos.observaciones,
          createdByTipo: actorActual().actorTipo,
          createdById: actorActual().actorId,
          items: { create: filasItems(items, calculo) },
        },
        include: INCLUIR_ITEMS,
      });
      await auditar(tx, 'ordenes_compra', creada.id, 'crear', null, creada);
      return this.publica(creada);
    });
  }

  /** Edita una orden sin recepciones: lo que viene reemplaza; `items` reemplaza la lista. */
  async editar(id: string, datos: DatosEdicionOrdenCompra) {
    const actual = await this.obtener(id);
    await this.exigirEditable(actual);
    const proveedor =
      datos.proveedorId || datos.contacto !== undefined
        ? await this.proveedorPara(
            actual.emisorId,
            datos.proveedorId ?? actual.proveedorId,
            datos.contacto ?? undefined,
          )
        : null;
    const moneda = datos.moneda ?? actual.moneda;
    const items = await this.productos.resolverItems(
      actual.emisorId,
      datos.items ?? lineasDesde(actual.items),
    );
    const descuento =
      datos.descuentoGlobalPorcentaje === undefined
        ? (num(actual.descuentoGlobalPct) ?? undefined)
        : (datos.descuentoGlobalPorcentaje ?? undefined);
    const calculo = calcularTotalesCompra(items, { moneda, descuentoGlobalPorcentaje: descuento });
    return this.prisma.cliente.$transaction(async (tx) => {
      await tx.ordenCompraItem.deleteMany({ where: { ordenCompraId: id } });
      const editada = await tx.ordenCompra.update({
        where: { id },
        data: {
          ...(datos.fechaEmision ? { fechaEmision: dia(datos.fechaEmision) } : {}),
          ...(datos.fechaEntrega !== undefined
            ? { fechaEntrega: datos.fechaEntrega ? dia(datos.fechaEntrega) : null }
            : {}),
          ...(datos.lugarEntrega !== undefined ? { lugarEntrega: datos.lugarEntrega } : {}),
          ...(proveedor
            ? {
                proveedorId: proveedor.id,
                proveedorSnapshot: proveedor.snapshot as unknown as Prisma.InputJsonValue,
              }
            : {}),
          moneda,
          ...(moneda === 'CLP'
            ? { tipoCambio: null }
            : datos.tipoCambio !== undefined
              ? { tipoCambio: datos.tipoCambio }
              : {}),
          ...(datos.incoterm !== undefined ? { incoterm: datos.incoterm } : {}),
          ...(datos.formaPago !== undefined ? { formaPago: datos.formaPago } : {}),
          ...(datos.condiciones !== undefined ? { condiciones: datos.condiciones } : {}),
          ...(datos.observaciones !== undefined ? { observaciones: datos.observaciones } : {}),
          ...totalesDe(calculo, moneda, descuento),
          items: { create: filasItems(items, calculo) },
        },
        include: INCLUIR_ITEMS,
      });
      await auditar(tx, 'ordenes_compra', id, 'actualizar', actual, editada);
      return this.publica(editada);
    });
  }

  async cambiarEstado(id: string, datos: DatosEstadoOrdenCompra) {
    const actual = await this.obtener(id);
    if (!TRANSICIONES[datos.estado].includes(actual.estado)) {
      throw new ConflictException({
        error: {
          code: 'TRANSICION_INVALIDA',
          message: `Una orden ${actual.estado} no pasa a ${datos.estado}`,
        },
      });
    }
    if (datos.estado !== 'cerrada' && (await this.tieneRecepciones(id))) {
      throw new ConflictException({
        error: {
          code: 'ORDEN_CON_RECEPCIONES',
          message: 'La orden ya tiene mercadería recibida: se cierra, no se anula ni se reabre',
        },
      });
    }
    return this.prisma.cliente.$transaction(async (tx) => {
      const cambiada = await tx.ordenCompra.update({
        where: { id },
        data: {
          estado: datos.estado,
          estadoEn: new Date(),
          estadoNota: datos.nota ?? null,
          ...(datos.estado === 'enviada' && !actual.enviadaEn ? { enviadaEn: new Date() } : {}),
        },
        include: INCLUIR_ITEMS,
      });
      await auditar(tx, 'ordenes_compra', id, 'actualizar', actual, cambiada);
      return this.publica(cambiada);
    });
  }

  /** Copia como borrador nuevo, con número nuevo, la fecha de hoy y sin entrega ni recepciones. */
  async duplicar(id: string) {
    const original = await this.obtener(id);
    return this.prisma.cliente.$transaction(async (tx) => {
      const numero = await this.siguienteNumero(tx, original.emisorId);
      const copia = await tx.ordenCompra.create({
        data: {
          emisorId: original.emisorId,
          numero,
          fechaEmision: dia(fechaChile()),
          lugarEntrega: original.lugarEntrega,
          proveedorId: original.proveedorId,
          proveedorSnapshot: original.proveedorSnapshot as Prisma.InputJsonValue,
          moneda: original.moneda,
          tipoCambio: original.tipoCambio,
          incoterm: original.incoterm,
          formaPago: original.formaPago,
          montoNeto: original.montoNeto,
          montoExento: original.montoExento,
          tasaIva: original.tasaIva,
          iva: original.iva,
          montoTotal: original.montoTotal,
          descuentoGlobalPct: original.descuentoGlobalPct,
          descuentoGlobalMonto: original.descuentoGlobalMonto,
          condiciones: original.condiciones,
          observaciones: original.observaciones,
          createdByTipo: actorActual().actorTipo,
          createdById: actorActual().actorId,
          items: {
            create: original.items.map(
              ({ id: _id, ordenCompraId: _o, cantidadRecibida: _r, ...i }) => i,
            ),
          },
        },
        include: INCLUIR_ITEMS,
      });
      await auditar(tx, 'ordenes_compra', copia.id, 'crear', null, copia);
      return this.publica(copia);
    });
  }

  /** Registra lo que llegó (o todo lo pendiente) y pone la orden en recibida o recibida parcial. */
  async recibir(id: string, datos: DatosRecepcion) {
    const o = await this.obtener(id);
    await this.exigirImportacionAbierta(o);
    if (!RECIBEN.includes(o.estado)) {
      throw new ConflictException({
        error: {
          code: 'ORDEN_NO_RECIBE',
          message: `Una orden ${o.estado} no recibe mercadería`,
        },
      });
    }
    await this.prisma.cliente.$transaction(async (tx) => {
      // Dos recepciones a la vez no pueden pasarse de lo pedido.
      await tx.$queryRaw`SELECT id FROM ordenes_compra WHERE id = ${id}::uuid FOR UPDATE`;
      const items = await tx.ordenCompraItem.findMany({
        where: { ordenCompraId: id },
        orderBy: { nroLinea: 'asc' },
      });
      const porLinea = new Map(items.map((i) => [i.nroLinea, i]));
      const pedidas = datos.lineas ?? items.map((i) => ({ nroLinea: i.nroLinea, cantidad: NaN }));
      const lineas = pedidas.map((p) => {
        const item = porLinea.get(p.nroLinea);
        if (!item) {
          throw new BadRequestException({
            error: { code: 'LINEA_NO_EXISTE', message: `La línea ${p.nroLinea} no existe` },
          });
        }
        const pendiente = Number(item.cantidad) - Number(item.cantidadRecibida);
        const cantidad = Number.isNaN(p.cantidad) ? pendiente : p.cantidad;
        if (cantidad > pendiente + 1e-9) {
          throw new BadRequestException({
            error: {
              code: 'CANTIDAD_EXCEDE',
              message: `La línea ${p.nroLinea} tiene ${pendiente} por recibir`,
            },
          });
        }
        return { item, cantidad };
      });
      const conCantidad = lineas.filter((l) => l.cantidad > 1e-9);
      if (conCantidad.length === 0) {
        throw new BadRequestException({
          error: { code: 'NADA_QUE_RECIBIR', message: 'Todas las líneas ya se recibieron' },
        });
      }
      const recepcion = await tx.ordenCompraRecepcion.create({
        data: {
          ordenCompraId: id,
          fecha: dia(datos.fecha ?? fechaChile()),
          nota: datos.nota,
          createdByTipo: actorActual().actorTipo,
          createdById: actorActual().actorId,
          items: {
            create: conCantidad.map(({ item, cantidad }) => ({ itemId: item.id, cantidad })),
          },
        },
        include: { items: true },
      });
      for (const { item, cantidad } of conCantidad) {
        await tx.ordenCompraItem.update({
          where: { id: item.id },
          data: { cantidadRecibida: { increment: cantidad } },
        });
      }
      await this.inventario.alRecibir(tx, o, recepcion, datos.tipoCambio);
      await this.recalcularEstado(tx, o);
      await auditar(tx, 'ordenes_compra', id, 'actualizar', null, { recepcion });
    });
    return this.detalle(id);
  }

  /** Deshace una recepción (un error al registrarla) mientras la orden no esté cerrada. */
  async deshacerRecepcion(id: string, recepcionId: string) {
    const o = await this.obtener(id);
    await this.exigirImportacionAbierta(o);
    if (o.estado === 'cerrada' || o.estado === 'anulada') {
      throw new ConflictException({
        error: {
          code: 'ORDEN_CERRADA',
          message: `Una orden ${o.estado} no cambia sus recepciones`,
        },
      });
    }
    await this.prisma.cliente.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM ordenes_compra WHERE id = ${id}::uuid FOR UPDATE`;
      const recepcion = await tx.ordenCompraRecepcion.findFirst({
        where: { id: recepcionId, ordenCompraId: id },
        include: { items: true },
      });
      if (!recepcion) throw new NotFoundException(`Recepción ${recepcionId} no existe`);
      for (const linea of recepcion.items) {
        await tx.ordenCompraItem.update({
          where: { id: linea.itemId },
          data: { cantidadRecibida: { decrement: linea.cantidad } },
        });
      }
      await this.inventario.alDeshacerRecepcion(tx, recepcionId);
      await tx.ordenCompraRecepcion.delete({ where: { id: recepcionId } });
      await this.recalcularEstado(tx, o);
      await auditar(tx, 'ordenes_compra', id, 'actualizar', { recepcion }, null);
    });
    return this.detalle(id);
  }

  /** Vincula a mano una factura del proveedor que está en Recibidos. */
  async vincularRecibido(id: string, recibidoId: string) {
    const o = await this.obtener(id);
    if (!(VINCULABLES as readonly string[]).includes(o.estado)) {
      throw new ConflictException({
        error: {
          code: 'ORDEN_NO_VINCULA',
          message: `Una orden ${o.estado} no se vincula con facturas`,
        },
      });
    }
    const recibido = await this.prisma.cliente.dteRecibido.findUnique({
      where: { id: recibidoId },
      select: { id: true, emisorId: true, rutEmisor: true, ordenCompraId: true },
    });
    if (!recibido || recibido.emisorId !== o.emisorId) {
      throw new NotFoundException(`Recibido ${recibidoId} no existe`);
    }
    const proveedor = o.proveedorSnapshot as unknown as ProveedorSnapshot;
    if (recibido.rutEmisor !== proveedor.rut) {
      throw new BadRequestException({
        error: {
          code: 'PROVEEDOR_DISTINTO',
          message: `El documento es de ${recibido.rutEmisor}, no del proveedor de la orden`,
        },
      });
    }
    if (recibido.ordenCompraId && recibido.ordenCompraId !== id) {
      throw new ConflictException({
        error: {
          code: 'RECIBIDO_YA_VINCULADO',
          message: 'El documento ya está vinculado con otra orden de compra',
        },
      });
    }
    await this.prisma.cliente.$transaction(async (tx) => {
      await tx.dteRecibido.update({ where: { id: recibidoId }, data: { ordenCompraId: id } });
      await auditar(tx, 'ordenes_compra', id, 'actualizar', null, {
        recibidoVinculado: recibidoId,
      });
    });
    return this.detalle(id);
  }

  /**
   * Orden de compra desde una factura recibida sin orden previa: el proveedor del documento (se
   * agrega al catálogo si no estaba), una línea por línea del documento con el producto del
   * catálogo cuyo código o código de barras coincide, confirmada y vinculada con la factura. Con
   * `recibir`, registra también la recepción de todo (lo que lleva inventario entra al stock al
   * precio de la factura). Con `simular`, sólo devuelve la propuesta.
   */
  async desdeRecibido(datos: DatosDesdeRecibido) {
    const recibido = await this.prisma.cliente.dteRecibido.findUnique({
      where: { id: datos.recibidoId },
      include: { items: { orderBy: { nroLinea: 'asc' } } },
    });
    if (!recibido) throw new NotFoundException(`Recibido ${datos.recibidoId} no existe`);
    exigirEmisor(recibido.emisorId);
    if (![33, 34].includes(recibido.tipoDte)) {
      throw new BadRequestException({
        error: {
          code: 'TIPO_NO_COMPRA',
          message: 'Sólo una factura (33) o factura exenta (34) genera una orden de compra',
        },
      });
    }
    if (recibido.ordenCompraId) {
      throw new ConflictException({
        error: {
          code: 'RECIBIDO_YA_VINCULADO',
          message: 'El documento ya está vinculado con una orden de compra',
        },
      });
    }
    if (recibido.estado === 'reclamado') {
      throw new ConflictException({
        error: { code: 'RECIBIDO_RECLAMADO', message: 'El documento fue reclamado' },
      });
    }
    if (recibido.items.length === 0) {
      throw new BadRequestException({
        error: {
          code: 'RECIBIDO_SIN_LINEAS',
          message: 'El documento no tiene sus líneas leídas: complételas en Recibidos',
        },
      });
    }
    if (datos.recibir && !datos.simular && !concedido('compras:modificar')) {
      throw new ForbiddenException({
        error: {
          code: 'SIN_PERMISO',
          message: 'Registrar la recepción requiere permiso para modificar compras',
        },
      });
    }
    const pedidas = new Map((datos.lineas ?? []).map((l) => [l.nroLinea, l]));
    for (const n of pedidas.keys()) {
      if (!recibido.items.some((i) => i.nroLinea === n)) {
        throw new BadRequestException({
          error: { code: 'LINEA_NO_EXISTE', message: `La línea ${n} no existe en el documento` },
        });
      }
    }
    // Producto sugerido: el código de la línea es nuestro código o un código de barras del catálogo.
    const codigos = [...new Set(recibido.items.flatMap((i) => (i.codigo ? [i.codigo] : [])))];
    const coincidencias = codigos.length
      ? await this.prisma.cliente.producto.findMany({
          where: {
            emisorId: recibido.emisorId,
            fusionadoEnId: null,
            OR: [{ codigo: { in: codigos } }, { codigoBarras: { in: codigos } }],
          },
          select: { id: true, codigo: true, codigoBarras: true },
        })
      : [];
    const elegidos = [...pedidas.values()].flatMap((l) => (l.productoId ? [l.productoId] : []));
    const catalogo = await this.prisma.cliente.producto.findMany({
      where: {
        emisorId: recibido.emisorId,
        id: { in: [...new Set([...elegidos, ...coincidencias.map((p) => p.id)])] },
      },
      select: { id: true, codigo: true, nombre: true, controlaStock: true },
    });
    const porId = new Map(catalogo.map((p) => [p.id, p]));
    for (const id of elegidos) {
      if (!porId.has(id)) {
        throw new BadRequestException({
          error: {
            code: 'PRODUCTO_NO_EXISTE',
            message: `El producto ${id} no está en el catálogo`,
          },
        });
      }
    }
    const lineas = recibido.items
      .filter((i) => !pedidas.get(i.nroLinea)?.omitir)
      .map((i) => {
        const pedida = pedidas.get(i.nroLinea);
        const sugerido = i.codigo
          ? (coincidencias.find((p) => p.codigo === i.codigo) ??
            coincidencias.find((p) => p.codigoBarras === i.codigo))
          : undefined;
        const productoId =
          pedida && pedida.productoId !== undefined ? pedida.productoId : (sugerido?.id ?? null);
        const cantidad = i.cantidad !== null && Number(i.cantidad) > 0 ? Number(i.cantidad) : 1;
        const conPrecio = i.precioUnitario !== null && i.descuentoMonto === null;
        return {
          nroLinea: i.nroLinea,
          codigo: i.codigo,
          nombre: i.nombre,
          cantidad,
          unidad: i.unidad ? i.unidad.slice(0, 4) : null,
          // Sin precio unitario, o con un descuento en pesos, el precio es el monto de la línea
          // repartido: así la orden suma lo mismo que la factura.
          precioUnitario: conPrecio ? Number(i.precioUnitario) : Number(i.monto) / cantidad,
          descuentoPorcentaje: conPrecio && i.descuentoPct !== null ? Number(i.descuentoPct) : null,
          exento: i.exento,
          productoId,
          producto: productoId ? (porId.get(productoId) ?? null) : null,
        };
      });
    if (lineas.length === 0) {
      throw new BadRequestException({
        error: { code: 'SIN_LINEAS', message: 'Quedó sin líneas: deje al menos una' },
      });
    }
    const proveedorExistente = recibido.proveedorId
      ? { id: recibido.proveedorId }
      : await this.prisma.cliente.empresa.findFirst({
          where: { emisorId: recibido.emisorId, rut: recibido.rutEmisor },
          select: { id: true },
        });
    if (datos.simular) {
      return {
        simulado: true as const,
        proveedor: {
          id: proveedorExistente?.id ?? null,
          rut: recibido.rutEmisor,
          razonSocial: recibido.razonSocialEmisor,
        },
        fecha: recibido.fechaEmision,
        montoTotal: Number(recibido.montoTotal),
        lineas,
      };
    }
    let proveedorId = proveedorExistente?.id;
    if (!proveedorId) {
      proveedorId = await this.prisma.cliente.$transaction(async (tx) => {
        const creada = await tx.empresa.create({
          data: {
            emisorId: recibido.emisorId,
            rut: recibido.rutEmisor,
            razonSocial: recibido.razonSocialEmisor.slice(0, 100),
            esCliente: false,
            esProveedor: true,
          },
        });
        await tx.dteRecibido.update({
          where: { id: recibido.id },
          data: { proveedorId: creada.id },
        });
        await auditar(tx, 'empresas', creada.id, 'crear', null, creada);
        return creada.id;
      });
    }
    const fechaFactura = recibido.fechaEmision.toISOString().slice(0, 10);
    const creada = await this.crear({
      emisorId: recibido.emisorId,
      proveedorId,
      fechaEmision: fechaFactura,
      moneda: 'CLP',
      items: lineas.map((l) => ({
        ...(l.productoId ? { productoId: l.productoId } : {}),
        ...(l.codigo ? { codigo: l.codigo.slice(0, 35) } : {}),
        nombre: l.nombre,
        cantidad: l.cantidad,
        ...(l.unidad ? { unidad: l.unidad } : {}),
        precioUnitario: l.precioUnitario,
        ...(l.descuentoPorcentaje !== null ? { descuentoPorcentaje: l.descuentoPorcentaje } : {}),
        exento: l.exento,
      })),
      observaciones: `Creada desde la factura N° ${recibido.folio} de ${recibido.razonSocialEmisor}`,
    });
    await this.cambiarEstado(creada.id, { estado: 'confirmada' });
    await this.vincularRecibido(creada.id, recibido.id);
    if (datos.recibir) {
      return this.recibir(creada.id, {
        fecha: datos.fecha ?? fechaFactura,
        nota: `Factura N° ${recibido.folio}`,
      });
    }
    return this.detalle(creada.id);
  }

  async desvincularRecibido(id: string, recibidoId: string) {
    await this.obtener(id);
    const { count } = await this.prisma.cliente.dteRecibido.updateMany({
      where: { id: recibidoId, ordenCompraId: id },
      data: { ordenCompraId: null },
    });
    if (count === 0) throw new NotFoundException('El documento no está vinculado con esta orden');
    await auditar(
      this.prisma.cliente,
      'ordenes_compra',
      id,
      'actualizar',
      {
        recibidoVinculado: recibidoId,
      },
      null,
    );
    return this.detalle(id);
  }

  async encolarCorreo(id: string, para?: string[]): Promise<void> {
    const o = await this.obtener(id);
    if (o.estado === 'anulada') {
      throw new ConflictException({
        error: { code: 'ORDEN_ANULADA', message: 'Una orden anulada no se envía' },
      });
    }
    await this.cola.encolarCorreoOrdenCompra({ ordenCompraId: id, para });
  }

  async obtener(id: string): Promise<OrdenCompleta> {
    const o = await this.prisma.cliente.ordenCompra.findUnique({
      where: { id },
      include: INCLUIR_ITEMS,
    });
    if (!o) throw new NotFoundException(`Orden de compra ${id} no existe`);
    exigirEmisor(o.emisorId);
    return o;
  }

  /**
   * Proveedor del catálogo y lo que la orden guarda de él: dirección principal, el contacto pedido
   * (o el primero) y su correo, o el primer correo de la empresa.
   */
  private async proveedorPara(emisorId: string, empresaId: string, contacto?: string) {
    const empresa = await this.empresas.obtener(empresaId).catch(() => null);
    if (!empresa || empresa.emisorId !== emisorId) {
      throw new BadRequestException({
        error: { code: 'PROVEEDOR_NO_EXISTE', message: 'El proveedor no está en el catálogo' },
      });
    }
    if (!empresa.activo) {
      throw new BadRequestException({
        error: { code: 'PROVEEDOR_INACTIVO', message: `${empresa.razonSocial} está inactiva` },
      });
    }
    const direccion = empresa.direcciones[0];
    const persona = contacto
      ? empresa.contactos.find((c) => c.nombre === contacto)
      : empresa.contactos[0];
    const snapshot: ProveedorSnapshot = Object.fromEntries(
      Object.entries({
        rut: empresa.rut ?? undefined,
        idExtranjero: empresa.idExtranjero ?? undefined,
        codigoPais: empresa.codigoPais,
        razonSocial: empresa.razonSocial,
        giro: empresa.giro ?? undefined,
        direccion: direccion?.direccion,
        comuna: direccion?.comuna,
        ciudad: direccion?.ciudad ?? undefined,
        contacto: contacto ?? persona?.nombre,
        correo: persona?.email ?? correosActivos(empresa)[0],
      }).filter(([, v]) => v !== undefined && v !== ''),
    ) as unknown as ProveedorSnapshot;
    return { ...empresa, snapshot };
  }

  /** Lo recibido de una importación costeada ya tiene su costo final: se reabre primero. */
  private async exigirImportacionAbierta(o: OrdenCompra): Promise<void> {
    if (!o.importacionId) return;
    const importacion = await this.prisma.cliente.importacion.findUnique({
      where: { id: o.importacionId },
    });
    if (importacion?.estado === 'cerrada') {
      throw new ConflictException({
        error: {
          code: 'IMPORTACION_CERRADA',
          message: `La OC está en la importación ${importacion.numero}, ya costeada: reábrela primero`,
        },
      });
    }
  }

  private async tieneRecepciones(id: string): Promise<boolean> {
    return (
      (await this.prisma.cliente.ordenCompraRecepcion.count({ where: { ordenCompraId: id } })) > 0
    );
  }

  private async exigirEditable(o: OrdenCompra): Promise<void> {
    if (!EDITABLES.includes(o.estado) || (await this.tieneRecepciones(o.id))) {
      throw new ConflictException({
        error: {
          code: 'ORDEN_NO_EDITABLE',
          message:
            o.estado === 'anulada' || o.estado === 'cerrada'
              ? `Una orden ${o.estado} no se edita`
              : 'La orden ya tiene mercadería recibida: no se edita',
        },
      });
    }
  }

  private async recalcularEstado(tx: Tx, antes: OrdenCompra): Promise<void> {
    const items = await tx.ordenCompraItem.findMany({ where: { ordenCompraId: antes.id } });
    let estado = estadoPorRecepcion(items);
    // Sin nada recibido vuelve a como estaba antes de la primera recepción.
    if (estado === 'confirmada' && (antes.estado === 'borrador' || antes.estado === 'enviada')) {
      estado = antes.estado;
    }
    if (estado !== antes.estado) {
      await tx.ordenCompra.update({
        where: { id: antes.id },
        data: { estado, estadoEn: new Date(), estadoNota: null },
      });
    }
  }

  /** Correlativo por emisor; la fila del emisor queda bloqueada para que dos altas no repitan. */
  private async siguienteNumero(tx: Tx, emisorId: string): Promise<number> {
    await tx.$queryRaw`SELECT id FROM emisores WHERE id = ${emisorId}::uuid FOR UPDATE`;
    const ultimo = await tx.ordenCompra.aggregate({ where: { emisorId }, _max: { numero: true } });
    return (ultimo._max.numero ?? 0) + 1;
  }

  private publica(o: OrdenCompleta) {
    return { ...montosPublicos(o), items: o.items.map(publicoItem) };
  }
}

/** Número de orden, RUT, identificación o parte de la razón social del proveedor. */
function filtroTexto(q: string): Prisma.OrdenCompraWhereInput {
  const numero = /^\d+$/.test(q) ? Number(q) : null;
  return {
    OR: [
      ...(numero !== null && numero < 2 ** 31 ? [{ numero }] : []),
      { proveedor: { razonSocial: { contains: q, mode: 'insensitive' as const } } },
      { proveedor: { rut: { contains: q.replace(/\./g, '').toUpperCase() } } },
      { proveedor: { idExtranjero: { contains: q, mode: 'insensitive' as const } } },
    ],
  };
}
