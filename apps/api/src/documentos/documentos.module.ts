import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { Alcance, Permiso } from '../auth/decoradores';
import { exigirEmisor } from '../auth/contexto';
import { PrismaService } from '../comun/comun.module';
import { validar } from '../comun/validacion';
import { EmisoresModule } from '../emisores/emisores.module';
import { EmisoresService } from '../emisores/emisores.service';
import { DocumentosProvider } from './documentos.provider';
import { disposicionConNombre } from './nombre-archivo';
import { TIPOS_VISTA_PREVIA } from './documentos.service';
import { esquemaPlantillaConfig, type PlantillaConfig } from './plantilla-config';
import { PlantillasController, PlantillasService } from './plantillas.module';

export { DocumentosProvider };

@Controller('dtes/:id')
export class DocumentosDteController {
  constructor(
    private readonly documentos: DocumentosProvider,
    private readonly prisma: PrismaService,
  ) {}

  private async verificarAcceso(id: string): Promise<void> {
    const dte = await this.prisma.cliente.dte.findUnique({
      where: { id },
      select: { emisorId: true },
    });
    if (!dte) throw new NotFoundException(`DTE ${id} no existe`);
    exigirEmisor(dte.emisorId);
  }

  /** HTML de la representación impresa (útil para revisar la plantilla). `?copia=cedible`. */
  @Get('html')
  @Permiso('ventas:ver')
  @Alcance('dte:leer')
  @Header('Content-Type', 'text/html; charset=utf-8')
  // Sin «no-transform», Cloudflare reemplaza los correos del HTML por «[email protected]».
  @Header('Cache-Control', 'no-store, no-transform')
  async html(@Param('id') id: string, @Query('copia') copia?: string) {
    await this.verificarAcceso(id);
    return this.documentos.servicio.html(id, { cedible: copia === 'cedible' });
  }

  /**
   * PDF del documento. `?copia=cedible` agrega el acuse de recibo y la leyenda CEDIBLE;
   * `?copia=ambas` entrega el original seguido de la copia cedible, para imprimir de una vez.
   */
  @Get('pdf')
  @Permiso('ventas:ver')
  @Alcance('dte:leer')
  async pdf(
    @Param('id') id: string,
    @Query('copia') copia?: string,
    @Query('regenerar') regenerar?: string,
  ) {
    const sufijo = copia === 'cedible' ? '-cedible' : copia === 'ambas' ? '-con-cedible' : '';
    return this.entregarPdf(id, `inline; filename="dte-${id}${sufijo}.pdf"`, copia, regenerar);
  }

  /**
   * El mismo PDF con el nombre de archivo en la ruta («Factura 1250 - Cliente.pdf»): el visor del
   * navegador lo propone al guardar, en vez del identificador.
   */
  @Get('pdf/:nombre')
  @Permiso('ventas:ver')
  @Alcance('dte:leer')
  // La ruta termina en «.pdf»: sin esto un CDN la trataría como archivo estático y la guardaría.
  @Header('Cache-Control', 'private, no-store')
  async pdfConNombre(
    @Param('id') id: string,
    @Param('nombre') nombre: string,
    @Query('copia') copia?: string,
    @Query('regenerar') regenerar?: string,
  ) {
    return this.entregarPdf(id, disposicionConNombre(nombre, 'inline'), copia, regenerar);
  }

  private async entregarPdf(
    id: string,
    disposition: string,
    copia?: string,
    regenerar?: string,
  ): Promise<StreamableFile> {
    await this.verificarAcceso(id);
    const opciones = { cedible: copia === 'cedible', regenerar: regenerar === '1' };
    const pdf =
      copia === 'ambas'
        ? await this.documentos.servicio.pdfConCedible(id, opciones)
        : await this.documentos.servicio.pdf(id, opciones);
    return new StreamableFile(pdf, { type: 'application/pdf', disposition });
  }
}

/**
 * La plantilla predeterminada del emisor (rutas anteriores a ADR-021, que usa el asistente de puesta
 * en marcha) y la vista previa de una configuración sin guardar.
 */
@Controller('emisores/:emisorId/plantilla')
export class PlantillaController {
  constructor(
    private readonly documentos: DocumentosProvider,
    private readonly emisores: EmisoresService,
    private readonly plantillas: PlantillasService,
  ) {}

  @Get()
  @Permiso('configuracion:ver')
  @Alcance('dte:leer')
  async obtener(@Param('emisorId') emisorId: string) {
    return (await this.plantillas.predeterminada(emisorId)).config;
  }

  /** Reemplaza la configuración de la plantilla predeterminada. */
  @Patch()
  @Permiso('configuracion:modificar')
  async guardar(@Param('emisorId') emisorId: string, @Body() cuerpo: unknown) {
    const config = validar(esquemaPlantillaConfig, cuerpo);
    const p = await this.plantillas.predeterminada(emisorId);
    return (await this.plantillas.editar(p.id, { config })).config;
  }

  /** Vista previa HTML con el último documento del emisor (o un ejemplo). Acepta la config en el query `config` (JSON) para probar sin guardar. */
  @Get('vista-previa')
  @Permiso('configuracion:ver')
  @Alcance('dte:leer')
  @Header('Content-Type', 'text/html; charset=utf-8')
  // Sin «no-transform», Cloudflare reemplaza los correos del HTML por «[email protected]».
  @Header('Cache-Control', 'no-store, no-transform')
  async vistaPreviaHtml(
    @Param('emisorId') emisorId: string,
    @Query('config') configJson?: string,
    @Query('documento') documento?: string,
  ) {
    const emisor = await this.emisores.obtener(emisorId);
    const config = configJson
      ? validar(esquemaPlantillaConfig, JSON.parse(configJson))
      : (await this.plantillas.predeterminada(emisorId)).config;
    return this.previa(emisor, config, 'html', documento);
  }

  /** Igual que GET, con la configuración en el cuerpo (un logo en data URL no cabe en la URL). */
  @Post('vista-previa')
  @Permiso('configuracion:ver')
  @Alcance('dte:leer')
  @HttpCode(200)
  @Header('Content-Type', 'text/html; charset=utf-8')
  // Sin «no-transform», Cloudflare reemplaza los correos del HTML por «[email protected]».
  @Header('Cache-Control', 'no-store, no-transform')
  async vistaPreviaHtmlPost(
    @Param('emisorId') emisorId: string,
    @Body() cuerpo: unknown,
    @Query('documento') documento?: string,
  ) {
    const emisor = await this.emisores.obtener(emisorId);
    return this.previa(emisor, validar(esquemaPlantillaConfig, cuerpo), 'html', documento);
  }

  @Post('vista-previa.pdf')
  @Permiso('configuracion:ver')
  @Alcance('dte:leer')
  @HttpCode(200)
  async vistaPreviaPdfPost(
    @Param('emisorId') emisorId: string,
    @Body() cuerpo: unknown,
    @Query('documento') documento?: string,
  ) {
    const emisor = await this.emisores.obtener(emisorId);
    const config = validar(esquemaPlantillaConfig, cuerpo);
    const pdf = (await this.previa(emisor, config, 'pdf', documento)) as Buffer;
    return new StreamableFile(pdf, {
      type: 'application/pdf',
      disposition: 'inline; filename="vista-previa.pdf"',
    });
  }

  @Get('vista-previa.pdf')
  @Permiso('configuracion:ver')
  @Alcance('dte:leer')
  async vistaPreviaPdf(
    @Param('emisorId') emisorId: string,
    @Query('config') configJson?: string,
    @Query('documento') documento?: string,
  ) {
    const emisor = await this.emisores.obtener(emisorId);
    const config = configJson
      ? validar(esquemaPlantillaConfig, JSON.parse(configJson))
      : (await this.plantillas.predeterminada(emisorId)).config;
    const pdf = (await this.previa(emisor, config, 'pdf', documento)) as Buffer;
    return new StreamableFile(pdf, {
      type: 'application/pdf',
      disposition: 'inline; filename="vista-previa.pdf"',
    });
  }

  /**
   * `documento`: `cotizacion`, `orden_compra`, o un tipo de documento (33, 34, 52, 56, 61) para verla con un
   * documento de ese tipo; sin él, con el último documento del emisor.
   */
  private previa(
    emisor: Awaited<ReturnType<EmisoresService['obtener']>>,
    config: PlantillaConfig,
    formato: 'html' | 'pdf',
    documento?: string,
  ) {
    if (documento === 'cotizacion') {
      return this.documentos.servicio.vistaPreviaCotizacion(emisor, config, formato);
    }
    if (documento === 'orden_compra') {
      return this.documentos.servicio.vistaPreviaOrdenCompra(emisor, config, formato);
    }
    const tipo = TIPOS_VISTA_PREVIA.find((t) => String(t) === documento);
    return this.documentos.servicio.vistaPrevia(emisor, config, formato, tipo);
  }
}

@Module({
  imports: [EmisoresModule],
  controllers: [DocumentosDteController, PlantillaController, PlantillasController],
  providers: [DocumentosProvider, PlantillasService],
  exports: [DocumentosProvider, PlantillasService],
})
export class DocumentosModule {}
