import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import {
  Prisma,
  type DteRecibido,
  type DteRecibidoItem,
  type DteRecibidoReferencia,
  type Emisor,
  type EstadoRecibido,
  type OrigenRecibido,
  type TramiteRecibidoSii,
} from '@emite-dte/database';
import {
  ACCIONES_RECIBIDO,
  AcuseInvalidoError,
  ArchivoDteError,
  ESTADO_RECEPCION_DTE,
  ESTADO_RECEPCION_ENVIO,
  ReclamoSiiDevlas,
  SiiError,
  TIPOS_RECLAMABLES,
  decisionSegunEventos,
  fechaChile,
  generarAcuseRecepcion,
  elementoDte,
  leerArchivoDte,
  leerDte,
  resultadoReclamo,
  verificarDte,
  type AccionRecibido,
  type Ambiente,
  type ArchivoDte,
  type CertificadoCargado,
  type DteLeido,
  type EventoRecibido,
  type ReclamoSii,
  type ResultadoReclamo,
  type SobreLeido,
} from '@emite-dte/dte-core';
import { formatearRut, validarRut } from '@emite-dte/shared';
import { z } from 'zod';
import { actorActual, condicionEmisor, exigirEmisor, principalActual } from '../auth/contexto';
import { auditar } from '../comun/auditoria';
import { ConfigService, PrismaService } from '../comun/comun.module';
import { escribirCsv, fechaCsv, numeroCsvSalida } from '../comun/csv';
import { argsPagina, pagina, type Pagina, type Paginacion } from '../comun/paginacion';
import { EmisoresService } from '../emisores/emisores.service';
import { vincularPorReferencia } from '../ordenes-compra/vinculo';
import {
  diasParaReclamar,
  estadoPorAccion,
  motivoSinTramite,
  plazoReclamo,
} from './recepcion.core';

const fechaDia = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const ORDENES_RECIBIDOS = [
  'recibido',
  'emision',
  'plazo',
  'proveedor',
  'total',
  'folio',
] as const;

export const esquemaFiltroRecibidos = z.object({
  emisorId: z.string().uuid().optional(),
  /** `vigentes`: pendientes con el plazo de reclamo abierto (la bandeja). */
  estado: z.enum(['pendiente', 'aceptado', 'reclamado', 'vigentes']).optional(),
  tipo: z.coerce.number().int().optional(),
  origen: z.enum(['correo', 'sii']).optional(),
  proveedor_id: z.string().uuid().optional(),
  q: z.string().trim().min(1).max(100).optional(),
  desde: fechaDia.optional(),
  hasta: fechaDia.optional(),
  /** Mes de emisión (AAAA-MM), atajo de `desde`/`hasta`. */
  periodo: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .optional(),
  monto_min: z.coerce.number().optional(),
  monto_max: z.coerce.number().optional(),
  /** Por omisión, `recibido` descendente; con `estado=vigentes`, `plazo` ascendente. */
  orden: z.enum(ORDENES_RECIBIDOS).optional(),
  direccion: z.enum(['asc', 'desc']).optional(),
});

export type FiltroRecibidos = z.infer<typeof esquemaFiltroRecibidos>;

export interface ResumenRecibidos {
  documentos: number;
  porTipo: Record<string, number>;
  montoNeto: number;
  montoExento: number;
  iva: number;
  montoTotal: number;
  /** Recibidos antiguos sin líneas extraídas todavía (`POST /recibidos/completar-lineas`). */
  sinLineas: number;
}

export const esquemaRegistroRecibido = z
  .object({
    estado: z.enum(['pendiente', 'aceptado', 'reclamado']),
    nota: z.string().trim().max(500).optional(),
  })
  .strict();

/** `{ accion, nota? }`: acción ante el SII sobre un recibido (WSRECLAMO, ADR-025). */
export const esquemaTramiteSii = z
  .object({
    accion: z.enum(Object.keys(ACCIONES_RECIBIDO) as [AccionRecibido, ...AccionRecibido[]]),
    nota: z.string().trim().max(500).optional(),
  })
  .strict();

/** Lo que pasó con cada documento de un archivo recibido; arma el acuse. */
export interface DocumentoRecepcion {
  tipoDte: number | null;
  folio: number | null;
  fechaEmision: string | null;
  rutEmisor: string | null;
  rutReceptor: string | null;
  montoTotal: number | null;
  /** `ajeno`: no es para un emisor de esta instalación; `otro_ambiente`: no se guarda aquí. */
  resultado: 'nuevo' | 'repetido' | 'ajeno' | 'otro_ambiente' | 'error';
  emisorId: string | null;
  dteRecibidoId: string | null;
  /** EstadoRecepDTE para el acuse. */
  estadoAcuse: number;
  errores: string[];
}

export interface ResultadoRecepcion {
  clase: ArchivoDte['clase'] | null;
  sobre: SobreLeido | null;
  documentos: DocumentoRecepcion[];
  /** El archivo no se pudo leer como DTE, sobre ni respaldo. */
  error: string | null;
}

export interface MetaRecepcion {
  origen: OrigenRecibido;
  recibidoEn: Date;
  /** Respaldo del SII: los recibidos de este emisor. Correo: se deduce del RUT receptor. */
  emisorId?: string;
  mensajeId?: string;
  de?: string;
}

/**
 * El respaldo de recibidos del SII no es el archivo que firmó el proveedor: el SII lo reescribe
 * (cambia las tildes por «?», quita los espacios de nombres), así que su firma a veces no valida
 * aunque nadie lo haya alterado. Llega por un canal autenticado con el SII; el original es el que
 * llega a la casilla de intercambio, y lo reemplaza cuando llega (ADR-018).
 */
export const NOTA_COPIA_SII =
  'Copia del respaldo del SII: el SII reescribe el XML de los recibidos y su firma no siempre se puede verificar; el original es el que llega a la casilla de intercambio';

/** Bandeja: el documento con los días que quedan para reclamar. */
export type RecibidoPublico = Omit<
  DteRecibido,
  'xmlDte' | 'acuseXml' | 'impuestosAdicionales' | 'lineasEn' | 'siiEventos'
> & {
  diasParaReclamar: number;
  tieneAcuse: boolean;
};

export interface ImpuestoAdicional {
  tipo: number;
  tasa?: number;
  monto: number;
}

export type RecibidoDetalle = RecibidoPublico & {
  impuestosAdicionales: ImpuestoAdicional[];
  lineasEn: Date | null;
  items: Array<
    Omit<DteRecibidoItem, 'cantidad' | 'precioUnitario' | 'descuentoPct'> & {
      cantidad: number | null;
      precioUnitario: number | null;
      descuentoPct: number | null;
    }
  >;
  referencias: DteRecibidoReferencia[];
  /** Eventos del SII en la última consulta; null si nunca se consultó. */
  siiEventos: EventoRecibido[] | null;
  /** Intentos de aceptar o reclamar ante el SII, del más reciente al más antiguo. */
  tramitesSii: TramiteRecibidoSii[];
  /** Orden de compra nuestra que esta factura cubre (ADR-026). */
  ordenCompra: { id: string; numero: number; estado: string; moneda: string } | null;
};

/** Todo menos los XML, que van por `/xml`. */
const SIN_XML = {
  id: true,
  emisorId: true,
  ambiente: true,
  origen: true,
  rutEmisor: true,
  razonSocialEmisor: true,
  tipoDte: true,
  folio: true,
  fechaEmision: true,
  montoNeto: true,
  montoExento: true,
  iva: true,
  montoTotal: true,
  xmlSha256: true,
  firmaValida: true,
  timbreValido: true,
  errores: true,
  recibidoEn: true,
  plazoReclamo: true,
  estado: true,
  estadoNota: true,
  estadoEn: true,
  estadoPorId: true,
  correoMensajeId: true,
  correoDe: true,
  acuseEnviadoEn: true,
  acuseA: true,
  acuseError: true,
  siiAccion: true,
  siiConsultadoEn: true,
  proveedorId: true,
  ordenCompraId: true,
  fechaVencimiento: true,
  categoriaGasto: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.DteRecibidoSelect;

@Injectable()
export class RecepcionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly emisores: EmisoresService,
  ) {}

  /** Cliente de WSRECLAMO; las pruebas lo reemplazan. */
  crearReclamoSii: (cert: CertificadoCargado, ambiente: Ambiente) => ReclamoSii = (
    cert,
    ambiente,
  ) => new ReclamoSiiDevlas(cert, ambiente);

  /**
   * Guarda los DTE de un archivo recibido (sobre EnvioDTE de un proveedor o respaldo de recibidos
   * del SII), cada uno verificado (firma y timbre) e inmutable (ADR-018). Un documento repetido no
   * se duplica. No envía nada: el acuse lo arma `acuseDe` y lo manda quien leyó la casilla.
   */
  async recibirArchivo(contenido: Buffer, meta: MetaRecepcion): Promise<ResultadoRecepcion> {
    let archivo: ArchivoDte;
    try {
      archivo = leerArchivoDte(contenido);
    } catch (error) {
      if (!(error instanceof ArchivoDteError)) throw error;
      return { clase: null, sobre: null, documentos: [], error: error.message };
    }
    const emisores = await this.prisma.cliente.emisor.findMany(
      meta.emisorId ? { where: { id: meta.emisorId } } : undefined,
    );
    const porRut = new Map(emisores.map((e) => [e.rut, e]));
    const documentos: DocumentoRecepcion[] = [];
    for (const doc of archivo.documentos) {
      documentos.push(await this.recibirDocumento(doc.elemento, doc.xml, porRut, meta));
    }
    return { clase: archivo.clase, sobre: archivo.sobre ?? null, documentos, error: null };
  }

  private async recibirDocumento(
    elemento: string,
    xml: string,
    emisores: Map<string, Emisor>,
    meta: MetaRecepcion,
  ): Promise<DocumentoRecepcion> {
    const r: DocumentoRecepcion = {
      tipoDte: null,
      folio: null,
      fechaEmision: null,
      rutEmisor: null,
      rutReceptor: null,
      montoTotal: null,
      resultado: 'error',
      emisorId: null,
      dteRecibidoId: null,
      estadoAcuse: ESTADO_RECEPCION_DTE.OTRO,
      errores: [],
    };
    let v: ReturnType<typeof verificarDte>;
    try {
      v = verificarDte(elemento);
    } catch (error) {
      if (!(error instanceof ArchivoDteError)) throw error;
      r.errores.push(error.message);
      return r;
    }
    const d = v.datos;
    Object.assign(r, {
      tipoDte: d.tipo,
      folio: d.folio,
      fechaEmision: d.fechaEmision,
      rutEmisor: rutCanonico(d.emisor.rut),
      rutReceptor: rutCanonico(d.receptor.rut),
      montoTotal: d.totales.total,
      errores: [...v.errores],
    });
    const emisor = emisores.get(r.rutReceptor!);
    if (!emisor) {
      r.resultado = 'ajeno';
      r.estadoAcuse = ESTADO_RECEPCION_DTE.ERROR_RUT_RECEPTOR;
      r.errores.unshift(
        `El documento es para el RUT ${d.receptor.rut}, que no es de esta instalación`,
      );
      return r;
    }
    r.emisorId = emisor.id;
    if (!v.ambiente) {
      r.errores.push('No se pudo leer el ambiente del CAF del timbre');
      return r;
    }
    // Certificación y producción no comparten base (ADR-016): una instalación sólo guarda lo de su
    // ambiente. En desarrollo se admite, sin acuse, para probar con documentos reales.
    if (v.ambiente !== emisor.ambiente && this.config.valores.AMBIENTE !== 'dev') {
      r.resultado = 'otro_ambiente';
      return r;
    }
    r.estadoAcuse = !v.firma.valida
      ? ESTADO_RECEPCION_DTE.ERROR_FIRMA
      : !validarRut(d.emisor.rut)
        ? ESTADO_RECEPCION_DTE.ERROR_RUT_EMISOR
        : v.errores.length > 0
          ? ESTADO_RECEPCION_DTE.OTRO
          : ESTADO_RECEPCION_DTE.OK;

    const clave = {
      emisorId: emisor.id,
      ambiente: v.ambiente,
      rutEmisor: r.rutEmisor!,
      tipoDte: d.tipo,
      folio: d.folio,
    };
    const sha = createHash('sha256').update(xml, 'latin1').digest('hex');
    const copiaSii = meta.origen === 'sii' && (!v.firma.valida || !v.timbre.valido);
    if (copiaSii) {
      r.errores = [
        ...r.errores.filter((e) => !/^(Firma del documento|Timbre \(TED\)) inválid/.test(e)),
        NOTA_COPIA_SII,
      ];
    }
    // Del SII no se sabe cuándo lo recibió; la fecha de emisión es la mejor aproximación (el
    // proveedor lo envía al SII ese mismo día). Así el historial no aparece con plazo abierto.
    const recibidoEn =
      meta.origen === 'sii' ? new Date(`${d.fechaEmision}T12:00:00-03:00`) : meta.recibidoEn;
    const existente = await this.prisma.cliente.dteRecibido.findUnique({
      where: { emisorId_ambiente_rutEmisor_tipoDte_folio: clave },
      select: {
        id: true,
        xmlSha256: true,
        origen: true,
        firmaValida: true,
        timbreValido: true,
        xmlDte: true,
      },
    });
    const integro = v.firma.valida && v.timbre.valido;
    const reemplazable =
      existente &&
      integro &&
      (!existente.firmaValida || !existente.timbreValido) &&
      // La copia del SII es auténtica aunque no conserve la firma: sólo la reemplaza el mismo
      // documento (la firma del timbre, FRMT, es base64 y el SII no la reescribe). Uno sin
      // verificar llegado por correo no prueba nada y no puede quedarse con la clave del original.
      (existente.origen !== 'sii' || mismoDocumento(existente.xmlDte, d));
    if (existente && reemplazable) {
      // Conserva la fecha de recepción, el plazo y lo ya registrado; para el acuse cuenta como nuevo.
      await this.prisma.cliente.dteRecibido.update({
        where: { id: existente.id },
        data: {
          origen: meta.origen,
          xmlDte: xml,
          xmlSha256: sha,
          firmaValida: v.firma.valida,
          timbreValido: v.timbre.valido,
          errores: r.errores,
          // Las columnas del índice salen del documento que queda, no del reemplazado.
          razonSocialEmisor: d.emisor.razonSocial,
          fechaEmision: new Date(`${d.fechaEmision}T00:00:00Z`),
          montoNeto: BigInt(Math.round(d.totales.neto)),
          montoExento: BigInt(Math.round(d.totales.exento)),
          iva: BigInt(Math.round(d.totales.iva)),
          montoTotal: BigInt(Math.round(d.totales.total)),
          correoMensajeId: meta.mensajeId?.slice(0, 500),
          correoDe: meta.de?.slice(0, 320),
          ...lineasDe(d),
          items: { deleteMany: {}, create: filasItemsRecibido(d) },
          referencias: { deleteMany: {}, create: filasReferenciasRecibido(d) },
        },
      });
      r.resultado = 'nuevo';
      r.dteRecibidoId = existente.id;
      await vincularPorReferencia(
        this.prisma.cliente,
        { id: existente.id, ...clave },
        filasReferenciasRecibido(d),
      );
      return r;
    }
    if (existente) {
      r.resultado = 'repetido';
      r.dteRecibidoId = existente.id;
      if (existente.xmlSha256 !== sha) {
        r.estadoAcuse = ESTADO_RECEPCION_DTE.REPETIDO;
        r.errores.push('Ya se había recibido este tipo y folio con otro contenido');
      }
      return r;
    }
    const proveedor = await this.prisma.cliente.empresa.findUnique({
      where: { emisorId_rut: { emisorId: emisor.id, rut: r.rutEmisor! } },
      select: { id: true },
    });
    try {
      const creado = await this.prisma.cliente.dteRecibido.create({
        data: {
          ...clave,
          origen: meta.origen,
          razonSocialEmisor: d.emisor.razonSocial,
          fechaEmision: new Date(`${d.fechaEmision}T00:00:00Z`),
          montoNeto: BigInt(Math.round(d.totales.neto)),
          montoExento: BigInt(Math.round(d.totales.exento)),
          iva: BigInt(Math.round(d.totales.iva)),
          montoTotal: BigInt(Math.round(d.totales.total)),
          xmlDte: xml,
          xmlSha256: sha,
          firmaValida: v.firma.valida,
          timbreValido: v.timbre.valido,
          errores: r.errores,
          recibidoEn,
          plazoReclamo: new Date(`${plazoReclamo(recibidoEn)}T00:00:00Z`),
          correoMensajeId: meta.mensajeId?.slice(0, 500),
          correoDe: meta.de?.slice(0, 320),
          proveedorId: proveedor?.id,
          ...lineasDe(d),
          items: { create: filasItemsRecibido(d) },
          referencias: { create: filasReferenciasRecibido(d) },
        },
        select: { id: true },
      });
      r.resultado = 'nuevo';
      r.dteRecibidoId = creado.id;
      await vincularPorReferencia(
        this.prisma.cliente,
        { id: creado.id, ...clave },
        filasReferenciasRecibido(d),
      );
    } catch (error) {
      // Otro proceso lo guardó al mismo tiempo.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        r.resultado = 'repetido';
        return r;
      }
      throw error;
    }
    return r;
  }

  /**
   * Acuse de recibo de un sobre recibido por correo (RespuestaDTE / RecepcionEnvio), firmado con el
   * certificado del emisor que lo recibió. `null` si no corresponde: sin sobre, de otra instalación
   * u otro ambiente, o sin documentos nuevos (un reenvío no genera otro acuse).
   */
  async acuseDe(
    resultado: ResultadoRecepcion,
    nombreArchivo: string,
  ): Promise<{
    emisorId: string;
    xml: string;
    dteRecibidoIds: string[];
    /** Casilla del proveedor que el SII registra (origen `sii` en su ficha), si la tenemos. */
    casillaRegistrada: string | null;
  } | null> {
    const sobre = resultado.sobre;
    const propios = resultado.documentos.filter((d) => d.emisorId);
    if (!sobre || propios.length === 0) return null;
    // La carátula la escribe quien envía: un RUT que no es RUT no recibe respuesta firmada.
    if (!validarRut(sobre.rutEmisor)) return null;
    // Sólo se firma una respuesta a un envío íntegro: con un sobre o un documento que no valida,
    // cualquiera podría usar el acuse para que firmemos y mandemos un XML a quien él elija. Ese
    // envío queda en la bandeja con sus errores, sin acuse.
    if (!sobre.firma.valida) return null;
    if (propios.some((d) => d.estadoAcuse !== ESTADO_RECEPCION_DTE.OK)) return null;
    if (!propios.some((d) => d.resultado === 'nuevo')) return null;
    if (resultado.documentos.some((d) => d.resultado === 'otro_ambiente')) return null;
    const emisorId = propios[0]!.emisorId!;
    const emisor = await this.prisma.cliente.emisor.findUniqueOrThrow({ where: { id: emisorId } });
    // Un documento de otro ambiente sólo se guarda en desarrollo y nunca se le responde al emisor.
    const ambientes = await this.prisma.cliente.dteRecibido.findMany({
      where: { id: { in: propios.map((d) => d.dteRecibidoId!).filter(Boolean) } },
      select: { ambiente: true },
    });
    if (ambientes.some((a) => a.ambiente !== emisor.ambiente)) return null;

    const certificado = await this.emisores.certificadoActivo(emisorId);
    const estadoEnvio = !sobre.firma.valida
      ? ESTADO_RECEPCION_ENVIO.ERROR_FIRMA
      : rutCanonico(sobre.rutReceptor) !== emisor.rut
        ? ESTADO_RECEPCION_ENVIO.RUT_RECEPTOR_NO_CORRESPONDE
        : ESTADO_RECEPCION_ENVIO.CONFORME;
    let xml: string;
    try {
      xml = generarAcuseRecepcion(
        {
          rutResponde: emisor.rut,
          rutRecibe: rutCanonico(sobre.rutEmisor),
          nombreEnvio: nombreArchivo,
          idEnvio: sobre.idSet,
          idRespuesta: Math.floor(Date.now() / 1000) % 1_000_000_000,
          estadoEnvio,
          contacto: {
            nombre: emisor.razonSocial,
            correo: this.config.valores.SMTP_FROM ?? emisor.casillaIntercambio ?? undefined,
            telefono: emisor.telefono ?? undefined,
          },
          documentos: resultado.documentos
            .filter((d) => d.tipoDte !== null)
            .map((d) => ({
              tipo: d.tipoDte!,
              folio: d.folio!,
              fechaEmision: d.fechaEmision!,
              rutEmisor: d.rutEmisor!,
              rutReceptor: d.rutReceptor!,
              montoTotal: d.montoTotal!,
              estado: d.estadoAcuse,
            })),
        },
        certificado,
      );
    } catch (error) {
      // Un valor del sobre que no es lo que dice ser (un RUT, una fecha): no se firma nada con él.
      if (error instanceof AcuseInvalidoError) return null;
      throw error;
    }
    return {
      emisorId,
      xml,
      dteRecibidoIds: propios.filter((d) => d.resultado === 'nuevo').map((d) => d.dteRecibidoId!),
      casillaRegistrada: await this.casillaSii(emisorId, rutCanonico(sobre.rutEmisor)),
    };
  }

  /** Casilla de intercambio del proveedor según el SII, si ya se consultó (ADR-017). */
  private async casillaSii(emisorId: string, rut: string): Promise<string | null> {
    const correo = await this.prisma.cliente.empresaCorreo.findFirst({
      where: { origen: 'sii', activo: true, empresa: { emisorId, rut } },
      select: { email: true },
      orderBy: { createdAt: 'desc' },
    });
    return correo?.email ?? null;
  }

  /** Acuses enviados a una dirección en la última hora (tope contra el uso de la casilla como rebote). */
  async acusesRecientes(a: string, desde: Date): Promise<number> {
    const filas = await this.prisma.cliente.dteRecibido.findMany({
      where: { acuseA: a, acuseEnviadoEn: { gte: desde } },
      select: { acuseXml: true },
      distinct: ['acuseXml'],
    });
    return filas.length;
  }

  /** Deja constancia del acuse en los documentos que lo originaron (enviado o con el error). */
  async registrarAcuse(
    ids: string[],
    xml: string,
    envio: { a: string; enviadoEn: Date } | { error: string },
  ): Promise<void> {
    await this.prisma.cliente.dteRecibido.updateMany({
      where: { id: { in: ids } },
      data:
        'error' in envio
          ? { acuseXml: xml, acuseError: envio.error.slice(0, 500) }
          : { acuseXml: xml, acuseA: envio.a, acuseEnviadoEn: envio.enviadoEn, acuseError: null },
    });
  }

  /** Condición de un filtro de la bandeja, compartida por el listado, el resumen y el CSV. */
  private condicion(filtro: FiltroRecibidos): Prisma.DteRecibidoWhereInput {
    const emisorId = condicionEmisor(filtro.emisorId);
    const hoy = new Date(`${fechaChile()}T00:00:00Z`);
    const [desde, hasta] = filtro.periodo
      ? rangoDelMes(filtro.periodo)
      : [filtro.desde, filtro.hasta];
    return {
      ...(emisorId ? { emisorId } : {}),
      ...(filtro.estado === 'vigentes'
        ? { estado: 'pendiente', plazoReclamo: { gte: hoy } }
        : filtro.estado
          ? { estado: filtro.estado }
          : {}),
      ...(filtro.tipo ? { tipoDte: filtro.tipo } : {}),
      ...(filtro.origen ? { origen: filtro.origen } : {}),
      ...(filtro.proveedor_id ? { proveedorId: filtro.proveedor_id } : {}),
      ...(desde || hasta
        ? {
            fechaEmision: {
              ...(desde ? { gte: new Date(`${desde}T00:00:00Z`) } : {}),
              ...(hasta ? { lte: new Date(`${hasta}T00:00:00Z`) } : {}),
            },
          }
        : {}),
      ...(filtro.monto_min !== undefined || filtro.monto_max !== undefined
        ? {
            montoTotal: {
              ...(filtro.monto_min !== undefined
                ? { gte: BigInt(Math.round(filtro.monto_min)) }
                : {}),
              ...(filtro.monto_max !== undefined
                ? { lte: BigInt(Math.round(filtro.monto_max)) }
                : {}),
            },
          }
        : {}),
      ...(filtro.q
        ? {
            OR: [
              { razonSocialEmisor: { contains: filtro.q, mode: 'insensitive' } },
              { rutEmisor: { contains: filtro.q.replace(/\./g, '').toUpperCase() } },
              ...(/^\d+$/.test(filtro.q) ? [{ folio: Number(filtro.q) }] : []),
            ],
          }
        : {}),
    };
  }

  private orden(filtro: FiltroRecibidos): Prisma.DteRecibidoOrderByWithRelationInput[] {
    const columna = filtro.orden ?? (filtro.estado === 'vigentes' ? 'plazo' : 'recibido');
    const direccion: Prisma.SortOrder =
      filtro.direccion ?? (columna === 'plazo' || columna === 'proveedor' ? 'asc' : 'desc');
    const por: Record<
      (typeof ORDENES_RECIBIDOS)[number],
      Prisma.DteRecibidoOrderByWithRelationInput
    > = {
      recibido: { recibidoEn: direccion },
      emision: { fechaEmision: direccion },
      plazo: { plazoReclamo: direccion },
      proveedor: { razonSocialEmisor: direccion },
      total: { montoTotal: direccion },
      folio: { folio: direccion },
    };
    return [por[columna], { id: 'asc' }];
  }

  async listar(filtro: FiltroRecibidos, paginacion: Paginacion): Promise<Pagina<RecibidoPublico>> {
    const where = this.condicion(filtro);
    const filas = await this.prisma.cliente.dteRecibido.findMany({
      where,
      select: SIN_XML,
      orderBy: this.orden(filtro),
      ...argsPagina(paginacion),
    });
    return pagina(filas.map(publico), paginacion);
  }

  /** Totales de lo filtrado (las notas de crédito restan) y cuántos faltan por completar. */
  async resumen(filtro: FiltroRecibidos): Promise<ResumenRecibidos> {
    const where = this.condicion(filtro);
    const [grupos, sinLineas] = await Promise.all([
      this.prisma.cliente.dteRecibido.groupBy({
        by: ['tipoDte'],
        where,
        _count: { _all: true },
        _sum: { montoNeto: true, montoExento: true, iva: true, montoTotal: true },
      }),
      this.prisma.cliente.dteRecibido.count({ where: { ...where, lineasEn: null } }),
    ]);
    const r: ResumenRecibidos = {
      documentos: 0,
      porTipo: {},
      montoNeto: 0,
      montoExento: 0,
      iva: 0,
      montoTotal: 0,
      sinLineas,
    };
    for (const g of grupos) {
      const signo = g.tipoDte === 61 ? -1 : 1;
      r.documentos += g._count._all;
      r.porTipo[String(g.tipoDte)] = g._count._all;
      r.montoNeto += signo * Number(g._sum.montoNeto ?? 0);
      r.montoExento += signo * Number(g._sum.montoExento ?? 0);
      r.iva += signo * Number(g._sum.iva ?? 0);
      r.montoTotal += signo * Number(g._sum.montoTotal ?? 0);
    }
    return r;
  }

  /** CSV de lo filtrado (hasta 20.000 filas), con el mismo orden que el listado. */
  async exportarCsv(filtro: FiltroRecibidos): Promise<Buffer> {
    const filas = await this.prisma.cliente.dteRecibido.findMany({
      where: this.condicion(filtro),
      select: SIN_XML,
      orderBy: this.orden(filtro),
      take: 20_000,
    });
    const cabecera = [
      'tipo',
      'folio',
      'fecha_emision',
      'rut_proveedor',
      'proveedor',
      'neto',
      'exento',
      'iva',
      'total',
      'recibido_en',
      'plazo_reclamo',
      'estado',
      'nota',
      'origen',
      'verificacion',
      'acuse_enviado',
    ];
    return escribirCsv(
      cabecera,
      filas.map((f) => [
        String(f.tipoDte),
        String(f.folio),
        fechaCsv(f.fechaEmision),
        f.rutEmisor,
        f.razonSocialEmisor,
        numeroCsvSalida(f.montoNeto),
        numeroCsvSalida(f.montoExento),
        numeroCsvSalida(f.iva),
        numeroCsvSalida(f.montoTotal),
        f.recibidoEn.toISOString(),
        fechaCsv(f.plazoReclamo),
        f.estado,
        f.estadoNota ?? '',
        f.origen,
        f.errores.length === 0 ? 'integro' : f.errores.join(' | '),
        f.acuseEnviadoEn ? f.acuseEnviadoEn.toISOString() : '',
      ]),
    );
  }

  /**
   * Extrae líneas, referencias e impuestos de los recibidos que aún no las tienen (los anteriores
   * a esta versión), de a `limite`, desde el XML guardado. Repetir hasta que `pendientes` sea 0.
   */
  async completarLineas(
    emisorId: string | undefined,
    limite = 200,
  ): Promise<{ procesados: number; conError: number; pendientes: number }> {
    const condicion = condicionEmisor(emisorId);
    const where: Prisma.DteRecibidoWhereInput = {
      ...(condicion ? { emisorId: condicion } : {}),
      lineasEn: null,
    };
    const filas = await this.prisma.cliente.dteRecibido.findMany({
      where,
      select: { id: true, emisorId: true, rutEmisor: true, xmlDte: true },
      orderBy: { recibidoEn: 'desc' },
      take: limite,
    });
    let conError = 0;
    for (const f of filas) {
      let datos: Prisma.DteRecibidoUpdateInput = {};
      let referencias: ReturnType<typeof filasReferenciasRecibido> = [];
      try {
        const elemento = elementoDte(f.xmlDte);
        if (!elemento) throw new ArchivoDteError('Sin <DTE>');
        const d = leerDte(elemento);
        referencias = filasReferenciasRecibido(d);
        datos = {
          ...lineasDe(d),
          items: { deleteMany: {}, create: filasItemsRecibido(d) },
          referencias: { deleteMany: {}, create: referencias },
        };
      } catch {
        // Un XML que no se deja leer (copia reescrita por el SII) queda marcado sin líneas.
        conError += 1;
        datos = { lineasEn: new Date(), impuestosAdicionales: [] };
      }
      await this.prisma.cliente.dteRecibido.update({ where: { id: f.id }, data: datos });
      await vincularPorReferencia(this.prisma.cliente, f, referencias);
    }
    const pendientes = await this.prisma.cliente.dteRecibido.count({ where });
    return { procesados: filas.length, conError, pendientes };
  }

  /** Vencimiento del pago al proveedor y categoría de gasto. */
  async vencimiento(
    id: string,
    datos: { fechaVencimiento?: string | null; categoriaGasto?: string | null },
  ): Promise<RecibidoDetalle> {
    const antes = await this.prisma.cliente.dteRecibido.findUnique({
      where: { id },
      select: { id: true, emisorId: true, fechaVencimiento: true, categoriaGasto: true },
    });
    if (!antes) throw new NotFoundException(`Documento recibido ${id} no existe`);
    exigirEmisor(antes.emisorId);
    await this.prisma.cliente.$transaction(async (tx) => {
      const despues = await tx.dteRecibido.update({
        where: { id },
        data: {
          ...(datos.fechaVencimiento !== undefined
            ? {
                fechaVencimiento: datos.fechaVencimiento
                  ? new Date(`${datos.fechaVencimiento}T00:00:00Z`)
                  : null,
              }
            : {}),
          ...(datos.categoriaGasto !== undefined
            ? { categoriaGasto: datos.categoriaGasto || null }
            : {}),
        },
        select: { fechaVencimiento: true, categoriaGasto: true },
      });
      const { id: _id, emisorId: _e, ...previo } = antes;
      await auditar(tx, 'dtes_recibidos', id, 'actualizar', previo, despues);
    });
    return this.obtener(id);
  }

  async obtener(id: string): Promise<RecibidoDetalle> {
    const fila = await this.prisma.cliente.dteRecibido.findUnique({
      where: { id },
      select: {
        ...SIN_XML,
        impuestosAdicionales: true,
        lineasEn: true,
        siiEventos: true,
        items: { orderBy: { nroLinea: 'asc' } },
        referencias: { orderBy: { nroLinea: 'asc' } },
        tramitesSii: { orderBy: { createdAt: 'desc' } },
        ordenCompra: { select: { id: true, numero: true, estado: true, moneda: true } },
      },
    });
    if (!fila) throw new NotFoundException(`Documento recibido ${id} no existe`);
    exigirEmisor(fila.emisorId);
    const { items, referencias, siiEventos, tramitesSii, ordenCompra, ...resto } = fila;
    return {
      ...publico(resto),
      impuestosAdicionales: (resto.impuestosAdicionales ?? []) as unknown as ImpuestoAdicional[],
      lineasEn: resto.lineasEn,
      items: items.map((i) => ({
        ...i,
        cantidad: i.cantidad === null ? null : Number(i.cantidad),
        precioUnitario: i.precioUnitario === null ? null : Number(i.precioUnitario),
        descuentoPct: i.descuentoPct === null ? null : Number(i.descuentoPct),
      })),
      referencias,
      siiEventos: (siiEventos ?? null) as unknown as EventoRecibido[] | null,
      tramitesSii,
      ordenCompra,
    };
  }

  /** El `<DTE>` tal como llegó, o el acuse que se devolvió. */
  async xml(id: string, cual: 'dte' | 'acuse'): Promise<{ fila: DteRecibido; xml: string }> {
    const fila = await this.prisma.cliente.dteRecibido.findUnique({ where: { id } });
    if (!fila) throw new NotFoundException(`Documento recibido ${id} no existe`);
    exigirEmisor(fila.emisorId);
    const xml = cual === 'dte' ? fila.xmlDte : fila.acuseXml;
    if (!xml) throw new NotFoundException('Este documento no tiene acuse de recibo');
    return { fila, xml };
  }

  /**
   * Registra la decisión comercial sin tocar el SII: para los tipos que el SII no tramita (guías,
   * notas) o lo hecho a mano en sii.cl. Volver a `pendiente` la deshace, salvo que el SII ya tenga
   * una acción registrada: ésa es definitiva.
   */
  async registrar(
    id: string,
    datos: z.infer<typeof esquemaRegistroRecibido>,
  ): Promise<RecibidoPublico> {
    const actual = await this.obtener(id);
    if (actual.estado === datos.estado) {
      throw new ConflictException({
        error: { code: 'SIN_CAMBIO', message: `El documento ya está ${datos.estado}` },
      });
    }
    if (datos.estado === 'pendiente' && actual.siiAccion) {
      throw new ConflictException({
        error: {
          code: 'TRAMITADO_EN_SII',
          message: `El SII ya tiene registrado «${nombreAccion(actual.siiAccion)}»: no se puede deshacer`,
        },
      });
    }
    const p = principalActual();
    await this.prisma.cliente.dteRecibido.update({
      where: { id },
      data: {
        estado: datos.estado as EstadoRecibido,
        estadoNota: datos.nota ?? null,
        estadoEn: datos.estado === 'pendiente' ? null : new Date(),
        estadoPorId: datos.estado === 'pendiente' ? null : p?.tipo === 'usuario' ? p.id : null,
      },
    });
    return this.obtener(id);
  }

  /**
   * Acepta o reclama el documento ante el SII (WSRECLAMO) con el certificado del emisor y, si el SII
   * lo registra, deja la decisión en la bandeja. Espera la respuesta: la acción es definitiva y quien
   * la pide tiene que saber si quedó. Cada intento queda en `tramites_recibidos_sii`.
   */
  async tramitarEnSii(
    id: string,
    datos: z.infer<typeof esquemaTramiteSii>,
  ): Promise<RecibidoDetalle> {
    const actual = await this.obtener(id);
    exigirReclamable(actual.tipoDte);
    const motivo = motivoSinTramite(actual.ambiente, this.config.valores.AMBIENTE);
    if (motivo) {
      throw new BadRequestException({ error: { code: 'AMBIENTE_INSTALACION', message: motivo } });
    }
    const sii = await this.reclamoSii(actual);

    let resultado: ResultadoReclamo | 'sin_respuesta';
    let codigo: number | null = null;
    let glosa: string;
    try {
      const r = await sii.registrar(documentoSii(actual), datos.accion);
      codigo = r.codigo;
      glosa = r.glosa;
      resultado = resultadoReclamo(r.codigo);
    } catch (e) {
      if (!(e instanceof SiiError)) throw e;
      resultado = 'sin_respuesta';
      glosa = e.message;
    }
    const actor = actorActual();
    await this.prisma.cliente.tramiteRecibidoSii.create({
      data: {
        recibidoId: id,
        accion: datos.accion,
        codigoSii: codigo,
        glosa,
        resultado,
        nota: datos.nota ?? null,
        createdByTipo: actor.actorTipo,
        createdById: actor.actorId,
      },
    });

    if (resultado === 'sin_respuesta') {
      // Sin respuesta no se sabe si quedó registrada: los eventos lo dicen.
      const despues = await this.consultarSii(id).catch(() => null);
      if (!despues?.siiEventos?.some((e) => e.accion === datos.accion)) {
        throw new BadGatewayException({
          error: {
            code: 'SII_SIN_RESPUESTA',
            message: `${glosa}. No se sabe si el SII la registró: consulte los eventos antes de reintentar`,
          },
        });
      }
    } else if (resultado === 'reintentar' || resultado === 'rechazado') {
      throw new UnprocessableEntityException({
        error: {
          code: resultado === 'reintentar' ? 'SII_REINTENTAR' : 'SII_RECHAZA',
          message: `SII [${codigo}]: ${glosa}`,
        },
      });
    }

    const p = principalActual();
    await this.prisma.cliente.dteRecibido.update({
      where: { id },
      data: {
        estado: estadoPorAccion(datos.accion),
        estadoNota: datos.nota ?? actual.estadoNota,
        estadoEn: new Date(),
        estadoPorId: p?.tipo === 'usuario' ? p.id : null,
        siiAccion: datos.accion,
      },
    });
    if (resultado !== 'sin_respuesta') {
      // Los eventos completan el registro (quién y a qué hora según el SII); si fallan, no importa.
      await this.consultarSii(id).catch(() => undefined);
    }
    return this.obtener(id);
  }

  /**
   * Consulta los eventos del documento en el SII y los guarda. Si el SII tiene una decisión que la
   * bandeja no (aceptado o reclamado en sii.cl o desde otro sistema), la bandeja se pone al día.
   */
  async consultarSii(id: string): Promise<RecibidoDetalle> {
    const actual = await this.obtener(id);
    exigirReclamable(actual.tipoDte);
    const sii = await this.reclamoSii(actual);
    let r: Awaited<ReturnType<ReclamoSii['eventos']>>;
    try {
      r = await sii.eventos(documentoSii(actual));
    } catch (e) {
      if (!(e instanceof SiiError)) throw e;
      throw new BadGatewayException({ error: { code: 'SII_SIN_RESPUESTA', message: e.message } });
    }
    // 15: hay eventos; 16: ninguno; 18: el SII no lo tiene como recibido. Lo demás es un error.
    if (![15, 16, 18].includes(r.codigo)) {
      throw new UnprocessableEntityException({
        error: { code: 'SII_RECHAZA', message: `SII [${r.codigo}]: ${r.glosa}` },
      });
    }
    const decision = decisionSegunEventos(r.eventos);
    const accionSii = accionDecisiva(r.eventos);
    await this.prisma.cliente.dteRecibido.update({
      where: { id },
      data: {
        siiEventos: r.eventos as unknown as Prisma.InputJsonValue,
        siiConsultadoEn: new Date(),
        ...(accionSii ? { siiAccion: accionSii } : {}),
        ...(decision && decision !== actual.estado
          ? {
              estado: decision,
              estadoNota: 'Según el registro del SII',
              estadoEn: new Date(),
              estadoPorId: null,
            }
          : {}),
      },
    });
    return this.obtener(id);
  }

  private async reclamoSii(r: RecibidoPublico): Promise<ReclamoSii> {
    const cert = await this.emisores.certificadoActivo(r.emisorId);
    return this.crearReclamoSii(cert, r.ambiente);
  }
}

function exigirReclamable(tipo: number): void {
  if (TIPOS_RECLAMABLES.includes(tipo)) return;
  throw new BadRequestException({
    error: {
      code: 'TIPO_NO_RECLAMABLE',
      message: `El SII sólo registra aceptación o reclamo de los tipos ${TIPOS_RECLAMABLES.join(', ')}`,
    },
  });
}

function documentoSii(r: RecibidoPublico) {
  return { rutEmisor: r.rutEmisor, tipo: r.tipoDte, folio: r.folio };
}

function nombreAccion(accion: string): string {
  return ACCIONES_RECIBIDO[accion as AccionRecibido] ?? accion;
}

/** La acción que decide el estado: un reclamo antes que una aceptación; si no, la última. */
function accionDecisiva(eventos: EventoRecibido[]): AccionRecibido | null {
  const acciones = eventos
    .map((e) => e.accion)
    .filter((a): a is AccionRecibido => a in ACCIONES_RECIBIDO);
  return acciones.find((a) => estadoPorAccion(a) === 'reclamado') ?? acciones.at(-1) ?? null;
}

/** Primer y último día de un mes AAAA-MM. */
function rangoDelMes(periodo: string): [string, string] {
  const [a, m] = periodo.split('-').map(Number);
  const ultimo = new Date(Date.UTC(a!, m!, 0)).getUTCDate();
  return [`${periodo}-01`, `${periodo}-${String(ultimo).padStart(2, '0')}`];
}

/** Columnas de líneas que van en la fila del recibido: impuestos y la marca de extracción. */
function lineasDe(d: DteLeido): { impuestosAdicionales: Prisma.InputJsonValue; lineasEn: Date } {
  return {
    impuestosAdicionales: d.impuestosAdicionales as unknown as Prisma.InputJsonValue,
    lineasEn: new Date(),
  };
}

/** Numeradas por posición: hay XML de proveedores que repiten u omiten `NroLinDet`. */
function filasItemsRecibido(d: DteLeido) {
  return d.items.map((i, indice) => ({
    nroLinea: indice + 1,
    codigo: i.codigo?.slice(0, 35),
    nombre: i.nombre.slice(0, 80),
    descripcion: i.descripcion?.slice(0, 1000),
    cantidad: i.cantidad,
    unidad: i.unidad?.slice(0, 4),
    precioUnitario: i.precioUnitario,
    descuentoPct: i.descuentoPorcentaje,
    descuentoMonto: i.descuentoMonto === undefined ? null : BigInt(Math.round(i.descuentoMonto)),
    monto: BigInt(Math.round(i.monto)),
    exento: i.exento,
  }));
}

function filasReferenciasRecibido(d: DteLeido) {
  return d.referencias.map((r, indice) => ({
    nroLinea: indice + 1,
    tipoDocRef: r.tipoDocumento.slice(0, 3),
    folioRef: r.folio.slice(0, 18),
    fechaRef:
      r.fecha && /^\d{4}-\d{2}-\d{2}$/.test(r.fecha) ? new Date(`${r.fecha}T00:00:00Z`) : null,
    codigoRef: r.codigo,
    razon: r.razon?.slice(0, 90),
  }));
}

function publico(
  f: Omit<DteRecibido, 'xmlDte' | 'acuseXml' | 'impuestosAdicionales' | 'lineasEn' | 'siiEventos'>,
): RecibidoPublico {
  return {
    ...f,
    diasParaReclamar: diasParaReclamar(f.plazoReclamo),
    // `registrarAcuse` siempre deja la fecha de envío o el error junto al XML.
    tieneAcuse: f.acuseEnviadoEn !== null || f.acuseError !== null,
  };
}

function rutCanonico(rut: string): string {
  return validarRut(rut) ? formatearRut(rut) : rut;
}

/** Firma del timbre (FRMT), sin espacios, leída del `<TED>` ya separado del documento. */
function frmt(ted: string): string | null {
  return /<FRMT\b[^>]*>([^<]+)<\/FRMT>/.exec(ted)?.[1]?.replace(/\s/g, '') ?? null;
}

/**
 * ¿El original que llegó es el mismo documento que la copia del SII? La copia no conserva tildes,
 * así que se compara lo que el SII no reescribe: tipo, folio, fecha, totales, el monto de cada línea,
 * las referencias y la firma del timbre. Copiar sólo el timbre auténtico a otro documento no basta.
 */
function mismoDocumento(copiaXml: string, original: DteLeido): boolean {
  const elemento = elementoDte(copiaXml);
  if (!elemento) return false;
  let copia: DteLeido;
  try {
    copia = leerDte(elemento);
  } catch {
    return false;
  }
  const firma = frmt(copia.ted);
  const t = (d: DteLeido) => [d.totales.neto, d.totales.exento, d.totales.iva, d.totales.total];
  const lineas = (d: DteLeido) => d.items.map((i) => `${i.nroLinea}:${i.monto}`).join('|');
  const refs = (d: DteLeido) => d.referencias.map((r) => `${r.tipoDocumento}:${r.folio}`).join('|');
  return (
    firma !== null &&
    firma === frmt(original.ted) &&
    copia.tipo === original.tipo &&
    copia.folio === original.folio &&
    copia.fechaEmision === original.fechaEmision &&
    t(copia).join() === t(original).join() &&
    lineas(copia) === lineas(original) &&
    refs(copia) === refs(original)
  );
}
