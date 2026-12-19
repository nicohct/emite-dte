import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  MovimientoInventario,
  OrdenCompra,
  Prisma,
  Producto,
  TipoMovimientoInventario,
} from '@emite-dte/database';
import { fechaChile } from '@emite-dte/dte-core';
import { actorActual, exigirEmisor } from '../auth/contexto';
import { PrismaService } from '../comun/comun.module';
import { escribirCsv, fechaCsv } from '../comun/csv';
import { argsPagina, pagina, type Paginacion } from '../comun/paginacion';
import type { ProveedorSnapshot } from '../ordenes-compra/ordenes-compra.service';
import { aplicarMovimiento, aplicarValor, costosDeCompra, efectoDe, valorDe } from './calculos';
import type {
  ConsultaPreciosCompra,
  DatosMovimiento,
  FiltroInventario,
} from './inventario.schemas';

type Tx = Prisma.TransactionClient;

/** Lo que necesita un movimiento; sin costo, sale al promedio vigente. */
interface NuevoMovimiento {
  emisorId: string;
  productoId: string;
  fecha: Date;
  tipo: TipoMovimientoInventario;
  cantidad: number;
  costoUnitario?: number;
  /** Pesos que un ajuste de costo suma al valor del stock (cantidad cero). */
  valor?: number;
  importacionId?: string;
  dteId?: string;
  ordenCompraItemId?: string;
  recepcionId?: string;
  reversoDeId?: string;
  nota?: string;
}

/** Documento recién emitido, dentro de la transacción que lo firmó. */
interface DteEmitido {
  id: string;
  emisorId: string;
  tipoDte: number;
  indTraslado: number | null;
  fechaEmision: Date;
  items: Array<{ productoId: string | null; cantidad: Prisma.Decimal }>;
  referencias: Array<{ tipoDocRef: string; folioRef: string; codigoRef: number | null }>;
}

/** Recepción recién creada de una OC. */
interface RecepcionCreada {
  id: string;
  fecha: Date;
  items: Array<{ itemId: string; cantidad: Prisma.Decimal | number }>;
}

/** Último precio pagado a un proveedor por un producto, según sus órdenes de compra. */
export interface PrecioCompra {
  proveedorId: string;
  proveedor: string;
  ordenCompraId: string;
  numero: number;
  fecha: Date;
  moneda: string;
  precioUnitario: number;
  descuentoPct: number | null;
  cantidad: number;
}

/** Estados de la OC que cuentan como compra: no el borrador ni la anulada. */
const ESTADOS_COMPRA = [
  'enviada',
  'confirmada',
  'recibida_parcial',
  'recibida',
  'cerrada',
] as const;

/**
 * Inventario a costo promedio ponderado (ADR-026, etapa 2). Las entradas vienen de las
 * recepciones de OC, las salidas de la emisión; cada movimiento bloquea la fila del producto y
 * deja en el kardex el stock y el costo que resultaron.
 */
@Injectable()
export class InventarioService {
  constructor(private readonly prisma: PrismaService) {}

  /** Saca del stock (o devuelve) según el documento recién emitido, en la misma transacción. */
  async alEmitir(tx: Tx, dte: DteEmitido): Promise<void> {
    const efecto = efectoDe(dte);
    if (efecto.tipo === 'salida') {
      const controlados = await this.controlados(
        tx,
        dte.items.flatMap((i) => (i.productoId ? [i.productoId] : [])),
      );
      for (const item of dte.items) {
        const producto = item.productoId ? controlados.get(item.productoId) : undefined;
        if (!producto || Number(item.cantidad) <= 0) continue;
        await this.mover(tx, {
          emisorId: dte.emisorId,
          productoId: producto.id,
          fecha: dte.fechaEmision,
          tipo: 'salida_venta',
          cantidad: -Number(item.cantidad),
          dteId: dte.id,
        });
      }
    } else if (efecto.tipo === 'devolucion') {
      const citados = await tx.dte.findMany({
        where: {
          emisorId: dte.emisorId,
          OR: efecto.documentos.map((d) => ({ tipoDte: d.tipoDte, folio: d.folio })),
        },
        select: { id: true },
      });
      const salidas = await tx.movimientoInventario.findMany({
        where: {
          dteId: { in: citados.map((c) => c.id) },
          tipo: 'salida_venta',
          reversadoPor: null,
        },
        orderBy: { createdAt: 'asc' },
      });
      for (const salida of salidas) {
        await this.revertir(tx, salida, { fecha: dte.fechaEmision, dteId: dte.id });
      }
    }
  }

  /**
   * Entrada de lo recibido de una OC, al costo de la línea en pesos. Una OC en otra moneda se
   * valoriza con el tipo de cambio de la recepción o el de la orden (provisional: el costeo de la
   * importación lo ajusta, etapa 3).
   */
  async alRecibir(
    tx: Tx,
    orden: OrdenCompra,
    recepcion: RecepcionCreada,
    tipoCambio?: number,
  ): Promise<void> {
    const items = await tx.ordenCompraItem.findMany({
      where: { ordenCompraId: orden.id },
      orderBy: { nroLinea: 'asc' },
    });
    const controlados = await this.controlados(
      tx,
      items.flatMap((i) => (i.productoId ? [i.productoId] : [])),
    );
    const porItem = new Map(items.map((i) => [i.id, i]));
    const recibidos = recepcion.items.filter((r) => {
      const item = porItem.get(r.itemId);
      return item?.productoId && controlados.has(item.productoId);
    });
    if (recibidos.length === 0) return;

    const cambio = orden.moneda === 'CLP' ? 1 : (tipoCambio ?? Number(orden.tipoCambio ?? 0));
    if (!(cambio > 0)) {
      throw new BadRequestException({
        error: {
          code: 'TIPO_CAMBIO_REQUERIDO',
          message: `La orden es en ${orden.moneda}: indica el tipo de cambio para valorizar la entrada al inventario`,
        },
      });
    }
    const costos = costosDeCompra(
      items.map((i) => ({
        cantidad: Number(i.cantidad),
        monto: Number(i.monto),
        exento: i.exento,
      })),
      Number(orden.descuentoGlobalMonto ?? 0),
      cambio,
    );
    const costoDe = new Map(items.map((i, n) => [i.id, costos[n]!]));
    for (const r of recibidos) {
      const item = porItem.get(r.itemId)!;
      await this.mover(tx, {
        emisorId: orden.emisorId,
        productoId: controlados.get(item.productoId!)!.id,
        fecha: recepcion.fecha,
        tipo: 'entrada_compra',
        cantidad: Number(r.cantidad),
        costoUnitario: costoDe.get(item.id)!,
        ordenCompraItemId: item.id,
        recepcionId: recepcion.id,
        nota: orden.moneda === 'CLP' ? undefined : `${orden.moneda} a ${cambio}`,
      });
    }
  }

  /**
   * Carga al stock la diferencia entre el costo final de una importación y lo que entró al costo
   * provisional de la recepción.
   */
  async ajustarCosto(
    tx: Tx,
    datos: {
      emisorId: string;
      productoId: string;
      fecha: Date;
      valor: number;
      importacionId: string;
      ordenCompraItemId: string;
      nota: string;
    },
  ): Promise<void> {
    if (Math.abs(datos.valor) < 0.005) return;
    await this.mover(tx, { ...datos, tipo: 'ajuste_costo', cantidad: 0 });
  }

  /** Deshace los ajustes de costo de una importación que se reabre. */
  async revertirCosteo(tx: Tx, importacionId: string, fecha: Date): Promise<void> {
    const ajustes = await tx.movimientoInventario.findMany({
      where: { importacionId, tipo: 'ajuste_costo', reversadoPor: null },
      orderBy: { createdAt: 'asc' },
    });
    for (const ajuste of ajustes) {
      await this.revertir(tx, ajuste, { fecha, nota: 'Costeo reabierto' });
    }
  }

  /** Revierte las entradas de una recepción que se deshace; el kardex conserva ambas. */
  async alDeshacerRecepcion(tx: Tx, recepcionId: string): Promise<void> {
    const entradas = await tx.movimientoInventario.findMany({
      where: { recepcionId, tipo: 'entrada_compra', reversadoPor: null },
      orderBy: { createdAt: 'asc' },
    });
    for (const entrada of entradas) {
      await this.revertir(tx, entrada, { fecha: dia(fechaChile()), nota: 'Recepción deshecha' });
    }
  }

  async listar(filtro: FiltroInventario) {
    exigirEmisor(filtro.emisorId);
    const productos = await this.prisma.cliente.producto.findMany({
      where: {
        emisorId: filtro.emisorId,
        controlaStock: true,
        fusionadoEnId: null,
        ...(filtro.activo === 'todos' ? {} : { activo: filtro.activo === 'true' }),
        ...(filtro.estado === 'con_stock' ? { stock: { gt: 0 } } : {}),
        ...(filtro.estado === 'sin_stock' ? { stock: { lte: 0 } } : {}),
        ...(filtro.estado === 'negativo' ? { stock: { lt: 0 } } : {}),
        ...(filtro.q
          ? {
              OR: [
                { nombre: { contains: filtro.q, mode: 'insensitive' as const } },
                { codigo: { contains: filtro.q, mode: 'insensitive' as const } },
              ],
            }
          : {}),
      },
    });
    const ultimos = await this.prisma.cliente.movimientoInventario.groupBy({
      by: ['productoId'],
      where: { productoId: { in: productos.map((p) => p.id) } },
      _max: { fecha: true },
    });
    const ultimoDe = new Map(ultimos.map((u) => [u.productoId, u._max.fecha]));
    const filas = productos.map((p) => ({
      ...saldoPublico(p),
      ultimoMovimiento: ultimoDe.get(p.id) ?? null,
    }));
    const clave = {
      nombre: (f: (typeof filas)[number]) => f.nombre.toLocaleLowerCase('es'),
      codigo: (f: (typeof filas)[number]) => f.codigo.toLocaleLowerCase('es'),
      stock: (f: (typeof filas)[number]) => f.stock,
      costo: (f: (typeof filas)[number]) => f.costoPromedio,
      valor: (f: (typeof filas)[number]) => f.valor,
    }[filtro.orden];
    const signo = filtro.direccion === 'asc' ? 1 : -1;
    filas.sort((a, b) => {
      const x = clave(a);
      const y = clave(b);
      return (x < y ? -1 : x > y ? 1 : 0) * signo || a.id.localeCompare(b.id);
    });
    return {
      data: filas,
      totales: {
        productos: filas.length,
        valor: filas.reduce((s, f) => s + f.valor, 0),
        negativos: filas.filter((f) => f.stock < 0).length,
      },
    };
  }

  async exportarCsv(filtro: FiltroInventario): Promise<Buffer> {
    const { data } = await this.listar(filtro);
    const decimal = (v: number) => String(v).replace('.', ',');
    return escribirCsv(
      [
        'codigo',
        'nombre',
        'unidad',
        'stock',
        'costo_promedio',
        'valor',
        'ultimo_movimiento',
        'activo',
      ],
      data.map((f) => [
        f.codigo,
        f.nombre,
        f.unidad,
        decimal(f.stock),
        decimal(f.costoPromedio),
        String(f.valor),
        fechaCsv(f.ultimoMovimiento),
        f.activo ? 'si' : 'no',
      ]),
    );
  }

  /** Saldo, kardex (lo más reciente primero) y últimos precios de compra de un producto. */
  async producto(id: string, paginacion: Paginacion) {
    const producto = await this.prisma.cliente.producto.findUnique({ where: { id } });
    if (!producto) throw new NotFoundException(`Producto ${id} no existe`);
    exigirEmisor(producto.emisorId);
    const [filas, precios] = await Promise.all([
      this.prisma.cliente.movimientoInventario.findMany({
        where: { productoId: id },
        include: {
          dte: { select: { id: true, tipoDte: true, folio: true } },
          ordenCompraItem: { select: { ordenCompra: { select: { id: true, numero: true } } } },
          reversadoPor: { select: { id: true } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        ...argsPagina(paginacion),
      }),
      this.preciosCompra({ emisorId: producto.emisorId, productoId: id }),
    ]);
    const movimientos = pagina(filas, paginacion);
    return {
      producto: saldoPublico(producto),
      movimientos: {
        ...movimientos,
        data: movimientos.data.map(({ dte, ordenCompraItem, reversadoPor, ...m }) => ({
          ...movimientoPublico(m),
          documento: dte,
          ordenCompra: ordenCompraItem?.ordenCompra ?? null,
          reversado: reversadoPor !== null,
        })),
      },
      preciosCompra: precios,
    };
  }

  /** Stock inicial o ajuste a mano. */
  async registrar(datos: DatosMovimiento) {
    exigirEmisor(datos.emisorId);
    if (datos.tipo === 'ajuste' && !datos.nota) {
      throw new BadRequestException({
        error: { code: 'NOTA_REQUERIDA', message: 'Un ajuste lleva el motivo en la nota' },
      });
    }
    const movimiento = await this.prisma.cliente.$transaction(async (tx) => {
      const producto = await this.bloquear(tx, datos.productoId);
      if (!producto || producto.emisorId !== datos.emisorId) {
        throw new NotFoundException(`Producto ${datos.productoId} no existe`);
      }
      if (!producto.controlaStock) {
        throw new ConflictException({
          error: {
            code: 'PRODUCTO_SIN_INVENTARIO',
            message: `${producto.codigo} no lleva inventario: actívalo en el producto`,
          },
        });
      }
      const stock = Number(producto.stock);
      const cantidad = datos.cantidad ?? redondear6(datos.stockContado! - stock);
      if (cantidad === 0) {
        throw new BadRequestException({
          error: { code: 'SIN_DIFERENCIA', message: 'El conteo coincide con el stock' },
        });
      }
      if (datos.tipo === 'stock_inicial') {
        const previos = await tx.movimientoInventario.count({ where: { productoId: producto.id } });
        if (previos > 0) {
          throw new ConflictException({
            error: {
              code: 'STOCK_INICIAL_REPETIDO',
              message: `${producto.codigo} ya tiene movimientos: corrige con un ajuste`,
            },
          });
        }
        if (cantidad < 0 || datos.costoUnitario === undefined) {
          throw new BadRequestException({
            error: {
              code: 'STOCK_INICIAL_INVALIDO',
              message: 'El stock inicial es una cantidad positiva con su costo unitario',
            },
          });
        }
      }
      // Un ajuste que resta sale al promedio: el costo que se indique no cambia lo que vale lo que queda.
      const costoUnitario = cantidad > 0 ? datos.costoUnitario : undefined;
      return this.mover(tx, {
        emisorId: datos.emisorId,
        productoId: producto.id,
        fecha: dia(datos.fecha ?? fechaChile()),
        tipo: datos.tipo,
        cantidad,
        costoUnitario,
        nota: datos.nota,
      });
    });
    return movimientoPublico(movimiento);
  }

  /** Último precio de cada proveedor, el más reciente primero (para la OC y la ficha). */
  async preciosCompra(consulta: ConsultaPreciosCompra): Promise<PrecioCompra[]> {
    exigirEmisor(consulta.emisorId);
    const lineas = await this.prisma.cliente.ordenCompraItem.findMany({
      where: {
        productoId: consulta.productoId,
        ordenCompra: {
          emisorId: consulta.emisorId,
          estado: { in: [...ESTADOS_COMPRA] },
          ...(consulta.proveedorId ? { proveedorId: consulta.proveedorId } : {}),
        },
      },
      include: {
        ordenCompra: {
          select: {
            id: true,
            numero: true,
            fechaEmision: true,
            moneda: true,
            proveedorId: true,
            proveedorSnapshot: true,
          },
        },
      },
      orderBy: [
        { ordenCompra: { fechaEmision: 'desc' } },
        { ordenCompra: { numero: 'desc' } },
        { nroLinea: 'asc' },
      ],
      take: 500,
    });
    const vistos = new Set<string>();
    const precios: PrecioCompra[] = [];
    for (const l of lineas) {
      const o = l.ordenCompra;
      if (vistos.has(o.proveedorId)) continue;
      vistos.add(o.proveedorId);
      precios.push({
        proveedorId: o.proveedorId,
        proveedor: (o.proveedorSnapshot as unknown as ProveedorSnapshot).razonSocial,
        ordenCompraId: o.id,
        numero: o.numero,
        fecha: o.fechaEmision,
        moneda: o.moneda,
        precioUnitario: Number(l.precioUnitario),
        descuentoPct: l.descuentoPct === null ? null : Number(l.descuentoPct),
        cantidad: Number(l.cantidad),
      });
    }
    return precios;
  }

  /** Productos que llevan inventario, resolviendo los fusionados en su destino. */
  private async controlados(tx: Tx, ids: string[]): Promise<Map<string, Producto>> {
    const unicos = [...new Set(ids)];
    if (unicos.length === 0) return new Map();
    const productos = await tx.producto.findMany({ where: { id: { in: unicos } } });
    const destinos = await tx.producto.findMany({
      where: { id: { in: productos.flatMap((p) => (p.fusionadoEnId ? [p.fusionadoEnId] : [])) } },
    });
    const porId = new Map([...productos, ...destinos].map((p) => [p.id, p]));
    const resultado = new Map<string, Producto>();
    for (const p of productos) {
      const final = p.fusionadoEnId ? porId.get(p.fusionadoEnId) : p;
      if (final?.controlaStock && final.tipo === 'bien') resultado.set(p.id, final);
    }
    return resultado;
  }

  private async bloquear(tx: Tx, productoId: string): Promise<Producto | null> {
    await tx.$queryRaw`SELECT id FROM productos WHERE id = ${productoId}::uuid FOR UPDATE`;
    return tx.producto.findUnique({ where: { id: productoId } });
  }

  /** Aplica un movimiento con la fila del producto bloqueada y lo deja en el kardex. */
  private async mover(tx: Tx, m: NuevoMovimiento): Promise<MovimientoInventario> {
    const producto = await this.bloquear(tx, m.productoId);
    if (!producto) throw new NotFoundException(`Producto ${m.productoId} no existe`);
    const antes = { stock: Number(producto.stock), costo: Number(producto.costoPromedio) };
    const costoUnitario = m.costoUnitario ?? antes.costo;
    const despues = m.valor
      ? aplicarValor(antes, m.valor)
      : aplicarMovimiento(antes, m.cantidad, costoUnitario);
    await tx.producto.update({
      where: { id: producto.id },
      data: { stock: despues.stock, costoPromedio: despues.costo },
    });
    // El kardex es append-only y lleva quién lo hizo: no se duplica en la auditoría.
    return tx.movimientoInventario.create({
      data: {
        ...m,
        costoUnitario,
        stockResultante: despues.stock,
        costoResultante: despues.costo,
        createdByTipo: actorActual().actorTipo,
        createdById: actorActual().actorId,
      },
    });
  }

  /** Movimiento contrario, al mismo costo; `reversoDeId` es único: no se revierte dos veces. */
  private revertir(
    tx: Tx,
    original: MovimientoInventario,
    extra: { fecha: Date; dteId?: string; nota?: string },
  ): Promise<MovimientoInventario> {
    return this.mover(tx, {
      emisorId: original.emisorId,
      productoId: original.productoId,
      tipo: 'reverso',
      cantidad: -Number(original.cantidad),
      costoUnitario: Number(original.costoUnitario),
      valor: -Number(original.valor),
      importacionId: original.importacionId ?? undefined,
      ordenCompraItemId: original.ordenCompraItemId ?? undefined,
      recepcionId: original.recepcionId ?? undefined,
      reversoDeId: original.id,
      ...extra,
    });
  }
}

function dia(fecha: string): Date {
  return new Date(`${fecha}T00:00:00Z`);
}

const redondear6 = (n: number): number => Math.round(n * 1e6) / 1e6;

function saldoPublico(p: Producto) {
  const stock = Number(p.stock);
  const costoPromedio = Number(p.costoPromedio);
  return {
    id: p.id,
    codigo: p.codigo,
    nombre: p.nombre,
    unidad: p.unidad,
    activo: p.activo,
    controlaStock: p.controlaStock,
    stock,
    costoPromedio,
    valor: valorDe({ stock, costo: costoPromedio }),
  };
}

function movimientoPublico(m: MovimientoInventario) {
  return {
    ...m,
    valor: Number(m.valor),
    cantidad: Number(m.cantidad),
    costoUnitario: Number(m.costoUnitario),
    stockResultante: Number(m.stockResultante),
    costoResultante: Number(m.costoResultante),
  };
}
