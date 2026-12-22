import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, type Producto, type ProductoPrecio } from '@emite-dte/database';
import type { ItemDte } from '@emite-dte/dte-core';
import { netoDesdeBruto } from '@emite-dte/shared';
import type { z } from 'zod';
import { exigirEmisor } from '../auth/contexto';
import { PrismaService } from '../comun/comun.module';
import { auditar } from '../comun/auditoria';
import {
  booleanoCsv,
  campoCsv,
  columna,
  decodificarCsv,
  escribirCsv,
  leerCsv,
  normalizarEncabezado,
  numeroCsv,
  sinEscape,
} from '../comun/csv';
import { argsPagina, pagina, type Pagina, type Paginacion } from '../comun/paginacion';
import type { DatosImportacion } from '../empresas/empresas.schemas';
import type { ResultadoImportacion } from '../empresas/empresas.service';
import {
  esquemaProducto,
  esquemaProductoParcial,
  type DatosActivarVarios,
  type DatosFusion,
  type DatosProducto,
  type DatosProductoParcial,
  type esquemaFiltroProductos,
} from './productos.schemas';

type Tx = Prisma.TransactionClient;

/** Cuánto se ha usado un producto en documentos emitidos o importados (sin borradores ni anulados). */
export interface UsoProducto {
  documentos: number;
  cantidad: number;
  ultimaVez: Date | null;
  clientes: number;
}

/** Producto con el precio como número (Prisma entrega Decimal) y, en los listados, su uso. */
export type ProductoPublico = Omit<
  Producto,
  'precioNeto' | 'stock' | 'costoPromedio' | 'stockMinimo' | 'fotoPath'
> & {
  precioNeto: number;
  stock: number;
  costoPromedio: number;
  stockMinimo: number | null;
  /** Tiene foto: se ve en `GET /productos/{id}/foto`. */
  tieneFoto: boolean;
  uso?: UsoProducto;
};

export interface PrecioHistorico {
  precioNeto: number;
  vigenteDesde: Date;
}

export type ProductoDetalle = ProductoPublico & {
  precios: PrecioHistorico[];
  /**
   * Movimientos de inventario que tiene. Con `controlaStock` o con alguno, `fusionar` no lo
   * acepta como origen (`PRODUCTO_CON_INVENTARIO`): quien fusiona puede saberlo antes.
   */
  movimientosInventario: number;
};

/** Línea de POST /dtes que puede apuntar a un producto del catálogo. */
export interface ItemConProducto extends Partial<ItemDte> {
  productoId?: string;
  productoCodigo?: string;
}

export interface ItemResuelto extends ItemDte {
  productoId?: string;
}

export interface GrupoDuplicados {
  /** Por qué se parecen: el mismo nombre o el mismo código, normalizados. */
  motivo: 'nombre' | 'codigo';
  clave: string;
  productos: ProductoPublico[];
}

export interface ResultadoFusion {
  destino: ProductoPublico;
  fusionados: number;
  lineasReapuntadas: number;
}

/** Texto con que se comparan códigos y nombres: mayúsculas, sin tildes, un espacio entre palabras. */
export function normalizarAlias(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

const ESTADOS_SIN_USO = ['borrador', 'descartado', 'rechazado', 'folio_anulado', 'anulado'];

@Injectable()
export class ProductosService {
  constructor(private readonly prisma: PrismaService) {}

  async listar(
    filtro: z.infer<typeof esquemaFiltroProductos>,
    paginacion: Paginacion,
  ): Promise<Pagina<ProductoPublico>> {
    const where: Prisma.ProductoWhereInput = {
      emisorId: filtro.emisorId,
      ...(filtro.categoria ? { categoria: filtro.categoria } : {}),
      ...(filtro.activo !== 'todos' ? { activo: filtro.activo === 'true' } : {}),
      ...(filtro.origen ? { origen: filtro.origen } : {}),
      ...(filtro.q
        ? {
            OR: [
              { codigo: { contains: filtro.q, mode: 'insensitive' } },
              { nombre: { contains: filtro.q, mode: 'insensitive' } },
              { descripcion: { contains: filtro.q, mode: 'insensitive' } },
              { marca: { contains: filtro.q, mode: 'insensitive' } },
              ...(/^[\d\s-]{8,}$/.test(filtro.q)
                ? [{ codigoBarras: filtro.q.replace(/[\s-]/g, '') }]
                : []),
            ],
          }
        : {}),
    };
    const direccion: Prisma.SortOrder = filtro.direccion;
    const columnas: Record<typeof filtro.orden, Prisma.ProductoOrderByWithRelationInput> = {
      nombre: { nombre: direccion },
      codigo: { codigo: direccion },
      precio: { precioNeto: direccion },
      reciente: { updatedAt: direccion === 'asc' ? 'desc' : 'asc' },
    };
    const orden: Prisma.ProductoOrderByWithRelationInput[] = [
      columnas[filtro.orden],
      { id: 'asc' },
    ];
    const filas = await this.prisma.cliente.producto.findMany({
      where,
      orderBy: orden,
      ...argsPagina(paginacion),
    });
    const resultado = pagina(filas, paginacion);
    const uso = await this.usoDe(resultado.data.map((p) => p.id));
    return { ...resultado, data: resultado.data.map((p) => ({ ...publico(p), uso: uso(p.id) })) };
  }

  async obtener(id: string): Promise<ProductoDetalle> {
    const fila = await this.prisma.cliente.producto.findUnique({
      where: { id },
      include: { precios: { orderBy: { vigenteDesde: 'desc' } } },
    });
    if (!fila) throw new NotFoundException(`Producto ${id} no existe`);
    exigirEmisor(fila.emisorId);
    const { precios, ...producto } = fila;
    const [uso, movimientosInventario] = await Promise.all([
      this.usoDe([id]),
      this.prisma.cliente.movimientoInventario.count({ where: { productoId: id } }),
    ]);
    return {
      ...publico(producto),
      uso: uso(id),
      movimientosInventario,
      precios: precios.map(precioPublico),
    };
  }

  /** Por código exacto o por un alias (código o nombre antiguo); sigue la fusión. */
  async porCodigo(emisorId: string, codigo: string): Promise<ProductoPublico> {
    const fila = await this.buscarPorCodigoOAlias(this.prisma.cliente, emisorId, codigo);
    if (!fila) {
      throw new NotFoundException({
        error: { code: 'PRODUCTO_NO_EXISTE', message: `No hay un producto con código ${codigo}` },
      });
    }
    return publico(fila);
  }

  crear(datos: DatosProducto): Promise<ProductoPublico> {
    return this.prisma.cliente.$transaction((tx) => this.crearEn(tx, datos));
  }

  async actualizar(id: string, datos: DatosProductoParcial): Promise<ProductoPublico> {
    await this.obtener(id);
    return this.prisma.cliente.$transaction((tx) => this.actualizarEn(tx, id, datos));
  }

  /**
   * Catálogo completo en CSV (`;`, UTF-8 con BOM para Excel) con el uso de cada producto, listo
   * para depurarlo en una planilla y volver a subirlo: `fusionar_en` y `codigo_nuevo` vacíos.
   */
  async exportarCsv(emisorId: string): Promise<Buffer> {
    exigirEmisor(emisorId);
    const filas = await this.prisma.cliente.producto.findMany({
      where: { emisorId },
      orderBy: [{ nombre: 'asc' }, { id: 'asc' }],
    });
    const uso = await this.usoDe(filas.map((p) => p.id));
    const cabecera = [
      'codigo',
      'nombre',
      'descripcion',
      'tipo',
      'unidad',
      'precio_neto',
      'exento',
      'categoria',
      'marca',
      'codigo_barras',
      'stock_minimo',
      'activo',
      'origen',
      'fusionado_en',
      'documentos',
      'cantidad',
      'ultima_vez',
      'clientes',
      'fusionar_en',
      'codigo_nuevo',
    ];
    const codigoDe = new Map(filas.map((p) => [p.id, p.codigo]));
    const lineas = filas.map((p) => {
      const u = uso(p.id);
      return [
        p.codigo,
        p.nombre,
        p.descripcion ?? '',
        p.tipo,
        p.unidad,
        String(Number(p.precioNeto)).replace('.', ','),
        p.exento ? 'si' : 'no',
        p.categoria ?? '',
        p.marca ?? '',
        p.codigoBarras ?? '',
        p.stockMinimo == null ? '' : String(Number(p.stockMinimo)).replace('.', ','),
        p.activo ? 'si' : 'no',
        p.origen,
        p.fusionadoEnId ? (codigoDe.get(p.fusionadoEnId) ?? '') : '',
        String(u.documentos),
        String(u.cantidad).replace('.', ','),
        u.ultimaVez ? u.ultimaVez.toISOString().slice(0, 10) : '',
        String(u.clientes),
        '',
        '',
      ];
    });
    return escribirCsv(cabecera, lineas);
  }

  /** Productos activos que comparten nombre o código normalizados: candidatos a fusionar. */
  async duplicados(emisorId: string): Promise<GrupoDuplicados[]> {
    exigirEmisor(emisorId);
    const filas = await this.prisma.cliente.producto.findMany({
      where: { emisorId, activo: true, fusionadoEnId: null },
      orderBy: [{ nombre: 'asc' }, { id: 'asc' }],
    });
    const uso = await this.usoDe(filas.map((p) => p.id));
    const grupos: GrupoDuplicados[] = [];
    const agrupados = new Set<string>();
    for (const motivo of ['nombre', 'codigo'] as const) {
      const porClave = new Map<string, Producto[]>();
      for (const p of filas) {
        const clave = normalizarAlias(motivo === 'nombre' ? p.nombre : p.codigo);
        if (!clave) continue;
        porClave.set(clave, [...(porClave.get(clave) ?? []), p]);
      }
      for (const [clave, productos] of porClave) {
        const nuevos = productos.filter((p) => !agrupados.has(p.id));
        if (productos.length < 2 || nuevos.length === 0) continue;
        productos.forEach((p) => agrupados.add(p.id));
        grupos.push({
          motivo,
          clave,
          productos: productos
            .map((p) => ({ ...publico(p), uso: uso(p.id) }))
            .sort((a, b) => (b.uso?.documentos ?? 0) - (a.uso?.documentos ?? 0)),
        });
      }
    }
    return grupos.sort((a, b) => b.productos.length - a.productos.length);
  }

  /**
   * Categorías en uso con cuántos productos activos tiene cada una, la más usada primero: alimenta
   * el filtro de la lista y las sugerencias de la ficha.
   */
  async categorias(emisorId: string): Promise<CategoriaProductos[]> {
    exigirEmisor(emisorId);
    const grupos = await this.prisma.cliente.producto.groupBy({
      by: ['categoria'],
      where: { emisorId, categoria: { not: null }, fusionadoEnId: null },
      _count: { _all: true },
    });
    return grupos
      .filter((g): g is typeof g & { categoria: string } => !!g.categoria)
      .map((g) => ({ categoria: g.categoria, productos: g._count._all }))
      .sort((a, b) => b.productos - a.productos || a.categoria.localeCompare(b.categoria, 'es'));
  }

  /**
   * Fusiona productos en uno (ADR-022): las líneas de los documentos pasan a apuntar al destino,
   * los absorbidos quedan inactivos con `fusionadoEnId` y su código y nombre quedan como alias
   * del destino. Los precios históricos de cada uno se conservan donde están.
   */
  fusionar(datos: DatosFusion): Promise<ResultadoFusion> {
    exigirEmisor(datos.emisorId);
    return this.prisma.cliente.$transaction((tx) =>
      this.fusionarEn(tx, datos.emisorId, datos.destinoId, datos.origenIds),
    );
  }

  async activarVarios(datos: DatosActivarVarios): Promise<{ cambiados: number }> {
    exigirEmisor(datos.emisorId);
    return this.prisma.cliente.$transaction(async (tx) => {
      const filas = await tx.producto.findMany({
        where: { id: { in: datos.ids }, emisorId: datos.emisorId, activo: !datos.activo },
      });
      for (const antes of filas) {
        if (datos.activo && antes.fusionadoEnId) continue; // un absorbido no se reactiva: está en otro
        const despues = await tx.producto.update({
          where: { id: antes.id },
          data: { activo: datos.activo },
        });
        await auditar(tx, 'productos', antes.id, 'actualizar', antes, despues);
      }
      return { cambiados: filas.filter((p) => !(datos.activo && p.fusionadoEnId)).length };
    });
  }

  /**
   * Importa productos desde CSV por `codigo`: crea los nuevos y actualiza los existentes (un cambio
   * de precio queda en el historial). Acepta `precio_neto` o `precio_bruto` (con IVA). Para
   * depurar el catálogo: `codigo_nuevo` recodifica (el código viejo queda como alias) y
   * `fusionar_en` absorbe la fila en el producto con ese código, al final del archivo.
   */
  async importarCsv(datos: DatosImportacion): Promise<ResultadoImportacion> {
    const csv = leerCsv(decodificarCsv(Buffer.from(datos.csvBase64, 'base64')));
    if (!['codigo', 'sku', 'cod'].some((c) => csv.encabezados.includes(c))) {
      throw new BadRequestException({
        error: { code: 'CSV_SIN_CODIGO', message: 'El CSV debe tener una columna "codigo"' },
      });
    }
    const resultado: ResultadoImportacion = {
      filas: csv.filas.length,
      creadas: 0,
      actualizadas: 0,
      fusionadas: 0,
      errores: [],
      simulado: datos.simular,
    };
    const vistos = new Set<string>();
    const fusiones: Array<{ fila: number; codigo: string; original: string; destino: string }> = [];
    // La simulación no escribe: para validar las fusiones recuerda qué filas se crearían y qué
    // códigos quedarían recodificados (código nuevo → original).
    const creadosSimulados = new Set<string>();
    const recodificados = new Map<string, string>();
    for (const fila of csv.filas) {
      try {
        const v = fila.valores;
        const codigo = sinEscape(columna(v, 'codigo', 'sku', 'cod'));
        if (!codigo) throw new Error('Falta el código');
        if (vistos.has(codigo)) throw new Error(`Código ${codigo} repetido en el archivo`);
        vistos.add(codigo);
        const crudo = camposDesdeCsv(v);
        const codigoNuevo = sinEscape(columna(v, 'codigo_nuevo', 'nuevo_codigo'));
        const fusionarEn = sinEscape(columna(v, 'fusionar_en', 'fusionar_con'));
        if (fusionarEn && fusionarEn !== codigo) {
          fusiones.push({
            fila: fila.numero,
            codigo: codigoNuevo ?? codigo,
            original: codigo,
            destino: fusionarEn,
          });
        }
        await this.prisma.cliente.$transaction(async (tx) => {
          const existente = await tx.producto.findUnique({
            where: { emisorId_codigo: { emisorId: datos.emisorId, codigo } },
          });
          if (!existente) {
            const r = esquemaProducto.safeParse({ emisorId: datos.emisorId, codigo, ...crudo });
            if (!r.success) throw new Error(mensajesZod(r.error));
            if (!datos.simular) await this.crearEn(tx, r.data, 'importar');
            else creadosSimulados.add(codigo);
            resultado.creadas += 1;
          } else {
            const r = esquemaProductoParcial.safeParse({
              ...crudo,
              ...(codigoNuevo && codigoNuevo !== codigo ? { codigo: codigoNuevo } : {}),
            });
            if (!r.success) throw new Error(mensajesZod(r.error));
            if (Object.keys(r.data).length === 0) return;
            if (datos.simular && r.data.codigo) recodificados.set(r.data.codigo, codigo);
            if (!datos.simular) await this.actualizarEn(tx, existente.id, r.data, 'importar');
            resultado.actualizadas += 1;
          }
        });
      } catch (error) {
        resultado.errores.push({
          fila: fila.numero,
          mensaje: error instanceof Error ? error.message : String(error),
        });
      }
    }
    // Las fusiones van al final: el destino puede ser una fila creada o recodificada más abajo.
    for (const f of fusiones) {
      try {
        await this.prisma.cliente.$transaction(async (tx) => {
          const por = (codigo: string) =>
            tx.producto.findUnique({
              where: { emisorId_codigo: { emisorId: datos.emisorId, codigo } },
            });
          // En la simulación nada se recodificó ni se creó: se buscan también los códigos originales
          // y el destino puede ser una fila que el mismo archivo crearía o recodificaría.
          const [origen, destino] = await Promise.all([
            por(f.codigo).then((p) => p ?? (datos.simular ? por(f.original) : null)),
            por(f.destino).then((p) => {
              if (p || !datos.simular) return p;
              const original = recodificados.get(f.destino);
              return original ? por(original) : null;
            }),
          ]);
          const destinoSimulado = datos.simular && creadosSimulados.has(f.destino);
          if (!destino && !destinoSimulado)
            throw new Error(`fusionar_en: no existe el producto ${f.destino}`);
          if (!origen) throw new Error(`fusionar_en: no existe el producto ${f.codigo}`);
          if (!datos.simular && destino)
            await this.fusionarEn(tx, datos.emisorId, destino.id, [origen.id]);
          resultado.fusionadas = (resultado.fusionadas ?? 0) + 1;
        });
      } catch (error) {
        resultado.errores.push({
          fila: f.fila,
          mensaje: error instanceof Error ? error.message : String(error),
        });
      }
    }
    return resultado;
  }

  /**
   * Completa las líneas de un DTE que apuntan al catálogo (`productoId` o `productoCodigo`): lo que
   * la línea trae manda; lo que falta sale del producto (nombre, descripción, unidad, precio, exento).
   * Un producto fusionado resuelve en el que lo absorbió.
   */
  async resolverItems(emisorId: string, items: ItemConProducto[]): Promise<ItemResuelto[]> {
    const ids = items.map((i) => i.productoId).filter((x): x is string => !!x);
    const codigos = items.map((i) => i.productoCodigo).filter((x): x is string => !!x);
    const encontrados =
      ids.length + codigos.length > 0
        ? await this.prisma.cliente.producto.findMany({
            where: { emisorId, OR: [{ id: { in: ids } }, { codigo: { in: codigos } }] },
          })
        : [];
    const productos = await Promise.all(
      encontrados.map((p) => this.destinoDe(this.prisma.cliente, p)),
    );
    return items.map((item, i) => {
      const { productoId, productoCodigo, ...linea } = item;
      const indice = encontrados.findIndex((p) =>
        productoId ? p.id === productoId : p.codigo === productoCodigo,
      );
      const producto = productoId || productoCodigo ? productos[indice] : undefined;
      if ((productoId || productoCodigo) && !producto) {
        throw new BadRequestException({
          error: {
            code: 'PRODUCTO_NO_EXISTE',
            message: `Línea ${i + 1}: el producto ${productoCodigo ?? productoId} no está en el catálogo`,
          },
        });
      }
      const resuelto = {
        ...linea,
        codigo: linea.codigo ?? producto?.codigo,
        nombre: linea.nombre ?? producto?.nombre,
        descripcion: linea.descripcion ?? producto?.descripcion ?? undefined,
        unidad: linea.unidad ?? producto?.unidad,
        precioUnitario:
          linea.precioUnitario ?? (producto ? Number(producto.precioNeto) : undefined),
        exento: linea.exento ?? producto?.exento,
        productoId: producto?.id,
      };
      if (!resuelto.nombre || resuelto.precioUnitario === undefined || !resuelto.cantidad) {
        throw new BadRequestException({
          error: {
            code: 'LINEA_INCOMPLETA',
            message: `Línea ${i + 1}: falta nombre, cantidad o precio (o un producto del catálogo)`,
          },
        });
      }
      return resuelto as ItemResuelto;
    });
  }

  /**
   * Catálogo desde una línea del historial importado (ADR-016): busca por código, por alias del
   * código y por alias del nombre (un producto fusionado o recodificado se reconoce); crea el
   * producto si no hay nada, con el precio vigente desde la fecha del documento. Si existe, cambia
   * el precio sólo cuando el documento es posterior al último precio registrado. Con `simular` no
   * escribe.
   */
  async sincronizarDesdeHistorial(
    tx: Tx,
    emisorId: string,
    linea: {
      codigo: string;
      nombre: string;
      descripcion?: string;
      unidad?: string;
      precioNeto: number;
      exento: boolean;
    },
    fechaDocumento: Date,
    simular: boolean,
  ): Promise<{ productoId: string | null; accion: 'creado' | 'actualizado' | 'sin_cambios' }> {
    const precioNeto = Math.round(linea.precioNeto * 1e6) / 1e6;
    const encontrado =
      (await this.buscarPorCodigoOAlias(tx, emisorId, linea.codigo)) ??
      (await this.porAlias(tx, emisorId, linea.nombre));
    if (!encontrado) {
      if (simular) return { productoId: null, accion: 'creado' };
      const creado = await tx.producto.create({
        data: {
          emisorId,
          codigo: linea.codigo,
          nombre: linea.nombre.slice(0, 80),
          descripcion: linea.descripcion?.slice(0, 1000),
          unidad: (linea.unidad ?? 'UN').toUpperCase().slice(0, 4),
          precioNeto,
          exento: linea.exento,
          origen: 'historial',
          precios: { create: { precioNeto, vigenteDesde: fechaDocumento } },
        },
      });
      await auditar(tx, 'productos', creado.id, 'importar', null, creado);
      return { productoId: creado.id, accion: 'creado' };
    }
    const existente = await tx.producto.findUniqueOrThrow({
      where: { id: encontrado.id },
      include: { precios: { orderBy: { vigenteDesde: 'desc' }, take: 1 } },
    });
    const ultimo = existente.precios[0]?.vigenteDesde;
    if (Number(existente.precioNeto) === precioNeto || (ultimo && ultimo >= fechaDocumento)) {
      return { productoId: existente.id, accion: 'sin_cambios' };
    }
    if (simular) return { productoId: existente.id, accion: 'actualizado' };
    const { precios: _precios, ...antes } = existente;
    const despues = await tx.producto.update({
      where: { id: existente.id },
      data: { precioNeto, precios: { create: { precioNeto, vigenteDesde: fechaDocumento } } },
    });
    await auditar(tx, 'productos', existente.id, 'importar', antes, despues);
    return { productoId: existente.id, accion: 'actualizado' };
  }

  // --- Internos ---

  /** Uso por producto, en una sola consulta; devuelve una función para consultarlo por id. */
  private async usoDe(ids: string[]): Promise<(id: string) => UsoProducto> {
    const vacio: UsoProducto = { documentos: 0, cantidad: 0, ultimaVez: null, clientes: 0 };
    if (ids.length === 0) return () => vacio;
    const filas = await this.prisma.cliente.$queryRaw<
      Array<{
        productoId: string;
        documentos: number;
        cantidad: number;
        ultimaVez: Date | null;
        clientes: number;
      }>
    >`
      SELECT di.producto_id AS "productoId",
             COUNT(DISTINCT d.id)::int AS documentos,
             COALESCE(SUM(di.cantidad), 0)::float AS cantidad,
             MAX(d.fecha_emision) AS "ultimaVez",
             COUNT(DISTINCT d.receptor_id)::int AS clientes
      FROM dte_items di JOIN dtes d ON d.id = di.dte_id
      WHERE di.producto_id = ANY(${ids}::uuid[])
        AND d.estado::text <> ALL(${ESTADOS_SIN_USO}::text[])
      GROUP BY di.producto_id`;
    const mapa = new Map(
      filas.map((f) => [
        f.productoId,
        {
          documentos: f.documentos,
          cantidad: f.cantidad,
          ultimaVez: f.ultimaVez,
          clientes: f.clientes,
        },
      ]),
    );
    return (id) => mapa.get(id) ?? vacio;
  }

  private async fusionarEn(
    tx: Tx,
    emisorId: string,
    destinoId: string,
    origenIds: string[],
  ): Promise<ResultadoFusion> {
    const destino = await tx.producto.findFirst({ where: { id: destinoId, emisorId } });
    if (!destino) throw new NotFoundException(`Producto ${destinoId} no existe`);
    const destinoFinal = await this.destinoDe(tx, destino);
    const ids = [...new Set(origenIds)].filter((id) => id !== destinoFinal.id);
    const origenes = await tx.producto.findMany({ where: { id: { in: ids }, emisorId } });
    if (origenes.length !== ids.length) {
      throw new NotFoundException({
        error: { code: 'PRODUCTO_NO_EXISTE', message: 'Algún producto a fusionar no existe' },
      });
    }
    let lineas = 0;
    for (const origen of origenes) {
      if (origen.fusionadoEnId) {
        throw new ConflictException({
          error: {
            code: 'PRODUCTO_YA_FUSIONADO',
            message: `${origen.codigo} ya fue fusionado en otro producto`,
          },
        });
      }
      // Sumar kardex con costos distintos no tiene una respuesta correcta: primero se deja en cero.
      const movimientos = await tx.movimientoInventario.count({ where: { productoId: origen.id } });
      if (origen.controlaStock || movimientos > 0) {
        throw new ConflictException({
          error: {
            code: 'PRODUCTO_CON_INVENTARIO',
            message: `${origen.codigo} lleva inventario: no se fusiona en otro`,
          },
        });
      }
      const reapuntadas = await tx.dteItem.updateMany({
        where: { productoId: origen.id },
        data: { productoId: destinoFinal.id },
      });
      lineas += reapuntadas.count;
      // Lo que ya apuntaba al absorbido (alias, otros absorbidos) pasa al destino.
      await tx.productoAlias.updateMany({
        where: { productoId: origen.id },
        data: { productoId: destinoFinal.id },
      });
      await tx.producto.updateMany({
        where: { fusionadoEnId: origen.id },
        data: { fusionadoEnId: destinoFinal.id },
      });
      await this.registrarAlias(tx, emisorId, destinoFinal, [origen.codigo, origen.nombre]);
      const despues = await tx.producto.update({
        where: { id: origen.id },
        data: { activo: false, fusionadoEnId: destinoFinal.id },
      });
      await auditar(tx, 'productos', origen.id, 'fusionar', origen, despues);
    }
    return {
      destino: publico(destinoFinal),
      fusionados: origenes.length,
      lineasReapuntadas: lineas,
    };
  }

  /** Deja `textos` (código o nombre antiguos) como alias del producto, salvo los suyos propios. */
  private async registrarAlias(
    tx: Tx,
    emisorId: string,
    producto: Producto,
    textos: string[],
  ): Promise<void> {
    const propios = new Set([normalizarAlias(producto.codigo), normalizarAlias(producto.nombre)]);
    for (const alias of new Set(textos.map(normalizarAlias))) {
      if (!alias || propios.has(alias)) continue;
      await tx.productoAlias.upsert({
        where: { emisorId_alias: { emisorId, alias } },
        update: { productoId: producto.id },
        create: { emisorId, alias, productoId: producto.id },
      });
    }
  }

  private async porAlias(tx: Tx, emisorId: string, texto: string): Promise<Producto | null> {
    const alias = normalizarAlias(texto);
    if (!alias) return null;
    const fila = await tx.productoAlias.findUnique({
      where: { emisorId_alias: { emisorId, alias } },
      include: { producto: true },
    });
    return fila ? this.destinoDe(tx, fila.producto) : null;
  }

  private async buscarPorCodigoOAlias(
    tx: Tx | PrismaService['cliente'],
    emisorId: string,
    codigo: string,
  ): Promise<Producto | null> {
    const exacto = await tx.producto.findUnique({
      where: { emisorId_codigo: { emisorId, codigo } },
    });
    if (exacto) return this.destinoDe(tx, exacto);
    return this.porAlias(tx, emisorId, codigo);
  }

  /** El producto que queda tras seguir las fusiones (un absorbido apunta al que lo absorbió). */
  private async destinoDe(tx: Tx | PrismaService['cliente'], p: Producto): Promise<Producto> {
    let actual = p;
    for (let i = 0; actual.fusionadoEnId && i < 10; i += 1) {
      const siguiente = await tx.producto.findUnique({ where: { id: actual.fusionadoEnId } });
      if (!siguiente) break;
      actual = siguiente;
    }
    return actual;
  }

  private async crearEn(
    tx: Tx,
    datos: DatosProducto,
    accion: 'crear' | 'importar' = 'crear',
  ): Promise<ProductoPublico> {
    await this.verificarCodigoLibre(tx, datos.emisorId, datos.codigo);
    verificarInventario(datos.tipo, datos.controlaStock);
    await verificarProveedor(tx, datos.emisorId, datos.proveedorPreferidoId);
    const categoria = await categoriaCanonica(tx, datos.emisorId, datos.categoria);
    const creado = await tx.producto.create({
      data: {
        ...datos,
        ...(categoria !== undefined ? { categoria } : {}),
        origen: accion === 'importar' ? 'csv' : 'manual',
        precios: { create: { precioNeto: datos.precioNeto } },
      },
    });
    await auditar(tx, 'productos', creado.id, accion, null, creado);
    return publico(creado);
  }

  private async actualizarEn(
    tx: Tx,
    id: string,
    datos: DatosProductoParcial,
    accion: 'actualizar' | 'importar' = 'actualizar',
  ): Promise<ProductoPublico> {
    const antes = await tx.producto.findUniqueOrThrow({ where: { id } });
    if (datos.codigo && datos.codigo !== antes.codigo) {
      await this.verificarCodigoLibre(tx, antes.emisorId, datos.codigo);
    }
    verificarInventario(datos.tipo ?? antes.tipo, datos.controlaStock ?? antes.controlaStock);
    await verificarProveedor(tx, antes.emisorId, datos.proveedorPreferidoId);
    const cambiaPrecio =
      datos.precioNeto !== undefined && datos.precioNeto !== Number(antes.precioNeto);
    const categoria = await categoriaCanonica(tx, antes.emisorId, datos.categoria, id);
    const despues = await tx.producto.update({
      where: { id },
      data: {
        ...datos,
        ...(categoria !== undefined ? { categoria } : {}),
        ...(cambiaPrecio ? { precios: { create: { precioNeto: datos.precioNeto! } } } : {}),
      },
    });
    // Recodificar o renombrar deja el código y el nombre viejos como alias: el historial que los
    // cite sigue cayendo aquí.
    const viejos = [
      ...(datos.codigo && datos.codigo !== antes.codigo ? [antes.codigo] : []),
      ...(datos.nombre && datos.nombre !== antes.nombre ? [antes.nombre] : []),
    ];
    if (viejos.length > 0) await this.registrarAlias(tx, antes.emisorId, despues, viejos);
    await auditar(tx, 'productos', id, accion, antes, despues);
    return publico(despues);
  }

  private async verificarCodigoLibre(tx: Tx, emisorId: string, codigo: string): Promise<void> {
    const existente = await tx.producto.findUnique({
      where: { emisorId_codigo: { emisorId, codigo } },
    });
    if (existente) {
      throw new ConflictException({
        error: {
          code: 'PRODUCTO_DUPLICADO',
          message: `Ya existe un producto con código ${codigo}`,
          details: [existente.id],
        },
      });
    }
  }
}

export interface CategoriaProductos {
  categoria: string;
  productos: number;
}

/**
 * La categoría con la grafía que ya usa otro producto del emisor si coincide sin mayúsculas, tildes
 * ni signos («cables» cae en «Cables»), para no partir el filtro en dos. `undefined` y `null` pasan
 * tal cual (no cambia o se quita).
 */
export async function categoriaCanonica(
  tx: Tx,
  emisorId: string,
  categoria: string | null | undefined,
  excluirId?: string,
): Promise<string | null | undefined> {
  if (!categoria) return categoria === '' ? null : categoria;
  const clave = normalizarAlias(categoria);
  const existentes = await tx.producto.findMany({
    where: {
      emisorId,
      categoria: { not: null },
      ...(excluirId ? { id: { not: excluirId } } : {}),
    },
    select: { categoria: true },
    distinct: ['categoria'],
  });
  const igual = existentes.find((e) => e.categoria && normalizarAlias(e.categoria) === clave);
  return igual?.categoria ?? categoria;
}

function publico(p: Producto): ProductoPublico {
  const { fotoPath, ...resto } = p;
  return {
    ...resto,
    precioNeto: Number(p.precioNeto),
    stock: Number(p.stock),
    costoPromedio: Number(p.costoPromedio),
    stockMinimo: p.stockMinimo === null ? null : Number(p.stockMinimo),
    tieneFoto: !!fotoPath,
  };
}

/** El proveedor preferido tiene que ser una empresa del mismo emisor. */
async function verificarProveedor(
  tx: Tx,
  emisorId: string,
  proveedorId: string | null | undefined,
): Promise<void> {
  if (!proveedorId) return;
  const empresa = await tx.empresa.findUnique({ where: { id: proveedorId } });
  if (!empresa || empresa.emisorId !== emisorId) {
    throw new BadRequestException({
      error: { code: 'PROVEEDOR_NO_EXISTE', message: 'El proveedor preferido no existe' },
    });
  }
}

/** Sólo un bien lleva inventario: un servicio no tiene stock. */
function verificarInventario(tipo: string, controlaStock: boolean | undefined): void {
  if (controlaStock && tipo !== 'bien') {
    throw new BadRequestException({
      error: { code: 'SERVICIO_SIN_INVENTARIO', message: 'Un servicio no lleva inventario' },
    });
  }
}

function precioPublico(p: ProductoPrecio): PrecioHistorico {
  return { precioNeto: Number(p.precioNeto), vigenteDesde: p.vigenteDesde };
}

export { campoCsv, sinEscape };

function camposDesdeCsv(v: Record<string, string>): Record<string, unknown> {
  const crudo: Record<string, unknown> = {};
  const asignar = (clave: string, valor: unknown) => {
    if (valor !== undefined) crudo[clave] = valor;
  };
  asignar('nombre', sinEscape(columna(v, 'nombre', 'producto', 'glosa')));
  asignar('descripcion', sinEscape(columna(v, 'descripcion', 'detalle')));
  asignar('unidad', columna(v, 'unidad', 'um', 'unidad_medida'));
  asignar('categoria', sinEscape(columna(v, 'categoria', 'familia')));
  asignar('marca', sinEscape(columna(v, 'marca')));
  asignar('codigoBarras', columna(v, 'codigo_barras', 'ean', 'codigo_de_barras') || undefined);
  const minimo = numeroCsv(columna(v, 'stock_minimo', 'minimo'));
  if (minimo !== undefined) asignar('stockMinimo', minimo);
  asignar('exento', booleanoCsv(columna(v, 'exento', 'es_exento')));
  asignar('activo', booleanoCsv(columna(v, 'activo')));
  const tipo = columna(v, 'tipo');
  if (tipo) asignar('tipo', normalizarEncabezado(tipo));
  const impuesto = columna(v, 'impuesto_adicional', 'cod_imp_adic', 'codigo_impuesto_adicional');
  if (impuesto) asignar('impuestoAdicionalCodigo', numeroCsv(impuesto));
  const neto = numeroCsv(columna(v, 'precio_neto', 'precio', 'precio_unitario', 'valor'));
  const bruto = numeroCsv(columna(v, 'precio_bruto', 'precio_con_iva', 'precio_iva_incluido'));
  if (neto !== undefined) asignar('precioNeto', neto);
  else if (bruto !== undefined) {
    // Un producto exento no lleva IVA: su precio "con IVA" es el mismo.
    asignar('precioNeto', crudo.exento === true ? bruto : netoDesdeBruto(bruto));
  }
  return crudo;
}

function mensajesZod(error: z.ZodError): string {
  return error.issues.map((i) => `${i.path.join('.') || '(fila)'}: ${i.message}`).join('; ');
}
