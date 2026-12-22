import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, type CuentaTesoreria, type Pago } from '@emite-dte/database';
import { fechaChile } from '@emite-dte/dte-core';
import { actorActual, exigirEmisor } from '../auth/contexto';
import { auditar } from '../comun/auditoria';
import { ColaService, PrismaService } from '../comun/comun.module';
import { argsPagina, pagina, type Paginacion } from '../comun/paginacion';
import { EmisoresService } from '../emisores/emisores.service';
import {
  agruparAntiguedad,
  saldoDocumento,
  vencimientoPorOmision,
  PLANTILLA_RECORDATORIO,
  type SaldoDocumento,
} from './calculos';
import { armarCobranza } from './cobranza';
import type {
  DatosConfigPagos,
  DatosCuenta,
  DatosEdicionCuenta,
  DatosMarcarPagadas,
  DatosPago,
  FiltroDocumentos,
  FiltroPagos,
} from './pagos.schemas';

type Cliente = Prisma.TransactionClient;
type Sentido = 'cobro' | 'pago';

/** Documentos emitidos que se cobran: facturas, boletas y notas de débito. */
export const TIPOS_COBRO = [33, 34, 39, 41, 56];
/** Documentos recibidos que se pagan. */
export const TIPOS_PAGO = [33, 34, 56];
/** Emitidos que no cuentan: no existen para el cliente. */
const ESTADOS_FUERA = ['borrador', 'descartado', 'rechazado', 'folio_anulado', 'anulado'] as const;

/** Tope de documentos en una respuesta; con más, `truncado`. */
const MAX_DOCUMENTOS = 1000;

export interface DocumentoPorPagar extends SaldoDocumento {
  id: string;
  sentido: Sentido;
  tipoDte: number;
  folio: number;
  fechaEmision: string;
  vencimiento: string;
  contraparte: { id: string | null; rut: string | null; razonSocial: string };
  categoriaGasto: string | null;
}

const dia = (fecha: string) => new Date(`${fecha}T00:00:00Z`);
const iso = (fecha: Date) => fecha.toISOString().slice(0, 10);

/**
 * Cobros y pagos: cuentas de tesorería, pagos repartidos entre documentos y el
 * saldo de cada factura emitida o recibida. Un pago no se borra: se anula con su motivo.
 */
@Injectable()
export class PagosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly emisores: EmisoresService,
    private readonly cola: ColaService,
  ) {}

  // --- Cuentas de tesorería ---

  async cuentas(emisorId: string) {
    exigirEmisor(emisorId);
    const cuentas = await this.prisma.cliente.cuentaTesoreria.findMany({
      where: { emisorId },
      orderBy: [{ activa: 'desc' }, { nombre: 'asc' }],
    });
    return Promise.all(cuentas.map((c) => this.conSaldo(c)));
  }

  async crearCuenta(datos: DatosCuenta) {
    exigirEmisor(datos.emisorId);
    return this.prisma.cliente.$transaction(async (tx) => {
      await this.exigirNombreLibre(tx, datos.emisorId, datos.nombre);
      const creada = await tx.cuentaTesoreria.create({
        data: {
          ...datos,
          saldoInicial: BigInt(datos.saldoInicial),
          saldoInicialFecha: dia(datos.saldoInicialFecha),
        },
      });
      await auditar(tx, 'cuentas_tesoreria', creada.id, 'crear', null, creada);
      return this.conSaldo(creada);
    });
  }

  async actualizarCuenta(id: string, datos: DatosEdicionCuenta) {
    const antes = await this.cuenta(id);
    return this.prisma.cliente.$transaction(async (tx) => {
      if (datos.nombre && datos.nombre !== antes.nombre) {
        await this.exigirNombreLibre(tx, antes.emisorId, datos.nombre);
      }
      const { saldoInicial, saldoInicialFecha, ...resto } = datos;
      const despues = await tx.cuentaTesoreria.update({
        where: { id },
        data: {
          ...resto,
          ...(saldoInicial !== undefined ? { saldoInicial: BigInt(saldoInicial) } : {}),
          ...(saldoInicialFecha ? { saldoInicialFecha: dia(saldoInicialFecha) } : {}),
        },
      });
      await auditar(tx, 'cuentas_tesoreria', id, 'actualizar', antes, despues);
      return this.conSaldo(despues);
    });
  }

  /** Desde cuándo se registran cobros y pagos (lo anterior se da por pagado) y la plantilla del recordatorio. */
  async config(emisorId: string) {
    const e = await this.emisores.obtener(emisorId);
    return {
      pagosDesde: e.pagosDesde ? iso(e.pagosDesde) : null,
      plantillaRecordatorio: e.plantillaRecordatorio,
      plantillaPorOmision: PLANTILLA_RECORDATORIO,
    };
  }

  async guardarConfig(datos: DatosConfigPagos) {
    const antes = await this.emisores.obtener(datos.emisorId);
    const cambios = {
      ...(datos.pagosDesde !== undefined
        ? { pagosDesde: datos.pagosDesde ? dia(datos.pagosDesde) : null }
        : {}),
      ...(datos.plantillaRecordatorio !== undefined
        ? { plantillaRecordatorio: datos.plantillaRecordatorio || null }
        : {}),
    };
    await this.prisma.cliente.$transaction(async (tx) => {
      await tx.emisor.update({ where: { id: datos.emisorId }, data: cambios });
      await auditar(
        tx,
        'emisores',
        datos.emisorId,
        'actualizar',
        Object.fromEntries(
          Object.keys(cambios).map((k) => [k, antes[k as keyof typeof antes] ?? null]),
        ),
        cambios,
      );
    });
    return this.config(datos.emisorId);
  }

  // --- Antigüedad, estado de cuenta y recordatorios ---

  /** Lo abierto por cobrar o por pagar, por contraparte y en tramos de días vencidos. */
  async antiguedad(emisorId: string, sentido: Sentido) {
    const emisor = await this.emisores.obtener(emisorId);
    const abiertos = await this.cargar(this.prisma.cliente, emisor, sentido, {
      soloAbiertos: true,
    });
    return { corte: fechaChile(), ...agruparAntiguedad(abiertos) };
  }

  /** Lo abierto con un cliente o proveedor, sus últimos pagos y a qué correos se le enviaría. */
  async estadoCuenta(emisorId: string, empresaId: string, sentido: Sentido) {
    const emisor = await this.emisores.obtener(emisorId);
    const empresa = await this.prisma.cliente.empresa.findFirst({
      where: { id: empresaId, emisorId },
      include: {
        correosDte: { where: { activo: true }, orderBy: { createdAt: 'asc' } },
        contactos: true,
      },
    });
    if (!empresa) {
      throw new NotFoundException({
        error: { code: 'EMPRESA_NO_EXISTE', message: `La empresa ${empresaId} no existe` },
      });
    }
    const documentos = (
      await this.cargar(this.prisma.cliente, emisor, sentido, { soloAbiertos: true, empresaId })
    )
      .filter((d) => d.saldo > 0)
      .sort((a, b) => a.vencimiento.localeCompare(b.vencimiento));
    const pagos = await this.prisma.cliente.pago.findMany({
      where: { emisorId, empresaId, sentido, anuladoEn: null },
      orderBy: [{ fecha: 'desc' }, { createdAt: 'desc' }],
      take: 10,
    });
    const { totales } = agruparAntiguedad(documentos);
    return {
      corte: fechaChile(),
      empresa: { id: empresa.id, rut: empresa.rut, razonSocial: empresa.razonSocial },
      correos: correosDe(empresa),
      documentos,
      pagos: pagos.map(pagoPublico),
      totales,
    };
  }

  /** Arma el estado de cuenta de un cliente y lo encola para enviarlo por correo. */
  async enviarEstadoCuenta(datos: { emisorId: string; empresaId: string; para?: string[] }) {
    const estado = await this.estadoCuenta(datos.emisorId, datos.empresaId, 'cobro');
    const para = datos.para ?? estado.correos;
    if (para.length === 0) {
      throw new BadRequestException({
        error: {
          code: 'SIN_CORREO',
          message: `${estado.empresa.razonSocial} no tiene correo DTE ni contacto con correo: indique a quién enviarlo`,
        },
      });
    }
    const emisor = await this.emisores.obtener(datos.emisorId);
    const mensaje = armarCobranza(
      'estado_cuenta',
      emisor,
      estado.empresa.razonSocial,
      estado.documentos,
      estado.corte,
    );
    await this.encolar('estado_cuenta', datos.emisorId, datos.empresaId, para, mensaje, estado);
    return { encolado: true, para, asunto: mensaje.asunto, documentos: estado.documentos.length };
  }

  /**
   * Recordatorio de cobro en lote: un correo por cliente con algo vencido, con todo lo que tiene
   * abierto. `simular` (por omisión) sólo los arma para revisarlos; sin él, los encola.
   */
  async recordatorios(datos: { emisorId: string; empresaIds?: string[]; simular: boolean }) {
    const emisor = await this.emisores.obtener(datos.emisorId);
    const abiertos = await this.cargar(this.prisma.cliente, emisor, 'cobro', {
      soloAbiertos: true,
    });
    const porEmpresa = new Map<string, DocumentoPorPagar[]>();
    const sinFicha: string[] = [];
    for (const d of abiertos) {
      if (d.saldo <= 0) continue;
      const id = d.contraparte.id;
      if (!id) {
        if (d.diasVencido > 0) sinFicha.push(d.contraparte.razonSocial);
        continue;
      }
      if (datos.empresaIds && !datos.empresaIds.includes(id)) continue;
      porEmpresa.set(id, [...(porEmpresa.get(id) ?? []), d]);
    }
    const ids = [...porEmpresa.entries()]
      .filter(([, docs]) => docs.some((d) => d.diasVencido > 0))
      .map(([id]) => id);
    const empresas = await this.prisma.cliente.empresa.findMany({
      where: { id: { in: ids }, emisorId: datos.emisorId },
      include: {
        correosDte: { where: { activo: true }, orderBy: { createdAt: 'asc' } },
        contactos: true,
      },
    });
    const hoy = fechaChile();
    const resultado = [];
    for (const empresa of empresas.sort((a, b) => a.razonSocial.localeCompare(b.razonSocial))) {
      const docs = porEmpresa
        .get(empresa.id)!
        .sort((a, b) => a.vencimiento.localeCompare(b.vencimiento));
      const para = correosDe(empresa);
      const mensaje = armarCobranza('recordatorio', emisor, empresa.razonSocial, docs, hoy);
      const fila = {
        empresaId: empresa.id,
        razonSocial: empresa.razonSocial,
        para,
        documentos: docs.length,
        total: docs.reduce((s, d) => s + d.saldo, 0),
        vencido: docs.reduce((s, d) => s + (d.diasVencido > 0 ? d.saldo : 0), 0),
        asunto: mensaje.asunto,
        texto: mensaje.texto,
        encolado: false,
        motivo: para.length === 0 ? 'Sin correo DTE ni contacto con correo' : null,
      };
      if (!datos.simular && para.length > 0) {
        await this.encolar('recordatorio', datos.emisorId, empresa.id, para, mensaje, {
          documentos: docs.map((d) => d.id),
          total: fila.total,
        });
        fila.encolado = true;
      }
      resultado.push(fila);
    }
    return {
      simulado: datos.simular,
      data: resultado,
      encolados: resultado.filter((r) => r.encolado).length,
      sinFicha: [...new Set(sinFicha)],
    };
  }

  private async encolar(
    origen: 'estado_cuenta' | 'recordatorio',
    emisorId: string,
    empresaId: string,
    para: string[],
    mensaje: { asunto: string; texto: string; html: string },
    detalle: unknown,
  ) {
    await this.cola.encolarMensaje({ emisorId, empresaId, para, origen, ...mensaje });
    // Queda en el registro de cambios de la empresa: a quién, cuándo y qué.
    await this.prisma.cliente.$transaction((tx) =>
      auditar(tx, 'empresas', empresaId, 'actualizar', null, {
        [origen === 'recordatorio' ? 'recordatorioCobro' : 'estadoCuenta']: {
          para,
          asunto: mensaje.asunto,
          detalle,
        },
      }),
    );
  }

  // --- Documentos con su saldo ---

  async documentos(filtro: FiltroDocumentos) {
    const emisor = await this.emisores.obtener(filtro.emisorId);
    const todos = await this.cargar(this.prisma.cliente, emisor, filtro.sentido, {
      soloAbiertos: filtro.estado !== 'pagada' && filtro.estado !== 'todos',
      desde: filtro.desde,
      hasta: filtro.hasta,
      empresaId: filtro.empresaId,
    });
    const q = filtro.q?.toLowerCase().replace(/[.\s]/g, '');
    const elegidos = todos.filter(
      (d) =>
        (filtro.estado === 'todos' ||
          (filtro.estado === 'abiertos' ? d.saldo > 0 : d.estado === filtro.estado)) &&
        (!q ||
          d.contraparte.razonSocial.toLowerCase().replace(/[.\s]/g, '').includes(q) ||
          (d.contraparte.rut ?? '').toLowerCase().replace(/[.\s]/g, '').includes(q)),
    );
    elegidos.sort(
      (a, b) =>
        a.vencimiento.localeCompare(b.vencimiento) || a.fechaEmision.localeCompare(b.fechaEmision),
    );
    return {
      data: elegidos.slice(0, MAX_DOCUMENTOS),
      truncado: elegidos.length > MAX_DOCUMENTOS,
      totales: {
        documentos: elegidos.length,
        saldo: elegidos.reduce((s, d) => s + d.saldo, 0),
        vencido: elegidos.reduce((s, d) => s + (d.estado === 'vencida' ? d.saldo : 0), 0),
      },
    };
  }

  // --- Pagos ---

  async listar(filtro: FiltroPagos, paginacion: Paginacion) {
    exigirEmisor(filtro.emisorId);
    const filas = await this.prisma.cliente.pago.findMany({
      where: {
        emisorId: filtro.emisorId,
        ...(filtro.sentido ? { sentido: filtro.sentido } : {}),
        ...(filtro.cuentaId ? { cuentaId: filtro.cuentaId } : {}),
        ...(filtro.empresaId ? { empresaId: filtro.empresaId } : {}),
        ...(filtro.anulados === 'no' ? { anuladoEn: null } : {}),
        ...(filtro.desde || filtro.hasta
          ? {
              fecha: {
                ...(filtro.desde ? { gte: dia(filtro.desde) } : {}),
                ...(filtro.hasta ? { lte: dia(filtro.hasta) } : {}),
              },
            }
          : {}),
      },
      include: INCLUIR_PAGO,
      orderBy: [{ fecha: 'desc' }, { id: 'desc' }],
      ...argsPagina(paginacion),
    });
    return pagina(filas.map(pagoPublico), paginacion);
  }

  async registrar(datos: DatosPago) {
    const emisor = await this.emisores.obtener(datos.emisorId);
    await this.exigirCuenta(datos.emisorId, datos.cuentaId);
    const pago = await this.prisma.cliente.$transaction(async (tx) => {
      const docs = await this.bloquearYCargar(
        tx,
        emisor,
        datos.sentido,
        datos.asignaciones.map((a) => (datos.sentido === 'cobro' ? a.dteId : a.recibidoId)),
        datos.asignaciones.some((a) => (datos.sentido === 'cobro' ? !a.dteId : !a.recibidoId)),
      );
      for (const a of datos.asignaciones) {
        const d = docs.get((datos.sentido === 'cobro' ? a.dteId : a.recibidoId)!)!;
        if (a.monto > d.saldo) {
          throw new ConflictException({
            error: {
              code: 'MONTO_EXCEDE_SALDO',
              message: `${nombreDocumento(d)} tiene un saldo de $${d.saldo.toLocaleString('es-CL')}`,
            },
          });
        }
      }
      const empresaId = await this.contraparte(tx, emisor.id, datos.empresaId, [...docs.values()]);
      return this.crearPago(tx, {
        emisorId: emisor.id,
        sentido: datos.sentido,
        fecha: datos.fecha,
        monto: datos.monto,
        medio: datos.medio,
        referencia: datos.referencia,
        cuentaId: datos.cuentaId,
        empresaId,
        notas: datos.notas,
        asignaciones: datos.asignaciones.map((a) => ({
          dteId: a.dteId,
          recibidoId: a.recibidoId,
          monto: a.monto,
        })),
      });
    });
    return pagoPublico(pago);
  }

  async marcarPagadas(datos: DatosMarcarPagadas) {
    const emisor = await this.emisores.obtener(datos.emisorId);
    await this.exigirCuenta(datos.emisorId, datos.cuentaId);
    return this.prisma.cliente.$transaction(async (tx) => {
      const docs = await this.bloquearYCargar(tx, emisor, datos.sentido, datos.documentos, false);
      const omitidos: Array<{ id: string; motivo: string }> = [];
      let creados = 0;
      let monto = 0;
      for (const id of new Set(datos.documentos)) {
        const d = docs.get(id)!;
        if (d.saldo <= 0) {
          omitidos.push({ id, motivo: `${nombreDocumento(d)} no tiene saldo` });
          continue;
        }
        await this.crearPago(tx, {
          emisorId: emisor.id,
          sentido: datos.sentido,
          fecha: datos.fecha,
          monto: d.saldo,
          medio: datos.medio,
          referencia: datos.referencia,
          cuentaId: datos.cuentaId,
          empresaId: d.contraparte.id ?? undefined,
          asignaciones: [
            datos.sentido === 'cobro'
              ? { dteId: id, monto: d.saldo }
              : { recibidoId: id, monto: d.saldo },
          ],
        });
        creados += 1;
        monto += d.saldo;
      }
      return { creados, monto, omitidos };
    });
  }

  async anular(id: string, motivo: string) {
    const antes = await this.prisma.cliente.pago.findUnique({ where: { id } });
    if (!antes) throw new NotFoundException(`Pago ${id} no existe`);
    exigirEmisor(antes.emisorId);
    if (antes.anuladoEn) {
      throw new ConflictException({
        error: { code: 'PAGO_ANULADO', message: 'El pago ya está anulado' },
      });
    }
    return this.prisma.cliente.$transaction(async (tx) => {
      const despues = await tx.pago.update({
        where: { id },
        data: { anuladoEn: new Date(), anuladoMotivo: motivo },
        include: INCLUIR_PAGO,
      });
      // Un movimiento del banco cruzado con este pago vuelve a quedar por conciliar.
      await tx.movimientoBancario.updateMany({
        where: { pagoId: id },
        data: {
          estado: 'pendiente',
          pagoId: null,
          creadoAlConciliar: false,
          conciliadoEn: null,
          nota: 'El pago con que estaba conciliado se anuló',
        },
      });
      await auditar(tx, 'pagos', id, 'actualizar', antes, despues);
      return pagoPublico(despues);
    });
  }

  // --- Internos ---

  private async cuenta(id: string): Promise<CuentaTesoreria> {
    const c = await this.prisma.cliente.cuentaTesoreria.findUnique({ where: { id } });
    if (!c) throw new NotFoundException(`Cuenta ${id} no existe`);
    exigirEmisor(c.emisorId);
    return c;
  }

  private async exigirCuenta(emisorId: string, cuentaId?: string) {
    if (!cuentaId) return;
    const c = await this.prisma.cliente.cuentaTesoreria.findUnique({ where: { id: cuentaId } });
    if (!c || c.emisorId !== emisorId) throw new NotFoundException(`Cuenta ${cuentaId} no existe`);
    if (!c.activa) {
      throw new BadRequestException({
        error: { code: 'CUENTA_INACTIVA', message: `La cuenta ${c.nombre} está inactiva` },
      });
    }
  }

  private async exigirNombreLibre(tx: Cliente, emisorId: string, nombre: string) {
    const otra = await tx.cuentaTesoreria.findUnique({
      where: { emisorId_nombre: { emisorId, nombre } },
    });
    if (otra) {
      throw new ConflictException({
        error: { code: 'CUENTA_REPETIDA', message: `Ya hay una cuenta llamada «${nombre}»` },
      });
    }
  }

  /** Saldo de la cuenta: el inicial más lo cobrado menos lo pagado desde su fecha. */
  private async conSaldo(c: CuentaTesoreria) {
    const sumas = await this.prisma.cliente.pago.groupBy({
      by: ['sentido'],
      where: { cuentaId: c.id, anuladoEn: null, fecha: { gte: c.saldoInicialFecha } },
      _sum: { monto: true },
    });
    const de = (s: Sentido) => Number(sumas.find((x) => x.sentido === s)?._sum.monto ?? 0);
    // Los gastos sin DTE (arriendo, sueldos, comisiones) que se pagaron desde esta cuenta.
    const gastos = await this.prisma.cliente.gasto.aggregate({
      where: { cuentaId: c.id, fecha: { gte: c.saldoInicialFecha } },
      _sum: { monto: true },
    });
    const gastado = Number(gastos._sum.monto ?? 0);
    // Traspasos entre cuentas propias (conciliación bancaria).
    const [entra, sale] = await Promise.all(
      (['cuentaDestinoId', 'cuentaOrigenId'] as const).map((campo) =>
        this.prisma.cliente.traspasoTesoreria.aggregate({
          where: { [campo]: c.id, fecha: { gte: c.saldoInicialFecha } },
          _sum: { monto: true },
        }),
      ),
    );
    const traspasado = Number(entra!._sum.monto ?? 0) - Number(sale!._sum.monto ?? 0);
    const saldoInicial = Number(c.saldoInicial);
    // El link token de Fintoc no sale de la base, ni cifrado.
    // Ni la clave de las cartolas: sólo si hay una guardada.
    const { fintocLinkTokenCifrado, mapeoCartola, claveCartolaCifrada, ...cuenta } = c;
    return {
      ...cuenta,
      fintocConectada: fintocLinkTokenCifrado !== null && cuenta.fintocAccountId !== null,
      columnasCartola: mapeoCartola !== null,
      claveCartola: claveCartolaCifrada !== null,
      saldoInicial,
      saldoInicialFecha: iso(c.saldoInicialFecha),
      cobrado: de('cobro'),
      pagado: de('pago'),
      gastado,
      traspasado,
      saldo: saldoInicial + de('cobro') - de('pago') - gastado + traspasado,
    };
  }

  /**
   * Bloquea los documentos (dos pagos a la vez no pueden pasarse del saldo) y los carga con su
   * saldo. Responde 404 si alguno no es del emisor o no se cobra/paga.
   */
  private async bloquearYCargar(
    tx: Cliente,
    emisor: { id: string; ambiente: string; pagosDesde: Date | null },
    sentido: Sentido,
    ids: Array<string | undefined>,
    faltaDocumento: boolean,
  ): Promise<Map<string, DocumentoPorPagar>> {
    if (faltaDocumento) {
      throw new BadRequestException({
        error: {
          code: 'DOCUMENTO_DEL_OTRO_SENTIDO',
          message:
            sentido === 'cobro'
              ? 'Un cobro se asigna a documentos emitidos (dteId)'
              : 'Un pago se asigna a documentos recibidos (recibidoId)',
        },
      });
    }
    const unicos = [...new Set(ids.filter((x): x is string => !!x))];
    if (unicos.length === 0) return new Map();
    const lista = Prisma.join(unicos.map((id) => Prisma.sql`${id}::uuid`));
    if (sentido === 'cobro')
      await tx.$queryRaw`SELECT id FROM dtes WHERE id IN (${lista}) FOR UPDATE`;
    else await tx.$queryRaw`SELECT id FROM dtes_recibidos WHERE id IN (${lista}) FOR UPDATE`;
    const docs = await this.cargar(tx, emisor, sentido, { ids: unicos });
    const porId = new Map(docs.map((d) => [d.id, d]));
    for (const id of unicos) {
      if (!porId.has(id)) {
        throw new NotFoundException({
          error: {
            code: 'DOCUMENTO_NO_EXISTE',
            message: `El documento ${id} no existe o no se ${sentido === 'cobro' ? 'cobra' : 'paga'}`,
          },
        });
      }
    }
    return porId;
  }

  /** El cliente o proveedor del pago: el indicado o el de los documentos, que deben ser el mismo. */
  private async contraparte(
    tx: Cliente,
    emisorId: string,
    empresaId: string | undefined,
    docs: DocumentoPorPagar[],
  ): Promise<string | undefined> {
    const ruts = new Set(docs.map((d) => d.contraparte.rut ?? d.contraparte.razonSocial));
    if (ruts.size > 1) {
      throw new BadRequestException({
        error: {
          code: 'CONTRAPARTE_DISTINTA',
          message: 'Un pago se reparte entre documentos de un mismo cliente o proveedor',
        },
      });
    }
    if (!empresaId) return docs.find((d) => d.contraparte.id)?.contraparte.id ?? undefined;
    const empresa = await tx.empresa.findUnique({ where: { id: empresaId } });
    if (!empresa || empresa.emisorId !== emisorId) {
      throw new NotFoundException(`Empresa ${empresaId} no existe`);
    }
    const doc = docs[0];
    if (doc && doc.contraparte.id !== empresa.id && doc.contraparte.rut !== empresa.rut) {
      throw new BadRequestException({
        error: {
          code: 'CONTRAPARTE_DISTINTA',
          message: `Los documentos son de ${doc.contraparte.razonSocial}, no de ${empresa.razonSocial}`,
        },
      });
    }
    return empresa.id;
  }

  private async crearPago(
    tx: Cliente,
    p: {
      emisorId: string;
      sentido: Sentido;
      fecha: string;
      monto: number;
      medio: DatosPago['medio'];
      referencia?: string;
      cuentaId?: string;
      empresaId?: string;
      notas?: string;
      asignaciones: Array<{ dteId?: string; recibidoId?: string; monto: number }>;
    },
  ) {
    const creado = await tx.pago.create({
      data: {
        emisorId: p.emisorId,
        sentido: p.sentido,
        fecha: dia(p.fecha),
        monto: BigInt(p.monto),
        medio: p.medio,
        referencia: p.referencia,
        cuentaId: p.cuentaId,
        empresaId: p.empresaId,
        notas: p.notas,
        createdByTipo: actorActual().actorTipo,
        createdById: actorActual().actorId,
        asignaciones: {
          create: p.asignaciones.map((a) => ({
            dteId: a.dteId,
            recibidoId: a.recibidoId,
            monto: BigInt(a.monto),
          })),
        },
      },
      include: INCLUIR_PAGO,
    });
    await auditar(tx, 'pagos', creado.id, 'crear', null, creado);
    return creado;
  }

  /** Documentos que se cobran o pagan, con lo cobrado, las notas de crédito y su saldo. */
  private async cargar(
    db: Cliente,
    emisor: { id: string; ambiente: string; pagosDesde: Date | null },
    sentido: Sentido,
    opciones: {
      ids?: string[];
      soloAbiertos?: boolean;
      desde?: string;
      hasta?: string;
      empresaId?: string;
    },
  ): Promise<DocumentoPorPagar[]> {
    const hoy = fechaChile();
    const desdeHistorial = emisor.pagosDesde;
    const rango = {
      ...(opciones.desde ? { gte: dia(opciones.desde) } : {}),
      ...(opciones.hasta ? { lte: dia(opciones.hasta) } : {}),
      // Lo anterior a «pagos desde» está pagado: si sólo interesan los abiertos, ni se carga.
      ...(opciones.soloAbiertos && desdeHistorial && !opciones.desde
        ? { gte: desdeHistorial }
        : {}),
    };
    const fechaEmision = Object.keys(rango).length ? rango : undefined;
    const ambiente = emisor.ambiente as 'certificacion' | 'produccion';

    if (sentido === 'cobro') {
      const [dtes, notas] = await Promise.all([
        db.dte.findMany({
          where: {
            emisorId: emisor.id,
            ambiente,
            tipoDte: { in: TIPOS_COBRO },
            folio: { not: null },
            estado: { notIn: [...ESTADOS_FUERA] },
            ...(opciones.ids ? { id: { in: opciones.ids } } : {}),
            ...(fechaEmision ? { fechaEmision } : {}),
            ...(opciones.empresaId ? { receptorId: opciones.empresaId } : {}),
          },
          select: {
            id: true,
            tipoDte: true,
            folio: true,
            fechaEmision: true,
            fechaVencimiento: true,
            montoTotal: true,
            receptorId: true,
            receptorSnapshot: true,
            receptor: { select: { condicionPago: true, diasCredito: true } },
          },
        }),
        db.dte.findMany({
          where: {
            emisorId: emisor.id,
            ambiente,
            tipoDte: 61,
            folio: { not: null },
            estado: { notIn: [...ESTADOS_FUERA] },
          },
          select: {
            montoTotal: true,
            referencias: { select: { tipoDocRef: true, folioRef: true } },
          },
        }),
      ]);
      const pagado = await this.pagadoPor(
        db,
        'dteId',
        dtes.map((d) => d.id),
      );
      const rebajas = new Map<string, number>();
      for (const n of notas) {
        const ref = n.referencias.find((r) => TIPOS_COBRO.includes(Number(r.tipoDocRef)));
        if (!ref) continue;
        const clave = `${Number(ref.tipoDocRef)}|${Number(ref.folioRef)}`;
        rebajas.set(clave, (rebajas.get(clave) ?? 0) + Number(n.montoTotal));
      }
      return dtes.map((d) => {
        const receptor = d.receptorSnapshot as { rut?: string | null; razonSocial?: string };
        const emision = iso(d.fechaEmision);
        const vencimiento = d.fechaVencimiento
          ? iso(d.fechaVencimiento)
          : vencimientoPorOmision(emision, d.receptor);
        return {
          id: d.id,
          sentido,
          tipoDte: d.tipoDte,
          folio: d.folio!,
          fechaEmision: emision,
          vencimiento,
          contraparte: {
            id: d.receptorId,
            rut: receptor.rut ?? null,
            razonSocial: receptor.razonSocial ?? '',
          },
          categoriaGasto: null,
          ...saldoDocumento({
            total: Number(d.montoTotal),
            notasCredito: rebajas.get(`${d.tipoDte}|${d.folio}`) ?? 0,
            pagado: pagado.get(d.id) ?? 0,
            vencimiento,
            hoy,
            historico: !!desdeHistorial && d.fechaEmision < desdeHistorial,
          }),
        };
      });
    }

    const [recibidos, notas] = await Promise.all([
      db.dteRecibido.findMany({
        where: {
          emisorId: emisor.id,
          ambiente,
          tipoDte: { in: TIPOS_PAGO },
          estado: { not: 'reclamado' },
          ...(opciones.ids ? { id: { in: opciones.ids } } : {}),
          ...(fechaEmision ? { fechaEmision } : {}),
          ...(opciones.empresaId ? { proveedorId: opciones.empresaId } : {}),
        },
        select: {
          id: true,
          tipoDte: true,
          folio: true,
          fechaEmision: true,
          fechaVencimiento: true,
          montoTotal: true,
          rutEmisor: true,
          razonSocialEmisor: true,
          proveedorId: true,
          categoriaGasto: true,
          proveedor: { select: { condicionPago: true, diasCredito: true } },
        },
      }),
      db.dteRecibido.findMany({
        where: { emisorId: emisor.id, ambiente, tipoDte: 61, estado: { not: 'reclamado' } },
        select: {
          rutEmisor: true,
          montoTotal: true,
          referencias: { select: { tipoDocRef: true, folioRef: true } },
        },
      }),
    ]);
    const pagado = await this.pagadoPor(
      db,
      'recibidoId',
      recibidos.map((r) => r.id),
    );
    const rebajas = new Map<string, number>();
    for (const n of notas) {
      const ref = n.referencias.find((r) => TIPOS_PAGO.includes(Number(r.tipoDocRef)));
      if (!ref) continue;
      const clave = `${n.rutEmisor}|${Number(ref.tipoDocRef)}|${Number(ref.folioRef)}`;
      rebajas.set(clave, (rebajas.get(clave) ?? 0) + Number(n.montoTotal));
    }
    return recibidos.map((r) => {
      const emision = iso(r.fechaEmision);
      const vencimiento = r.fechaVencimiento
        ? iso(r.fechaVencimiento)
        : vencimientoPorOmision(emision, r.proveedor);
      return {
        id: r.id,
        sentido,
        tipoDte: r.tipoDte,
        folio: r.folio,
        fechaEmision: emision,
        vencimiento,
        contraparte: { id: r.proveedorId, rut: r.rutEmisor, razonSocial: r.razonSocialEmisor },
        categoriaGasto: r.categoriaGasto,
        ...saldoDocumento({
          total: Number(r.montoTotal),
          notasCredito: rebajas.get(`${r.rutEmisor}|${r.tipoDte}|${r.folio}`) ?? 0,
          pagado: pagado.get(r.id) ?? 0,
          vencimiento,
          hoy,
          historico: !!desdeHistorial && r.fechaEmision < desdeHistorial,
        }),
      };
    });
  }

  /** Lo asignado en pagos vigentes, por documento. */
  private async pagadoPor(
    db: Cliente,
    campo: 'dteId' | 'recibidoId',
    ids: string[],
  ): Promise<Map<string, number>> {
    if (ids.length === 0) return new Map();
    const sumas = await db.pagoAsignacion.groupBy({
      by: [campo],
      where: { [campo]: { in: ids }, pago: { anuladoEn: null } },
      _sum: { monto: true },
    });
    return new Map(
      sumas.map((s) => [
        (s as Record<string, unknown>)[campo] as string,
        Number(s._sum.monto ?? 0),
      ]),
    );
  }
}

const INCLUIR_PAGO = {
  cuenta: { select: { id: true, nombre: true } },
  empresa: { select: { id: true, razonSocial: true, rut: true } },
  asignaciones: {
    include: {
      dte: { select: { id: true, tipoDte: true, folio: true } },
      recibido: { select: { id: true, tipoDte: true, folio: true, razonSocialEmisor: true } },
    },
  },
} satisfies Prisma.PagoInclude;

type PagoCompleto = Prisma.PagoGetPayload<{ include: typeof INCLUIR_PAGO }>;

function nombreDocumento(d: { tipoDte: number; folio: number }): string {
  const nombres: Record<number, string> = {
    33: 'La factura',
    34: 'La factura exenta',
    39: 'La boleta',
    41: 'La boleta exenta',
    56: 'La nota de débito',
  };
  return `${nombres[d.tipoDte] ?? `El documento ${d.tipoDte}`} N° ${d.folio}`;
}

export function pagoPublico(p: PagoCompleto | Pago) {
  const completo = p as PagoCompleto;
  return {
    id: p.id,
    emisorId: p.emisorId,
    sentido: p.sentido,
    fecha: iso(p.fecha),
    monto: Number(p.monto),
    medio: p.medio,
    referencia: p.referencia,
    notas: p.notas,
    anuladoEn: p.anuladoEn,
    anuladoMotivo: p.anuladoMotivo,
    createdAt: p.createdAt,
    cuenta: completo.cuenta ?? null,
    empresa: completo.empresa ?? null,
    asignaciones: (completo.asignaciones ?? []).map((a) => ({
      id: a.id,
      monto: Number(a.monto),
      dte: a.dte,
      recibido: a.recibido,
    })),
  };
}

/** Correos DTE activos del cliente o, sin ellos, los de sus contactos. */
function correosDe(e: {
  correosDte: Array<{ email: string }>;
  contactos: Array<{ email: string | null }>;
}): string[] {
  const dte = e.correosDte.map((c) => c.email);
  if (dte.length > 0) return [...new Set(dte)];
  return [...new Set(e.contactos.map((c) => c.email).filter((x): x is string => !!x))];
}
