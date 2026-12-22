import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  type Cartola,
  type CuentaTesoreria,
  type MovimientoBancario,
} from '@emite-dte/database';
import { fechaChile } from '@emite-dte/dte-core';
import { actorActual, exigirEmisor } from '../auth/contexto';
import { auditar } from '../comun/auditoria';
import { CifradorService, ConfigService, PrismaService } from '../comun/comun.module';
import { argsPagina, pagina, type Paginacion } from '../comun/paginacion';
import {
  esquemaMapeoCartola,
  type DatosImportarCartola,
  type DatosVistaPreviaCartola,
  type FiltroMovimientos,
} from './bancos.schemas';
import { ClienteFintoc, ErrorFintoc, deFintoc } from './fintoc';
import { clavesDelRut } from './office-cifrado';
import {
  abrirArchivo,
  CartolaIlegible,
  detectarColumnas,
  huellas,
  leerCartola,
  muestraDeFilas,
  type CartolaLeida,
  type MapeoCartola,
} from './lectores';

const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Cartolas bancarias: se suben a una cuenta de tesorería, se leen (MT940, CSV o
 * Excel) y sus movimientos quedan pendientes de conciliar. Un movimiento que ya llegó en otra
 * cartola de la misma cuenta no se repite; el mismo archivo dos veces se rechaza.
 */
/** Columnas guardadas de una cuenta; si lo guardado ya no es válido, como si no hubiera. */
function mapeoGuardado(cuenta: CuentaTesoreria): MapeoCartola | null {
  if (!cuenta.mapeoCartola) return null;
  const r = esquemaMapeoCartola.safeParse(cuenta.mapeoCartola);
  return r.success ? r.data : null;
}

@Injectable()
export class BancosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly cifrador: CifradorService,
  ) {}

  private async cuentaActiva(emisorId: string, cuentaId: string): Promise<CuentaTesoreria> {
    exigirEmisor(emisorId);
    const cuenta = await this.prisma.cliente.cuentaTesoreria.findFirst({
      where: { id: cuentaId, emisorId },
    });
    if (!cuenta) {
      throw new NotFoundException({
        error: { code: 'CUENTA_NO_EXISTE', message: `La cuenta ${cuentaId} no existe` },
      });
    }
    if (!cuenta.activa) {
      throw new BadRequestException({
        error: { code: 'CUENTA_INACTIVA', message: `La cuenta ${cuenta.nombre} está inactiva` },
      });
    }
    return cuenta;
  }

  async importar(datos: DatosImportarCartola) {
    const cuenta = await this.cuentaActiva(datos.emisorId, datos.cuentaId);
    const bytes = Buffer.from(datos.archivoBase64, 'base64');
    if (bytes.length > 5 * 1024 * 1024) {
      throw new BadRequestException({
        error: { code: 'ARCHIVO_GRANDE', message: 'La cartola supera 5 MB' },
      });
    }
    const sha = createHash('sha256').update(bytes).digest('hex');
    const repetida = await this.prisma.cliente.cartola.findUnique({
      where: { cuentaId_archivoSha256: { cuentaId: cuenta.id, archivoSha256: sha } },
    });
    if (repetida) {
      throw new ConflictException({
        error: {
          code: 'CARTOLA_REPETIDA',
          message: `Este archivo ya se importó en ${cuenta.nombre} el ${iso(repetida.createdAt)}`,
        },
      });
    }
    let leida;
    try {
      leida = await leerCartola(
        bytes,
        datos.nombre,
        datos.mapeo ?? mapeoGuardado(cuenta),
        await this.clavesPosibles(cuenta, datos.clave),
      );
    } catch (e) {
      if (e instanceof CartolaIlegible) {
        throw new BadRequestException({ error: { code: e.codigo, message: e.message } });
      }
      throw e;
    }
    const resumen = await this.guardar(cuenta, leida, datos.nombre, sha, datos.simular);
    // La clave que abrió el archivo queda cifrada para las próximas cartolas de la cuenta.
    if (!datos.simular && leida.claveUsada && datos.recordarClave) {
      await this.guardarClave(cuenta, leida.claveUsada);
    }
    // Las columnas elegidas a mano quedan para las próximas cartolas de la cuenta.
    if (!datos.simular && datos.mapeo && leida.formato === 'columnas') {
      await this.prisma.cliente.$transaction(async (tx) => {
        await tx.cuentaTesoreria.update({
          where: { id: cuenta.id },
          data: { mapeoCartola: datos.mapeo as unknown as Prisma.InputJsonValue },
        });
        await auditar(tx, 'cuentas_tesoreria', cuenta.id, 'actualizar', null, {
          mapeoCartola: datos.mapeo,
        });
      });
    }
    return resumen;
  }

  /**
   * Las primeras filas del archivo y las columnas que se proponen (las guardadas para la cuenta o
   * las reconocidas por su nombre), para elegirlas a mano. Si el banco tiene lector propio, lo dice
   * y no hace falta elegir nada.
   */
  async vistaPrevia(datos: DatosVistaPreviaCartola) {
    const cuenta = await this.cuentaActiva(datos.emisorId, datos.cuentaId);
    const bytes = Buffer.from(datos.archivoBase64, 'base64');
    if (bytes.length > 5 * 1024 * 1024) {
      throw new BadRequestException({
        error: { code: 'ARCHIVO_GRANDE', message: 'La cartola supera 5 MB' },
      });
    }
    let archivo;
    try {
      archivo = await abrirArchivo(
        bytes,
        datos.nombre,
        await this.clavesPosibles(cuenta, datos.clave),
      );
    } catch (e) {
      if (e instanceof CartolaIlegible) {
        throw new BadRequestException({ error: { code: e.codigo, message: e.message } });
      }
      throw e;
    }
    const guardado = mapeoGuardado(cuenta);
    return {
      lectorPropio: archivo.propio,
      filas: muestraDeFilas(archivo.filas),
      guardado,
      sugerido: guardado ?? detectarColumnas(archivo.filas),
    };
  }

  /**
   * Claves para abrir un Excel protegido, en orden: la que se escribió, la guardada de la cuenta y
   * las que suelen salir del RUT de la empresa. Todas se usan en memoria.
   */
  private async clavesPosibles(cuenta: CuentaTesoreria, escrita?: string): Promise<string[]> {
    const emisor = await this.prisma.cliente.emisor.findUnique({
      where: { id: cuenta.emisorId },
      select: { rut: true },
    });
    const guardada = cuenta.claveCartolaCifrada
      ? this.cifrador.get().descifrarTexto(Buffer.from(cuenta.claveCartolaCifrada))
      : null;
    return [
      ...new Set(
        [escrita, guardada, ...clavesDelRut(emisor?.rut ?? '')].filter((c): c is string => !!c),
      ),
    ];
  }

  private async guardarClave(cuenta: CuentaTesoreria, clave: string) {
    const actual = cuenta.claveCartolaCifrada
      ? this.cifrador.get().descifrarTexto(Buffer.from(cuenta.claveCartolaCifrada))
      : null;
    if (actual === clave) return;
    await this.prisma.cliente.$transaction(async (tx) => {
      await tx.cuentaTesoreria.update({
        where: { id: cuenta.id },
        data: { claveCartolaCifrada: this.cifrador.get().cifrarTexto(clave) },
      });
      // La clave no va en la auditoría: sólo que se guardó.
      await auditar(tx, 'cuentas_tesoreria', cuenta.id, 'actualizar', null, {
        claveCartola: 'guardada',
      });
    });
  }

  /** Olvida la clave de cartola guardada de la cuenta. */
  async olvidarClave(emisorId: string, cuentaId: string) {
    const cuenta = await this.cuentaActiva(emisorId, cuentaId);
    await this.prisma.cliente.$transaction(async (tx) => {
      await tx.cuentaTesoreria.update({
        where: { id: cuenta.id },
        data: { claveCartolaCifrada: null },
      });
      await auditar(tx, 'cuentas_tesoreria', cuenta.id, 'actualizar', null, {
        claveCartola: 'olvidada',
      });
    });
  }

  /** Olvida las columnas guardadas de la cuenta: la próxima cartola vuelve a reconocerlas. */
  async olvidarColumnas(emisorId: string, cuentaId: string) {
    const cuenta = await this.cuentaActiva(emisorId, cuentaId);
    await this.prisma.cliente.$transaction(async (tx) => {
      await tx.cuentaTesoreria.update({
        where: { id: cuenta.id },
        data: { mapeoCartola: Prisma.DbNull },
      });
      await auditar(
        tx,
        'cuentas_tesoreria',
        cuenta.id,
        'actualizar',
        {
          mapeoCartola: cuenta.mapeoCartola,
        },
        { mapeoCartola: null },
      );
    });
  }

  /** Guarda los movimientos nuevos de una cartola (o de una sincronización) y su registro. */
  private async guardar(
    cuenta: CuentaTesoreria,
    leida: CartolaLeida | (Omit<CartolaLeida, 'formato'> & { formato: 'fintoc' }),
    nombre: string,
    sha: string,
    simular: boolean,
  ) {
    const datos = { emisorId: cuenta.emisorId, nombre, simular };
    const lista = huellas(cuenta.id, leida.movimientos);
    const existentes = new Set(
      (
        await this.prisma.cliente.movimientoBancario.findMany({
          where: { cuentaId: cuenta.id, huella: { in: lista } },
          select: { huella: true },
        })
      ).map((m) => m.huella),
    );
    const nuevos = leida.movimientos
      .map((m, i) => ({ ...m, huella: lista[i]! }))
      .filter((m) => !existentes.has(m.huella));
    const fechas = leida.movimientos.map((m) => m.fecha).sort();
    const desde = fechas[0]!;
    const hasta = fechas[fechas.length - 1]!;
    const avisos = [...leida.avisos];
    if (desde < iso(cuenta.saldoInicialFecha)) {
      avisos.push(
        `La cartola parte el ${desde}, antes del saldo inicial de la cuenta (${iso(cuenta.saldoInicialFecha)}): esos movimientos no cuentan en el saldo de la aplicación.`,
      );
    }
    const resumen = {
      simulado: datos.simular,
      formato: leida.formato,
      movimientos: leida.movimientos.length,
      nuevos: nuevos.length,
      duplicados: leida.movimientos.length - nuevos.length,
      desde,
      hasta,
      abonos: leida.movimientos.filter((m) => m.monto > 0).reduce((s, m) => s + m.monto, 0),
      cargos: -leida.movimientos.filter((m) => m.monto < 0).reduce((s, m) => s + m.monto, 0),
      saldoInicial: leida.saldoInicial,
      saldoFinal: leida.saldoFinal,
      avisos,
      muestra: leida.movimientos.slice(0, 10),
      cartolaId: null as string | null,
    };
    if (datos.simular) return resumen;
    const cartola = await this.prisma.cliente.$transaction(async (tx) => {
      const c = await tx.cartola.create({
        data: {
          emisorId: datos.emisorId,
          cuentaId: cuenta.id,
          formato: leida.formato,
          archivoNombre: datos.nombre,
          archivoSha256: sha,
          desde: dia(desde),
          hasta: dia(hasta),
          saldoInicial: leida.saldoInicial === null ? null : BigInt(leida.saldoInicial),
          saldoFinal: leida.saldoFinal === null ? null : BigInt(leida.saldoFinal),
          movimientos: resumen.movimientos,
          nuevos: resumen.nuevos,
          duplicados: resumen.duplicados,
          createdByTipo: actorActual().actorTipo,
          createdById: actorActual().actorId,
        },
      });
      if (nuevos.length) {
        await tx.movimientoBancario.createMany({
          data: nuevos.map((m) => ({
            emisorId: datos.emisorId,
            cuentaId: cuenta.id,
            cartolaId: c.id,
            fecha: dia(m.fecha),
            glosa: m.glosa,
            documento: m.documento,
            monto: BigInt(m.monto),
            saldo: m.saldo === null ? null : BigInt(m.saldo),
            huella: m.huella,
          })),
          skipDuplicates: true,
        });
      }
      await auditar(tx, 'cartolas', c.id, 'importar', null, {
        cuenta: cuenta.nombre,
        archivo: datos.nombre,
        desde,
        hasta,
        nuevos: resumen.nuevos,
        duplicados: resumen.duplicados,
      });
      return c;
    });
    return { ...resumen, cartolaId: cartola.id };
  }

  // --- Conector Fintoc (opcional) ---

  /** Qué fuentes automáticas hay en esta instalación. */
  fuentes() {
    return { fintoc: { habilitado: !!this.config.valores.FINTOC_SECRET_KEY } };
  }

  private exigirFintoc(): string {
    const clave = this.config.valores.FINTOC_SECRET_KEY;
    if (!clave) {
      throw new BadRequestException({
        error: {
          code: 'FINTOC_DESHABILITADO',
          message:
            'El conector con Fintoc no está activo en esta instalación (falta FINTOC_SECRET_KEY)',
        },
      });
    }
    return clave;
  }

  /** Guarda el id de la cuenta en Fintoc y su link token, cifrado. */
  async conectarFintoc(emisorId: string, cuentaId: string, accountId: string, linkToken: string) {
    this.exigirFintoc();
    const cuenta = await this.cuentaActiva(emisorId, cuentaId);
    await this.prisma.cliente.$transaction(async (tx) => {
      await tx.cuentaTesoreria.update({
        where: { id: cuenta.id },
        data: {
          fintocAccountId: accountId,
          fintocLinkTokenCifrado: this.cifrador.get().cifrarTexto(linkToken),
        },
      });
      await auditar(
        tx,
        'cuentas_tesoreria',
        cuenta.id,
        'actualizar',
        {
          fintocAccountId: cuenta.fintocAccountId,
          fintocConectada: cuenta.fintocLinkTokenCifrado !== null,
        },
        { fintocAccountId: accountId, fintocConectada: true },
      );
    });
    return { conectada: true, accountId };
  }

  async desconectarFintoc(emisorId: string, cuentaId: string) {
    exigirEmisor(emisorId);
    const cuenta = await this.prisma.cliente.cuentaTesoreria.findFirst({
      where: { id: cuentaId, emisorId },
    });
    if (!cuenta) throw new NotFoundException(`Cuenta ${cuentaId} no existe`);
    await this.prisma.cliente.$transaction(async (tx) => {
      await tx.cuentaTesoreria.update({
        where: { id: cuenta.id },
        data: { fintocAccountId: null, fintocLinkTokenCifrado: null },
      });
      await auditar(
        tx,
        'cuentas_tesoreria',
        cuenta.id,
        'actualizar',
        {
          fintocAccountId: cuenta.fintocAccountId,
          fintocConectada: cuenta.fintocLinkTokenCifrado !== null,
        },
        { fintocAccountId: null, fintocConectada: false },
      );
    });
  }

  /**
   * Trae de Fintoc los movimientos entre dos fechas (por omisión, desde la última sincronización o
   * 30 días atrás, hasta hoy) y los guarda como una cartola más: lo repetido no se duplica.
   */
  async sincronizarFintoc(
    emisorId: string,
    cuentaId: string,
    opciones: { desde?: string; hasta?: string; simular: boolean },
    cliente?: ClienteFintoc,
  ) {
    const clave = this.exigirFintoc();
    const cuenta = await this.cuentaActiva(emisorId, cuentaId);
    if (!cuenta.fintocAccountId || !cuenta.fintocLinkTokenCifrado) {
      throw new BadRequestException({
        error: {
          code: 'FINTOC_SIN_CONECTAR',
          message: `La cuenta ${cuenta.nombre} no está conectada a Fintoc`,
        },
      });
    }
    const hoy = fechaChile();
    const desde =
      opciones.desde ??
      (cuenta.fintocSincronizadoEn
        ? iso(new Date(cuenta.fintocSincronizadoEn.getTime() - 3 * 86_400_000))
        : iso(new Date(Date.now() - 30 * 86_400_000)));
    const hasta = opciones.hasta ?? hoy;
    let crudos;
    try {
      crudos = await (cliente ?? new ClienteFintoc(clave)).movimientos(
        cuenta.fintocAccountId,
        this.cifrador.get().descifrarTexto(Buffer.from(cuenta.fintocLinkTokenCifrado)),
        desde,
        hasta,
      );
    } catch (e) {
      if (e instanceof ErrorFintoc) {
        throw new BadRequestException({ error: { code: 'FINTOC_ERROR', message: e.message } });
      }
      throw e;
    }
    const movimientos = deFintoc(crudos);
    if (movimientos.length === 0) {
      return {
        simulado: opciones.simular,
        formato: 'fintoc',
        movimientos: 0,
        nuevos: 0,
        duplicados: 0,
        desde,
        hasta,
        abonos: 0,
        cargos: 0,
        saldoInicial: null,
        saldoFinal: null,
        avisos: ['Fintoc no informó movimientos en esas fechas.'],
        muestra: [],
        cartolaId: null,
      };
    }
    const sha = createHash('sha256')
      .update(JSON.stringify(crudos.map((m) => m.id).sort()))
      .digest('hex');
    const ya = await this.prisma.cliente.cartola.findUnique({
      where: { cuentaId_archivoSha256: { cuentaId: cuenta.id, archivoSha256: sha } },
    });
    if (ya) {
      return {
        simulado: opciones.simular,
        formato: 'fintoc',
        movimientos: movimientos.length,
        nuevos: 0,
        duplicados: movimientos.length,
        desde,
        hasta,
        abonos: 0,
        cargos: 0,
        saldoInicial: null,
        saldoFinal: null,
        avisos: ['Nada nuevo desde la última sincronización.'],
        muestra: [],
        cartolaId: null,
      };
    }
    const r = await this.guardar(
      cuenta,
      { formato: 'fintoc', movimientos, saldoInicial: null, saldoFinal: null, avisos: [] },
      `Fintoc ${desde} a ${hasta}`,
      sha,
      opciones.simular,
    );
    if (!opciones.simular) {
      await this.prisma.cliente.cuentaTesoreria.update({
        where: { id: cuenta.id },
        data: { fintocSincronizadoEn: new Date() },
      });
    }
    return r;
  }

  async cartolas(emisorId: string, cuentaId?: string) {
    exigirEmisor(emisorId);
    const filas = await this.prisma.cliente.cartola.findMany({
      where: { emisorId, ...(cuentaId ? { cuentaId } : {}) },
      include: { cuenta: { select: { id: true, nombre: true } } },
      orderBy: [{ createdAt: 'desc' }],
      take: 200,
    });
    const conciliados = await this.prisma.cliente.movimientoBancario.groupBy({
      by: ['cartolaId', 'estado'],
      where: { cartolaId: { in: filas.map((f) => f.id) } },
      _count: { _all: true },
    });
    return filas.map((c) => ({
      ...cartolaPublica(c),
      cuenta: c.cuenta,
      pendientes:
        conciliados.find((x) => x.cartolaId === c.id && x.estado === 'pendiente')?._count._all ?? 0,
    }));
  }

  async movimientos(filtro: FiltroMovimientos, paginacion: Paginacion) {
    exigirEmisor(filtro.emisorId);
    const where: Prisma.MovimientoBancarioWhereInput = {
      emisorId: filtro.emisorId,
      ...(filtro.cuentaId ? { cuentaId: filtro.cuentaId } : {}),
      ...(filtro.cartolaId ? { cartolaId: filtro.cartolaId } : {}),
      ...(filtro.estado ? { estado: filtro.estado } : {}),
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
              { glosa: { contains: filtro.q, mode: 'insensitive' as const } },
              { documento: { contains: filtro.q, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };
    const [filas, totales] = await Promise.all([
      this.prisma.cliente.movimientoBancario.findMany({
        where,
        include: {
          cuenta: { select: { id: true, nombre: true } },
          pago: { select: { id: true, sentido: true, monto: true, anuladoEn: true } },
          gasto: { select: { id: true, descripcion: true, categoria: true } },
        },
        orderBy: [{ fecha: 'desc' }, { id: 'desc' }],
        ...argsPagina(paginacion),
      }),
      this.prisma.cliente.movimientoBancario.groupBy({
        by: ['estado'],
        where,
        _count: { _all: true },
        _sum: { monto: true },
      }),
    ]);
    const r = pagina(filas, paginacion);
    return {
      ...r,
      data: r.data.map(movimientoPublico),
      totales: Object.fromEntries(
        (['pendiente', 'conciliado', 'ignorado'] as const).map((e) => {
          const t = totales.find((x) => x.estado === e);
          return [e, { movimientos: t?._count._all ?? 0, monto: Number(t?._sum.monto ?? 0) }];
        }),
      ),
    };
  }

  /** Borra una cartola y sus movimientos, si ninguno está conciliado. */
  async eliminarCartola(id: string): Promise<void> {
    const c = await this.prisma.cliente.cartola.findUnique({ where: { id } });
    if (!c) throw new NotFoundException(`Cartola ${id} no existe`);
    exigirEmisor(c.emisorId);
    const conciliados = await this.prisma.cliente.movimientoBancario.count({
      where: { cartolaId: id, estado: 'conciliado' },
    });
    if (conciliados > 0) {
      throw new ConflictException({
        error: {
          code: 'CARTOLA_CONCILIADA',
          message: `La cartola tiene ${conciliados} movimiento(s) conciliado(s): deshaga la conciliación primero`,
        },
      });
    }
    await this.prisma.cliente.$transaction(async (tx) => {
      await tx.cartola.delete({ where: { id } });
      await auditar(tx, 'cartolas', id, 'eliminar', cartolaPublica(c), null);
    });
  }
}

export function cartolaPublica(c: Cartola) {
  return {
    ...c,
    desde: iso(c.desde),
    hasta: iso(c.hasta),
    saldoInicial: c.saldoInicial === null ? null : Number(c.saldoInicial),
    saldoFinal: c.saldoFinal === null ? null : Number(c.saldoFinal),
  };
}

export function movimientoPublico(
  m: MovimientoBancario & {
    cuenta?: { id: string; nombre: string };
    pago?: { id: string; sentido: string; monto: bigint; anuladoEn: Date | null } | null;
    gasto?: { id: string; descripcion: string; categoria: string | null } | null;
  },
) {
  return {
    ...m,
    fecha: iso(m.fecha),
    monto: Number(m.monto),
    saldo: m.saldo === null ? null : Number(m.saldo),
    ...(m.pago !== undefined
      ? { pago: m.pago ? { ...m.pago, monto: Number(m.pago.monto) } : null }
      : {}),
  };
}
