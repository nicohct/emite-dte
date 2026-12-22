import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { CuentaContable, OrigenAsiento, Prisma, RegimenTributario } from '@emite-dte/database';
import { actorActual, exigirEmisor } from '../auth/contexto';
import { auditar } from '../comun/auditoria';
import { PrismaService } from '../comun/comun.module';
import { argsPagina, pagina, type Paginacion } from '../comun/paginacion';
import { EmisoresService } from '../emisores/emisores.service';
import { generarExcel } from '../registro/excel';
import { lineasApertura, lineasCierreAnual } from './cierre';
import { esCodigoDeGrupo } from './clasificador';
import { nombreConcepto, reporteDj1847, type CuentaDj } from './dj1847';
import {
  codigoMadre,
  codigosEfectivos,
  errorCodigoSii,
  errorUbicacion,
  planSincronizacion,
  siguienteCodigo,
} from './nucleo';
import { balanceOchoColumnas, estadoResultados, mayorDeCuenta, type SumaCuenta } from './informes';
import type {
  DatosAsientoManual,
  DatosCuentaContable,
  DatosEdicionCuentaContable,
  FiltroAsientos,
} from './contabilidad.schemas';
import {
  CAMBIOS_PLAN,
  CATEGORIAS_BASE,
  PLAN_BASE,
  PLAN_VERSION,
  asientoCobro,
  asientoCompra,
  asientoGasto,
  asientoPago,
  asientoTraspaso,
  asientoVenta,
  cuadra,
  cuentaTesoreria,
  firmaAsiento,
  normalizarCategoria,
  type AsientoRegla,
} from './reglas';

type Tx = Prisma.TransactionClient;
const dia = (s: string) => new Date(`${s}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const sumarDia = (s: string) => iso(new Date(dia(s).getTime() + 86_400_000));

/**
 * La apertura que deja un cierre anual repite los saldos del año anterior (se reconoce porque su
 * origen es el asiento de cierre). Los saldos de apertura que ingresa el contador no tienen origen.
 */
const APERTURA_ANUAL: Prisma.AsientoWhereInput = { origen: 'apertura', origenId: { not: null } };

/**
 * Asientos que cuentan en el balance y el estado de resultados de un rango: sin el cierre anual
 * (dejaría los resultados en cero) y sin la apertura de un año cuyos movimientos ya están en el
 * rango (sumaría dos veces los saldos). La apertura del primer día del rango sí cuenta.
 */
function vigentesEnRango(desde: string, hasta: string): Prisma.AsientoWhereInput {
  return {
    fecha: { gte: dia(desde), lte: dia(hasta) },
    origen: { not: 'cierre' },
    NOT: { ...APERTURA_ANUAL, fecha: { gt: dia(desde) } },
  };
}

const ESTADOS_FUERA = ['borrador', 'descartado', 'rechazado', 'folio_anulado', 'anulado'] as const;
const VENTAS = [33, 34, 39, 41, 56, 61];
const COMPRAS = [33, 34, 46, 56, 61];

/** Un asiento calculado desde su origen, listo para guardar. */
interface Calculado {
  origen: Exclude<OrigenAsiento, 'manual'>;
  origenId: string;
  asiento: AsientoRegla;
}

/**
 * Contabilidad (ADR-034): plan de cuentas por empresa, la cuenta de cada
 * categoría de gasto y los asientos. Los automáticos salen de ventas, compras, cobros, pagos,
 * gastos sin DTE y traspasos; contabilizar es idempotente. El asiento manual es para el contador.
 */
@Injectable()
export class ContabilidadService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly emisores: EmisoresService,
  ) {}

  // --- Plan de cuentas ---

  async plan(emisorId: string) {
    exigirEmisor(emisorId);
    const [cuentas, usos] = await Promise.all([
      this.prisma.cliente.cuentaContable.findMany({ where: { emisorId } }),
      this.prisma.cliente.lineaAsiento.groupBy({
        by: ['cuentaId'],
        where: { asiento: { emisorId, anuladoEn: null } },
        _count: { _all: true },
      }),
    ]);
    const efectivos = codigosEfectivos(cuentas);
    return ordenarPorCodigo(cuentas).map((c) => {
      const e = efectivos.get(c.codigo)!;
      return {
        ...c,
        nivel: c.codigo.split('.').length,
        lineas: usos.find((u) => u.cuentaId === c.id)?._count._all ?? 0,
        ...e,
        sinCodigoSii: faltaCodigoSii(c, e.codigoSiiEfectivo, e.conceptoSiiEfectivo),
      };
    });
  }

  /** Versión del plan global aplicada, lo que traen las versiones pendientes y los conflictos. */
  async versionPlan(emisorId: string) {
    exigirEmisor(emisorId);
    const [config, existentes] = await Promise.all([
      this.prisma.cliente.configContable.findUnique({ where: { emisorId } }),
      this.prisma.cliente.cuentaContable.findMany({ where: { emisorId } }),
    ]);
    const version = config?.planVersion || null;
    // Un plan creado antes de que existieran las versiones tiene pendientes todos los cambios.
    const aplicada = version ?? (existentes.length ? 0 : null);
    const plan = planSincronizacion(existentes, PLAN_BASE);
    return {
      version,
      vigente: PLAN_VERSION,
      cambios: Object.entries(CAMBIOS_PLAN)
        .map(([v, cambios]) => ({ version: Number(v), cambios }))
        .filter((c) => aplicada !== null && c.version > aplicada),
      cuentasNuevas: existentes.length ? plan.crear.length : 0,
      cuentasCorregidas: plan.actualizar.length,
      conflictos: plan.conflictos,
    };
  }

  /**
   * Crea el plan base o lo lleva a la versión vigente del plan global, y la cuenta de cada categoría
   * sugerida. Agrega cuentas y corrige códigos SII y nombres oficiales; nunca cambia nombres
   * visibles, subcuentas propias ni asientos (ADR-035).
   */
  async crearPlanBase(emisorId: string) {
    await this.emisores.obtener(emisorId);
    return this.prisma.cliente.$transaction(async (tx) => {
      const existentes = await tx.cuentaContable.findMany({ where: { emisorId } });
      const plan = planSincronizacion(existentes, PLAN_BASE);
      if (plan.crear.length) {
        await tx.cuentaContable.createMany({
          data: plan.crear.map(({ desde: _desde, ...c }) => ({
            emisorId,
            ...c,
            sistema: c.sistema ?? null,
            conceptoSii: c.conceptoSii ?? null,
            nombreOficial: c.nombre,
            baseCodigo: c.codigo,
          })),
        });
      }
      for (const { id, base } of plan.actualizar) {
        await tx.cuentaContable.update({
          where: { id },
          data: {
            codigoSii: base.codigoSii,
            conceptoSii: base.conceptoSii ?? null,
            nombreOficial: base.nombre,
            baseCodigo: base.codigo,
          },
        });
      }
      await tx.configContable.upsert({
        where: { emisorId },
        create: { emisorId, planVersion: PLAN_VERSION },
        update: { planVersion: PLAN_VERSION },
      });
      const todas = await tx.cuentaContable.findMany({ where: { emisorId } });
      const yaMapeadas = new Set(
        (await tx.cuentaCategoriaGasto.findMany({ where: { emisorId } })).map((m) => m.categoria),
      );
      const mapeos = Object.entries(CATEGORIAS_BASE)
        .filter(([cat]) => !yaMapeadas.has(cat))
        .flatMap(([categoria, codigo]) => {
          const cuenta = todas.find((c) => c.codigo === codigo);
          return cuenta ? [{ emisorId, categoria, cuentaId: cuenta.id }] : [];
        });
      if (mapeos.length) await tx.cuentaCategoriaGasto.createMany({ data: mapeos });
      const resultado = {
        version: PLAN_VERSION,
        cuentas: plan.crear.length,
        actualizadas: plan.actualizar.length,
        categorias: mapeos.length,
        conflictos: plan.conflictos,
      };
      await auditar(tx, 'cuentas_contables', emisorId, 'importar', null, resultado);
      return resultado;
    });
  }

  /**
   * Una cuenta propia: su madre debe existir y ser de la misma clase. Sin código SII hereda el de su
   * madre. Si la madre recibía asientos y no tiene ninguno, pasa a título (sólo el último nivel
   * recibe asientos); si tiene asientos o la usan las reglas, no admite subcuentas.
   */
  async crearCuenta(datos: DatosCuentaContable) {
    exigirEmisor(datos.emisorId);
    const { codigoSii = null, conceptoSii = null, madre: codigoDeMadre, ...resto } = datos;
    return this.prisma.cliente.$transaction(async (tx) => {
      const cuentas = await tx.cuentaContable.findMany({ where: { emisorId: datos.emisorId } });
      let codigo = datos.codigo;
      let tipo = datos.tipo;
      if (codigoDeMadre) {
        // Modo simple: el código y la clase salen de la cuenta madre.
        const deMadre = cuentas.find((c) => c.codigo === codigoDeMadre);
        if (!deMadre) {
          throw new BadRequestException({
            error: {
              code: 'CUENTA_MADRE_INVALIDA',
              message: `No existe la cuenta ${codigoDeMadre}`,
            },
          });
        }
        codigo = siguienteCodigo(
          deMadre.codigo,
          cuentas.map((c) => c.codigo),
        );
        tipo = deMadre.tipo;
      }
      const nueva = { ...resto, codigo: codigo!, tipo: tipo!, codigoSii, conceptoSii };
      rechazarCodigos(nueva);
      if (cuentas.some((c) => c.codigo === nueva.codigo)) {
        throw new ConflictException({
          error: { code: 'CODIGO_REPETIDO', message: `Ya existe la cuenta ${nueva.codigo}` },
        });
      }
      const ubicacion = errorUbicacion(nueva, cuentas);
      if (ubicacion) {
        throw new BadRequestException({
          error: { code: 'CUENTA_MADRE_INVALIDA', message: ubicacion },
        });
      }
      const madre = cuentas.find((c) => c.codigo === codigoMadre(nueva.codigo));
      if (madre?.imputable) {
        const usada = await tx.lineaAsiento.count({ where: { cuentaId: madre.id } });
        if (usada > 0 || madre.sistema) {
          throw new ConflictException({
            error: {
              code: 'CUENTA_MADRE_CON_MOVIMIENTOS',
              message: madre.sistema
                ? `${madre.nombre} la usan los asientos automáticos: todavía no admite subcuentas`
                : `${madre.nombre} ya tiene asientos: cree la cuenta al mismo nivel`,
            },
          });
        }
        const titulo = await tx.cuentaContable.update({
          where: { id: madre.id },
          data: { imputable: false },
        });
        await auditar(tx, 'cuentas_contables', madre.id, 'actualizar', madre, titulo);
      }
      const creada = await tx.cuentaContable.create({ data: nueva });
      await auditar(tx, 'cuentas_contables', creada.id, 'crear', null, creada);
      return creada;
    });
  }

  async editarCuenta(id: string, datos: DatosEdicionCuentaContable) {
    const antes = await this.cuenta(id);
    if (antes.sistema && datos.activa === false) {
      throw new ConflictException({
        error: {
          code: 'CUENTA_DE_SISTEMA',
          message: `${antes.nombre} la usan los asientos automáticos: no se puede desactivar`,
        },
      });
    }
    const cambiaCodigos = datos.codigoSii !== undefined || datos.conceptoSii !== undefined;
    if (cambiaCodigos && antes.baseCodigo) {
      throw new ConflictException({
        error: {
          code: 'CODIGO_SII_BLOQUEADO',
          message: `${antes.nombre} es del plan base: su código SII lo fija el plan global`,
        },
      });
    }
    rechazarCodigos({
      tipo: antes.tipo,
      imputable: datos.imputable ?? antes.imputable,
      codigoSii: datos.codigoSii !== undefined ? datos.codigoSii : antes.codigoSii,
      conceptoSii: datos.conceptoSii !== undefined ? datos.conceptoSii : antes.conceptoSii,
    });
    if (datos.imputable === false && antes.imputable) {
      const usada = await this.prisma.cliente.lineaAsiento.count({ where: { cuentaId: id } });
      if (usada > 0 || antes.sistema) {
        throw new ConflictException({
          error: {
            code: 'CUENTA_CON_MOVIMIENTOS',
            message: `${antes.nombre} tiene asientos o la usan las reglas: no puede pasar a título`,
          },
        });
      }
    }
    return this.prisma.cliente.$transaction(async (tx) => {
      const despues = await tx.cuentaContable.update({ where: { id }, data: datos });
      await auditar(tx, 'cuentas_contables', id, 'actualizar', antes, despues);
      return despues;
    });
  }

  // --- Configuración y cuenta por proveedor ---

  async config(emisorId: string) {
    exigirEmisor(emisorId);
    const config = await this.prisma.cliente.configContable.findUnique({ where: { emisorId } });
    const regimen = config?.regimen ?? null;
    return {
      regimen,
      planVersion: config?.planVersion || null,
      /** La DJ 1847 la presentan las empresas del semi integrado (Res. Ex. 123/2020). */
      dj1847Obligatoria: regimen === 'semi_integrado',
    };
  }

  async guardarConfig(emisorId: string, regimen: RegimenTributario | null) {
    exigirEmisor(emisorId);
    await this.prisma.cliente.$transaction(async (tx) => {
      const antes = await tx.configContable.findUnique({ where: { emisorId } });
      const despues = await tx.configContable.upsert({
        where: { emisorId },
        create: { emisorId, planVersion: 0, regimen },
        update: { regimen },
      });
      await auditar(tx, 'config_contable', emisorId, 'actualizar', antes, despues);
    });
    return this.config(emisorId);
  }

  /** Proveedores con compras recibidas y la cuenta que se usa cuando una compra no tiene categoría. */
  async proveedores(emisorId: string) {
    exigirEmisor(emisorId);
    const [grupos, reglas] = await Promise.all([
      this.prisma.cliente.dteRecibido.groupBy({
        by: ['rutEmisor', 'razonSocialEmisor'],
        where: { emisorId, tipoDte: { in: COMPRAS } },
        _count: { _all: true },
      }),
      this.prisma.cliente.cuentaProveedor.findMany({
        where: { emisorId },
        include: { cuenta: { select: { id: true, codigo: true, nombre: true } } },
      }),
    ]);
    const porRut = new Map<string, { rut: string; nombre: string; documentos: number }>();
    for (const g of grupos) {
      const p = porRut.get(g.rutEmisor) ?? {
        rut: g.rutEmisor,
        nombre: g.razonSocialEmisor,
        documentos: 0,
      };
      p.documentos += g._count._all;
      porRut.set(g.rutEmisor, p);
    }
    for (const r of reglas) {
      if (!porRut.has(r.rut)) porRut.set(r.rut, { rut: r.rut, nombre: r.rut, documentos: 0 });
    }
    return [...porRut.values()]
      .map((p) => ({ ...p, cuenta: reglas.find((r) => r.rut === p.rut)?.cuenta ?? null }))
      .sort((a, b) => b.documentos - a.documentos || a.nombre.localeCompare(b.nombre));
  }

  async asignarProveedor(emisorId: string, rut: string, cuentaId: string | null) {
    exigirEmisor(emisorId);
    if (cuentaId === null) {
      await this.prisma.cliente.cuentaProveedor.deleteMany({ where: { emisorId, rut } });
      return { rut, cuenta: null };
    }
    const cuenta = await this.cuenta(cuentaId);
    if (cuenta.emisorId !== emisorId || !cuenta.imputable || !cuenta.activa) {
      throw new BadRequestException({
        error: {
          code: 'CUENTA_NO_IMPUTABLE',
          message: 'Elija una cuenta activa que reciba asientos',
        },
      });
    }
    await this.prisma.cliente.cuentaProveedor.upsert({
      where: { emisorId_rut: { emisorId, rut } },
      create: { emisorId, rut, cuentaId },
      update: { cuentaId },
    });
    return { rut, cuenta: { id: cuenta.id, codigo: cuenta.codigo, nombre: cuenta.nombre } };
  }

  // --- Categorías de gasto ---

  /** Categorías en uso (gastos sin DTE y recibidos) con su cuenta, más las ya asignadas. */
  async categorias(emisorId: string) {
    exigirEmisor(emisorId);
    const [mapeos, gastos, recibidos] = await Promise.all([
      this.prisma.cliente.cuentaCategoriaGasto.findMany({
        where: { emisorId },
        include: { cuenta: { select: { id: true, codigo: true, nombre: true } } },
      }),
      this.prisma.cliente.gasto.groupBy({
        by: ['categoria'],
        where: { emisorId, categoria: { not: null } },
        _count: { _all: true },
      }),
      this.prisma.cliente.dteRecibido.groupBy({
        by: ['categoriaGasto'],
        where: { emisorId, categoriaGasto: { not: null } },
        _count: { _all: true },
      }),
    ]);
    const usos = new Map<string, { nombre: string; usos: number }>();
    for (const g of gastos) {
      const k = normalizarCategoria(g.categoria!);
      const u = usos.get(k) ?? { nombre: g.categoria!, usos: 0 };
      u.usos += g._count._all;
      usos.set(k, u);
    }
    for (const r of recibidos) {
      const k = normalizarCategoria(r.categoriaGasto!);
      const u = usos.get(k) ?? { nombre: r.categoriaGasto!, usos: 0 };
      u.usos += r._count._all;
      usos.set(k, u);
    }
    const claves = new Set([...usos.keys(), ...mapeos.map((m) => m.categoria)]);
    return [...claves]
      .map((k) => ({
        categoria: k,
        nombre: usos.get(k)?.nombre ?? k,
        usos: usos.get(k)?.usos ?? 0,
        cuenta: mapeos.find((m) => m.categoria === k)?.cuenta ?? null,
      }))
      .sort((a, b) => b.usos - a.usos || a.nombre.localeCompare(b.nombre));
  }

  async asignarCategoria(emisorId: string, categoria: string, cuentaId: string | null) {
    exigirEmisor(emisorId);
    const clave = normalizarCategoria(categoria);
    if (cuentaId === null) {
      await this.prisma.cliente.cuentaCategoriaGasto.deleteMany({
        where: { emisorId, categoria: clave },
      });
      return { categoria: clave, cuenta: null };
    }
    const cuenta = await this.cuenta(cuentaId);
    if (cuenta.emisorId !== emisorId || !cuenta.imputable || !cuenta.activa) {
      throw new BadRequestException({
        error: {
          code: 'CUENTA_NO_IMPUTABLE',
          message: 'Elija una cuenta activa que reciba asientos',
        },
      });
    }
    await this.prisma.cliente.cuentaCategoriaGasto.upsert({
      where: { emisorId_categoria: { emisorId, categoria: clave } },
      create: { emisorId, categoria: clave, cuentaId },
      update: { cuentaId },
    });
    return {
      categoria: clave,
      cuenta: { id: cuenta.id, codigo: cuenta.codigo, nombre: cuenta.nombre },
    };
  }

  // --- Asientos ---

  async asientos(filtro: FiltroAsientos, paginacion: Paginacion) {
    exigirEmisor(filtro.emisorId);
    const where: Prisma.AsientoWhereInput = {
      emisorId: filtro.emisorId,
      ...(filtro.anulados === 'si' ? {} : { anuladoEn: null }),
      ...(filtro.origen ? { origen: filtro.origen } : {}),
      ...(filtro.cuentaId ? { lineas: { some: { cuentaId: filtro.cuentaId } } } : {}),
      ...(filtro.desde || filtro.hasta
        ? {
            fecha: {
              ...(filtro.desde ? { gte: dia(filtro.desde) } : {}),
              ...(filtro.hasta ? { lte: dia(filtro.hasta) } : {}),
            },
          }
        : {}),
    };
    const filas = await this.prisma.cliente.asiento.findMany({
      where,
      include: {
        lineas: {
          include: { cuenta: { select: { id: true, codigo: true, nombre: true } } },
          orderBy: [{ haber: 'asc' }, { debe: 'desc' }],
        },
      },
      orderBy: [{ fecha: 'desc' }, { numero: 'desc' }],
      ...argsPagina(paginacion),
    });
    const r = pagina(filas, paginacion);
    return { ...r, data: r.data.map(asientoPublico) };
  }

  /** Asiento manual del contador: cuadrado, con cuentas imputables y activas de la empresa. */
  async asientoManual(datos: DatosAsientoManual) {
    exigirEmisor(datos.emisorId);
    await this.exigirAbierto(datos.emisorId, datos.fecha);
    if (!cuadra(datos.lineas)) {
      throw new BadRequestException({
        error: { code: 'ASIENTO_DESCUADRADO', message: 'El debe y el haber deben sumar lo mismo' },
      });
    }
    const ids = [...new Set(datos.lineas.map((l) => l.cuentaId))];
    const cuentas = await this.prisma.cliente.cuentaContable.findMany({
      where: { id: { in: ids }, emisorId: datos.emisorId, imputable: true, activa: true },
    });
    if (cuentas.length !== ids.length) {
      throw new BadRequestException({
        error: {
          code: 'CUENTA_NO_IMPUTABLE',
          message: 'Una de las cuentas no existe, está inactiva o no recibe asientos',
        },
      });
    }
    return this.prisma.cliente.$transaction(async (tx) => {
      const numero = await this.siguiente(tx, datos.emisorId);
      const a = await tx.asiento.create({
        data: {
          emisorId: datos.emisorId,
          numero,
          fecha: dia(datos.fecha),
          glosa: datos.glosa,
          // Saldos iniciales: un asiento de apertura sin origen (los de cierre anual lo tienen).
          origen: datos.apertura ? 'apertura' : 'manual',
          createdByTipo: actorActual().actorTipo,
          createdById: actorActual().actorId,
          lineas: {
            create: datos.lineas.map((l) => ({
              cuentaId: l.cuentaId,
              debe: BigInt(l.debe),
              haber: BigInt(l.haber),
              glosa: l.glosa ?? null,
            })),
          },
        },
        include: {
          lineas: { include: { cuenta: { select: { id: true, codigo: true, nombre: true } } } },
        },
      });
      await auditar(tx, 'asientos', a.id, 'crear', null, asientoPublico(a));
      return asientoPublico(a);
    });
  }

  /** Anula un asiento manual (los automáticos se corrigen en su origen y se vuelven a contabilizar). */
  async anularAsiento(id: string, motivo: string) {
    const a = await this.prisma.cliente.asiento.findUnique({ where: { id } });
    if (!a) throw new NotFoundException(`Asiento ${id} no existe`);
    exigirEmisor(a.emisorId);
    if (!(['manual', 'apertura', 'cierre'] as OrigenAsiento[]).includes(a.origen)) {
      throw new ConflictException({
        error: {
          code: 'ASIENTO_AUTOMATICO',
          message:
            'Un asiento automático se corrige en su documento o pago y se vuelve a contabilizar',
        },
      });
    }
    if (a.anuladoEn) {
      throw new ConflictException({
        error: { code: 'ASIENTO_ANULADO', message: 'Ya está anulado' },
      });
    }
    await this.exigirAbierto(a.emisorId, iso(a.fecha));
    return this.prisma.cliente.$transaction(async (tx) => {
      const despues = await tx.asiento.update({
        where: { id },
        data: { anuladoEn: new Date(), anuladoMotivo: motivo },
      });
      await auditar(
        tx,
        'asientos',
        id,
        'actualizar',
        { anuladoEn: null },
        { anuladoEn: despues.anuladoEn, motivo },
      );
      return { id, anuladoEn: despues.anuladoEn };
    });
  }

  /**
   * Genera o rehace los asientos automáticos de un periodo. Un origen nuevo crea su asiento; uno que
   * cambió lo rehace; uno que ya no cuenta (pago anulado, documento rechazado, gasto borrado) lo
   * anula. Los asientos manuales no se tocan.
   */
  async contabilizar(emisorId: string, desde: string, hasta: string) {
    const emisor = await this.emisores.obtener(emisorId);
    const plan = await this.prisma.cliente.cuentaContable.findMany({ where: { emisorId } });
    if (plan.length === 0) {
      throw new ConflictException({
        error: { code: 'PLAN_FALTA', message: 'Primero cree el plan de cuentas' },
      });
    }
    const cerrado = await this.cerradoHasta(emisorId);
    if (cerrado && hasta <= cerrado) {
      throw this.periodoCerrado(cerrado);
    }
    // Lo cerrado no se toca: se contabiliza desde el día siguiente al cierre.
    if (cerrado && desde <= cerrado) desde = sumarDia(cerrado);
    const resolver = this.resolvedor(plan);
    const calculados = await this.calcular(emisor, desde, hasta);
    const resultado = {
      creados: 0,
      rehechos: 0,
      anulados: 0,
      sinCambios: 0,
      errores: [] as string[],
    };
    const rango = { gte: dia(desde), lte: dia(hasta) };
    const existentes = await this.prisma.cliente.asiento.findMany({
      where: { emisorId, origen: { notIn: ['manual', 'apertura', 'cierre'] }, fecha: rango },
    });
    const porOrigen = new Map(existentes.map((a) => [`${a.origen}|${a.origenId}`, a]));
    const vigentes = new Set<string>();

    for (const c of calculados) {
      const clave = `${c.origen}|${c.origenId}`;
      vigentes.add(clave);
      let lineas;
      try {
        lineas = c.asiento.lineas.map((l) => ({ ...l, cuentaId: resolver(l.cuenta) }));
      } catch (e) {
        resultado.errores.push(`${c.asiento.glosa}: ${e instanceof Error ? e.message : String(e)}`);
        continue;
      }
      if (!cuadra(lineas)) {
        resultado.errores.push(`${c.asiento.glosa}: el asiento no cuadra`);
        continue;
      }
      const firma = firmaAsiento(c.asiento);
      // El asiento puede estar fuera del rango si el origen cambió de fecha.
      const previo =
        porOrigen.get(clave) ??
        (await this.prisma.cliente.asiento.findUnique({
          where: { emisorId_origen_origenId: { emisorId, origen: c.origen, origenId: c.origenId } },
        }));
      if (previo && previo.firma === firma && !previo.anuladoEn) {
        resultado.sinCambios++;
        continue;
      }
      // Un origen que cambió de fecha no puede mover un asiento que quedó en un periodo cerrado.
      if (cerrado && previo && iso(previo.fecha) <= cerrado) {
        resultado.errores.push(`${c.asiento.glosa}: su asiento está en un periodo cerrado`);
        continue;
      }
      await this.prisma.cliente.$transaction(async (tx) => {
        const datos = {
          fecha: dia(c.asiento.fecha),
          glosa: c.asiento.glosa.slice(0, 300),
          firma,
          anuladoEn: null,
          anuladoMotivo: null,
        };
        const lineasDb = lineas.map((l) => ({
          cuentaId: l.cuentaId,
          debe: BigInt(l.debe),
          haber: BigInt(l.haber),
          glosa: l.glosa?.slice(0, 300) ?? null,
        }));
        if (previo) {
          await tx.lineaAsiento.deleteMany({ where: { asientoId: previo.id } });
          await tx.asiento.update({
            where: { id: previo.id },
            data: { ...datos, lineas: { create: lineasDb } },
          });
        } else {
          await tx.asiento.create({
            data: {
              emisorId,
              numero: await this.siguiente(tx, emisorId),
              origen: c.origen,
              origenId: c.origenId,
              createdByTipo: actorActual().actorTipo,
              createdById: actorActual().actorId,
              ...datos,
              lineas: { create: lineasDb },
            },
          });
        }
      });
      if (previo) resultado.rehechos++;
      else resultado.creados++;
    }

    for (const a of existentes) {
      if (a.anuladoEn || vigentes.has(`${a.origen}|${a.origenId}`)) continue;
      await this.prisma.cliente.asiento.update({
        where: { id: a.id },
        data: {
          anuladoEn: new Date(),
          anuladoMotivo: 'El origen ya no cuenta (anulado, rechazado o borrado)',
        },
      });
      resultado.anulados++;
    }
    await this.prisma.cliente.$transaction((tx) =>
      auditar(tx, 'asientos', emisorId, 'importar', null, {
        desde,
        hasta,
        ...resultado,
        errores: resultado.errores.length,
      }),
    );
    return { ...resultado, ...(cerrado ? { desde } : {}) };
  }

  // --- Cierre de periodo y apertura ---

  /** Última fecha cerrada de la empresa, o null si nunca se cerró. */
  async cerradoHasta(emisorId: string, tx?: Tx): Promise<string | null> {
    const c = await (tx ?? this.prisma.cliente).cierreContable.findFirst({
      where: { emisorId },
      orderBy: { hasta: 'desc' },
    });
    return c ? iso(c.hasta) : null;
  }

  private periodoCerrado(hasta: string) {
    return new ConflictException({
      error: {
        code: 'PERIODO_CERRADO',
        message: `La contabilidad está cerrada hasta el ${hasta.split('-').reverse().join('-')}: reabra el periodo para cambiarlo`,
      },
    });
  }

  private async exigirAbierto(emisorId: string, fecha: string) {
    const cerrado = await this.cerradoHasta(emisorId);
    if (cerrado && fecha <= cerrado) throw this.periodoCerrado(cerrado);
  }

  async cierres(emisorId: string) {
    exigirEmisor(emisorId);
    const [lista, anuales] = await Promise.all([
      this.prisma.cliente.cierreContable.findMany({
        where: { emisorId },
        orderBy: { hasta: 'desc' },
        take: 50,
      }),
      this.prisma.cliente.asiento.findMany({
        where: { emisorId, origen: 'cierre', anuladoEn: null },
        orderBy: { fecha: 'desc' },
        select: { id: true, numero: true, fecha: true },
      }),
    ]);
    return {
      cerradoHasta: lista[0] ? iso(lista[0].hasta) : null,
      cierres: lista.map((c) => ({ id: c.id, hasta: iso(c.hasta), creadoEn: c.createdAt })),
      aniosCerrados: anuales.map((a) => ({
        anio: Number(iso(a.fecha).slice(0, 4)),
        asientoId: a.id,
        numero: a.numero,
      })),
    };
  }

  /**
   * Cierra el periodo hasta una fecha: antes contabiliza lo que falte desde el último cierre (o el
   * año de esa fecha) y, si algo no se pudo contabilizar, no cierra.
   */
  async cerrar(emisorId: string, hasta: string) {
    exigirEmisor(emisorId);
    const cerrado = await this.cerradoHasta(emisorId);
    if (cerrado && hasta <= cerrado) throw this.periodoCerrado(cerrado);
    if (hasta > iso(new Date())) {
      throw new BadRequestException({
        error: {
          code: 'FECHA_FUTURA',
          message: 'No se puede cerrar un periodo que no ha terminado',
        },
      });
    }
    const desde = cerrado ? sumarDia(cerrado) : `${hasta.slice(0, 4)}-01-01`;
    const r = await this.contabilizar(emisorId, desde, hasta);
    if (r.errores.length) {
      throw new ConflictException({
        error: {
          code: 'CONTABILIZAR_ERRORES',
          message: 'Hay movimientos que no se pudieron contabilizar: corríjalos antes de cerrar',
          details: r.errores.slice(0, 20),
        },
      });
    }
    return this.prisma.cliente.$transaction(async (tx) => {
      const c = await tx.cierreContable.create({
        data: {
          emisorId,
          hasta: dia(hasta),
          createdByTipo: actorActual().actorTipo,
          createdById: actorActual().actorId,
        },
      });
      await auditar(tx, 'cierres_contables', c.id, 'crear', null, { hasta });
      return { id: c.id, hasta, contabilizado: r };
    });
  }

  /**
   * Reabre el último cierre. Si ese cierre era un cierre anual, anula su asiento de cierre y la
   * apertura del año siguiente, que dejarían de calzar al cambiar el año.
   */
  async reabrir(emisorId: string) {
    exigirEmisor(emisorId);
    return this.prisma.cliente.$transaction(async (tx) => {
      const [ultimo, anterior] = await tx.cierreContable.findMany({
        where: { emisorId },
        orderBy: { hasta: 'desc' },
        take: 2,
      });
      if (!ultimo) {
        throw new ConflictException({
          error: { code: 'SIN_CIERRE', message: 'No hay un periodo cerrado que reabrir' },
        });
      }
      const cierresAnuales = await tx.asiento.findMany({
        where: {
          emisorId,
          origen: 'cierre',
          anuladoEn: null,
          fecha: { lte: ultimo.hasta, ...(anterior ? { gt: anterior.hasta } : {}) },
        },
        select: { id: true },
      });
      const ids = cierresAnuales.map((a) => a.id);
      const anulados = ids.length
        ? await tx.asiento.updateMany({
            where: {
              emisorId,
              anuladoEn: null,
              OR: [{ id: { in: ids } }, { origen: 'apertura', origenId: { in: ids } }],
            },
            data: {
              anuladoEn: new Date(),
              anuladoMotivo: 'Se reabrió el periodo del cierre anual',
            },
          })
        : { count: 0 };
      await tx.cierreContable.delete({ where: { id: ultimo.id } });
      await auditar(
        tx,
        'cierres_contables',
        ultimo.id,
        'eliminar',
        { hasta: iso(ultimo.hasta) },
        null,
      );
      return {
        reabiertoDesde: iso(ultimo.hasta),
        cerradoHasta: anterior ? iso(anterior.hasta) : null,
        asientosAnulados: anulados.count,
      };
    });
  }

  /**
   * Cierre anual: contabiliza el año, lleva ingresos y gastos a «Resultado del ejercicio» con un
   * asiento al 31 de diciembre, abre el año siguiente con los saldos de balance al 1 de enero y
   * cierra el periodo hasta el 31 de diciembre.
   */
  async cierreAnual(emisorId: string, anio: number) {
    exigirEmisor(emisorId);
    const desde = `${anio}-01-01`;
    const hasta = `${anio}-12-31`;
    const cerrado = await this.cerradoHasta(emisorId);
    if (cerrado && hasta <= cerrado) throw this.periodoCerrado(cerrado);
    if (hasta >= iso(new Date())) {
      throw new BadRequestException({
        error: { code: 'FECHA_FUTURA', message: `El año ${anio} todavía no termina` },
      });
    }
    const yaCerrado = await this.prisma.cliente.asiento.findFirst({
      where: { emisorId, origen: 'cierre', anuladoEn: null, fecha: dia(hasta) },
    });
    if (yaCerrado) {
      throw new ConflictException({
        error: { code: 'CIERRE_EXISTE', message: `El año ${anio} ya tiene asiento de cierre` },
      });
    }
    // Un plan creado antes de esta versión no tiene la cuenta de resultado: se agrega lo que falte.
    let cuentaResultado = await this.prisma.cliente.cuentaContable.findFirst({
      where: { emisorId, sistema: 'resultado_ejercicio' },
    });
    if (!cuentaResultado) {
      await this.crearPlanBase(emisorId);
      cuentaResultado = await this.prisma.cliente.cuentaContable.findFirst({
        where: { emisorId, sistema: 'resultado_ejercicio' },
      });
    }
    if (!cuentaResultado) {
      throw new ConflictException({
        error: { code: 'PLAN_FALTA', message: 'Falta la cuenta «Resultado del ejercicio»' },
      });
    }
    const r = await this.contabilizar(
      emisorId,
      cerrado && cerrado >= desde ? sumarDia(cerrado) : desde,
      hasta,
    );
    if (r.errores.length) {
      throw new ConflictException({
        error: {
          code: 'CONTABILIZAR_ERRORES',
          message:
            'Hay movimientos que no se pudieron contabilizar: corríjalos antes de cerrar el año',
          details: r.errores.slice(0, 20),
        },
      });
    }
    const delAnio = await this.sumas(emisorId, desde, hasta);
    const cierre = lineasCierreAnual(delAnio, cuentaResultado.id);
    // Saldos de balance al 31 de diciembre: toda la historia (sin aperturas anuales, que repetirían
    // años anteriores) más el asiento de cierre que se va a crear.
    const historia = await this.saldosAcumulados(emisorId, hasta);
    const despues = historia.map((h) => {
      const mov = cierre.lineas.filter((l) => l.cuentaId === h.id);
      return {
        ...h,
        debe: h.debe + mov.reduce((a, l) => a + l.debe, 0),
        haber: h.haber + mov.reduce((a, l) => a + l.haber, 0),
      };
    });
    const apertura = lineasApertura(despues);

    return this.prisma.cliente.$transaction(async (tx) => {
      const crear = async (
        fecha: string,
        glosa: string,
        origen: OrigenAsiento,
        origenId: string | null,
        lineas: { cuentaId: string; debe: number; haber: number }[],
      ) =>
        tx.asiento.create({
          data: {
            emisorId,
            numero: await this.siguiente(tx, emisorId),
            fecha: dia(fecha),
            glosa,
            origen,
            origenId,
            createdByTipo: actorActual().actorTipo,
            createdById: actorActual().actorId,
            lineas: {
              create: lineas.map((l) => ({
                cuentaId: l.cuentaId,
                debe: BigInt(l.debe),
                haber: BigInt(l.haber),
              })),
            },
          },
        });
      // El asiento de cierre se crea aunque no haya resultado: la apertura lo usa de origen.
      const asientoCierre = await crear(
        hasta,
        `Cierre del ejercicio ${anio}`,
        'cierre',
        null,
        cierre.lineas,
      );
      const asientoApertura = apertura.length
        ? await crear(
            `${anio + 1}-01-01`,
            `Apertura del ejercicio ${anio + 1}`,
            'apertura',
            asientoCierre.id,
            apertura,
          )
        : null;
      const c = await tx.cierreContable.create({
        data: {
          emisorId,
          hasta: dia(hasta),
          createdByTipo: actorActual().actorTipo,
          createdById: actorActual().actorId,
        },
      });
      await auditar(tx, 'cierres_contables', c.id, 'crear', null, {
        hasta,
        anual: anio,
        resultado: cierre.resultado,
      });
      return {
        anio,
        resultado: cierre.resultado,
        asientoCierre: asientoCierre.numero,
        asientoApertura: asientoApertura?.numero ?? null,
        cerradoHasta: hasta,
        contabilizado: r,
      };
    });
  }

  /** Debe y haber de cada cuenta desde el inicio hasta una fecha, sin las aperturas anuales. */
  private async saldosAcumulados(emisorId: string, hasta: string): Promise<SumaCuenta[]> {
    const [cuentas, grupos] = await Promise.all([
      this.prisma.cliente.cuentaContable.findMany({ where: { emisorId, imputable: true } }),
      this.prisma.cliente.lineaAsiento.groupBy({
        by: ['cuentaId'],
        where: {
          asiento: { emisorId, anuladoEn: null, fecha: { lte: dia(hasta) }, NOT: APERTURA_ANUAL },
        },
        _sum: { debe: true, haber: true },
      }),
    ]);
    return ordenarPorCodigo(cuentas).map((c) => {
      const g = grupos.find((x) => x.cuentaId === c.id);
      return {
        id: c.id,
        codigo: c.codigo,
        nombre: c.nombre,
        tipo: c.tipo,
        debe: Number(g?._sum.debe ?? 0),
        haber: Number(g?._sum.haber ?? 0),
      };
    });
  }

  // --- Informes ---

  /** Sumas del debe y el haber de cada cuenta en el periodo, sin los asientos anulados. */
  private async sumas(emisorId: string, desde: string, hasta: string): Promise<SumaCuenta[]> {
    exigirEmisor(emisorId);
    const [cuentas, grupos] = await Promise.all([
      this.prisma.cliente.cuentaContable.findMany({ where: { emisorId } }),
      this.prisma.cliente.lineaAsiento.groupBy({
        by: ['cuentaId'],
        where: { asiento: { emisorId, anuladoEn: null, ...vigentesEnRango(desde, hasta) } },
        _sum: { debe: true, haber: true },
      }),
    ]);
    return ordenarPorCodigo(cuentas)
      .filter((c) => c.imputable)
      .map((c) => {
        const g = grupos.find((x) => x.cuentaId === c.id);
        return {
          id: c.id,
          codigo: c.codigo,
          nombre: c.nombre,
          tipo: c.tipo,
          debe: Number(g?._sum.debe ?? 0),
          haber: Number(g?._sum.haber ?? 0),
        };
      });
  }

  async balance(emisorId: string, desde: string, hasta: string) {
    return { desde, hasta, ...balanceOchoColumnas(await this.sumas(emisorId, desde, hasta)) };
  }

  async resultados(emisorId: string, desde: string, hasta: string) {
    const [sumas, titulos] = await Promise.all([
      this.sumas(emisorId, desde, hasta),
      this.prisma.cliente.cuentaContable.findMany({
        where: { emisorId, imputable: false },
        select: { codigo: true, nombre: true },
      }),
    ]);
    return { desde, hasta, ...estadoResultados(sumas, titulos) };
  }

  /**
   * Reporte de la DJ 1847 del año comercial: el balance de 8 columnas con el código del
   * clasificador y el concepto de cada cuenta, el total por código SII y lo que falta para
   * declarar. Lo presenta la empresa en el SII (ADR-035).
   */
  async dj1847(emisorId: string, anio: number) {
    const desde = `${anio}-01-01`;
    const hasta = `${anio}-12-31`;
    const [sumas, cuentas, config] = await Promise.all([
      this.sumas(emisorId, desde, hasta),
      this.prisma.cliente.cuentaContable.findMany({ where: { emisorId } }),
      this.config(emisorId),
    ]);
    const efectivos = codigosEfectivos(cuentas);
    const porId = new Map(cuentas.map((c) => [c.id, c]));
    const datos: CuentaDj[] = sumas.map((s) => {
      const c = porId.get(s.id)!;
      const e = efectivos.get(c.codigo)!;
      return {
        ...s,
        sistema: c.sistema,
        codigoSii: e.codigoSiiEfectivo,
        conceptoSii: e.conceptoSiiEfectivo,
      };
    });
    return {
      anio,
      desde,
      hasta,
      regimen: config.regimen,
      obligatoria: config.dj1847Obligatoria,
      ...reporteDj1847(datos),
    };
  }

  async exportarDj1847(emisorId: string, anio: number): Promise<Buffer> {
    const emisor = await this.emisores.obtener(emisorId);
    const r = await this.dj1847(emisorId, anio);
    const titulo = [
      `DJ 1847 · ${emisor.razonSocial} · año comercial ${anio} · preparado por Emite DTE para revisar y presentar en el SII`,
    ];
    return generarExcel([
      {
        nombre: 'Balance 8 columnas',
        cabecera: [
          'Código cuenta',
          'Cuenta',
          'Código clasificador SII',
          'Concepto',
          'Nombre del concepto',
          'Débitos',
          'Créditos',
          'Saldo deudor',
          'Saldo acreedor',
          'Activo',
          'Pasivo',
          'Pérdida',
          'Ganancia',
        ],
        filas: [
          titulo,
          ...r.filas.map((f) => [
            f.codigo,
            f.nombre,
            f.codigoSii,
            f.conceptoSii,
            nombreConcepto(f.conceptoSii),
            f.debe,
            f.haber,
            f.deudor,
            f.acreedor,
            f.activo,
            f.pasivo,
            f.perdida,
            f.ganancia,
          ]),
          [
            null,
            'Sumas',
            null,
            null,
            null,
            r.sumas.debe,
            r.sumas.haber,
            r.sumas.deudor,
            r.sumas.acreedor,
            r.sumas.activo,
            r.sumas.pasivo,
            r.sumas.perdida,
            r.sumas.ganancia,
          ],
          [
            null,
            r.resultado.utilidad ? 'Utilidad del ejercicio' : 'Pérdida del ejercicio',
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            r.resultado.perdida || null,
            r.resultado.utilidad || null,
            r.resultado.utilidad || null,
            r.resultado.perdida || null,
          ],
          [
            null,
            'Totales',
            null,
            null,
            null,
            r.totales.debe,
            r.totales.haber,
            r.totales.deudor,
            r.totales.acreedor,
            r.totales.activo,
            r.totales.pasivo,
            r.totales.perdida,
            r.totales.ganancia,
          ],
        ],
      },
      {
        nombre: 'Por código SII',
        cabecera: ['Código clasificador SII', 'Nombre', 'Saldo deudor', 'Saldo acreedor'],
        filas: r.porCodigoSii.map((t) => [t.codigoSii, t.nombre, t.deudor, t.acreedor]),
      },
      ...(r.faltantes.length
        ? [
            {
              nombre: 'Por completar',
              cabecera: ['Código cuenta', 'Cuenta', 'Qué falta'],
              filas: r.faltantes.map((f) => [f.codigo, f.nombre, f.motivo]),
            },
          ]
        : []),
    ]);
  }

  /** Libro mayor de una cuenta (o de todas las con movimientos, hasta 2.000 líneas por cuenta). */
  async mayor(emisorId: string, desde: string, hasta: string, cuentaId?: string) {
    exigirEmisor(emisorId);
    const cuentas = ordenarPorCodigo(
      await this.prisma.cliente.cuentaContable.findMany({
        where: { emisorId, imputable: true, ...(cuentaId ? { id: cuentaId } : {}) },
      }),
    );
    const salida = [];
    for (const c of cuentas) {
      const [anterior, lineas] = await Promise.all([
        this.prisma.cliente.lineaAsiento.aggregate({
          where: {
            cuentaId: c.id,
            asiento: { anuladoEn: null, fecha: { lt: dia(desde) }, NOT: APERTURA_ANUAL },
          },
          _sum: { debe: true, haber: true },
        }),
        this.prisma.cliente.lineaAsiento.findMany({
          where: {
            cuentaId: c.id,
            asiento: {
              anuladoEn: null,
              fecha: { gte: dia(desde), lte: dia(hasta) },
              NOT: APERTURA_ANUAL,
            },
          },
          include: { asiento: { select: { fecha: true, numero: true, glosa: true } } },
          orderBy: [{ asiento: { fecha: 'asc' } }, { asiento: { numero: 'asc' } }],
          take: 2000,
        }),
      ]);
      const signo = c.tipo === 'activo' || c.tipo === 'gasto' ? 1 : -1;
      const saldoAnterior =
        signo * (Number(anterior._sum.debe ?? 0) - Number(anterior._sum.haber ?? 0));
      if (!cuentaId && lineas.length === 0 && saldoAnterior === 0) continue;
      salida.push({
        cuenta: { id: c.id, codigo: c.codigo, nombre: c.nombre, tipo: c.tipo },
        ...mayorDeCuenta(
          c.tipo,
          saldoAnterior,
          lineas.map((l) => ({
            fecha: iso(l.asiento.fecha),
            numero: l.asiento.numero,
            glosa: l.glosa ? `${l.asiento.glosa} · ${l.glosa}` : l.asiento.glosa,
            debe: Number(l.debe),
            haber: Number(l.haber),
          })),
        ),
        truncado: lineas.length === 2000,
      });
    }
    return { desde, hasta, cuentas: salida };
  }

  /** Libro diario del periodo completo (hasta 5.000 asientos), para mostrar o exportar. */
  async diario(emisorId: string, desde: string, hasta: string) {
    exigirEmisor(emisorId);
    const asientos = await this.prisma.cliente.asiento.findMany({
      where: { emisorId, anuladoEn: null, fecha: { gte: dia(desde), lte: dia(hasta) } },
      include: {
        lineas: {
          include: { cuenta: { select: { id: true, codigo: true, nombre: true } } },
          orderBy: [{ haber: 'asc' }, { debe: 'desc' }],
        },
      },
      orderBy: [{ fecha: 'asc' }, { numero: 'asc' }],
      take: 5000,
    });
    const data = asientos.map(asientoPublico);
    return {
      desde,
      hasta,
      asientos: data,
      debe: data.reduce((s, a) => s + a.debe, 0),
      haber: data.reduce((s, a) => s + a.haber, 0),
      truncado: asientos.length === 5000,
    };
  }

  /** Excel de un informe, con el nombre de la empresa y el periodo en la primera fila de cada hoja. */
  async exportar(
    emisorId: string,
    informe: 'diario' | 'mayor' | 'balance' | 'resultados',
    desde: string,
    hasta: string,
  ): Promise<Buffer> {
    const emisor = await this.emisores.obtener(emisorId);
    const titulo = (t: string) => [`${t} · ${emisor.razonSocial} · ${desde} al ${hasta}`];
    if (informe === 'diario') {
      const d = await this.diario(emisorId, desde, hasta);
      return generarExcel([
        {
          nombre: 'Libro diario',
          cabecera: ['N°', 'Fecha', 'Glosa', 'Código', 'Cuenta', 'Debe', 'Haber'],
          filas: [
            titulo('Libro diario'),
            ...d.asientos.flatMap((a) =>
              a.lineas.map((l, i) => [
                i === 0 ? a.numero : null,
                i === 0 ? a.fecha : null,
                i === 0 ? a.glosa : (l.glosa ?? null),
                l.cuenta.codigo,
                l.cuenta.nombre,
                l.debe || null,
                l.haber || null,
              ]),
            ),
            [null, null, 'Total', null, null, d.debe, d.haber],
          ],
        },
      ]);
    }
    if (informe === 'mayor') {
      const m = await this.mayor(emisorId, desde, hasta);
      return generarExcel([
        {
          nombre: 'Libro mayor',
          cabecera: ['Código', 'Cuenta', 'Fecha', 'N°', 'Glosa', 'Debe', 'Haber', 'Saldo'],
          filas: [
            titulo('Libro mayor'),
            ...m.cuentas.flatMap((c) => [
              [
                c.cuenta.codigo,
                c.cuenta.nombre,
                null,
                null,
                'Saldo anterior',
                null,
                null,
                c.saldoInicial,
              ],
              ...c.movimientos.map((x) => [
                null,
                null,
                x.fecha,
                x.numero,
                x.glosa,
                x.debe || null,
                x.haber || null,
                x.saldo,
              ]),
              [null, null, null, null, 'Total y saldo final', c.debe, c.haber, c.saldoFinal],
            ]),
          ],
        },
      ]);
    }
    if (informe === 'balance') {
      const b = await this.balance(emisorId, desde, hasta);
      const fila = (n: string, c: string, x: Omit<typeof b.totales, never>) => [
        c,
        n,
        x.debe,
        x.haber,
        x.deudor,
        x.acreedor,
        x.activo,
        x.pasivo,
        x.perdida,
        x.ganancia,
      ];
      return generarExcel([
        {
          nombre: 'Balance 8 columnas',
          cabecera: [
            'Código',
            'Cuenta',
            'Debe',
            'Haber',
            'Deudor',
            'Acreedor',
            'Activo',
            'Pasivo',
            'Pérdida',
            'Ganancia',
          ],
          filas: [
            titulo('Balance de 8 columnas'),
            ...b.filas.map((f) => fila(f.nombre, f.codigo, f)),
            fila('Sumas', '', b.sumas),
            [
              '',
              b.resultado.utilidad ? 'Utilidad del ejercicio' : 'Pérdida del ejercicio',
              null,
              null,
              null,
              null,
              b.resultado.perdida || null,
              b.resultado.utilidad || null,
              b.resultado.utilidad || null,
              b.resultado.perdida || null,
            ],
            fila('Totales', '', b.totales),
          ],
        },
      ]);
    }
    const r = await this.resultados(emisorId, desde, hasta);
    return generarExcel([
      {
        nombre: 'Estado de resultados',
        cabecera: ['Código', 'Cuenta', 'Monto'],
        filas: [
          titulo('Estado de resultados'),
          ['', 'INGRESOS', null],
          ...r.ingresos.flatMap((g) => [
            [g.codigo, g.nombre, null],
            ...g.cuentas.map((c) => [c.codigo, `  ${c.nombre}`, c.monto]),
            ['', `Total ${g.nombre}`, g.total],
          ]),
          ['', 'Total ingresos', r.totalIngresos],
          ['', 'COSTOS Y GASTOS', null],
          ...r.gastos.flatMap((g) => [
            [g.codigo, g.nombre, null],
            ...g.cuentas.map((c) => [c.codigo, `  ${c.nombre}`, c.monto]),
            ['', `Total ${g.nombre}`, g.total],
          ]),
          ['', 'Total costos y gastos', r.totalGastos],
          ['', r.resultado >= 0 ? 'Utilidad' : 'Pérdida', r.resultado],
        ],
      },
    ]);
  }

  // --- interno ---

  private async cuenta(id: string): Promise<CuentaContable> {
    const c = await this.prisma.cliente.cuentaContable.findUnique({ where: { id } });
    if (!c) throw new NotFoundException(`Cuenta contable ${id} no existe`);
    exigirEmisor(c.emisorId);
    return c;
  }

  private async siguiente(tx: Tx, emisorId: string): Promise<number> {
    // Serializa la numeración por empresa dentro de la transacción.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`asientos:${emisorId}`}))`;
    const max = await tx.asiento.aggregate({ where: { emisorId }, _max: { numero: true } });
    return (max._max.numero ?? 0) + 1;
  }

  /** Traduce la clave de una regla (`bancos`, `codigo:5.2.01`) a la cuenta del plan. */
  private resolvedor(plan: CuentaContable[]) {
    const porSistema = new Map(plan.flatMap((c) => (c.sistema ? [[c.sistema, c] as const] : [])));
    const porCodigo = new Map(plan.map((c) => [c.codigo, c] as const));
    return (clave: string): string => {
      const c = clave.startsWith('codigo:')
        ? porCodigo.get(clave.slice(7))
        : clave.startsWith('id:')
          ? plan.find((x) => x.id === clave.slice(3))
          : porSistema.get(clave);
      if (!c) throw new Error(`falta la cuenta «${clave}» en el plan`);
      if (!c.imputable) throw new Error(`la cuenta ${c.codigo} no recibe asientos`);
      return c.id;
    };
  }

  /** Los asientos que corresponden a lo registrado en el periodo. */
  private async calcular(
    emisor: { id: string; ambiente: string },
    desde: string,
    hasta: string,
  ): Promise<Calculado[]> {
    const emisorId = emisor.id;
    const ambiente = emisor.ambiente as 'certificacion' | 'produccion';
    const rango = { gte: dia(desde), lte: dia(hasta) };
    const [dtes, recibidos, pagos, gastos, traspasos, mapeos, proveedores] = await Promise.all([
      this.prisma.cliente.dte.findMany({
        where: {
          emisorId,
          ambiente,
          tipoDte: { in: VENTAS },
          estado: { notIn: [...ESTADOS_FUERA] },
          folio: { not: null },
          fechaEmision: rango,
        },
        select: {
          id: true,
          tipoDte: true,
          folio: true,
          fechaEmision: true,
          montoNeto: true,
          montoExento: true,
          iva: true,
          montoTotal: true,
          receptorSnapshot: true,
        },
      }),
      this.prisma.cliente.dteRecibido.findMany({
        where: {
          emisorId,
          ambiente,
          tipoDte: { in: COMPRAS },
          estado: { not: 'reclamado' },
          fechaEmision: rango,
        },
        select: {
          id: true,
          tipoDte: true,
          folio: true,
          fechaEmision: true,
          montoNeto: true,
          montoExento: true,
          iva: true,
          montoTotal: true,
          rutEmisor: true,
          razonSocialEmisor: true,
          categoriaGasto: true,
        },
      }),
      this.prisma.cliente.pago.findMany({
        where: { emisorId, anuladoEn: null, fecha: rango },
        include: {
          cuenta: { select: { tipo: true } },
          empresa: { select: { razonSocial: true } },
          asignaciones: { select: { monto: true } },
        },
      }),
      this.prisma.cliente.gasto.findMany({
        where: { emisorId, fecha: rango },
        include: { cuenta: { select: { tipo: true } } },
      }),
      this.prisma.cliente.traspasoTesoreria.findMany({
        where: { emisorId, fecha: rango },
        include: { origen: { select: { tipo: true } }, destino: { select: { tipo: true } } },
      }),
      this.prisma.cliente.cuentaCategoriaGasto.findMany({ where: { emisorId } }),
      this.prisma.cliente.cuentaProveedor.findMany({ where: { emisorId } }),
    ]);
    /** Sin categoría, la cuenta por omisión del proveedor (ADR-035). */
    const cuentaProveedor = (rut: string) => {
      const p = proveedores.find((x) => x.rut === rut);
      return p ? `id:${p.cuentaId}` : null;
    };
    const cuentaDe = (categoria: string | null) => {
      if (!categoria) return null;
      const m = mapeos.find((x) => x.categoria === normalizarCategoria(categoria));
      return m ? `id:${m.cuentaId}` : null;
    };
    const salida: Calculado[] = [];
    for (const d of dtes) {
      salida.push({
        origen: 'venta',
        origenId: d.id,
        asiento: asientoVenta({
          tipoDte: d.tipoDte,
          folio: d.folio!,
          fecha: iso(d.fechaEmision),
          neto: Number(d.montoNeto),
          exento: Number(d.montoExento),
          iva: Number(d.iva),
          total: Number(d.montoTotal),
          contraparte: (d.receptorSnapshot as { razonSocial?: string }).razonSocial ?? 'Cliente',
        }),
      });
    }
    for (const r of recibidos) {
      salida.push({
        origen: 'compra',
        origenId: r.id,
        asiento: asientoCompra(
          {
            tipoDte: r.tipoDte,
            folio: r.folio,
            fecha: iso(r.fechaEmision),
            neto: Number(r.montoNeto),
            exento: Number(r.montoExento),
            iva: Number(r.iva),
            total: Number(r.montoTotal),
            contraparte: r.razonSocialEmisor,
          },
          cuentaDe(r.categoriaGasto) ?? cuentaProveedor(r.rutEmisor),
        ),
      });
    }
    for (const p of pagos) {
      const base = {
        fecha: iso(p.fecha),
        monto: Number(p.monto),
        asignado: p.asignaciones.reduce((s, a) => s + Number(a.monto), 0),
        tesoreria: cuentaTesoreria(p.cuenta?.tipo ?? null),
        contraparte: p.empresa?.razonSocial ?? null,
        referencia: p.referencia,
      };
      salida.push({
        origen: p.sentido === 'cobro' ? 'cobro' : 'pago',
        origenId: p.id,
        asiento: p.sentido === 'cobro' ? asientoCobro(base) : asientoPago(base),
      });
    }
    for (const g of gastos) {
      salida.push({
        origen: 'gasto',
        origenId: g.id,
        asiento: asientoGasto({
          fecha: iso(g.fecha),
          monto: Number(g.monto),
          descripcion: g.descripcion,
          cuenta: cuentaDe(g.categoria),
          tesoreria: cuentaTesoreria(g.cuenta?.tipo ?? null),
        }),
      });
    }
    for (const t of traspasos) {
      const a = asientoTraspaso({
        fecha: iso(t.fecha),
        monto: Number(t.monto),
        origen: cuentaTesoreria(t.origen.tipo),
        destino: cuentaTesoreria(t.destino.tipo),
        nota: t.nota,
      });
      if (a) salida.push({ origen: 'traspaso', origenId: t.id, asiento: a });
    }
    return salida;
  }
}

/** Ordena «1», «1.1», «1.1.02», «1.10» por cada nivel como número. */
export function ordenarPorCodigo<T extends { codigo: string }>(cuentas: T[]): T[] {
  const partes = (c: string) => c.split('.').map((x) => Number(x) || 0);
  return [...cuentas].sort((a, b) => {
    const pa = partes(a.codigo);
    const pb = partes(b.codigo);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      if (pa[i] === undefined) return -1;
      if (pb[i] === undefined) return 1;
      if (pa[i] !== pb[i]) return pa[i]! - pb[i]!;
    }
    return 0;
  });
}

export function asientoPublico(
  a: Prisma.AsientoGetPayload<{
    include: {
      lineas: { include: { cuenta: { select: { id: true; codigo: true; nombre: true } } } };
    };
  }>,
) {
  return {
    ...a,
    fecha: iso(a.fecha),
    lineas: a.lineas.map((l) => ({ ...l, debe: Number(l.debe), haber: Number(l.haber) })),
    debe: a.lineas.reduce((s, l) => s + Number(l.debe), 0),
    haber: a.lineas.reduce((s, l) => s + Number(l.haber), 0),
  };
}

/** 400 si los códigos SII no sirven para la cuenta. */
function rechazarCodigos(c: Parameters<typeof errorCodigoSii>[0]) {
  const error = errorCodigoSii(c);
  if (error) {
    throw new BadRequestException({ error: { code: 'CODIGO_SII_INVALIDO', message: error } });
  }
}

/**
 * Una cuenta que recibe asientos sin código SII de detalle, o de resultado sin concepto, no se puede
 * declarar en la DJ 1847. «Resultado del ejercicio» no se declara: el balance lo calcula.
 */
function faltaCodigoSii(
  c: Pick<CuentaContable, 'imputable' | 'tipo' | 'sistema'>,
  codigo: string | null,
  concepto: number | null,
): boolean {
  if (!c.imputable || c.sistema === 'resultado_ejercicio') return false;
  if (!codigo || esCodigoDeGrupo(codigo)) return true;
  return (c.tipo === 'ingreso' || c.tipo === 'gasto') && !concepto;
}
