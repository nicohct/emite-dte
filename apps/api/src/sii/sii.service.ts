import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Emisor, Prisma, TareaSii } from '@emite-dte/database';
import {
  PortalSiiError,
  cargarCertificado,
  conPortalSii,
  fechaChile,
  type ContribuyenteAutorizado,
  type ContribuyenteSii,
  type SesionPortalSii,
} from '@emite-dte/dte-core';
import { formatearRut } from '@emite-dte/shared';
import { actorActual, exigirEmisor } from '../auth/contexto';
import { ColaService, ConfigService, PrismaService } from '../comun/comun.module';
import { EmisoresService, repararUtf8, verificarAmbiente } from '../emisores/emisores.service';
import { EmpresasService } from '../empresas/empresas.service';
import { ImportacionService } from '../importacion/importacion.service';
import { NOTA_COPIA_SII, RecepcionService } from '../recepcion/recepcion.service';
import { mesesEntre } from '../registro/registro.schemas';
import { RegistroService } from '../registro/registro.service';
import type {
  ParametrosAnulacion,
  ParametrosCasillas,
  ParametrosRegistro,
  ParametrosRespaldo,
  ParametrosTimbraje,
} from './sii.schemas';
import { TimbrajeService, type AvanceTimbraje, type DetalleTimbraje } from './timbraje.service';

/** Lo que la pantalla necesita para crear el emisor sin escribirlo a mano. */
export interface ConsultaEmisorSii {
  contribuyente: ContribuyenteSii;
  /** Ficha de contribuyente autorizado: resolución y casilla de intercambio registrada en el SII. */
  autorizado: ContribuyenteAutorizado | null;
  certificado: {
    rutTitular: string;
    nombreTitular: string;
    vigenteDesde: Date;
    vigenteHasta: Date;
  };
  /** Ya existe un emisor con ese RUT en la instalación. */
  emisorExistenteId: string | null;
}

interface Contadores {
  tramos: number;
  documentos: number;
  importados: number;
  yaImportados: number;
  conError: number;
}

export interface AvanceTarea extends AvanceTimbraje {
  etapa?: 'emitidos' | 'recibidos' | 'casillas' | 'registro';
  emitidos?: Contadores;
  recibidos?: Contadores;
  casillas?: {
    clientes: number;
    consultados: number;
    agregadas: number;
    yaEstaban: number;
    sinCasilla: number;
    conError: number;
  };
  /** Registro de Compras y Ventas (ADR-024): meses del rango y consultas hechas al SII. */
  registro?: { meses: number; mesesListos: number; consultas: number; conError: number };
}

export interface DetalleTarea {
  etapa: 'emitidos' | 'recibidos' | 'casillas' | 'registro' | DetalleTimbraje['etapa'];
  referencia: string;
  mensaje: string;
}

/** Tope de entradas en `detalle`: lo que no cabe se cuenta igual en `avance`. */
const MAX_DETALLE = 300;
/** Pausa entre consultas de casillas: el portal no premia la prisa. */
const PAUSA_CASILLAS_MS = 400;
/** Pausa entre consultas del RCV (cinco por mes). */
const PAUSA_REGISTRO_MS = 400;
/** Secciones del RCV que se consultan por mes: ventas en registro y compras en sus cuatro estados. */
const SECCIONES_RCV = [
  ['ventas', 'REGISTRO'],
  ['compras', 'REGISTRO'],
  ['compras', 'PENDIENTE'],
  ['compras', 'NO_INCLUIR'],
  ['compras', 'RECLAMADO'],
] as const;

/**
 * Portal del SII con el certificado del emisor (ADR-017). La consulta para crear un emisor es
 * síncrona (una pantalla de administración espera unos segundos); la descarga del respaldo y las
 * casillas de los clientes son tareas del worker, una a la vez por emisor.
 */
@Injectable()
export class SiiService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly cola: ColaService,
    private readonly emisores: EmisoresService,
    private readonly empresas: EmpresasService,
    private readonly importacion: ImportacionService,
    private readonly recepcion: RecepcionService,
    private readonly registro: RegistroService,
    private readonly timbraje: TimbrajeService,
  ) {}

  async consultarEmisor(datos: {
    rut: string;
    pfxBase64: string;
    clave: string;
    ambiente: 'certificacion' | 'produccion';
  }): Promise<ConsultaEmisorSii> {
    // Antes de entrar al SII: en producción no tiene sentido consultar Maullin, ni al revés.
    verificarAmbiente(datos.ambiente, this.config.valores.AMBIENTE);
    const pfx = Buffer.from(datos.pfxBase64, 'base64');
    let cert: ReturnType<typeof cargarCertificado>;
    try {
      cert = cargarCertificado(pfx, datos.clave);
    } catch {
      throw new BadRequestException({
        error: {
          code: 'CERTIFICADO_INVALIDO',
          message: 'No se pudo abrir el certificado con esa clave',
        },
      });
    }
    const rut = formatearRut(datos.rut);
    const { contribuyente, autorizado } = await this.portal(pfx, datos.clave, async (portal) => ({
      contribuyente: await portal.contribuyente(rut, datos.ambiente),
      autorizado: await portal.contribuyenteAutorizado(rut, datos.ambiente),
    }));
    const existente = await this.prisma.cliente.emisor.findUnique({
      where: { rut },
      select: { id: true },
    });
    return {
      contribuyente,
      autorizado,
      certificado: {
        rutTitular: cert.rut,
        nombreTitular: repararUtf8(cert.nombre),
        vigenteDesde: cert.vigenteDesde,
        vigenteHasta: cert.vigenteHasta,
      },
      emisorExistenteId: existente?.id ?? null,
    };
  }

  async crearRespaldo(emisorId: string, parametros: ParametrosRespaldo): Promise<TareaSii> {
    const emisor = await this.emisores.obtener(emisorId);
    // El respaldo existe sólo en producción: en una instalación de certificación todo se rechazaría
    // por ambiente (ADR-016). En desarrollo se admite con advertencia, como la importación.
    if (this.config.valores.AMBIENTE === 'certificacion') {
      throw new ConflictException({
        error: {
          code: 'RESPALDO_SOLO_PRODUCCION',
          message:
            'El respaldo del SII entrega documentos de producción: tráigalos en la instalación de producción',
        },
      });
    }
    if (parametros.hasta > fechaChile()) {
      throw new BadRequestException({
        error: { code: 'VALIDACION', message: '`hasta` no puede ser una fecha futura' },
      });
    }
    return this.crearTarea(emisor, 'respaldo', parametros);
  }

  async crearCasillas(emisorId: string, parametros: ParametrosCasillas): Promise<TareaSii> {
    const emisor = await this.emisores.obtener(emisorId);
    if (parametros.empresaIds) {
      const propias = await this.prisma.cliente.empresa.count({
        where: { emisorId, id: { in: parametros.empresaIds } },
      });
      if (propias !== new Set(parametros.empresaIds).size) {
        throw new NotFoundException('Alguna empresa no existe o no es de este emisor');
      }
    }
    return this.crearTarea(emisor, 'casillas', parametros);
  }

  /** Totales oficiales del RCV de un rango de meses (ADR-024): una sesión corta, sólo lectura. */
  async crearRegistro(emisorId: string, parametros: ParametrosRegistro): Promise<TareaSii> {
    const emisor = await this.emisores.obtener(emisorId);
    if (this.config.valores.AMBIENTE === 'certificacion') {
      throw new ConflictException({
        error: {
          code: 'RCV_SOLO_PRODUCCION',
          message:
            'El Registro de Compras y Ventas es de producción: consúltelo en esa instalación',
        },
      });
    }
    if (parametros.hasta > fechaChile().slice(0, 7)) {
      throw new BadRequestException({
        error: { code: 'VALIDACION', message: '`hasta` no puede ser un mes futuro' },
      });
    }
    return this.crearTarea(emisor, 'registro', parametros);
  }

  /** Pedir un CAF al SII o recuperar el que autorizó una solicitud fallida (ADR-028). */
  async crearTimbraje(emisorId: string, parametros: ParametrosTimbraje): Promise<TareaSii> {
    const emisor = await this.emisores.obtener(emisorId);
    await this.timbraje.validarTimbraje(emisor, parametros);
    return this.crearTarea(emisor, 'timbraje', parametros);
  }

  /** Anular en el SII un tramo de folios sin usar (ADR-028). */
  async crearAnulacion(emisorId: string, parametros: ParametrosAnulacion): Promise<TareaSii> {
    const emisor = await this.emisores.obtener(emisorId);
    await this.timbraje.validarAnulacion(emisor, parametros);
    return this.crearTarea(emisor, 'anulacion', parametros);
  }

  async listar(emisorId: string): Promise<TareaSii[]> {
    await this.emisores.obtener(emisorId);
    return this.prisma.cliente.tareaSii.findMany({
      where: { emisorId },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
  }

  async obtener(id: string): Promise<TareaSii> {
    const tarea = await this.prisma.cliente.tareaSii.findUnique({ where: { id } });
    if (!tarea) throw new NotFoundException(`Tarea ${id} no existe`);
    exigirEmisor(tarea.emisorId);
    return tarea;
  }

  private async crearTarea(
    emisor: Emisor,
    tipo: TareaSii['tipo'],
    parametros:
      | ParametrosRespaldo
      | ParametrosCasillas
      | ParametrosRegistro
      | ParametrosTimbraje
      | ParametrosAnulacion,
  ): Promise<TareaSii> {
    await this.emisores.pfxActivo(emisor.id);
    const actor = actorActual();
    // Una a la vez por emisor: el SII limita las sesiones del certificado. El bloqueo de la fila del
    // emisor evita que dos peticiones simultáneas creen dos tareas.
    const tarea = await this.prisma.cliente.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM emisores WHERE id = ${emisor.id}::uuid FOR UPDATE`;
      const activa = await tx.tareaSii.findFirst({
        where: { emisorId: emisor.id, estado: { in: ['pendiente', 'en_curso'] } },
        select: { id: true },
      });
      if (activa) {
        throw new ConflictException({
          error: {
            code: 'TAREA_SII_EN_CURSO',
            message: 'Ya hay una tarea con el SII en curso para este emisor; espere a que termine',
            details: [activa.id],
          },
        });
      }
      return tx.tareaSii.create({
        data: {
          emisorId: emisor.id,
          tipo,
          parametros: parametros as unknown as Prisma.InputJsonValue,
          creadoPorTipo: actor.actorTipo,
          creadoPorId: actor.actorId,
        },
      });
    });
    await this.cola.encolarTareaSii(tarea.id);
    return tarea;
  }

  // --- Worker -------------------------------------------------------------------------------

  /**
   * Al arrancar el worker: una tarea `en_curso` quedó cortada por un reinicio. Se marca con error
   * para que se pueda volver a lanzar (lo ya descargado no se repite).
   */
  async marcarInterrumpidas(): Promise<number> {
    // Un timbraje cortado pudo quedar autorizado en el SII: se recupera, no se vuelve a pedir.
    const timbrajes = await this.prisma.cliente.tareaSii.updateMany({
      where: { estado: 'en_curso', tipo: { in: ['timbraje', 'anulacion'] } },
      data: {
        estado: 'error',
        terminadaEn: new Date(),
        errorCodigo: 'INTERRUMPIDA',
        errorMensaje:
          'El worker se reinició durante la tarea: revise en Folios lo que alcanzó a hacer el SII antes de repetirla',
      },
    });
    const { count } = await this.prisma.cliente.tareaSii.updateMany({
      where: { estado: 'en_curso' },
      data: {
        estado: 'error',
        terminadaEn: new Date(),
        errorCodigo: 'INTERRUMPIDA',
        errorMensaje: 'El worker se reinició durante la tarea; vuelva a lanzarla',
      },
    });
    return count + timbrajes.count;
  }

  /**
   * Ejecuta una tarea pendiente. Nunca lanza: el resultado (o el error con su código) queda en la
   * fila. No se reintenta sola: un captcha o un bloqueo no se arreglan insistiendo, y volver a
   * lanzarla no duplica nada (lo ya importado o recibido queda como tal).
   */
  async ejecutar(tareaId: string): Promise<void> {
    const { count } = await this.prisma.cliente.tareaSii.updateMany({
      where: { id: tareaId, estado: 'pendiente' },
      data: { estado: 'en_curso', iniciadaEn: new Date() },
    });
    if (count === 0) return;
    const tarea = await this.prisma.cliente.tareaSii.findUniqueOrThrow({ where: { id: tareaId } });
    const avance: AvanceTarea = {};
    const detalle: DetalleTarea[] = [];
    const guardar = () =>
      this.prisma.cliente.tareaSii.update({
        where: { id: tareaId },
        data: {
          avance: avance as Prisma.InputJsonValue,
          detalle: detalle.slice(0, MAX_DETALLE) as unknown as Prisma.InputJsonValue,
        },
      });
    try {
      const emisor = await this.prisma.cliente.emisor.findUniqueOrThrow({
        where: { id: tarea.emisorId },
      });
      if (tarea.tipo === 'timbraje' || tarea.tipo === 'anulacion') {
        await this.timbraje.ejecutar(tarea, emisor, avance, detalle, guardar);
      } else {
        const { pfx, clave } = await this.emisores.pfxActivo(emisor.id);
        await conPortalSii(pfx, clave, async (portal) => {
          if (tarea.tipo === 'respaldo') {
            const p = tarea.parametros as unknown as ParametrosRespaldo;
            const clientes = await this.respaldo(portal, emisor, p, avance, detalle, guardar);
            if (p.casillas && clientes.size > 0) {
              const ids = (
                await this.prisma.cliente.empresa.findMany({
                  where: { emisorId: emisor.id, rut: { in: [...clientes] } },
                  select: { id: true },
                })
              ).map((e) => e.id);
              await this.casillas(portal, emisor, ids, avance, detalle, guardar);
            }
          } else if (tarea.tipo === 'registro') {
            const p = tarea.parametros as unknown as ParametrosRegistro;
            await this.registroRcv(portal, emisor, p, avance, detalle, guardar);
          } else {
            const p = tarea.parametros as unknown as ParametrosCasillas;
            await this.casillas(portal, emisor, p.empresaIds, avance, detalle, guardar);
          }
        });
      }
      await guardar();
      await this.prisma.cliente.tareaSii.update({
        where: { id: tareaId },
        data: { estado: 'completada', terminadaEn: new Date() },
      });
    } catch (error) {
      const e =
        error instanceof PortalSiiError
          ? { codigo: error.codigo, mensaje: error.mensajePortal ?? error.message }
          : { codigo: 'ERROR', mensaje: error instanceof Error ? error.message : String(error) };
      await guardar().catch(() => undefined);
      await this.prisma.cliente.tareaSii.update({
        where: { id: tareaId },
        data: {
          estado: 'error',
          terminadaEn: new Date(),
          errorCodigo: e.codigo,
          errorMensaje: e.mensaje.slice(0, 1000),
        },
      });
    }
  }

  /** Baja emitidos y recibidos tramo a tramo; devuelve los RUT de los clientes de lo emitido. */
  private async respaldo(
    portal: SesionPortalSii,
    emisor: Emisor,
    p: ParametrosRespaldo,
    avance: AvanceTarea,
    detalle: DetalleTarea[],
    guardar: () => Promise<unknown>,
  ): Promise<Set<string>> {
    const clientes = new Set<string>();
    const vacio = (): Contadores => ({
      tramos: 0,
      documentos: 0,
      importados: 0,
      yaImportados: 0,
      conError: 0,
    });
    if (p.emitidos) {
      const c = (avance.emitidos = vacio());
      avance.etapa = 'emitidos';
      await guardar();
      await portal.descargarRespaldo(emisor.rut, {
        origen: 'emitidos',
        desde: p.desde,
        hasta: p.hasta,
        alTramo: async (t) => {
          const r = await this.importacion.importarArchivo(
            emisor,
            `SII emitidos ${t.desde} a ${t.hasta}.xml`,
            t.contenido,
            { simular: false, crearProductos: p.crearProductos, origen: 'SII_GRATUITO' },
          );
          c.tramos += 1;
          c.documentos += r.resumen.documentos;
          c.importados += r.resumen.importados;
          c.yaImportados += r.resumen.yaImportados;
          c.conError += r.resumen.conError + r.errores.length;
          for (const d of r.documentos) {
            if (d.receptor && d.resultado !== 'error') clientes.add(d.receptor.rut);
            // Lo ya importado no repite sus advertencias en cada descarga.
            const mensajes =
              d.resultado === 'ya_importado' ? d.errores : [...d.errores, ...d.advertencias];
            if (mensajes.length > 0) {
              detalle.push({
                etapa: 'emitidos',
                referencia:
                  `T${d.tipoDte ?? '?'} F${d.folio ?? '?'} ${d.fechaEmision ?? ''}`.trim(),
                mensaje: mensajes.join(' · '),
              });
            }
          }
          for (const e of r.errores) {
            detalle.push({ etapa: 'emitidos', referencia: e.archivo, mensaje: e.mensaje });
          }
          await guardar();
        },
      });
    }
    if (p.recibidos) {
      const c = (avance.recibidos = vacio());
      avance.etapa = 'recibidos';
      await guardar();
      await portal.descargarRespaldo(emisor.rut, {
        origen: 'recibidos',
        desde: p.desde,
        hasta: p.hasta,
        alTramo: async (t) => {
          const r = await this.recepcion.recibirArchivo(t.contenido, {
            origen: 'sii',
            recibidoEn: new Date(),
            emisorId: emisor.id,
          });
          c.tramos += 1;
          if (r.error) {
            c.conError += 1;
            detalle.push({
              etapa: 'recibidos',
              referencia: `${t.desde} a ${t.hasta}`,
              mensaje: r.error,
            });
          }
          for (const d of r.documentos) {
            c.documentos += 1;
            if (d.resultado === 'nuevo') c.importados += 1;
            else if (d.resultado === 'repetido') c.yaImportados += 1;
            else c.conError += 1;
            // La copia del SII sin firma verificable no es un error de ese documento (ver la nota).
            const errores = d.errores.filter((e) => e !== NOTA_COPIA_SII);
            if (errores.length > 0 || d.resultado === 'otro_ambiente') {
              detalle.push({
                etapa: 'recibidos',
                referencia: `${d.rutEmisor ?? '?'} T${d.tipoDte ?? '?'} F${d.folio ?? '?'}`,
                mensaje:
                  d.resultado === 'otro_ambiente'
                    ? 'De otro ambiente que el emisor: no se guarda en esta instalación'
                    : errores.join(' · '),
              });
            }
          }
          await guardar();
        },
      });
    }
    return clientes;
  }

  /**
   * Totales oficiales del Registro de Compras y Ventas, mes a mes: ventas en registro y compras en
   * sus cuatro estados (`resumenRegistro`, sin captcha). Un error del portal que afecta a la sesión
   * (captcha, bloqueo, límite) corta la tarea; otro error se anota y se sigue con la consulta siguiente.
   */
  private async registroRcv(
    portal: SesionPortalSii,
    emisor: Emisor,
    p: ParametrosRegistro,
    avance: AvanceTarea,
    detalle: DetalleTarea[],
    guardar: () => Promise<unknown>,
  ): Promise<void> {
    const meses = mesesEntre(p.desde, p.hasta);
    const c = (avance.registro = {
      meses: meses.length,
      mesesListos: 0,
      consultas: 0,
      conError: 0,
    });
    avance.etapa = 'registro';
    await guardar();
    for (const mes of meses) {
      for (const [operacion, estado] of SECCIONES_RCV) {
        try {
          const resumen = await portal.resumenRegistro(emisor.rut, mes, operacion, estado);
          await this.registro.guardarResumen(emisor.id, mes, operacion, estado, resumen);
          c.consultas += 1;
        } catch (error) {
          if (
            error instanceof PortalSiiError &&
            ['CAPTCHA', 'BLOQUEO_WAAP', 'LIMITE_SESIONES', 'CERTIFICADO_NO_HABILITADO'].includes(
              error.codigo,
            )
          ) {
            throw error;
          }
          c.conError += 1;
          detalle.push({
            etapa: 'registro',
            referencia: `${mes} ${operacion} ${estado}`,
            mensaje: error instanceof Error ? error.message.slice(0, 300) : String(error),
          });
        }
        await new Promise((r) => setTimeout(r, PAUSA_REGISTRO_MS));
      }
      c.mesesListos += 1;
      await guardar();
    }
  }

  /**
   * Casilla de intercambio de cada cliente según el SII, agregada a sus correos DTE con origen `sii`
   * sin borrar ni desactivar los que ya tiene.
   */
  private async casillas(
    portal: SesionPortalSii,
    emisor: Emisor,
    empresaIds: string[] | undefined,
    avance: AvanceTarea,
    detalle: DetalleTarea[],
    guardar: () => Promise<unknown>,
  ): Promise<void> {
    const clientes = await this.empresas.clientesParaCasillas(emisor.id, empresaIds);
    const c = (avance.casillas = {
      clientes: clientes.length,
      consultados: 0,
      agregadas: 0,
      yaEstaban: 0,
      sinCasilla: 0,
      conError: 0,
    });
    avance.etapa = 'casillas';
    await guardar();
    for (const [i, cliente] of clientes.entries()) {
      if (i > 0) await new Promise((r) => setTimeout(r, PAUSA_CASILLAS_MS));
      try {
        const ficha = await portal.contribuyenteAutorizado(cliente.rut, emisor.ambiente);
        c.consultados += 1;
        if (!ficha?.correoIntercambio) {
          c.sinCasilla += 1;
          detalle.push({
            etapa: 'casillas',
            referencia: `${cliente.rut} ${cliente.razonSocial}`,
            mensaje: ficha
              ? 'El SII no registra una casilla de intercambio'
              : 'No es contribuyente autorizado (no emite DTE): se le envía al correo que tenga',
          });
        } else if (
          (await this.empresas.agregarCasillaSii(cliente.id, ficha.correoIntercambio)) ===
          'agregada'
        ) {
          c.agregadas += 1;
        } else {
          c.yaEstaban += 1;
        }
      } catch (error) {
        // Un bloqueo, un captcha o el límite de sesiones afectan a todas: se detiene la tarea.
        if (error instanceof PortalSiiError && error.codigo !== 'RESPUESTA_INESPERADA') throw error;
        c.conError += 1;
        detalle.push({
          etapa: 'casillas',
          referencia: `${cliente.rut} ${cliente.razonSocial}`,
          mensaje: error instanceof Error ? error.message : String(error),
        });
      }
      if (i % 10 === 9) await guardar();
    }
    await guardar();
  }

  /** Errores del portal como respuesta HTTP: el texto del SII tal cual (docs/05). */
  private async portal<T>(
    pfx: Buffer,
    clave: string,
    fn: (portal: SesionPortalSii) => Promise<T>,
  ): Promise<T> {
    try {
      return await conPortalSii(pfx, clave, fn);
    } catch (error) {
      if (!(error instanceof PortalSiiError)) throw error;
      throw new BadGatewayException({
        error: {
          code: `SII_${error.codigo}`,
          message: error.mensajePortal ?? error.message,
          details: error.reintentable ? ['Se puede reintentar en unos minutos'] : [],
        },
      });
    }
  }
}
