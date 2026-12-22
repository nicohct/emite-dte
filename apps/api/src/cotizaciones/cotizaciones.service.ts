import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Cotizacion, CotizacionItem, Prisma } from '@emite-dte/database';
import { calcularTotales, fechaChile, type Receptor } from '@emite-dte/dte-core';
import type { ResultadoTotales, TipoDte } from '@emite-dte/shared';
import { actorActual, exigirEmisor } from '../auth/contexto';
import { auditar } from '../comun/auditoria';
import { ColaService, PrismaService } from '../comun/comun.module';
import { escribirCsv, fechaCsv, numeroCsvSalida } from '../comun/csv';
import { argsPagina, pagina, type Pagina, type Paginacion } from '../comun/paginacion';
import type { DatosDte } from '../dtes/dtes.schemas';
import { DtesService } from '../dtes/dtes.service';
import { EmisoresService } from '../emisores/emisores.service';
import { EmpresasService } from '../empresas/empresas.service';
import { ProductosService, type ItemResuelto } from '../productos/productos.service';
import { WebhooksService } from '../webhooks/webhooks.module';
import type {
  DatosCotizacion,
  DatosEdicionCotizacion,
  DatosEstadoCotizacion,
  DatosFacturar,
  EstadoCotizacion,
  FiltroCotizaciones,
} from './cotizaciones.schemas';

type Tx = Prisma.TransactionClient;
type CotizacionCompleta = Cotizacion & { items: CotizacionItem[] };

const DIAS_VIGENCIA = 30;

/** Estados desde los que todavía se puede editar o facturar. */
const ABIERTAS: EstadoCotizacion[] = ['borrador', 'enviada', 'aceptada', 'vencida'];

const COLUMNAS_LISTADO = {
  id: true,
  emisorId: true,
  numero: true,
  origen: true,
  origenNombre: true,
  idExterno: true,
  numeroExterno: true,
  fechaEmision: true,
  vigenteHasta: true,
  receptorId: true,
  receptorSnapshot: true,
  montoNeto: true,
  montoExento: true,
  iva: true,
  montoTotal: true,
  ocNumero: true,
  estado: true,
  estadoEn: true,
  enviadaEn: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { dtes: true } },
} as const;

/**
 * Referencias del DTE que se factura desde una cotización: la COT y, si el cliente mandó su orden
 * de compra (un CRM la trae al aceptarse), la 801 con la fecha de la OC o, sin ella, la de la
 * cotización.
 */
export function referenciasDeFacturar(
  c: Pick<Cotizacion, 'numero' | 'numeroExterno' | 'fechaEmision' | 'ocNumero' | 'ocFecha'>,
): NonNullable<DatosDte['referencias']> {
  const diaDe = (d: Date) => d.toISOString().slice(0, 10);
  return [
    { tipoDocumento: 'COT', folio: folioCotizacion(c), fecha: diaDe(c.fechaEmision) },
    ...(c.ocNumero
      ? [{ tipoDocumento: '801', folio: c.ocNumero, fecha: diaDe(c.ocFecha ?? c.fechaEmision) }]
      : []),
  ];
}

/** Columnas de la OC del cliente; `null` las limpia. */
/**
 * Folio con que se cita la cotización: el número del sistema de origen cuando cabe en los 18
 * caracteres de `FolioRef`; si no, el correlativo interno.
 */
export function folioCotizacion(c: Pick<Cotizacion, 'numero' | 'numeroExterno'>): string {
  const externo = c.numeroExterno?.trim();
  return externo && externo.length <= 18 ? externo : String(c.numero);
}

function columnasOc(oc: { numero: string; fecha?: string } | null | undefined) {
  return { ocNumero: oc?.numero ?? null, ocFecha: oc?.fecha ? dia(oc.fecha) : null };
}

function dia(fecha: string): Date {
  return new Date(`${fecha}T00:00:00Z`);
}

function sumarDias(fecha: string, dias: number): string {
  const d = dia(fecha);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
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

function totalesDe(calculo: ResultadoTotales, descuentoGlobalPorcentaje: number | undefined) {
  return {
    montoNeto: BigInt(calculo.totales.neto),
    montoExento: BigInt(calculo.totales.exento),
    iva: BigInt(calculo.totales.iva),
    montoTotal: BigInt(calculo.totales.total),
    descuentoGlobalPct: descuentoGlobalPorcentaje ?? null,
    descuentoGlobalMonto: descuentoGlobalPorcentaje ? BigInt(calculo.descuentoGlobalMonto) : null,
  };
}

function publicoItem(i: CotizacionItem) {
  return {
    ...i,
    cantidad: Number(i.cantidad),
    precioUnitario: Number(i.precioUnitario),
    descuentoPct: i.descuentoPct === null ? null : Number(i.descuentoPct),
    cantidadFacturada: Number(i.cantidadFacturada),
  };
}

@Injectable()
export class CotizacionesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly emisores: EmisoresService,
    private readonly empresas: EmpresasService,
    private readonly productos: ProductosService,
    private readonly dtes: DtesService,
    private readonly cola: ColaService,
    private readonly webhooks: WebhooksService,
  ) {}

  async listar(filtro: FiltroCotizaciones, paginacion: Paginacion) {
    exigirEmisor(filtro.emisorId);
    const filas = await this.prisma.cliente.cotizacion.findMany({
      where: this.condicion(filtro),
      select: COLUMNAS_LISTADO,
      orderBy: this.orden(filtro),
      ...argsPagina(paginacion),
    });
    const resultado = pagina(filas, paginacion);
    return {
      ...resultado,
      data: resultado.data.map(({ _count, ...c }) => ({ ...c, documentos: _count.dtes })),
    };
  }

  /** Las cotizaciones del filtro en CSV (`;`, UTF-8 con BOM), en el orden del listado. */
  async exportarCsv(filtro: FiltroCotizaciones): Promise<Buffer> {
    exigirEmisor(filtro.emisorId);
    const filas = await this.prisma.cliente.cotizacion.findMany({
      where: this.condicion(filtro),
      select: COLUMNAS_LISTADO,
      orderBy: this.orden(filtro),
      take: 20_000,
    });
    const cabecera = [
      'numero',
      'numero_externo',
      'fecha',
      'valida_hasta',
      'rut_cliente',
      'cliente',
      'neto',
      'exento',
      'iva',
      'total',
      'estado',
      'oc_cliente',
      'enviada_en',
      'documentos',
      'origen',
    ];
    return escribirCsv(
      cabecera,
      filas.map((c) => {
        const r = c.receptorSnapshot as unknown as Receptor;
        return [
          String(c.numero),
          c.numeroExterno ?? '',
          fechaCsv(c.fechaEmision),
          fechaCsv(c.vigenteHasta),
          r.rut ?? '',
          r.razonSocial ?? '',
          numeroCsvSalida(c.montoNeto),
          numeroCsvSalida(c.montoExento),
          numeroCsvSalida(c.iva),
          numeroCsvSalida(c.montoTotal),
          c.estado,
          c.ocNumero ?? '',
          c.enviadaEn ? c.enviadaEn.toISOString() : '',
          String(c._count.dtes),
          c.origen === 'externa' ? (c.origenNombre ?? 'externa') : 'propia',
        ];
      }),
    );
  }

  private orden(filtro: FiltroCotizaciones): Prisma.CotizacionOrderByWithRelationInput[] {
    const direccion: Prisma.SortOrder = filtro.direccion;
    const columnas: Record<FiltroCotizaciones['orden'], Prisma.CotizacionOrderByWithRelationInput> =
      {
        fecha: { fechaEmision: direccion },
        numero: { numero: direccion },
        total: { montoTotal: direccion },
        cliente: { receptor: { razonSocial: direccion } },
        vigencia: { vigenteHasta: direccion },
      };
    return [columnas[filtro.orden], { numero: 'desc' }, { id: 'asc' }];
  }

  private condicion(filtro: FiltroCotizaciones): Prisma.CotizacionWhereInput {
    return {
      emisorId: filtro.emisorId,
      ...(filtro.estado
        ? { estado: { in: filtro.estado.split(',') as EstadoCotizacion[] } }
        : { estado: { not: 'anulada' } }),
      ...(filtro.receptor_id ? { receptorId: filtro.receptor_id } : {}),
      ...(filtro.origen ? { origen: filtro.origen } : {}),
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

  async detalle(id: string) {
    const c = await this.prisma.cliente.cotizacion.findUnique({
      where: { id },
      include: {
        items: { orderBy: { nroLinea: 'asc' } },
        dtes: {
          select: { id: true, tipoDte: true, folio: true, estado: true, fechaEmision: true },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!c) throw new NotFoundException(`Cotización ${id} no existe`);
    exigirEmisor(c.emisorId);
    return {
      ...c,
      tasaIva: Number(c.tasaIva),
      descuentoGlobalPct: c.descuentoGlobalPct === null ? null : Number(c.descuentoGlobalPct),
      items: c.items.map(publicoItem),
    };
  }

  /** Crea la cotización con su número correlativo y los totales calculados como en un DTE. */
  async crear(datos: DatosCotizacion) {
    const emisor = await this.emisores.obtener(datos.emisorId);
    // Una cotización no exige giro ni dirección del cliente: se valida como una boleta.
    const { empresa, snapshot } = await this.empresas.receptorParaDte(
      emisor.id,
      datos.receptor,
      39 as TipoDte,
    );
    const items = await this.productos.resolverItems(emisor.id, datos.items);
    const calculo = calcularTotales(items, {
      descuentoGlobalPorcentaje: datos.descuentoGlobalPorcentaje,
    });
    const fechaEmision = datos.fechaEmision ?? fechaChile();
    const vigenteHasta =
      datos.vigenteHasta ?? sumarDias(fechaEmision, datos.diasVigencia ?? DIAS_VIGENCIA);
    const formaPago = datos.formaPago ?? (empresa.condicionPago === 'credito' ? 2 : 1);
    const estado = datos.estado ?? (datos.origen ? 'enviada' : 'borrador');

    return this.prisma.cliente.$transaction(async (tx) => {
      if (datos.origen) {
        const repetida = await tx.cotizacion.findUnique({
          where: {
            emisorId_origenNombre_idExterno: {
              emisorId: emisor.id,
              origenNombre: datos.origen.nombre,
              idExterno: datos.origen.idExterno,
            },
          },
          include: { items: { orderBy: { nroLinea: 'asc' } } },
        });
        // El mismo CRM mandando la misma cotización otra vez recibe la que ya existe.
        if (repetida) return this.publica(repetida);
      }
      const numero = await this.siguienteNumero(tx, emisor.id);
      const creada = await tx.cotizacion.create({
        data: {
          emisorId: emisor.id,
          numero,
          origen: datos.origen ? 'externa' : 'propia',
          origenNombre: datos.origen?.nombre,
          idExterno: datos.origen?.idExterno,
          numeroExterno: datos.origen?.numero,
          fechaEmision: dia(fechaEmision),
          vigenteHasta: dia(vigenteHasta),
          receptorId: empresa.id,
          receptorSnapshot: snapshot as unknown as Prisma.InputJsonValue,
          formaPago,
          ...totalesDe(calculo, datos.descuentoGlobalPorcentaje),
          condiciones: datos.condiciones,
          observaciones: datos.observaciones,
          ...columnasOc(datos.ordenCompra),
          estado,
          estadoEn: estado === 'borrador' ? null : new Date(),
          enviadaEn: estado === 'borrador' ? null : new Date(),
          createdByTipo: actorActual().actorTipo,
          createdById: actorActual().actorId,
          items: { create: filasItems(items, calculo) },
        },
        include: { items: { orderBy: { nroLinea: 'asc' } } },
      });
      await auditar(tx, 'cotizaciones', creada.id, 'crear', null, creada);
      return this.publica(creada);
    });
  }

  /** Edita una cotización abierta: lo que viene reemplaza; `items` reemplaza la lista. */
  async editar(id: string, datos: DatosEdicionCotizacion) {
    const actual = await this.obtener(id);
    this.exigirAbierta(actual, 'editar');
    const receptor = datos.receptor
      ? await this.empresas.receptorParaDte(actual.emisorId, datos.receptor, 39 as TipoDte)
      : null;
    const lineas =
      datos.items ??
      actual.items.map((i) => ({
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
    const items = await this.productos.resolverItems(actual.emisorId, lineas);
    const descuento =
      datos.descuentoGlobalPorcentaje === undefined
        ? actual.descuentoGlobalPct === null
          ? undefined
          : Number(actual.descuentoGlobalPct)
        : (datos.descuentoGlobalPorcentaje ?? undefined);
    const calculo = calcularTotales(items, { descuentoGlobalPorcentaje: descuento });
    return this.prisma.cliente.$transaction(async (tx) => {
      await tx.cotizacionItem.deleteMany({ where: { cotizacionId: id } });
      const editada = await tx.cotizacion.update({
        where: { id },
        data: {
          ...(datos.fechaEmision ? { fechaEmision: dia(datos.fechaEmision) } : {}),
          ...(datos.vigenteHasta !== undefined
            ? { vigenteHasta: datos.vigenteHasta ? dia(datos.vigenteHasta) : null }
            : {}),
          ...(datos.formaPago !== undefined ? { formaPago: datos.formaPago } : {}),
          ...(receptor
            ? {
                receptorId: receptor.empresa.id,
                receptorSnapshot: receptor.snapshot as unknown as Prisma.InputJsonValue,
              }
            : {}),
          ...(datos.condiciones !== undefined ? { condiciones: datos.condiciones } : {}),
          ...(datos.observaciones !== undefined ? { observaciones: datos.observaciones } : {}),
          ...(datos.ordenCompra !== undefined ? columnasOc(datos.ordenCompra) : {}),
          ...totalesDe(calculo, descuento),
          items: { create: filasItems(items, calculo) },
        },
        include: { items: { orderBy: { nroLinea: 'asc' } } },
      });
      await auditar(tx, 'cotizaciones', id, 'actualizar', actual, editada);
      return this.publica(editada);
    });
  }

  async cambiarEstado(id: string, datos: DatosEstadoCotizacion) {
    const actual = await this.obtener(id);
    if (actual.estado === 'facturada') {
      throw new ConflictException({
        error: { code: 'COTIZACION_FACTURADA', message: 'Una cotización facturada no cambia' },
      });
    }
    return this.prisma.cliente.$transaction(async (tx) => {
      const cambiada = await tx.cotizacion.update({
        where: { id },
        data: {
          estado: datos.estado,
          estadoEn: new Date(),
          estadoNota: datos.nota ?? null,
          ...(datos.estado === 'enviada' && !actual.enviadaEn ? { enviadaEn: new Date() } : {}),
        },
        include: { items: { orderBy: { nroLinea: 'asc' } } },
      });
      await auditar(tx, 'cotizaciones', id, 'actualizar', actual, cambiada);
      return this.publica(cambiada);
    });
  }

  /** Copia como borrador nuevo, con número nuevo y la fecha de hoy. */
  async duplicar(id: string) {
    const original = await this.obtener(id);
    const hoy = fechaChile();
    return this.prisma.cliente.$transaction(async (tx) => {
      const numero = await this.siguienteNumero(tx, original.emisorId);
      const copia = await tx.cotizacion.create({
        data: {
          emisorId: original.emisorId,
          numero,
          fechaEmision: dia(hoy),
          vigenteHasta: dia(sumarDias(hoy, DIAS_VIGENCIA)),
          receptorId: original.receptorId,
          receptorSnapshot: original.receptorSnapshot as Prisma.InputJsonValue,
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
          estado: 'borrador',
          createdByTipo: actorActual().actorTipo,
          createdById: actorActual().actorId,
          items: {
            create: original.items.map(
              ({ id: _id, cotizacionId: _c, cantidadFacturada: _f, ...i }) => i,
            ),
          },
        },
        include: { items: { orderBy: { nroLinea: 'asc' } } },
      });
      await auditar(tx, 'cotizaciones', copia.id, 'crear', null, copia);
      return this.publica(copia);
    });
  }

  /**
   * Facturar desde lo cotizado: un borrador de DTE con las líneas (todas o parte) y la referencia
   * COT. El borrador se revisa y emite en «Emitir». La cotización queda `facturada` cuando todas
   * sus líneas se llevaron a un documento.
   */
  async facturar(id: string, datos: DatosFacturar) {
    const c = await this.obtener(id);
    this.exigirAbierta(c, 'facturar');
    const porLinea = new Map(c.items.map((i) => [i.nroLinea, i]));
    const pedidas = datos.lineas ?? c.items.map((i) => ({ nroLinea: i.nroLinea, cantidad: NaN }));
    const lineas = pedidas.map((p) => {
      const item = porLinea.get(p.nroLinea);
      if (!item) {
        throw new BadRequestException({
          error: { code: 'LINEA_NO_EXISTE', message: `La línea ${p.nroLinea} no existe` },
        });
      }
      const pendiente = Number(item.cantidad) - Number(item.cantidadFacturada);
      const cantidad = Number.isNaN(p.cantidad) ? pendiente : p.cantidad;
      if (cantidad > pendiente + 1e-9) {
        throw new BadRequestException({
          error: {
            code: 'CANTIDAD_EXCEDE',
            message: `La línea ${p.nroLinea} tiene ${pendiente} por facturar`,
          },
        });
      }
      return { item, cantidad };
    });
    const conCantidad = lineas.filter((l) => l.cantidad > 0);
    if (conCantidad.length === 0) {
      throw new BadRequestException({
        error: { code: 'NADA_QUE_FACTURAR', message: 'Todas las líneas ya se facturaron' },
      });
    }
    const snapshot = c.receptorSnapshot as unknown as Receptor;
    const cuerpo: DatosDte = {
      emisorId: c.emisorId,
      tipoDte: datos.tipoDte,
      receptor: {
        rut: snapshot.rut,
        ...(snapshot.contacto ? { contacto: snapshot.contacto } : {}),
      },
      ...(datos.tipoDte !== 52 && c.formaPago ? { formaPago: c.formaPago as 1 | 2 | 3 } : {}),
      items: conCantidad.map(({ item, cantidad }) => ({
        ...(item.productoId ? { productoId: item.productoId } : {}),
        ...(item.codigo ? { codigo: item.codigo } : {}),
        nombre: item.nombre,
        ...(item.descripcion ? { descripcion: item.descripcion } : {}),
        cantidad,
        ...(item.unidad ? { unidad: item.unidad } : {}),
        precioUnitario: Number(item.precioUnitario),
        ...(item.descuentoPct !== null ? { descuentoPorcentaje: Number(item.descuentoPct) } : {}),
        exento: item.exento,
      })),
      referencias: referenciasDeFacturar(c),
      ...(c.descuentoGlobalPct !== null
        ? { descuentoGlobalPorcentaje: Number(c.descuentoGlobalPct) }
        : {}),
      ...(datos.tipoDte === 52 ? { guia: { indTraslado: datos.indTraslado ?? 1 } } : {}),
      ...(c.observaciones ? { observaciones: c.observaciones } : {}),
      emitir: false,
    };
    const dte = await this.dtes.crear(cuerpo);
    await this.prisma.cliente.$transaction(async (tx) => {
      await tx.dte.update({ where: { id: dte.id }, data: { cotizacionId: c.id } });
      for (const { item, cantidad } of conCantidad) {
        await tx.cotizacionItem.update({
          where: { id: item.id },
          data: { cantidadFacturada: { increment: cantidad } },
        });
      }
      const restantes = await tx.cotizacionItem.findMany({ where: { cotizacionId: c.id } });
      const completa = restantes.every(
        (i) => Number(i.cantidadFacturada) >= Number(i.cantidad) - 1e-9,
      );
      const actualizada = await tx.cotizacion.update({
        where: { id: c.id },
        data: completa ? { estado: 'facturada', estadoEn: new Date() } : {},
      });
      await auditar(tx, 'cotizaciones', c.id, 'actualizar', c, {
        ...actualizada,
        dteId: dte.id,
      });
    });
    await this.webhooks.notificarCotizacion(c.id, 'cotizacion.facturada', dte.id);
    return this.dtes.detalle(dte.id);
  }

  async encolarCorreo(id: string, para?: string[]): Promise<void> {
    const c = await this.obtener(id);
    if (c.estado === 'anulada') {
      throw new ConflictException({
        error: { code: 'COTIZACION_ANULADA', message: 'Una cotización anulada no se envía' },
      });
    }
    await this.cola.encolarCorreoCotizacion({ cotizacionId: id, para });
  }

  async obtener(id: string): Promise<CotizacionCompleta> {
    const c = await this.prisma.cliente.cotizacion.findUnique({
      where: { id },
      include: { items: { orderBy: { nroLinea: 'asc' } } },
    });
    if (!c) throw new NotFoundException(`Cotización ${id} no existe`);
    exigirEmisor(c.emisorId);
    return c;
  }

  private exigirAbierta(c: Cotizacion, accion: string): void {
    if (!ABIERTAS.includes(c.estado)) {
      throw new ConflictException({
        error: {
          code: 'COTIZACION_CERRADA',
          message: `Una cotización ${c.estado} no se puede ${accion}`,
        },
      });
    }
  }

  /** Correlativo por emisor; la fila del emisor queda bloqueada para que dos altas no repitan. */
  private async siguienteNumero(tx: Tx, emisorId: string): Promise<number> {
    await tx.$queryRaw`SELECT id FROM emisores WHERE id = ${emisorId}::uuid FOR UPDATE`;
    const ultimo = await tx.cotizacion.aggregate({ where: { emisorId }, _max: { numero: true } });
    return (ultimo._max.numero ?? 0) + 1;
  }

  private publica(c: CotizacionCompleta) {
    return {
      ...c,
      tasaIva: Number(c.tasaIva),
      descuentoGlobalPct: c.descuentoGlobalPct === null ? null : Number(c.descuentoGlobalPct),
      items: c.items.map(publicoItem),
    };
  }
}

/** Número de cotización, RUT o parte de la razón social del cliente. */
function filtroTexto(q: string): Prisma.CotizacionWhereInput {
  const numero = /^\d+$/.test(q) ? Number(q) : null;
  return {
    OR: [
      ...(numero !== null ? [{ numero }] : []),
      { numeroExterno: { contains: q, mode: 'insensitive' as const } },
      { receptor: { razonSocial: { contains: q, mode: 'insensitive' as const } } },
      { receptor: { rut: { contains: q.replace(/\./g, '').toUpperCase() } } },
    ],
  };
}
