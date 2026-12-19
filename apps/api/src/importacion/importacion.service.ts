import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma, type Ambiente, type Emisor } from '@emite-dte/database';
import {
  ArchivoDteError,
  elementoDte,
  huellaContenidoDte,
  leerArchivoDte,
  origenSegunId,
  verificarDte,
  type ArchivoDte,
  type DteEnArchivo,
  type VerificacionDte,
} from '@emite-dte/dte-core';
import { TASA_IVA, formatearRut, validarRut } from '@emite-dte/shared';
import { actorActual } from '../auth/contexto';
import { ColaService, ConfigService, PrismaService } from '../comun/comun.module';
import { EmisoresService } from '../emisores/emisores.service';
import { EmpresasService } from '../empresas/empresas.service';
import { ProductosService } from '../productos/productos.service';
import {
  TIPOS_IMPORTABLES,
  codigoProductoDesdeNombre,
  decidirAmbiente,
  expandirArchivo,
} from './importacion.core';
import type { DatosImportacionDte } from './importacion.schemas';

/** Cómo importar un archivo: lo que pide la pantalla o lo que decide la descarga desde el SII. */
export interface OpcionesImportacion {
  simular: boolean;
  crearProductos: boolean;
  /** Origen de los documentos que no se reconocen por su ID (los del sistema gratuito sí). */
  origen: 'SISTEMA_ANTERIOR' | 'SII_GRATUITO' | 'otro';
}

type Tx = Prisma.TransactionClient;

export interface ResultadoDocumento {
  /** Archivo (o entrada del ZIP) de donde salió. */
  archivo: string;
  tipoDte: number | null;
  folio: number | null;
  fechaEmision: string | null;
  receptor: { rut: string; razonSocial: string } | null;
  montoTotal: number | null;
  ambiente: Ambiente | null;
  /** El archivo era un sobre: al SII o al cliente. */
  sobre: 'sii' | 'cliente' | null;
  /** El sistema gratuito del SII se reconoce por el ID del documento; si no, el de la petición. */
  origen: 'SISTEMA_ANTERIOR' | 'SII_GRATUITO' | 'otro' | null;
  /** Con `simular`, «importado» significa que se importaría. */
  resultado: 'importado' | 'ya_importado' | 'error';
  dteId: string | null;
  /** Un documento ya importado recibió el sobre que le faltaba. */
  sobreAgregado: boolean;
  /** Lo que hizo (o haría) con el catálogo; la pantalla lo junta sin repetir entre archivos. */
  catalogo: {
    empresa: 'creada' | 'actualizada' | 'sin_cambios' | null;
    productosCreados: string[];
    productosActualizados: string[];
  };
  errores: string[];
  advertencias: string[];
}

export interface ResultadoImportacionDte {
  archivo: string;
  simulado: boolean;
  documentos: ResultadoDocumento[];
  /** Archivos que no se pudieron leer como DTE o sobre. */
  errores: Array<{ archivo: string; mensaje: string }>;
  resumen: {
    documentos: number;
    importados: number;
    yaImportados: number;
    conError: number;
    empresasCreadas: number;
    empresasActualizadas: number;
    productosCreados: number;
    productosActualizados: number;
  };
}

/** Lo que ya se contó en esta petición: en una simulación nada se escribe y un RUT nuevo se repite. */
interface Memoria {
  empresas: Set<string>;
  productos: Set<string>;
  /** `ambiente|tipo|folio` → huella del contenido de lo importado (o por importar) en esta petición. */
  documentos: Map<string, string>;
}

@Injectable()
export class ImportacionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cola: ColaService,
    private readonly config: ConfigService,
    private readonly emisores: EmisoresService,
    private readonly empresas: EmpresasService,
    private readonly productos: ProductosService,
  ) {}

  /**
   * Importa el historial emitido por otro sistema (ADR-010, ADR-016): cada DTE entra inmutable,
   * con sus bytes exactos, su SHA-256 y estado `importado`. Nunca se envía al SII, no consume
   * folios, no dispara correo ni webhooks y no pasa por la idempotencia.
   */
  async importar(datos: DatosImportacionDte): Promise<ResultadoImportacionDte> {
    const emisor = await this.emisores.obtener(datos.emisorId);
    return this.importarArchivo(
      emisor,
      datos.nombre,
      Buffer.from(datos.contenidoBase64, 'base64'),
      {
        simular: datos.simular,
        crearProductos: datos.crearProductos,
        origen: datos.origen,
      },
    );
  }

  /**
   * Un archivo (XML, sobre, respaldo del SII o ZIP) ya en memoria. Lo usa también la descarga desde
   * el SII, tramo por tramo (ADR-017).
   */
  async importarArchivo(
    emisor: Emisor,
    nombre: string,
    contenido: Buffer,
    datos: OpcionesImportacion,
  ): Promise<ResultadoImportacionDte> {
    const { archivos, errores } = expandirArchivo(nombre, contenido);
    const resultado: ResultadoImportacionDte = {
      archivo: nombre,
      simulado: datos.simular,
      documentos: [],
      errores,
      resumen: {
        documentos: 0,
        importados: 0,
        yaImportados: 0,
        conError: 0,
        empresasCreadas: 0,
        empresasActualizadas: 0,
        productosCreados: 0,
        productosActualizados: 0,
      },
    };
    const memoria: Memoria = { empresas: new Set(), productos: new Set(), documentos: new Map() };

    const leidos: Array<{ nombre: string; sha256: string; archivo: ArchivoDte }> = [];
    for (const archivo of archivos) {
      try {
        leidos.push({
          nombre: archivo.nombre,
          sha256: createHash('sha256').update(archivo.contenido).digest('hex'),
          archivo: leerArchivoDte(archivo.contenido),
        });
      } catch (error) {
        if (!(error instanceof ArchivoDteError)) throw error;
        resultado.errores.push({ archivo: archivo.nombre, mensaje: error.message });
      }
    }
    // Los sobres primero: un DTE suelto reformateado (el «firmado» de algunos sistemas) llega después del
    // sobre que trae la copia con firma válida y queda como «ya importado».
    leidos.sort((a, b) => Number(a.archivo.clase === 'dte') - Number(b.archivo.clase === 'dte'));
    for (const { nombre, sha256, archivo } of leidos) {
      for (const doc of archivo.documentos) {
        const r = await this.procesar(emisor, datos, nombre, sha256, archivo, doc, {
          memoria,
          resumen: resultado.resumen,
        });
        resultado.documentos.push(r);
      }
    }

    const r = resultado.resumen;
    r.documentos = resultado.documentos.length;
    r.importados = resultado.documentos.filter((d) => d.resultado === 'importado').length;
    r.yaImportados = resultado.documentos.filter((d) => d.resultado === 'ya_importado').length;
    r.conError = resultado.documentos.filter((d) => d.resultado === 'error').length;
    return resultado;
  }

  private async procesar(
    emisor: Emisor,
    datos: OpcionesImportacion,
    nombreArchivo: string,
    sha256Archivo: string,
    archivo: ArchivoDte,
    doc: DteEnArchivo,
    contexto: { memoria: Memoria; resumen: ResultadoImportacionDte['resumen'] },
  ): Promise<ResultadoDocumento> {
    const sobre = archivo.sobre;
    const r: ResultadoDocumento = {
      archivo: nombreArchivo,
      tipoDte: null,
      folio: null,
      fechaEmision: null,
      receptor: null,
      montoTotal: null,
      ambiente: null,
      sobre: sobre ? (sobre.paraSii ? 'sii' : 'cliente') : null,
      origen: null,
      resultado: 'error',
      dteId: null,
      sobreAgregado: false,
      catalogo: { empresa: null, productosCreados: [], productosActualizados: [] },
      errores: [],
      advertencias: [],
    };

    let v: VerificacionDte;
    try {
      v = verificarDte(doc.elemento);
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
      receptor: { rut: rutCanonico(d.receptor.rut), razonSocial: d.receptor.razonSocial },
      montoTotal: d.totales.total,
      ambiente: v.ambiente,
      origen: origenSegunId(d.idDocumento) ?? datos.origen,
    });

    const errores = [...v.errores];
    if (rutCanonico(d.emisor.rut) !== emisor.rut) {
      errores.unshift(`El documento es del RUT ${d.emisor.rut}, no del emisor ${emisor.rut}`);
    }
    if (!TIPOS_IMPORTABLES.includes(d.tipo)) {
      errores.push(`El tipo ${d.tipo} no se importa aquí (sólo ${TIPOS_IMPORTABLES.join(', ')})`);
    }
    const ambiente = decidirAmbiente(v.ambiente, emisor.ambiente, this.config.valores.AMBIENTE);
    if (ambiente.error) errores.push(ambiente.error);
    if (ambiente.advertencia) r.advertencias.push(ambiente.advertencia);
    if (sobre && !sobre.firma.valida) {
      r.advertencias.push(
        `La firma del sobre no valida (${sobre.firma.motivo}); se verifica el DTE`,
      );
    }
    if (sobre && rutCanonico(sobre.rutEmisor) !== rutCanonico(d.emisor.rut)) {
      errores.push(`La carátula del sobre es del RUT ${sobre.rutEmisor}`);
    }
    // El sobre completo se guarda con el documento sólo si trae ese documento solo; un sobre con
    // muchos documentos se repetiría en cada uno.
    const sobreGuardable =
      sobre && sobre.documentos === 1 && sobre.firma.valida ? sobre : undefined;

    // Reimportar no duplica: el mismo contenido firmado (aunque venga con otro formato) es «ya
    // importado», y si llega el sobre que faltaba se agrega.
    const clave = `${v.ambiente}|${d.tipo}|${d.folio}`;
    const huella = huellaContenidoDte(doc.elemento);
    const enEstaPeticion = contexto.memoria.documentos.get(clave);
    if (enEstaPeticion !== undefined && datos.simular) {
      if (enEstaPeticion !== huella) {
        r.errores.push(
          `El folio ${d.folio} del tipo ${d.tipo} viene dos veces con distinto contenido`,
        );
        return r;
      }
      r.resultado = 'ya_importado';
      return r;
    }
    if (v.ambiente) {
      const existente = await this.prisma.cliente.dte.findUnique({
        where: {
          emisorId_ambiente_tipoDte_folio: {
            emisorId: emisor.id,
            ambiente: v.ambiente,
            tipoDte: d.tipo,
            folio: d.folio,
          },
        },
        select: { id: true, origen: true, xmlDte: true, xmlSobreSii: true, xmlSobreCliente: true },
      });
      if (existente) {
        const anterior = existente.xmlDte ? elementoDte(existente.xmlDte) : null;
        const mismo =
          existente.origen !== 'propio' &&
          anterior !== null &&
          huellaContenidoDte(anterior) === huella;
        if (!mismo) {
          r.errores.push(
            existente.origen === 'propio'
              ? `El folio ${d.folio} del tipo ${d.tipo} ya lo emitió este sistema`
              : `El folio ${d.folio} del tipo ${d.tipo} ya está importado con otro contenido`,
          );
          return r;
        }
        r.resultado = 'ya_importado';
        r.dteId = existente.id;
        if (!v.firma.valida) {
          r.advertencias.push('Esta copia no conserva la firma; queda la ya importada');
        }
        const columna = sobreGuardable?.paraSii ? 'xmlSobreSii' : 'xmlSobreCliente';
        if (sobreGuardable && v.firma.valida && existente[columna] === null) {
          r.sobreAgregado = true;
          if (!datos.simular)
            await this.agregarSobre(
              existente.id,
              columna,
              nombreArchivo,
              sha256Archivo,
              sobreGuardable.xml,
            );
        }
        return r;
      }
    }

    if (errores.length > 0) {
      if (!v.firma.valida && origenSegunId(d.idDocumento)) {
        errores.push(
          'Se emitió en el sistema gratuito del SII y esta copia no conserva su firma: tráigalo con «Traer desde el SII»',
        );
      } else if (!v.firma.valida && archivo.clase === 'dte') {
        errores.push(
          'El archivo «firmado» fue reformateado después de firmarlo: importe el sobre («para enviar»), cuya firma sí valida',
        );
      }
      r.errores = errores;
      return r;
    }

    try {
      const dteId = await this.prisma.cliente.$transaction(
        (tx) =>
          this.guardar(tx, emisor, datos, v, doc, {
            nombreArchivo,
            sha256Archivo,
            clase: archivo.clase,
            sobre: sobreGuardable
              ? { paraSii: sobreGuardable.paraSii, xml: sobreGuardable.xml }
              : undefined,
            advertencias: r.advertencias,
            catalogo: r.catalogo,
            contexto,
          }),
        { timeout: 30_000 },
      );
      r.dteId = dteId;
      r.resultado = 'importado';
      contexto.memoria.documentos.set(clave, huella);
      if (dteId) await this.cola.encolarPdf(dteId);
    } catch (error) {
      // Otra petición lo importó al mismo tiempo: la restricción única lo detiene.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        r.resultado = 'ya_importado';
        return r;
      }
      throw error;
    }
    return r;
  }

  /**
   * Escribe el documento y completa el catálogo en una sola transacción. Con `simular` sólo cuenta
   * lo que haría y devuelve `null`.
   */
  private async guardar(
    tx: Tx,
    emisor: Emisor,
    datos: OpcionesImportacion,
    v: VerificacionDte,
    doc: DteEnArchivo,
    extra: {
      nombreArchivo: string;
      sha256Archivo: string;
      clase: ArchivoDte['clase'];
      sobre?: { paraSii: boolean; xml: string };
      advertencias: string[];
      catalogo: ResultadoDocumento['catalogo'];
      contexto: { memoria: Memoria; resumen: ResultadoImportacionDte['resumen'] };
    },
  ): Promise<string | null> {
    const d = v.datos;
    const { memoria, resumen } = extra.contexto;
    const fecha = new Date(`${d.fechaEmision}T00:00:00Z`);
    const receptor = { ...d.receptor, rut: rutCanonico(d.receptor.rut) };

    const { empresa, accion } = await this.empresas.sincronizarDesdeHistorial(
      tx,
      emisor.id,
      receptor,
      fecha,
      datos.simular,
    );
    extra.catalogo.empresa = accion;
    if (!memoria.empresas.has(receptor.rut)) {
      memoria.empresas.add(receptor.rut);
      if (accion === 'creada') resumen.empresasCreadas += 1;
      if (accion === 'actualizada') resumen.empresasActualizadas += 1;
    }

    const productoDe = new Map<number, string>();
    if (datos.crearProductos) {
      for (const item of d.items) {
        if (item.precioUnitario === undefined || !item.nombre) continue;
        const codigo = item.codigo?.slice(0, 35) ?? codigoProductoDesdeNombre(item.nombre);
        const p = await this.productos.sincronizarDesdeHistorial(
          tx,
          emisor.id,
          {
            codigo,
            nombre: item.nombre,
            descripcion: item.descripcion,
            unidad: item.unidad,
            precioNeto: item.precioUnitario,
            exento: item.exento,
          },
          fecha,
          datos.simular,
        );
        if (p.productoId) productoDe.set(item.nroLinea, p.productoId);
        if (p.accion === 'creado') extra.catalogo.productosCreados.push(codigo);
        if (p.accion === 'actualizado') extra.catalogo.productosActualizados.push(codigo);
        if (!memoria.productos.has(codigo)) {
          memoria.productos.add(codigo);
          if (p.accion === 'creado') resumen.productosCreados += 1;
          if (p.accion === 'actualizado') resumen.productosActualizados += 1;
        }
      }
    }
    if (datos.simular) return null;

    const actor = actorActual();
    // El sistema gratuito del SII se reconoce por el ID del documento, venga de donde venga el archivo.
    const origen = origenSegunId(d.idDocumento) ?? datos.origen;
    const creado = await tx.dte.create({
      data: {
        emisorId: emisor.id,
        ambiente: v.ambiente!,
        origen,
        tipoDte: d.tipo,
        folio: d.folio,
        fechaEmision: fecha,
        fechaVencimiento: d.fechaVencimiento ? new Date(`${d.fechaVencimiento}T00:00:00Z`) : null,
        formaPago: d.formaPago ?? 1,
        receptorId: empresa?.id ?? null,
        receptorSnapshot: receptor as unknown as Prisma.InputJsonValue,
        montoNeto: BigInt(Math.round(d.totales.neto)),
        montoExento: BigInt(Math.round(d.totales.exento)),
        iva: BigInt(Math.round(d.totales.iva)),
        montoTotal: BigInt(Math.round(d.totales.total)),
        tasaIva: d.totales.tasaIva ?? TASA_IVA,
        descuentoGlobalPct: d.descuentoGlobal?.porcentaje,
        descuentoGlobalMonto:
          d.descuentoGlobal?.monto === undefined
            ? null
            : BigInt(Math.round(d.descuentoGlobal.monto)),
        indTraslado: d.indTraslado,
        tipoDespacho: d.tipoDespacho,
        estado: 'importado',
        xmlDte: doc.xml,
        xmlSha256: createHash('sha256').update(doc.xml, 'latin1').digest('hex'),
        ted: d.ted,
        xmlSobreSii: extra.sobre?.paraSii ? extra.sobre.xml : null,
        xmlSobreCliente: extra.sobre && !extra.sobre.paraSii ? extra.sobre.xml : null,
        createdByTipo: actor.actorTipo,
        createdById: actor.actorId,
        items: {
          create: d.items.map((item) => ({
            nroLinea: item.nroLinea,
            productoId: productoDe.get(item.nroLinea),
            codigo: item.codigo?.slice(0, 35),
            nombre: item.nombre.slice(0, 80),
            descripcion: item.descripcion,
            cantidad: item.cantidad ?? 1,
            unidad: item.unidad,
            precioUnitario: item.precioUnitario ?? item.monto,
            descuentoPct: item.descuentoPorcentaje,
            descuentoMonto:
              item.descuentoMonto === undefined ? null : BigInt(Math.round(item.descuentoMonto)),
            monto: BigInt(Math.round(item.monto)),
            exento: item.exento,
          })),
        },
        referencias: {
          create: d.referencias.map((ref) => ({
            nroLinea: ref.nroLinea,
            tipoDocRef: ref.tipoDocumento,
            folioRef: ref.folio,
            fechaRef: new Date(`${ref.fecha ?? d.fechaEmision}T00:00:00Z`),
            codigoRef: ref.codigo,
            razon: ref.razon,
          })),
        },
        eventos: {
          create: {
            tipo: 'importado',
            ...actor,
            payload: {
              origen,
              archivo: extra.nombreArchivo,
              clase: extra.clase,
              sha256Archivo: extra.sha256Archivo,
              ambiente: v.ambiente,
              firmante: v.firma.firmante ?? null,
              sobre: extra.sobre ? (extra.sobre.paraSii ? 'sii' : 'cliente') : null,
              advertencias: extra.advertencias,
            },
          },
        },
      },
      select: { id: true },
    });
    // El XML que aparece reemplaza al registro sin XML del mismo folio (ADR-020).
    await tx.dteSinXml.deleteMany({
      where: { emisorId: emisor.id, ambiente: v.ambiente!, tipoDte: d.tipo, folio: d.folio },
    });
    return creado.id;
  }

  /** Completa el sobre que faltaba de un documento ya importado (columna vacía; nada se reemplaza). */
  private async agregarSobre(
    dteId: string,
    columna: 'xmlSobreSii' | 'xmlSobreCliente',
    archivo: string,
    sha256Archivo: string,
    xml: string,
  ): Promise<void> {
    await this.prisma.cliente.$transaction(async (tx) => {
      const { count } = await tx.dte.updateMany({
        where: { id: dteId, [columna]: null },
        data: { [columna]: xml },
      });
      if (count === 0) return;
      await tx.dteEvento.create({
        data: {
          dteId,
          tipo: 'sobre_agregado',
          ...actorActual(),
          payload: { sobre: columna === 'xmlSobreSii' ? 'sii' : 'cliente', archivo, sha256Archivo },
        },
      });
    });
  }
}

function rutCanonico(rut: string): string {
  return validarRut(rut) ? formatearRut(rut) : rut;
}
