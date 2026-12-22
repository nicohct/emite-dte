import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Gasto, Prisma } from '@emite-dte/database';
import { actorActual, exigirEmisor } from '../auth/contexto';
import { auditar } from '../comun/auditoria';
import { PrismaService } from '../comun/comun.module';
import { argsPagina, pagina, type Paginacion } from '../comun/paginacion';
import {
  columna,
  decodificarCsv,
  escribirCsv,
  fechaCsv,
  fechaDesdeCsv,
  leerCsv,
  numeroCsv,
  numeroCsvSalida,
  booleanoCsv,
} from '../comun/csv';
import type { ResultadoImportacion } from '../empresas/empresas.service';
import {
  CATEGORIAS_SUGERIDAS,
  esquemaGasto,
  type DatosEdicionGasto,
  type DatosGasto,
  type DatosImportacionGastos,
  type FiltroGastos,
} from './gastos.schemas';

type Tx = Prisma.TransactionClient;

/**
 * Gastos sin documento tributario chileno (ADR-026). La etapa 3 los asigna a importaciones; la
 * fase 8 los usará como egresos.
 */
@Injectable()
export class GastosService {
  constructor(private readonly prisma: PrismaService) {}

  async listar(filtro: FiltroGastos, paginacion: Paginacion) {
    exigirEmisor(filtro.emisorId);
    const filas = await this.prisma.cliente.gasto.findMany({
      where: condicion(filtro),
      include: { cuenta: { select: { id: true, nombre: true } } },
      orderBy: [{ fecha: 'desc' }, { id: 'desc' }],
      ...argsPagina(paginacion),
    });
    const resultado = pagina(filas, paginacion);
    const totales = await this.prisma.cliente.gasto.aggregate({
      where: condicion(filtro),
      _count: { _all: true },
      _sum: { monto: true },
    });
    return {
      ...resultado,
      data: resultado.data.map(gastoPublico),
      totales: { gastos: totales._count._all, monto: Number(totales._sum.monto ?? 0) },
    };
  }

  /** Las categorías en uso con cuántos gastos y su monto, más las sugeridas que falten. */
  async categorias(emisorId: string) {
    exigirEmisor(emisorId);
    const usadas = await this.prisma.cliente.gasto.groupBy({
      by: ['categoria'],
      where: { emisorId, categoria: { not: null } },
      _count: { _all: true },
      _sum: { monto: true },
    });
    const lista = usadas.map((u) => ({
      categoria: u.categoria!,
      gastos: u._count._all,
      monto: Number(u._sum.monto ?? 0),
    }));
    const vistas = new Set(lista.map((c) => c.categoria.toLowerCase()));
    for (const c of CATEGORIAS_SUGERIDAS) {
      if (!vistas.has(c.toLowerCase())) lista.push({ categoria: c, gastos: 0, monto: 0 });
    }
    return lista.sort((a, b) => b.gastos - a.gastos || a.categoria.localeCompare(b.categoria));
  }

  async exportarCsv(filtro: FiltroGastos): Promise<Buffer> {
    exigirEmisor(filtro.emisorId);
    const filas = await this.prisma.cliente.gasto.findMany({
      where: condicion(filtro),
      include: { cuenta: { select: { nombre: true } } },
      orderBy: [{ fecha: 'asc' }, { id: 'asc' }],
    });
    return escribirCsv(
      [
        'fecha',
        'descripcion',
        'categoria',
        'proveedor',
        'documento',
        'moneda',
        'monto_moneda',
        'tipo_cambio',
        'monto',
        'cuenta',
        'recurrente',
        'notas',
      ],
      filas.map((g) => [
        fechaCsv(g.fecha),
        g.descripcion,
        g.categoria ?? '',
        g.proveedor ?? '',
        g.documento ?? '',
        g.moneda,
        numeroCsvSalida(g.montoMoneda.toNumber()),
        g.tipoCambio === null ? '' : numeroCsvSalida(g.tipoCambio.toNumber()),
        numeroCsvSalida(g.monto),
        g.cuenta?.nombre ?? '',
        g.recurrente ? 'si' : 'no',
        g.notas ?? '',
      ]),
    );
  }

  /**
   * Gastos desde un CSV: `fecha`, `descripcion` y `monto` (pesos) por fila; opcionales `categoria`,
   * `proveedor`, `documento`, `cuenta` (por su nombre), `recurrente` y `notas`. Cada fila va por
   * separado: una con error no impide las demás.
   */
  async importarCsv(datos: DatosImportacionGastos): Promise<ResultadoImportacion> {
    exigirEmisor(datos.emisorId);
    const csv = leerCsv(decodificarCsv(Buffer.from(datos.csvBase64, 'base64')));
    const faltan = [
      ['fecha'],
      ['descripcion', 'glosa', 'detalle'],
      ['monto', 'total', 'valor'],
    ].filter((n) => !n.some((c) => csv.encabezados.includes(c)));
    if (faltan.length > 0) {
      throw new BadRequestException({
        error: {
          code: 'CSV_COLUMNAS',
          message: `El CSV debe tener las columnas ${faltan.map((n) => `"${n[0]}"`).join(', ')}`,
        },
      });
    }
    const cuentas = await this.prisma.cliente.cuentaTesoreria.findMany({
      where: { emisorId: datos.emisorId, activa: true },
      select: { id: true, nombre: true },
    });
    const cuentaPorNombre = new Map(cuentas.map((c) => [c.nombre.toLowerCase(), c.id]));
    const resultado: ResultadoImportacion = {
      filas: csv.filas.length,
      creadas: 0,
      actualizadas: 0,
      errores: [],
      simulado: datos.simular,
    };
    for (const fila of csv.filas) {
      try {
        const v = fila.valores;
        const fecha = fechaDesdeCsv(columna(v, 'fecha'));
        if (!fecha) throw new Error('Fecha inválida: use DD-MM-AAAA o AAAA-MM-DD');
        const cuentaTexto = columna(v, 'cuenta');
        const cuentaId = cuentaTexto ? cuentaPorNombre.get(cuentaTexto.toLowerCase()) : undefined;
        if (cuentaTexto && !cuentaId)
          throw new Error(`No hay una cuenta activa llamada «${cuentaTexto}»`);
        const recurrente = booleanoCsv(columna(v, 'recurrente'));
        const r = esquemaGasto.safeParse({
          emisorId: datos.emisorId,
          fecha,
          descripcion: columna(v, 'descripcion', 'glosa', 'detalle'),
          montoMoneda: numeroCsv(columna(v, 'monto', 'total', 'valor')),
          ...(columna(v, 'categoria') ? { categoria: columna(v, 'categoria') } : {}),
          ...(columna(v, 'proveedor') ? { proveedor: columna(v, 'proveedor') } : {}),
          ...(columna(v, 'documento', 'numero')
            ? { documento: columna(v, 'documento', 'numero') }
            : {}),
          ...(columna(v, 'notas') ? { notas: columna(v, 'notas') } : {}),
          ...(cuentaId ? { cuentaId } : {}),
          ...(recurrente !== undefined ? { recurrente } : {}),
        });
        if (!r.success) {
          throw new Error(
            r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
          );
        }
        if (!datos.simular) {
          await this.prisma.cliente.$transaction((tx) => this.crearEn(tx, r.data));
        }
        resultado.creadas += 1;
      } catch (error) {
        resultado.errores.push({
          fila: fila.numero,
          mensaje: error instanceof Error ? error.message : String(error),
        });
      }
    }
    return resultado;
  }

  async crear(datos: DatosGasto) {
    exigirEmisor(datos.emisorId);
    return gastoPublico(await this.prisma.cliente.$transaction((tx) => this.crearEn(tx, datos)));
  }

  /** También desde una importación, dentro de su transacción. */
  async crearEn(tx: Tx, datos: DatosGasto): Promise<Gasto> {
    const proveedor = await this.proveedorDe(tx, datos.emisorId, datos.proveedorId);
    await this.exigirCuenta(tx, datos.emisorId, datos.cuentaId);
    const creado = await tx.gasto.create({
      data: {
        ...datos,
        fecha: dia(datos.fecha),
        proveedor: datos.proveedor ?? proveedor,
        monto: montoEnPesos(datos.moneda, datos.montoMoneda, datos.tipoCambio),
        createdByTipo: actorActual().actorTipo,
        createdById: actorActual().actorId,
      },
    });
    await auditar(tx, 'gastos', creado.id, 'crear', null, creado);
    return creado;
  }

  /** Un gasto asignado a una importación no cambia: se quita de la carpeta primero. */
  async editar(id: string, datos: DatosEdicionGasto) {
    const antes = await this.obtener(id);
    await this.exigirLibre(id);
    const moneda = datos.moneda ?? antes.moneda;
    const montoMoneda = datos.montoMoneda ?? Number(antes.montoMoneda);
    const tipoCambio =
      datos.tipoCambio ?? (antes.tipoCambio === null ? undefined : Number(antes.tipoCambio));
    return gastoPublico(
      await this.prisma.cliente.$transaction(async (tx) => {
        const proveedor =
          datos.proveedorId !== undefined
            ? await this.proveedorDe(tx, antes.emisorId, datos.proveedorId)
            : undefined;
        if (datos.cuentaId) await this.exigirCuenta(tx, antes.emisorId, datos.cuentaId);
        const despues = await tx.gasto.update({
          where: { id },
          data: {
            ...datos,
            // Un texto vacío borra el campo.
            ...Object.fromEntries(
              (['categoria', 'proveedor', 'documento', 'notas'] as const)
                .filter((k) => datos[k] === '')
                .map((k) => [k, null]),
            ),
            ...(datos.fecha ? { fecha: dia(datos.fecha) } : {}),
            ...(proveedor && datos.proveedor === undefined ? { proveedor } : {}),
            tipoCambio: moneda === 'CLP' ? null : tipoCambio,
            monto: montoEnPesos(moneda, montoMoneda, tipoCambio),
          },
        });
        await auditar(tx, 'gastos', id, 'actualizar', antes, despues);
        return despues;
      }),
    );
  }

  async eliminar(id: string): Promise<void> {
    const antes = await this.obtener(id);
    await this.exigirLibre(id);
    const conciliado = await this.prisma.cliente.movimientoBancario.count({
      where: { gastoId: id },
    });
    if (conciliado > 0) {
      throw new ConflictException({
        error: {
          code: 'GASTO_CONCILIADO',
          message:
            'El gasto está cruzado con un movimiento del banco: deshaga esa conciliación en Bancos',
        },
      });
    }
    await this.prisma.cliente.$transaction(async (tx) => {
      await tx.gasto.delete({ where: { id } });
      await auditar(tx, 'gastos', id, 'actualizar', antes, null);
    });
  }

  async obtener(id: string): Promise<Gasto> {
    const g = await this.prisma.cliente.gasto.findUnique({ where: { id } });
    if (!g) throw new NotFoundException(`Gasto ${id} no existe`);
    exigirEmisor(g.emisorId);
    return g;
  }

  private async exigirLibre(id: string): Promise<void> {
    const usos = await this.prisma.cliente.importacionGasto.count({ where: { gastoId: id } });
    if (usos > 0) {
      throw new ConflictException({
        error: {
          code: 'GASTO_EN_USO',
          message: 'El gasto está asignado a una importación: quítalo de la carpeta primero',
        },
      });
    }
  }

  private async exigirCuenta(tx: Tx, emisorId: string, cuentaId?: string | null) {
    if (!cuentaId) return;
    const c = await tx.cuentaTesoreria.findFirst({ where: { id: cuentaId, emisorId } });
    if (!c) {
      throw new BadRequestException({
        error: { code: 'CUENTA_NO_EXISTE', message: `La cuenta ${cuentaId} no existe` },
      });
    }
    if (!c.activa) {
      throw new BadRequestException({
        error: { code: 'CUENTA_INACTIVA', message: `La cuenta ${c.nombre} está inactiva` },
      });
    }
  }

  private async proveedorDe(tx: Tx, emisorId: string, proveedorId?: string) {
    if (!proveedorId) return undefined;
    const empresa = await tx.empresa.findFirst({ where: { id: proveedorId, emisorId } });
    if (!empresa) {
      throw new BadRequestException({
        error: { code: 'PROVEEDOR_NO_EXISTE', message: `La empresa ${proveedorId} no existe` },
      });
    }
    return empresa.razonSocial;
  }
}

/** En pesos enteros: el monto en CLP o por el tipo de cambio. */
export function montoEnPesos(moneda: string, montoMoneda: number, tipoCambio?: number): bigint {
  if (moneda === 'CLP') return BigInt(Math.round(montoMoneda));
  if (!tipoCambio) {
    throw new BadRequestException({
      error: {
        code: 'TIPO_CAMBIO_REQUERIDO',
        message: `Un gasto en ${moneda} lleva el tipo de cambio`,
      },
    });
  }
  return BigInt(Math.round(montoMoneda * tipoCambio));
}

function condicion(filtro: FiltroGastos): Prisma.GastoWhereInput {
  return {
    emisorId: filtro.emisorId,
    ...(filtro.desde || filtro.hasta
      ? {
          fecha: {
            ...(filtro.desde ? { gte: dia(filtro.desde) } : {}),
            ...(filtro.hasta ? { lte: dia(filtro.hasta) } : {}),
          },
        }
      : {}),
    ...(filtro.q
      ? {
          OR: [
            { descripcion: { contains: filtro.q, mode: 'insensitive' as const } },
            { proveedor: { contains: filtro.q, mode: 'insensitive' as const } },
            { documento: { contains: filtro.q, mode: 'insensitive' as const } },
          ],
        }
      : {}),
    ...(filtro.categoria
      ? { categoria: { equals: filtro.categoria, mode: 'insensitive' as const } }
      : {}),
    ...(filtro.cuentaId ? { cuentaId: filtro.cuentaId } : {}),
    ...(filtro.recurrente ? { recurrente: filtro.recurrente === 'si' } : {}),
  };
}

export function gastoPublico(g: Gasto & { cuenta?: { id: string; nombre: string } | null }) {
  return {
    ...g,
    montoMoneda: Number(g.montoMoneda),
    tipoCambio: g.tipoCambio === null ? null : Number(g.tipoCambio),
    monto: Number(g.monto),
  };
}

function dia(fecha: string): Date {
  return new Date(`${fecha}T00:00:00Z`);
}
