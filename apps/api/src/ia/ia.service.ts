import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { ClaveIa, LimiteIa, Prisma, ProveedorIa, UsoIa } from '@emite-dte/database';
import { actorActual, condicionEmisor, principalActual } from '../auth/contexto';
import { auditar } from '../comun/auditoria';
import { CifradorService, ConfigService, PrismaService } from '../comun/comun.module';
import { argsPagina, pagina, type Paginacion, type Pagina } from '../comun/paginacion';
import { resumirUsos, type ConsumoIa, type UsoIaPublico } from './consumo';
import {
  FUNCIONES_IA,
  LIMITE_GLOBAL,
  NOMBRES_FUNCIONES_IA,
  NOMBRES_PROVEEDORES_IA,
  PROVEEDORES_IA,
  prefijoClave,
  type FuncionIa,
} from './funciones';
import {
  LIMITE_SIN_TOPE,
  avisosDeGasto,
  conReservas,
  evaluarLimites,
  inicioPeriodos,
  rangoMes,
  type CodigoLimiteIa,
  type GastoActual,
  type Limite,
} from './limites';
import { BUSQUEDA_WEB_USD, PRECIOS, costoUsd, precioDe, type ConsumoModelo } from './precios';
import { describirError, verificarAcceso, type AccesoIa, type Verificacion } from './proveedores';

/** Lo que una función devuelve al servicio: su resultado y lo que consumió cada modelo. */
export interface EjecucionIa<T> {
  resultado: T;
  usos: Array<ConsumoModelo & { ms: number }>;
  /** La llamada salió bien pero no encontró nada: se registra como `sin_datos`. */
  sinDatos?: boolean;
}

export interface OpcionesEjecucion {
  funcion: FuncionIa;
  emisorId?: string;
  /** Sobre qué se consultó (un RUT), para reconocer el uso en el listado. */
  referencia?: string;
}

/** La función no puede correr: sin clave, apagada o con el límite alcanzado. */
export class IaNoDisponibleError extends Error {
  constructor(
    readonly codigo: CodigoLimiteIa | 'IA_SIN_CLAVE',
    mensaje: string,
  ) {
    super(mensaje);
    this.name = 'IaNoDisponibleError';
  }
}

export interface ClaveIaPublica {
  proveedor: ProveedorIa;
  nombre: string;
  consola: string;
  ejemplo: string;
  /** De dónde sale la clave: guardada en la base, del `.env`, o no hay. */
  origen: 'base' | 'entorno' | null;
  prefijo: string | null;
  workspaceId: string | null;
  verificadaEn: string | null;
  ultimoUsoEn: string | null;
  createdAt: string | null;
}

export interface FuncionIaPublica {
  funcion: FuncionIa;
  nombre: string;
  descripcion: string;
  proveedor: ProveedorIa;
  modelos: string[];
  costoTipicoUsd: number;
  disponible: boolean;
  motivo: string | null;
  gastoMesUsd: number;
  usosMes: number;
}

export interface EstadoIa {
  claves: ClaveIaPublica[];
  limites: Record<string, Limite>;
  funciones: FuncionIaPublica[];
  mes: { mes: string; costoUsd: number; usos: number };
  avisos: string[];
  precios: { modelos: typeof PRECIOS; busquedaWebUsd: number };
}

const num = (d: Prisma.Decimal | number | null): number | null => (d === null ? null : Number(d));

function limiteDesde(fila: LimiteIa | undefined, funcion: string): Limite {
  if (!fila) return { funcion, ...LIMITE_SIN_TOPE };
  return {
    funcion,
    activo: fila.activo,
    presupuestoMensualUsd: num(fila.presupuestoMensualUsd),
    limiteDiarioUsd: num(fila.limiteDiarioUsd),
    maxUsosDia: fila.maxUsosDia,
    avisoPorcentaje: fila.avisoPorcentaje,
  };
}

export function usoPublico(u: UsoIa): UsoIaPublico {
  return {
    id: u.id,
    emisorId: u.emisorId,
    funcion: u.funcion,
    proveedor: u.proveedor,
    modelo: u.modelo,
    referencia: u.referencia,
    tokensEntrada: u.tokensEntrada,
    tokensSalida: u.tokensSalida,
    tokensCacheLectura: u.tokensCacheLectura,
    tokensCacheEscritura: u.tokensCacheEscritura,
    busquedas: u.busquedas,
    costoUsd: Number(u.costoUsd),
    ms: u.ms,
    resultado: u.resultado,
    error: u.error,
    actorTipo: u.actorTipo,
    actorId: u.actorId,
    createdAt: u.createdAt.toISOString(),
  };
}

const mesDe = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

/**
 * Servicio central de la IA (ADR-029): guarda las claves de los proveedores cifradas, decide si
 * una función puede llamar (clave, apagado, presupuesto mensual, límite diario, usos por día),
 * registra cada llamada con su costo estimado y arma el consumo para la pantalla. Ninguna función
 * de negocio toca al proveedor sin pasar por `ejecutar`.
 */
@Injectable()
export class IaService {
  private readonly log = new Logger('IA');
  /** Claves descifradas por proveedor; se vacía al guardar o quitar una. */
  private readonly accesos = new Map<ProveedorIa, { id: string | null; acceso: AccesoIa } | null>();
  /**
   * Ejecuciones por función que pasaron la comprobación y todavía no registraron su costo. Se
   * cuentan contra el presupuesto al costo típico, para que dos llamadas simultáneas no pasen
   * juntas un tope que sólo da para una. Es por proceso: la API corre en uno solo.
   */
  private readonly enVuelo: Record<string, number> = {};

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly cifrador: CifradorService,
  ) {}

  // --- Claves -----------------------------------------------------------------------------------

  /** La clave activa del proveedor: la de la base y, para Anthropic, la del `.env` si no hay. */
  private async acceso(
    proveedor: ProveedorIa,
  ): Promise<{ id: string | null; acceso: AccesoIa } | null> {
    if (this.accesos.has(proveedor)) return this.accesos.get(proveedor)!;
    const fila = await this.prisma.cliente.claveIa.findFirst({
      where: { proveedor, activo: true },
      orderBy: { createdAt: 'desc' },
    });
    let resultado: { id: string | null; acceso: AccesoIa } | null = null;
    if (fila) {
      resultado = {
        id: fila.id,
        acceso: {
          proveedor,
          clave: this.cifrador.get().descifrarTexto(fila.claveCifrada),
          workspaceId: fila.workspaceId,
        },
      };
    } else if (proveedor === 'anthropic' && this.config.valores.ANTHROPIC_API_KEY) {
      resultado = {
        id: null,
        acceso: {
          proveedor,
          clave: this.config.valores.ANTHROPIC_API_KEY,
          workspaceId: this.config.valores.ANTHROPIC_WORKSPACE_ID ?? null,
        },
      };
    }
    this.accesos.set(proveedor, resultado);
    return resultado;
  }

  async claves(): Promise<ClaveIaPublica[]> {
    const filas = await this.prisma.cliente.claveIa.findMany({
      where: { activo: true },
      orderBy: { createdAt: 'desc' },
    });
    return NOMBRES_PROVEEDORES_IA.map((proveedor) => {
      const info = PROVEEDORES_IA[proveedor];
      const fila = filas.find((f) => f.proveedor === proveedor);
      const base = { proveedor, nombre: info.nombre, consola: info.consola, ejemplo: info.ejemplo };
      if (fila) {
        return {
          ...base,
          origen: 'base' as const,
          prefijo: fila.prefijo,
          workspaceId: fila.workspaceId,
          verificadaEn: fila.verificadaEn?.toISOString() ?? null,
          ultimoUsoEn: fila.ultimoUsoEn?.toISOString() ?? null,
          createdAt: fila.createdAt.toISOString(),
        };
      }
      const env = proveedor === 'anthropic' ? this.config.valores.ANTHROPIC_API_KEY : undefined;
      return {
        ...base,
        origen: env ? ('entorno' as const) : null,
        prefijo: env ? prefijoClave(env) : null,
        workspaceId: env ? (this.config.valores.ANTHROPIC_WORKSPACE_ID ?? null) : null,
        verificadaEn: null,
        ultimoUsoEn: null,
        createdAt: null,
      };
    });
  }

  /**
   * Guarda la clave cifrada y revoca la anterior del mismo proveedor. Con `verificar`, primero la
   * prueba con el proveedor y, si la rechaza, no la guarda (409 `CLAVE_IA_RECHAZADA`).
   */
  async guardarClave(
    proveedor: ProveedorIa,
    datos: { clave: string; workspaceId?: string | null; verificar: boolean },
  ): Promise<{ clave: ClaveIaPublica; verificacion: Verificacion | null }> {
    const info = PROVEEDORES_IA[proveedor];
    if (!info.formatoClave.test(datos.clave)) {
      throw new ConflictException({
        error: {
          code: 'CLAVE_IA_FORMATO',
          message: `La clave no tiene el formato de ${info.nombre} (${info.ejemplo})`,
        },
      });
    }
    const workspaceId = proveedor === 'anthropic' ? (datos.workspaceId ?? null) : null;
    const acceso: AccesoIa = { proveedor, clave: datos.clave, workspaceId };
    let verificacion: Verificacion | null = null;
    if (datos.verificar) {
      verificacion = await verificarAcceso(acceso);
      if (!verificacion.ok) {
        throw new ConflictException({
          error: { code: 'CLAVE_IA_RECHAZADA', message: verificacion.mensaje },
        });
      }
    }
    const cifrada = this.cifrador.get().cifrarTexto(datos.clave);
    const yo = principalActual();
    const ahora = new Date();
    await this.prisma.cliente.$transaction(async (tx) => {
      const anteriores = await tx.claveIa.findMany({ where: { proveedor, activo: true } });
      for (const a of anteriores) {
        const despues = await tx.claveIa.update({
          where: { id: a.id },
          data: { activo: false, revocadaEn: ahora },
        });
        await auditar(tx, 'ia_claves', a.id, 'actualizar', sinSecreto(a), sinSecreto(despues));
      }
      const nueva = await tx.claveIa.create({
        data: {
          proveedor,
          claveCifrada: cifrada,
          prefijo: prefijoClave(datos.clave),
          workspaceId,
          verificadaEn: verificacion ? ahora : null,
          creadaPorId: yo?.tipo === 'usuario' ? yo.id : null,
        },
      });
      await auditar(tx, 'ia_claves', nueva.id, 'crear', null, sinSecreto(nueva));
    });
    this.accesos.delete(proveedor);
    this.log.log(`Clave de ${info.nombre} guardada (${prefijoClave(datos.clave)})`);
    const clave = (await this.claves()).find((c) => c.proveedor === proveedor)!;
    return { clave, verificacion };
  }

  /** Quita la clave guardada (la deja revocada). Si el `.env` trae una, esa vuelve a regir. */
  async quitarClave(proveedor: ProveedorIa): Promise<void> {
    const filas = await this.prisma.cliente.claveIa.findMany({
      where: { proveedor, activo: true },
    });
    if (filas.length === 0) {
      throw new NotFoundException({
        error: {
          code: 'CLAVE_IA_NO_EXISTE',
          message: 'No hay una clave guardada de ese proveedor',
        },
      });
    }
    const ahora = new Date();
    await this.prisma.cliente.$transaction(async (tx) => {
      for (const f of filas) {
        const despues = await tx.claveIa.update({
          where: { id: f.id },
          data: { activo: false, revocadaEn: ahora },
        });
        await auditar(tx, 'ia_claves', f.id, 'actualizar', sinSecreto(f), sinSecreto(despues));
      }
    });
    this.accesos.delete(proveedor);
  }

  /** Prueba la clave vigente (de la base o del `.env`) con el proveedor y anota cuándo la aceptó. */
  async verificarClave(proveedor: ProveedorIa): Promise<Verificacion> {
    const actual = await this.acceso(proveedor);
    if (!actual) {
      throw new NotFoundException({
        error: { code: 'CLAVE_IA_NO_EXISTE', message: 'No hay clave de ese proveedor' },
      });
    }
    const v = await verificarAcceso(actual.acceso);
    if (v.ok && actual.id) {
      await this.prisma.cliente.claveIa.update({
        where: { id: actual.id },
        data: { verificadaEn: new Date() },
      });
    }
    return v;
  }

  // --- Límites ----------------------------------------------------------------------------------

  async limites(): Promise<Record<string, Limite>> {
    const filas = await this.prisma.cliente.limiteIa.findMany();
    const todas = [LIMITE_GLOBAL, ...NOMBRES_FUNCIONES_IA];
    return Object.fromEntries(
      todas.map((f) => [
        f,
        limiteDesde(
          filas.find((x) => x.funcion === f),
          f,
        ),
      ]),
    );
  }

  async guardarLimites(
    datos: Record<string, Omit<Limite, 'funcion'>>,
  ): Promise<Record<string, Limite>> {
    const antes = await this.limites();
    await this.prisma.cliente.$transaction(async (tx) => {
      for (const [funcion, l] of Object.entries(datos)) {
        const data = {
          activo: l.activo,
          presupuestoMensualUsd: l.presupuestoMensualUsd,
          limiteDiarioUsd: l.limiteDiarioUsd,
          maxUsosDia: l.maxUsosDia,
          avisoPorcentaje: l.avisoPorcentaje,
        };
        await tx.limiteIa.upsert({
          where: { funcion },
          create: { funcion, ...data },
          update: data,
        });
        await auditar(tx, 'ia_limites', funcion, 'actualizar', antes[funcion], {
          funcion,
          ...l,
        });
      }
    });
    return this.limites();
  }

  // --- Uso --------------------------------------------------------------------------------------

  /** Lo gastado este mes y hoy, de toda la instalación y por función. */
  private async gastoActual(ahora = new Date()): Promise<{
    global: GastoActual;
    porFuncion: Record<string, GastoActual>;
  }> {
    const { mes, dia } = inicioPeriodos(ahora);
    const filas = await this.prisma.cliente.usoIa.findMany({
      where: { createdAt: { gte: mes } },
      select: { funcion: true, costoUsd: true, createdAt: true },
    });
    const global: GastoActual = { mesUsd: 0, diaUsd: 0, usosDia: 0 };
    const porFuncion: Record<string, GastoActual> = {};
    for (const f of filas) {
      const costo = Number(f.costoUsd);
      const g = (porFuncion[f.funcion] ??= { mesUsd: 0, diaUsd: 0, usosDia: 0 });
      global.mesUsd += costo;
      g.mesUsd += costo;
      if (f.createdAt >= dia) {
        global.diaUsd += costo;
        global.usosDia += 1;
        g.diaUsd += costo;
        g.usosDia += 1;
      }
    }
    return { global, porFuncion };
  }

  /**
   * Si la función puede hacer una llamada más, y si no, por qué (para la interfaz y los avisos).
   * Cuenta las ejecuciones en vuelo; con `reservada`, la propia ya está entre ellas y no se vuelve
   * a sumar el costo típico.
   */
  async disponible(
    funcion: FuncionIa,
    reservada = false,
  ): Promise<{ ok: true } | { ok: false; codigo: IaNoDisponibleError['codigo']; motivo: string }> {
    const def = FUNCIONES_IA[funcion];
    if (!(await this.acceso(def.proveedor))) {
      return {
        ok: false,
        codigo: 'IA_SIN_CLAVE',
        motivo: `No hay clave de ${PROVEEDORES_IA[def.proveedor].nombre}`,
      };
    }
    const [limites, registrado] = await Promise.all([this.limites(), this.gastoActual()]);
    const gasto = conReservas(
      registrado,
      this.enVuelo,
      (f) => FUNCIONES_IA[f as FuncionIa]?.costoTipicoUsd ?? 0,
    );
    const v = evaluarLimites(
      { global: limites[LIMITE_GLOBAL]!, funcion: limites[funcion]! },
      {
        global: gasto.global,
        funcion: gasto.porFuncion[funcion] ?? { mesUsd: 0, diaUsd: 0, usosDia: 0 },
      },
      reservada ? 0 : def.costoTipicoUsd,
    );
    return v.permitido ? { ok: true } : { ok: false, codigo: v.codigo!, motivo: v.motivo! };
  }

  /**
   * Corre una función de IA: reserva la ejecución, comprueba clave y límites, le entrega el
   * acceso al proveedor y registra cada modelo que llamó con su costo. Si la función falla, el
   * error queda registrado al costo típico (no se sabe cuánto alcanzó a consumir, y el presupuesto
   * debe quedar del lado conservador) y se relanza.
   */
  async ejecutar<T>(
    opciones: OpcionesEjecucion,
    fn: (acceso: AccesoIa) => Promise<EjecucionIa<T>>,
  ): Promise<T> {
    // La reserva se anota antes de cualquier `await`: así una llamada simultánea ya la ve.
    this.enVuelo[opciones.funcion] = (this.enVuelo[opciones.funcion] ?? 0) + 1;
    try {
      return await this.ejecutarReservada(opciones, fn);
    } finally {
      this.enVuelo[opciones.funcion] = Math.max(0, (this.enVuelo[opciones.funcion] ?? 1) - 1);
    }
  }

  private async ejecutarReservada<T>(
    opciones: OpcionesEjecucion,
    fn: (acceso: AccesoIa) => Promise<EjecucionIa<T>>,
  ): Promise<T> {
    const def = FUNCIONES_IA[opciones.funcion];
    const estado = await this.disponible(opciones.funcion, true);
    if (!estado.ok) throw new IaNoDisponibleError(estado.codigo, estado.motivo);
    const actual = (await this.acceso(def.proveedor))!;
    const inicio = Date.now();
    const base = {
      emisorId: opciones.emisorId ?? null,
      funcion: opciones.funcion,
      proveedor: def.proveedor,
      referencia: opciones.referencia ?? null,
      ...actorActual(),
    };
    let ejecucion: EjecucionIa<T>;
    try {
      ejecucion = await fn(actual.acceso);
    } catch (error) {
      await this.prisma.cliente.usoIa
        .create({
          data: {
            ...base,
            modelo: def.modelos[0] ?? '?',
            costoUsd: def.costoTipicoUsd,
            ms: Date.now() - inicio,
            resultado: 'error',
            error: describirError(error),
          },
        })
        .catch((e: unknown) => this.log.error(`No se pudo registrar el error: ${String(e)}`));
      throw error;
    }
    const filas = ejecucion.usos.map((u) => {
      if (!precioDe(u.modelo)) this.log.warn(`Modelo sin precio conocido: ${u.modelo}`);
      return {
        ...base,
        modelo: u.modelo,
        tokensEntrada: u.entrada,
        tokensSalida: u.salida,
        tokensCacheLectura: u.cacheLectura,
        tokensCacheEscritura: u.cacheEscritura,
        busquedas: u.busquedas,
        costoUsd: costoUsd(u),
        ms: u.ms,
        resultado: ejecucion.sinDatos ? ('sin_datos' as const) : ('ok' as const),
      };
    });
    if (filas.length > 0) await this.prisma.cliente.usoIa.createMany({ data: filas });
    if (actual.id) {
      await this.prisma.cliente.claveIa
        .update({ where: { id: actual.id }, data: { ultimoUsoEn: new Date() } })
        .catch(() => undefined);
    }
    const total = filas.reduce((s, f) => s + f.costoUsd, 0);
    this.log.log(
      `${opciones.funcion}${opciones.referencia ? ` ${opciones.referencia}` : ''}: ${filas.length} llamadas, US$ ${total.toFixed(4)}, ${Date.now() - inicio} ms`,
    );
    return ejecucion.resultado;
  }

  async estado(): Promise<EstadoIa> {
    const ahora = new Date();
    const [claves, limites, gasto] = await Promise.all([
      this.claves(),
      this.limites(),
      this.gastoActual(ahora),
    ]);
    const mesActual = mesDe(ahora);
    const usosMes = await this.prisma.cliente.usoIa.groupBy({
      by: ['funcion'],
      where: { createdAt: { gte: inicioPeriodos(ahora).mes } },
      _count: { _all: true },
    });
    const funciones: FuncionIaPublica[] = [];
    for (const funcion of NOMBRES_FUNCIONES_IA) {
      const def = FUNCIONES_IA[funcion];
      const d = await this.disponible(funcion);
      funciones.push({
        funcion,
        nombre: def.nombre,
        descripcion: def.descripcion,
        proveedor: def.proveedor,
        modelos: [...def.modelos],
        costoTipicoUsd: def.costoTipicoUsd,
        disponible: d.ok,
        motivo: d.ok ? null : d.motivo,
        gastoMesUsd: redondear(gasto.porFuncion[funcion]?.mesUsd ?? 0),
        usosMes: usosMes.find((u) => u.funcion === funcion)?._count._all ?? 0,
      });
    }
    const gastoMes: Record<string, number> = { [LIMITE_GLOBAL]: gasto.global.mesUsd };
    for (const [f, g] of Object.entries(gasto.porFuncion)) gastoMes[f] = g.mesUsd;
    return {
      claves,
      limites,
      funciones,
      mes: {
        mes: mesActual,
        costoUsd: redondear(gasto.global.mesUsd),
        usos: usosMes.reduce((s, u) => s + u._count._all, 0),
      },
      avisos: avisosDeGasto(limites, gastoMes),
      precios: { modelos: PRECIOS, busquedaWebUsd: BUSQUEDA_WEB_USD },
    };
  }

  async consumo(mes = mesDe(new Date())): Promise<ConsumoIa> {
    const { desde, hasta } = rangoMes(mes);
    const filas = await this.prisma.cliente.usoIa.findMany({
      // Un usuario limitado a algunas empresas ve sólo el consumo de esas.
      where: { createdAt: { gte: desde, lt: hasta }, emisorId: condicionEmisor() },
      orderBy: { createdAt: 'asc' },
    });
    return resumirUsos(mes, filas.map(usoPublico));
  }

  async usos(
    filtro: { funcion?: string; emisorId?: string; mes?: string },
    p: Paginacion,
  ): Promise<Pagina<UsoIaPublico>> {
    const rango = filtro.mes ? rangoMes(filtro.mes) : null;
    const filas = await this.prisma.cliente.usoIa.findMany({
      where: {
        ...(filtro.funcion ? { funcion: filtro.funcion } : {}),
        emisorId: condicionEmisor(filtro.emisorId),
        ...(rango ? { createdAt: { gte: rango.desde, lt: rango.hasta } } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      ...argsPagina(p),
    });
    return pagina(filas.map(usoPublico), p);
  }
}

const redondear = (n: number) => Math.round(n * 1_000_000) / 1_000_000;

/** La fila sin el blob cifrado, para la auditoría. */
function sinSecreto(c: ClaveIa): Omit<ClaveIa, 'claveCifrada'> {
  const { claveCifrada: _c, ...resto } = c;
  return resto;
}
