import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Emisor, Prisma, PrismaClient } from '@emite-dte/database';
import { normalizarComuna, unidadSiiDeComuna } from '@emite-dte/dte-core';
import { htmlAPdf, unirPdfs } from './gotenberg';
import { timbrePdf417 } from './pdf417';
import { PLANTILLA_VERSION, plantillaConfigDesde, type PlantillaConfig } from './plantilla-config';
import { renderizar, type EmisorImpreso } from './plantillas';
import { vistaDesdeXml, type VistaDte } from './vista-dte';
import { vistaDesdeCotizacion, type ContextoCotizacion } from '../cotizaciones/vista';
import { TIPO_ORDEN_COMPRA, vistaDesdeOrdenCompra } from '../ordenes-compra/vista';
import type { ContextoComercial } from './plantillas';

/** Las cotizaciones no son DTE: usan el tipo 0 para elegir plantilla y filtrar bloques de texto. */
export const TIPO_COTIZACION = 0;

/** Tipos con copia cedible: facturas y guía de despacho. */
export const TIPOS_CEDIBLES = [33, 34, 52];

export interface OpcionesDocumento {
  cedible?: boolean;
  /** Ignora el PDF guardado y lo vuelve a generar (tras cambiar plantilla o datos del emisor). */
  regenerar?: boolean;
}

/**
 * Representación impresa: HTML desde el XML firmado + configuración del emisor, y PDF vía
 * Gotenberg guardado en FILES_DIR. Clase sin Nest para compartirla con el worker.
 */
export class DocumentosService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly gotenbergUrl: string,
    private readonly filesDir: string,
  ) {}

  async html(dteId: string, opciones: OpcionesDocumento = {}): Promise<string> {
    const dte = await this.prisma.dte.findUniqueOrThrow({
      where: { id: dteId },
      include: { emisor: true },
    });
    if (!dte.xmlDte) throw new Error('El documento todavía no está emitido');
    const config = await this.configPara(dte.emisor, dte.tipoDte);
    return this.htmlDesdeXml(
      dte.xmlDte,
      dte.emisor,
      config,
      opciones,
      dte.oficinaSii,
      dte.transporte,
    );
  }

  /**
   * Configuración de la plantilla con que se imprime un tipo de documento: la asignada a ese tipo,
   * si no la predeterminada, si no la de una instalación anterior a ADR-021 o la clásica.
   */
  async configPara(emisor: Emisor, tipoDte: number): Promise<PlantillaConfig> {
    const porTipo = (emisor.plantillasPorTipo ?? {}) as Record<string, unknown>;
    const asignada = porTipo[String(tipoDte)];
    for (const id of [
      typeof asignada === 'string' ? asignada : null,
      emisor.plantillaPredeterminadaId,
    ]) {
      if (!id) continue;
      const fila = await this.prisma.plantilla.findFirst({
        where: { id, emisorId: emisor.id },
        select: { config: true },
      });
      if (fila) return plantillaConfigDesde(fila.config);
    }
    return plantillaConfigDesde(emisor.plantillaConfig);
  }

  /** HTML de una cotización con la plantilla predeterminada del emisor (sin recuadro ni timbre). */
  async htmlCotizacion(cotizacionId: string): Promise<string> {
    const c = await this.prisma.cotizacion.findUniqueOrThrow({
      where: { id: cotizacionId },
      include: { emisor: true, items: true },
    });
    const config = await this.configPara(c.emisor, TIPO_COTIZACION);
    const { vista, cotizacion } = vistaDesdeCotizacion(c, c.emisor);
    return this.htmlDeCotizacion(vista, cotizacion, c.emisor, config);
  }

  private htmlDeCotizacion(
    vista: VistaDte,
    cotizacion: ContextoCotizacion,
    emisor: Emisor,
    config: PlantillaConfig,
  ): string {
    return renderizar({
      dte: vista,
      emisorImpreso: emisorImpreso(emisor),
      config,
      cedible: false,
      timbre: null,
      comercial: {
        recuadro: cotizacion.vigencia,
        condiciones: cotizacion.condiciones,
        leyenda: `Cotización: no es un documento tributario. Precios en pesos chilenos${cotizacion.vigencia ? `; ${cotizacion.vigencia}` : ''}.`,
        etiquetas: { receptor: 'Señor(es)', rut: 'R.U.T.', vencimiento: 'Válida hasta' },
      },
    });
  }

  /** PDF de una cotización; no se guarda: se genera cada vez (cambia con la cotización). */
  async pdfCotizacion(cotizacionId: string): Promise<Buffer> {
    const c = await this.prisma.cotizacion.findUniqueOrThrow({
      where: { id: cotizacionId },
      include: { emisor: true },
    });
    const config = await this.configPara(c.emisor, TIPO_COTIZACION);
    return htmlAPdf(this.gotenbergUrl, await this.htmlCotizacion(cotizacionId), config.pagina);
  }

  /** HTML de una orden de compra con la plantilla asignada al 801 o la predeterminada. */
  async htmlOrdenCompra(ordenCompraId: string): Promise<string> {
    const o = await this.prisma.ordenCompra.findUniqueOrThrow({
      where: { id: ordenCompraId },
      include: { emisor: true, items: true },
    });
    const config = await this.configPara(o.emisor, TIPO_ORDEN_COMPRA);
    const { vista, comercial } = vistaDesdeOrdenCompra(o, o.emisor);
    return this.htmlComercial(vista, comercial, o.emisor, config);
  }

  /** PDF de una orden de compra; como la cotización, se genera cada vez. */
  async pdfOrdenCompra(ordenCompraId: string): Promise<Buffer> {
    const o = await this.prisma.ordenCompra.findUniqueOrThrow({
      where: { id: ordenCompraId },
      include: { emisor: true },
    });
    const config = await this.configPara(o.emisor, TIPO_ORDEN_COMPRA);
    return htmlAPdf(this.gotenbergUrl, await this.htmlOrdenCompra(ordenCompraId), config.pagina);
  }

  /** Vista previa de la plantilla con la última orden de compra del emisor o una de ejemplo. */
  async vistaPreviaOrdenCompra(
    emisor: Emisor,
    config: PlantillaConfig,
    formato: 'html' | 'pdf',
  ): Promise<string | Buffer> {
    const ultima = await this.prisma.ordenCompra.findFirst({
      where: { emisorId: emisor.id },
      orderBy: { createdAt: 'desc' },
      include: { items: true },
    });
    const { vista, comercial } = ultima
      ? vistaDesdeOrdenCompra(ultima, emisor)
      : ordenCompraEjemplo(emisor);
    const html = this.htmlComercial(vista, comercial, emisor, config);
    return formato === 'html' ? html : htmlAPdf(this.gotenbergUrl, html, config.pagina);
  }

  private htmlComercial(
    vista: VistaDte,
    comercial: ContextoComercial,
    emisor: Emisor,
    config: PlantillaConfig,
  ): string {
    return renderizar({
      dte: vista,
      emisorImpreso: emisorImpreso(emisor),
      config,
      cedible: false,
      timbre: null,
      comercial,
    });
  }

  /** `oficinaSii`: la unidad del SII guardada con el documento al emitirlo (`dtes.oficina_sii`). */
  htmlDesdeXml(
    xml: string,
    emisor: Emisor,
    config: PlantillaConfig,
    opciones: OpcionesDocumento = {},
    oficinaSii?: string | null,
    /** `dtes.transporte`: las marcas «Diferido»/«Sin Dato» que el XML no lleva. */
    transporte?: unknown,
  ): string {
    return this.htmlDesdeVista(vistaDesdeXml(xml, transporte), emisor, config, opciones, {
      oficinaSii,
    });
  }

  private htmlDesdeVista(
    vista: VistaDte,
    emisor: Emisor,
    config: PlantillaConfig,
    opciones: OpcionesDocumento,
    {
      todosLosTextos = false,
      oficinaSii,
    }: { todosLosTextos?: boolean; oficinaSii?: string | null } = {},
  ): string {
    return renderizar({
      todosLosTextos,
      dte: vista,
      emisorImpreso: emisorImpreso(emisor, vista.emisor.comuna, oficinaSii),
      config,
      cedible: opciones.cedible === true && TIPOS_CEDIBLES.includes(vista.tipo),
      timbre: vista.ted ? timbrePdf417(vista.ted) : null,
    });
  }

  /** PDF del documento; se genera una vez y queda en disco. */
  async pdf(dteId: string, opciones: OpcionesDocumento = {}): Promise<Buffer> {
    const dte = await this.prisma.dte.findUniqueOrThrow({
      where: { id: dteId },
      include: { emisor: true },
    });
    if (!dte.xmlDte || dte.folio === null) throw new Error('El documento todavía no está emitido');
    const config = await this.configPara(dte.emisor, dte.tipoDte);
    const vista = vistaDesdeXml(dte.xmlDte, dte.transporte);
    const version = versionImpresa(
      config,
      emisorImpreso(dte.emisor, vista.emisor.comuna, dte.oficinaSii),
    );
    const cedible = opciones.cedible === true;
    const ruta = this.rutaPdf({ ...dte, folio: dte.folio }, cedible ? version : null);
    // Un PDF hecho con otra plantilla (logo, colores, textos) o con otra resolución se rehace:
    // el original guarda su versión en la fila; la copia cedible la lleva en el nombre.
    if (!opciones.regenerar && existsSync(ruta) && (cedible || dte.plantillaVersion === version)) {
      return readFileSync(ruta);
    }

    const html = this.htmlDesdeVista(vista, dte.emisor, config, opciones, {
      oficinaSii: dte.oficinaSii,
    });
    const pdf = await htmlAPdf(this.gotenbergUrl, html, config.pagina);
    mkdirSync(join(ruta, '..'), { recursive: true });
    writeFileSync(ruta, pdf);
    if (!opciones.cedible) {
      await this.prisma.dte.update({
        where: { id: dteId },
        data: { pdfPath: ruta, plantillaVersion: version },
      });
      await this.prisma.dteEvento.create({
        data: {
          dteId,
          tipo: 'pdf_generado',
          actorTipo: 'sistema',
          payload: { ruta, bytes: pdf.length },
        },
      });
    }
    return pdf;
  }

  /**
   * Original y copia cedible en un solo PDF, listo para imprimir de una vez. En los tipos sin
   * copia cedible devuelve sólo el original. No se guarda: se arma con los dos ya generados.
   */
  async pdfConCedible(dteId: string, opciones: OpcionesDocumento = {}): Promise<Buffer> {
    const original = await this.pdf(dteId, { regenerar: opciones.regenerar });
    const dte = await this.prisma.dte.findUnique({
      where: { id: dteId },
      select: { tipoDte: true },
    });
    if (!dte || !TIPOS_CEDIBLES.includes(dte.tipoDte)) return original;
    const cedible = await this.pdf(dteId, { cedible: true, regenerar: opciones.regenerar });
    return unirPdfs(this.gotenbergUrl, [original, cedible]);
  }

  /** Genera original y cedible (lo llama el worker tras la emisión). */
  async generarArchivos(dteId: string): Promise<void> {
    await this.pdf(dteId, { cedible: false });
    await this.pdf(dteId, { cedible: true });
  }

  /**
   * Vista previa de la plantilla con el último documento del emisor que tenga referencias (para
   * ver su tabla), si no con el último, si no con un ejemplo. Con `tipoDte`, sólo de ese tipo (y
   * el ejemplo es de ese tipo).
   */
  async vistaPrevia(
    emisor: Emisor,
    config: PlantillaConfig,
    formato: 'html' | 'pdf',
    tipoDte?: number,
  ): Promise<string | Buffer> {
    const ultimoCon = (xmlDte: Prisma.StringNullableFilter) =>
      this.prisma.dte.findFirst({
        where: { emisorId: emisor.id, xmlDte, ...(tipoDte ? { tipoDte } : {}) },
        orderBy: { createdAt: 'desc' },
        select: { xmlDte: true },
      });
    const ultimo =
      (await ultimoCon({ contains: '<Referencia>' })) ?? (await ultimoCon({ not: null }));
    const xml = ultimo?.xmlDte ?? xmlEjemplo(emisor, tipoDte);
    const html = this.htmlDesdeXml(xml, emisor, config, { cedible: true });
    return formato === 'html' ? html : htmlAPdf(this.gotenbergUrl, html, config.pagina);
  }

  /** Vista previa como cotización: con la última del emisor, si no con el documento de ejemplo. */
  async vistaPreviaCotizacion(
    emisor: Emisor,
    config: PlantillaConfig,
    formato: 'html' | 'pdf',
  ): Promise<string | Buffer> {
    const ultima = await this.prisma.cotizacion.findFirst({
      where: { emisorId: emisor.id },
      orderBy: { createdAt: 'desc' },
      include: { items: true },
    });
    const { vista, cotizacion } = ultima
      ? vistaDesdeCotizacion(ultima, emisor)
      : cotizacionEjemplo(emisor);
    const html = this.htmlDeCotizacion(vista, cotizacion, emisor, config);
    return formato === 'html' ? html : htmlAPdf(this.gotenbergUrl, html, config.pagina);
  }

  /**
   * Cuántas líneas de detalle caben en una hoja con esta configuración, en carta y en oficio. Se
   * imprime la copia cedible (la que más ocupa) de un documento de ejemplo con N líneas simples,
   * sin descripción ni referencias, y se busca el mayor N que sigue en una hoja (hasta 60, el tope
   * del SII). Unas 14 llamadas a Gotenberg.
   */
  async medirCapacidad(
    emisor: Emisor,
    config: PlantillaConfig,
  ): Promise<{ carta: number; oficio: number }> {
    const ejemplo = vistaDesdeXml(xmlEjemplo(emisor));
    const linea = ejemplo.items[0]!;
    const cabe = async (papel: 'carta' | 'oficio', n: number): Promise<boolean> => {
      const vista: VistaDte = {
        ...ejemplo,
        items: Array.from({ length: n }, (_, i) => ({
          ...linea,
          nroLinea: i + 1,
          descripcion: undefined,
        })),
        referencias: [],
      };
      const conPapel = { ...config, pagina: { ...config.pagina, papel } };
      const html = this.htmlDesdeVista(
        vista,
        emisor,
        conPapel,
        { cedible: true },
        { todosLosTextos: true },
      );
      return paginasDe(await htmlAPdf(this.gotenbergUrl, html, conPapel.pagina)) === 1;
    };
    const medir = async (papel: 'carta' | 'oficio'): Promise<number> => {
      if (!(await cabe(papel, 1))) return 0;
      if (await cabe(papel, MAX_LINEAS_SII)) return MAX_LINEAS_SII;
      let bajo = 1;
      let alto = MAX_LINEAS_SII;
      while (alto - bajo > 1) {
        const medio = Math.floor((bajo + alto) / 2);
        if (await cabe(papel, medio)) bajo = medio;
        else alto = medio;
      }
      return bajo;
    };
    return { carta: await medir('carta'), oficio: await medir('oficio') };
  }

  /**
   * `<FILES_DIR>/<emisor>/dte/<ambiente>/<tipo>/<folio>[-cedible].pdf`. El ambiente va en la ruta
   * porque en desarrollo conviven documentos de Maullin y el historial de producción importado,
   * que pueden repetir tipo y folio.
   */
  private rutaPdf(
    dte: { emisorId: string; ambiente: string; tipoDte: number; folio: number },
    /** Versión impresa, sólo para la copia cedible (el original la guarda en la fila). */
    versionCedible: string | null,
  ): string {
    return join(
      this.filesDir,
      dte.emisorId,
      'dte',
      dte.ambiente,
      String(dte.tipoDte),
      `${dte.folio}${versionCedible ? `-cedible-${versionCedible}` : ''}.pdf`,
    );
  }
}

/**
 * Versión de lo impreso: la del código de la plantilla más una huella de la configuración y de los
 * datos del emisor que no salen del XML. Cambia al cambiar el logo, los colores o la resolución.
 */
export function versionImpresa(config: PlantillaConfig, impreso: EmisorImpreso): string {
  const huella = createHash('sha256')
    .update(JSON.stringify({ config, impreso }))
    .digest('hex')
    .slice(0, 12);
  return `${PLANTILLA_VERSION}.${huella}`;
}

/** El SII admite hasta 60 líneas de detalle por documento. */
export const MAX_LINEAS_SII = 60;

/** Páginas de un PDF de Chromium: un objeto `/Type /Page` por hoja. */
export function paginasDe(pdf: Buffer): number {
  return (pdf.toString('latin1').match(/\/Type\s*\/Page(?![a-zA-Z])/g) ?? []).length;
}

/**
 * Unidad del SII de un documento (recuadro rojo; no va en el XML). La que se guardó al emitirlo; en
 * el historial, la de la comuna de origen de su XML: si es la comuna del emisor, la que el emisor
 * confirmó en sus datos, si no la de la tabla de comunas. Así una mudanza no cambia lo ya emitido.
 */
export function unidadSiiDelDocumento(
  emisor: Pick<Emisor, 'oficinaSii' | 'comuna'>,
  comunaOrigen: string,
  guardada?: string | null,
): string {
  if (guardada?.trim()) return guardada.trim();
  const delEmisor = emisor.oficinaSii?.trim() || null;
  const mismaComuna =
    !comunaOrigen.trim() || normalizarComuna(comunaOrigen) === normalizarComuna(emisor.comuna);
  if (delEmisor && mismaComuna) return delEmisor;
  return unidadSiiDeComuna(comunaOrigen) ?? delEmisor ?? '';
}

/** Unidad del SII que se guarda con un documento al emitirlo. */
export function unidadSiiAlEmitir(emisor: Pick<Emisor, 'oficinaSii' | 'comuna'>): string | null {
  return emisor.oficinaSii?.trim() || unidadSiiDeComuna(emisor.comuna);
}

/**
 * Datos impresos que no salen del XML. Sin `comunaOrigen` (vista previa, capacidad) se usa la
 * comuna del emisor.
 */
export function emisorImpreso(
  emisor: Emisor,
  comunaOrigen: string = emisor.comuna,
  oficinaGuardada?: string | null,
): EmisorImpreso {
  return {
    oficinaSii: unidadSiiDelDocumento(emisor, comunaOrigen, oficinaGuardada),
    nroResolucion: emisor.nroResolucion,
    anioResolucion: emisor.fechaResolucion ? String(emisor.fechaResolucion.getUTCFullYear()) : '',
  };
}

/** Cotización de ejemplo: el DTE de ejemplo sin referencias ni timbre. */
function cotizacionEjemplo(emisor: Emisor): { vista: VistaDte; cotizacion: ContextoCotizacion } {
  const vista = vistaDesdeXml(xmlEjemplo(emisor));
  return {
    vista: { ...vista, tipo: TIPO_COTIZACION, titulo: 'COTIZACIÓN', referencias: [], ted: '' },
    cotizacion: {
      vigencia: `Válida hasta el ${vista.fechaVencimiento ?? ''}`,
      condiciones: 'Entrega en 5 días hábiles desde la orden de compra. Precios netos.',
    },
  };
}

/** Orden de compra de ejemplo: el DTE de ejemplo dirigido a un proveedor, sin referencias. */
function ordenCompraEjemplo(emisor: Emisor): { vista: VistaDte; comercial: ContextoComercial } {
  const vista = vistaDesdeXml(xmlEjemplo(emisor));
  return {
    vista: {
      ...vista,
      tipo: TIPO_ORDEN_COMPRA,
      titulo: 'ORDEN DE COMPRA',
      referencias: [],
      ted: '',
    },
    comercial: {
      recuadro: `Entrega: ${vista.fechaVencimiento ?? ''}`,
      datos: [{ etiqueta: 'Lugar de entrega', valor: `${emisor.direccion}, ${emisor.comuna}` }],
      condiciones: 'Despachar con guía que cite esta orden. Factura a 30 días.',
      leyenda:
        'Orden de compra: no es un documento tributario. Montos en pesos chilenos. Cite este número en su factura (referencia 801).',
      etiquetas: { receptor: 'Proveedor', rut: 'R.U.T.', vencimiento: 'Entrega' },
    },
  };
}

/** Tipos de documento que tienen ejemplo propio para la vista previa. */
export const TIPOS_VISTA_PREVIA = [33, 34, 52, 56, 61] as const;

/**
 * DTE de ejemplo (sin firma ni timbre válidos) para previsualizar la plantilla: factura por
 * omisión; la exenta sin IVA, la guía con su traslado y las notas con la factura que corrigen.
 */
export function xmlEjemplo(emisor: Emisor, tipo = 33): string {
  const e = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const exenta = tipo === 34;
  const nota = tipo === 56 || tipo === 61;
  const pago =
    tipo === 33 || tipo === 34 ? '<FmaPago>2</FmaPago><FchVenc>2026-02-14</FchVenc>' : '';
  const traslado = tipo === 52 ? '<IndTraslado>1</IndTraslado>' : '';
  const indExe = exenta ? '<IndExe>1</IndExe>' : '';
  const totales = exenta
    ? '<MntExe>358891</MntExe><MntTotal>358891</MntTotal>'
    : '<MntNeto>358891</MntNeto><TasaIVA>19</TasaIVA><IVA>68189</IVA><MntTotal>427080</MntTotal>';
  const referencias = nota
    ? `<Referencia><NroLinRef>1</NroLinRef><TpoDocRef>33</TpoDocRef><FolioRef>1520</FolioRef><FchRef>2026-01-10</FchRef><CodRef>${tipo === 61 ? 3 : 2}</CodRef><RazonRef>${tipo === 61 ? 'CORRIGE MONTOS' : 'CORRIGE TEXTO'}</RazonRef></Referencia>`
    : `<Referencia><NroLinRef>1</NroLinRef><TpoDocRef>${tipo === 52 ? 801 : 52}</TpoDocRef><FolioRef>86</FolioRef><FchRef>2026-01-14</FchRef></Referencia>
<Referencia><NroLinRef>2</NroLinRef><TpoDocRef>801</TpoDocRef><FolioRef>7027</FolioRef><FchRef>2026-01-10</FchRef><RazonRef>OC</RazonRef></Referencia>`;
  return `<?xml version="1.0" encoding="ISO-8859-1"?>
<DTE version="1.0"><Documento ID="DTE_T${tipo}F1"><Encabezado>
<IdDoc><TipoDTE>${tipo}</TipoDTE><Folio>1</Folio><FchEmis>2026-01-15</FchEmis>${traslado}${pago}</IdDoc>
<Emisor><RUTEmisor>${e(emisor.rut)}</RUTEmisor><RznSoc>${e(emisor.razonSocial)}</RznSoc><GiroEmis>${e(emisor.giro)}</GiroEmis>${emisor.telefono ? `<Telefono>${e(emisor.telefono)}</Telefono>` : ''}${emisor.email ? `<CorreoEmisor>${e(emisor.email)}</CorreoEmisor>` : ''}<Acteco>${emisor.actecos[0] ?? ''}</Acteco><DirOrigen>${e(emisor.direccion)}</DirOrigen><CmnaOrigen>${e(emisor.comuna)}</CmnaOrigen><CiudadOrigen>${e(emisor.ciudad)}</CiudadOrigen></Emisor>
<Receptor><RUTRecep>76000000-0</RUTRecep><RznSocRecep>CLIENTE DE EJEMPLO LIMITADA</RznSocRecep><GiroRecep>COMERCIO AL POR MENOR</GiroRecep><Contacto>Ana Ejemplo</Contacto><CorreoRecep>compras@ejemplo.test</CorreoRecep><DirRecep>AVENIDA EJEMPLO 1234, OF. 56</DirRecep><CmnaRecep>Providencia</CmnaRecep><CiudadRecep>Santiago</CiudadRecep></Receptor>
${tipo === 52 ? '<Transporte><Patente>ZZZZ99</Patente><RUTTrans>76000000-0</RUTTrans><Chofer><RUTChofer>11111111-1</RUTChofer><NombreChofer>Chofer de Ejemplo</NombreChofer></Chofer><DirDest>AVENIDA EJEMPLO 1234, OF. 56</DirDest><CmnaDest>Providencia</CmnaDest><FchSalida>2026-01-15</FchSalida><HraSalida>08:30:00</HraSalida></Transporte>' : ''}<Totales>${totales}</Totales></Encabezado>
<Detalle><NroLinDet>1</NroLinDet><CdgItem><TpoCodigo>INT1</TpoCodigo><VlrCodigo>CARG-S1050</VlrCodigo></CdgItem>${indExe}<NmbItem>Cargador batería barredora S1050</NmbItem><DscItem>Incluye cable y manual</DscItem><QtyItem>3</QtyItem><UnmdItem>UN</UnmdItem><PrcItem>88891</PrcItem><MontoItem>266673</MontoItem></Detalle>
<Detalle><NroLinDet>2</NroLinDet>${indExe}<NmbItem>Servicio de instalación</NmbItem><QtyItem>2</QtyItem><UnmdItem>HRS</UnmdItem><PrcItem>46109</PrcItem><MontoItem>92218</MontoItem></Detalle>
${referencias}
<TED version="1.0"><DD><RE>${e(emisor.rut)}</RE><TD>${tipo}</TD><F>1</F><FE>2026-01-15</FE><RR>76000000-0</RR><RSR>CLIENTE DE EJEMPLO LIMITADA</RSR><MNT>${exenta ? 358891 : 427080}</MNT><IT1>Cargador bateria barredora S1050</IT1><CAF version="1.0"><DA><RE>${e(emisor.rut)}</RE><RS>EJEMPLO</RS><TD>${tipo}</TD><RNG><D>1</D><H>100</H></RNG><FA>2026-01-01</FA><RSAPK><M>ejemplo</M><E>Aw==</E></RSAPK><IDK>100</IDK></DA><FRMA algoritmo="SHA1withRSA">ejemplo</FRMA></CAF><TSTED>2026-01-15T10:00:00</TSTED></DD><FRMT algoritmo="SHA1withRSA">ejemplo</FRMT></TED>
<TmstFirma>2026-01-15T10:00:00</TmstFirma></Documento></DTE>`;
}
