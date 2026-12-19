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
import type { DatosEdicionGasto, DatosGasto, FiltroGastos } from './gastos.schemas';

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
      where: {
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
      },
      orderBy: [{ fecha: 'desc' }, { id: 'desc' }],
      ...argsPagina(paginacion),
    });
    const resultado = pagina(filas, paginacion);
    return { ...resultado, data: resultado.data.map(gastoPublico) };
  }

  async crear(datos: DatosGasto) {
    exigirEmisor(datos.emisorId);
    return gastoPublico(await this.prisma.cliente.$transaction((tx) => this.crearEn(tx, datos)));
  }

  /** También desde una importación, dentro de su transacción. */
  async crearEn(tx: Tx, datos: DatosGasto): Promise<Gasto> {
    const proveedor = await this.proveedorDe(tx, datos.emisorId, datos.proveedorId);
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
        const despues = await tx.gasto.update({
          where: { id },
          data: {
            ...datos,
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

export function gastoPublico(g: Gasto) {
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
