import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { MovimientoBancario, Prisma } from '@emite-dte/database';
import { actorActual, exigirEmisor } from '../auth/contexto';
import { auditar } from '../comun/auditoria';
import { PrismaService } from '../comun/comun.module';
import { GastosService } from '../gastos/gastos.service';
import { PagosService } from '../pagos/pagos.service';
import type { DatosClasificar, DatosConciliar } from './bancos.schemas';
import { movimientoPublico } from './bancos.service';
import { patronDe, sugerir, type Regla } from './conciliacion';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const DIA = 86_400_000;

/**
 * Conciliación bancaria: sugiere con qué cruzar cada movimiento pendiente y,
 * cuando el usuario confirma, crea el cobro o pago, enlaza uno ya registrado, crea un
 * gasto sin DTE o un traspaso entre cuentas, o lo deja ignorado. Todo se puede deshacer.
 */
@Injectable()
export class ConciliacionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pagos: PagosService,
    private readonly gastos: GastosService,
  ) {}

  /** Sugerencias para los movimientos pendientes (hasta 200, los más antiguos primero). */
  async sugerencias(emisorId: string, cuentaId?: string) {
    exigirEmisor(emisorId);
    const pendientes = await this.prisma.cliente.movimientoBancario.findMany({
      where: { emisorId, estado: 'pendiente', ...(cuentaId ? { cuentaId } : {}) },
      include: { cuenta: { select: { id: true, nombre: true } } },
      orderBy: [{ fecha: 'asc' }, { id: 'asc' }],
      take: 200,
    });
    if (pendientes.length === 0) return { data: [], pendientes: 0 };
    const desde = new Date(pendientes[0]!.fecha.getTime() - 60 * DIA);
    const [cobros, porPagar, pagos, reglas] = await Promise.all([
      this.pagos.documentos({ emisorId, sentido: 'cobro', estado: 'abiertos' }),
      this.pagos.documentos({ emisorId, sentido: 'pago', estado: 'abiertos' }),
      this.prisma.cliente.pago.findMany({
        where: { emisorId, anuladoEn: null, fecha: { gte: desde }, movimientos: { none: {} } },
        include: { empresa: { select: { razonSocial: true } } },
        take: 2000,
      }),
      this.prisma.cliente.reglaConciliacion.findMany({ where: { emisorId } }),
    ]);
    const documentos = [...cobros.data, ...porPagar.data];
    const nombres = new Map(documentos.map((d) => [d.id, d]));
    const pagosLibres = pagos.map((p) => ({
      id: p.id,
      sentido: p.sentido,
      fecha: iso(p.fecha),
      monto: Number(p.monto),
      cuentaId: p.cuentaId,
      contraparte: p.empresa?.razonSocial ?? null,
    }));
    const data = pendientes.map((m) => {
      const s = sugerir(
        {
          id: m.id,
          fecha: iso(m.fecha),
          glosa: m.glosa,
          documento: m.documento,
          monto: Number(m.monto),
        },
        documentos,
        pagosLibres,
        reglas as Regla[],
        m.cuentaId,
      );
      return {
        movimiento: movimientoPublico(m),
        sugerencias: s.map((x) =>
          x.tipo === 'documentos'
            ? {
                ...x,
                documentos: x.documentos.map((d) => {
                  const doc = nombres.get(d.id)!;
                  return {
                    ...d,
                    tipoDte: doc.tipoDte,
                    folio: doc.folio,
                    saldo: doc.saldo,
                    vencimiento: doc.vencimiento,
                  };
                }),
              }
            : x.tipo === 'pago'
              ? { ...x, pago: pagosLibres.find((p) => p.id === x.pagoId) }
              : x,
        ),
      };
    });
    return { data, pendientes: data.length };
  }

  /** Cruza un movimiento con documentos (crea el cobro o pago) o con un pago ya registrado. */
  async conciliar(id: string, datos: DatosConciliar) {
    const m = await this.pendiente(id);
    const monto = Math.abs(Number(m.monto));
    const sentido = Number(m.monto) > 0 ? 'cobro' : 'pago';
    if (datos.tipo === 'pago') {
      const p = await this.prisma.cliente.pago.findFirst({
        where: { id: datos.pagoId, emisorId: m.emisorId },
        include: { movimientos: { select: { id: true } } },
      });
      if (!p || p.anuladoEn) {
        throw new NotFoundException({
          error: { code: 'PAGO_NO_EXISTE', message: 'El pago no existe o está anulado' },
        });
      }
      if (p.sentido !== sentido || Number(p.monto) !== monto) {
        throw new ConflictException({
          error: {
            code: 'PAGO_DISTINTO',
            message: `El ${p.sentido} es por $${Number(p.monto).toLocaleString('es-CL')} y el movimiento por $${monto.toLocaleString('es-CL')}`,
          },
        });
      }
      if (p.cuentaId && p.cuentaId !== m.cuentaId) {
        throw new ConflictException({
          error: { code: 'PAGO_OTRA_CUENTA', message: 'El pago está registrado en otra cuenta' },
        });
      }
      if (p.movimientos.length > 0) {
        throw new ConflictException({
          error: {
            code: 'PAGO_YA_CONCILIADO',
            message: 'El pago ya está cruzado con otro movimiento',
          },
        });
      }
      return this.prisma.cliente.$transaction(async (tx) => {
        if (!p.cuentaId)
          await tx.pago.update({ where: { id: p.id }, data: { cuentaId: m.cuentaId } });
        return this.marcar(tx, m, { pagoId: p.id, creadoAlConciliar: false });
      });
    }
    const asignado = datos.asignaciones.reduce((s, a) => s + a.monto, 0);
    if (asignado > monto) {
      throw new BadRequestException({
        error: {
          code: 'ASIGNADO_EXCEDE',
          message: 'Lo asignado a documentos no puede superar el monto del movimiento',
        },
      });
    }
    const pago = await this.pagos.registrar({
      emisorId: m.emisorId,
      sentido,
      fecha: iso(m.fecha),
      monto,
      medio: 'transferencia',
      referencia: (m.documento ? `${m.documento} ` : '') + m.glosa.slice(0, 80),
      cuentaId: m.cuentaId,
      empresaId: datos.empresaId,
      notas: 'Creado al conciliar la cartola',
      asignaciones: datos.asignaciones,
    });
    try {
      return await this.prisma.cliente.$transaction((tx) =>
        this.marcar(tx, m, { pagoId: pago.id, creadoAlConciliar: true }),
      );
    } catch (e) {
      // Otro usuario lo concilió entretanto: el pago recién creado sobra.
      await this.pagos.anular(
        pago.id,
        'Conciliación simultánea: el movimiento ya estaba conciliado',
      );
      throw e;
    }
  }

  /** Un movimiento sin documento: gasto sin DTE, traspaso entre cuentas propias o ignorado. */
  async clasificar(id: string, datos: DatosClasificar) {
    const m = await this.pendiente(id);
    const r = await this.aplicar(m, datos);
    if (datos.recordar) await this.recordar(m, datos);
    return r;
  }

  /** Aplica las reglas aprendidas a los pendientes que calzan. Devuelve cuántos se clasificaron. */
  async aplicarReglas(emisorId: string, cuentaId?: string) {
    exigirEmisor(emisorId);
    const [reglas, pendientes] = await Promise.all([
      this.prisma.cliente.reglaConciliacion.findMany({ where: { emisorId } }),
      this.prisma.cliente.movimientoBancario.findMany({
        where: { emisorId, estado: 'pendiente', ...(cuentaId ? { cuentaId } : {}) },
        take: 2000,
      }),
    ]);
    let aplicados = 0;
    const errores: string[] = [];
    for (const m of pendientes) {
      const glosa = patronDe(m.glosa);
      const sentido = Number(m.monto) > 0 ? 'abono' : 'cargo';
      const regla = reglas.find(
        (r) => r.sentido === sentido && r.patron && glosa.includes(r.patron),
      );
      if (!regla) continue;
      try {
        await this.aplicar(
          m,
          regla.accion === 'gasto'
            ? {
                tipo: 'gasto',
                descripcion: regla.descripcion ?? undefined,
                categoria: regla.categoria ?? undefined,
                recordar: false,
              }
            : regla.accion === 'traspaso' && regla.cuentaDestinoId
              ? { tipo: 'traspaso', cuentaId: regla.cuentaDestinoId, recordar: false }
              : { tipo: 'ignorar', nota: 'Regla aprendida', recordar: false },
        );
        await this.prisma.cliente.reglaConciliacion.update({
          where: { id: regla.id },
          data: { usos: { increment: 1 } },
        });
        aplicados++;
      } catch (e) {
        errores.push(`${iso(m.fecha)} ${m.glosa}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return { aplicados, errores };
  }

  /** Vuelve un movimiento a pendiente; anula o borra lo que creó la conciliación. */
  async deshacer(id: string) {
    const m = await this.prisma.cliente.movimientoBancario.findUnique({ where: { id } });
    if (!m) throw new NotFoundException(`Movimiento ${id} no existe`);
    exigirEmisor(m.emisorId);
    if (m.estado === 'pendiente') return movimientoPublico(m);
    if (m.pagoId && m.creadoAlConciliar) {
      const p = await this.prisma.cliente.pago.findUnique({ where: { id: m.pagoId } });
      if (p && !p.anuladoEn) await this.pagos.anular(p.id, 'Conciliación bancaria deshecha');
    }
    return this.prisma.cliente.$transaction(async (tx) => {
      if (m.traspasoId) {
        // El traspaso puede estar en dos movimientos (la salida de una cuenta y la entrada en otra).
        await tx.movimientoBancario.updateMany({
          where: { traspasoId: m.traspasoId },
          data: libre,
        });
        await tx.traspasoTesoreria.delete({ where: { id: m.traspasoId } });
      }
      if (m.gastoId && m.creadoAlConciliar) {
        await tx.movimientoBancario.update({ where: { id: m.id }, data: { gastoId: null } });
        const enUso = await tx.importacionGasto.count({ where: { gastoId: m.gastoId } });
        if (enUso === 0) await tx.gasto.delete({ where: { id: m.gastoId } });
      }
      const despues = await tx.movimientoBancario.update({ where: { id: m.id }, data: libre });
      await auditar(
        tx,
        'movimientos_bancarios',
        m.id,
        'actualizar',
        estadoDe(m),
        estadoDe(despues),
      );
      return movimientoPublico(despues);
    });
  }

  /** Saldo de la cuenta en la aplicación frente al último que informó el banco. */
  async cuadratura(emisorId: string, cuentaId: string) {
    exigirEmisor(emisorId);
    const cuentas = await this.pagos.cuentas(emisorId);
    const cuenta = cuentas.find((c) => c.id === cuentaId);
    if (!cuenta) {
      throw new NotFoundException({
        error: { code: 'CUENTA_NO_EXISTE', message: `La cuenta ${cuentaId} no existe` },
      });
    }
    const [ultimo, ultimaCartola, pendientes] = await Promise.all([
      this.prisma.cliente.movimientoBancario.findFirst({
        where: { cuentaId, saldo: { not: null } },
        orderBy: [{ fecha: 'desc' }, { createdAt: 'desc' }],
      }),
      this.prisma.cliente.cartola.findFirst({
        where: { cuentaId, saldoFinal: { not: null } },
        orderBy: [{ hasta: 'desc' }, { createdAt: 'desc' }],
      }),
      this.prisma.cliente.movimientoBancario.aggregate({
        where: { cuentaId, estado: 'pendiente' },
        _count: { _all: true },
        _sum: { monto: true },
      }),
    ]);
    const banco =
      ultimaCartola && (!ultimo || ultimaCartola.hasta >= ultimo.fecha)
        ? { saldo: Number(ultimaCartola.saldoFinal), fecha: iso(ultimaCartola.hasta) }
        : ultimo
          ? { saldo: Number(ultimo.saldo), fecha: iso(ultimo.fecha) }
          : null;
    return {
      cuenta: { id: cuenta.id, nombre: cuenta.nombre },
      saldoAplicacion: cuenta.saldo,
      banco,
      pendientes: {
        movimientos: pendientes._count._all,
        monto: Number(pendientes._sum.monto ?? 0),
      },
      diferencia: banco ? cuenta.saldo - banco.saldo : null,
    };
  }

  async reglas(emisorId: string) {
    exigirEmisor(emisorId);
    return this.prisma.cliente.reglaConciliacion.findMany({
      where: { emisorId },
      orderBy: [{ usos: 'desc' }, { createdAt: 'desc' }],
    });
  }

  async eliminarRegla(id: string) {
    const r = await this.prisma.cliente.reglaConciliacion.findUnique({ where: { id } });
    if (!r) throw new NotFoundException(`Regla ${id} no existe`);
    exigirEmisor(r.emisorId);
    await this.prisma.cliente.$transaction(async (tx) => {
      await tx.reglaConciliacion.delete({ where: { id } });
      await auditar(tx, 'reglas_conciliacion', id, 'eliminar', r, null);
    });
  }

  // --- interno ---

  private async pendiente(id: string): Promise<MovimientoBancario> {
    const m = await this.prisma.cliente.movimientoBancario.findUnique({ where: { id } });
    if (!m) throw new NotFoundException(`Movimiento ${id} no existe`);
    exigirEmisor(m.emisorId);
    if (m.estado !== 'pendiente') {
      throw new ConflictException({
        error: {
          code: 'MOVIMIENTO_NO_PENDIENTE',
          message: 'El movimiento ya está conciliado o ignorado: deshágalo primero',
        },
      });
    }
    return m;
  }

  private async aplicar(m: MovimientoBancario, datos: DatosClasificar) {
    const monto = Math.abs(Number(m.monto));
    if (datos.tipo === 'gasto') {
      if (Number(m.monto) > 0) {
        throw new BadRequestException({
          error: {
            code: 'ABONO_NO_ES_GASTO',
            message: 'Un abono no es un gasto: concílielo con un cobro o ignórelo',
          },
        });
      }
      const gasto = await this.gastos.crear({
        emisorId: m.emisorId,
        fecha: iso(m.fecha),
        descripcion: datos.descripcion ?? m.glosa.slice(0, 200),
        ...(datos.categoria ? { categoria: datos.categoria } : {}),
        ...(m.documento ? { documento: m.documento } : {}),
        moneda: 'CLP',
        montoMoneda: monto,
        cuentaId: m.cuentaId,
        notas: 'Creado al conciliar la cartola',
      });
      return this.prisma.cliente.$transaction((tx) =>
        this.marcar(tx, m, { gastoId: gasto.id, creadoAlConciliar: true }),
      );
    }
    if (datos.tipo === 'traspaso') {
      if (datos.cuentaId === m.cuentaId) {
        throw new BadRequestException({
          error: { code: 'MISMA_CUENTA', message: 'Un traspaso va a otra cuenta' },
        });
      }
      const otra = await this.prisma.cliente.cuentaTesoreria.findFirst({
        where: { id: datos.cuentaId, emisorId: m.emisorId },
      });
      if (!otra) {
        throw new NotFoundException({
          error: { code: 'CUENTA_NO_EXISTE', message: `La cuenta ${datos.cuentaId} no existe` },
        });
      }
      const sale = Number(m.monto) < 0;
      // El mismo traspaso visto desde la otra cuenta, si su cartola ya llegó.
      const espejo = await this.prisma.cliente.movimientoBancario.findFirst({
        where: {
          cuentaId: otra.id,
          estado: 'pendiente',
          monto: -m.monto,
          fecha: {
            gte: new Date(m.fecha.getTime() - 3 * DIA),
            lte: new Date(m.fecha.getTime() + 3 * DIA),
          },
        },
        orderBy: { fecha: 'asc' },
      });
      return this.prisma.cliente.$transaction(async (tx) => {
        const t = await tx.traspasoTesoreria.create({
          data: {
            emisorId: m.emisorId,
            cuentaOrigenId: sale ? m.cuentaId : otra.id,
            cuentaDestinoId: sale ? otra.id : m.cuentaId,
            fecha: m.fecha,
            monto: BigInt(monto),
            nota: m.glosa.slice(0, 300),
            createdByTipo: actorActual().actorTipo,
            createdById: actorActual().actorId,
          },
        });
        if (espejo) await this.marcar(tx, espejo, { traspasoId: t.id, creadoAlConciliar: true });
        return this.marcar(tx, m, { traspasoId: t.id, creadoAlConciliar: true });
      });
    }
    return this.prisma.cliente.$transaction((tx) =>
      this.marcar(tx, m, { estado: 'ignorado', nota: datos.nota ?? null }),
    );
  }

  private async marcar(
    tx: Prisma.TransactionClient,
    m: MovimientoBancario,
    cambios: {
      pagoId?: string;
      gastoId?: string;
      traspasoId?: string;
      creadoAlConciliar?: boolean;
      estado?: 'ignorado';
      nota?: string | null;
    },
  ) {
    const { estado, ...resto } = cambios;
    // Sólo si sigue pendiente: dos personas conciliando el mismo movimiento no lo duplican.
    const r = await tx.movimientoBancario.updateMany({
      where: { id: m.id, estado: 'pendiente' },
      data: { ...resto, estado: estado ?? 'conciliado', conciliadoEn: new Date() },
    });
    if (r.count === 0) {
      throw new ConflictException({
        error: { code: 'MOVIMIENTO_NO_PENDIENTE', message: 'El movimiento ya fue conciliado' },
      });
    }
    const despues = await tx.movimientoBancario.findUniqueOrThrow({ where: { id: m.id } });
    await auditar(tx, 'movimientos_bancarios', m.id, 'actualizar', estadoDe(m), estadoDe(despues));
    return movimientoPublico(despues);
  }

  private async recordar(m: MovimientoBancario, datos: DatosClasificar) {
    const patron = patronDe(m.glosa);
    if (patron.length < 4) return;
    const sentido = Number(m.monto) > 0 ? 'abono' : 'cargo';
    const campos = {
      accion: datos.tipo,
      categoria: datos.tipo === 'gasto' ? (datos.categoria ?? null) : null,
      descripcion: datos.tipo === 'gasto' ? (datos.descripcion ?? null) : null,
      cuentaDestinoId: datos.tipo === 'traspaso' ? datos.cuentaId : null,
    };
    await this.prisma.cliente.reglaConciliacion.upsert({
      where: { emisorId_patron_sentido: { emisorId: m.emisorId, patron, sentido } },
      create: { emisorId: m.emisorId, patron, sentido, ...campos },
      update: campos,
    });
  }
}

const libre = {
  estado: 'pendiente' as const,
  pagoId: null,
  gastoId: null,
  traspasoId: null,
  creadoAlConciliar: false,
  nota: null,
  conciliadoEn: null,
};

function estadoDe(m: MovimientoBancario) {
  return {
    estado: m.estado,
    pagoId: m.pagoId,
    gastoId: m.gastoId,
    traspasoId: m.traspasoId,
    nota: m.nota,
    fecha: iso(m.fecha),
    monto: Number(m.monto),
  };
}
