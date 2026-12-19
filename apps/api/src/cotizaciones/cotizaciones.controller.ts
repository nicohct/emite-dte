import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { Alcance } from '../auth/decoradores';
import { esquemaPaginacion } from '../comun/paginacion';
import { validar } from '../comun/validacion';
import { DocumentosProvider } from '../documentos/documentos.provider';
import {
  esquemaCorreoCotizacion,
  esquemaCotizacion,
  esquemaEdicionCotizacion,
  esquemaEstadoCotizacion,
  esquemaFacturar,
  esquemaFiltroCotizaciones,
} from './cotizaciones.schemas';
import { CotizacionesService } from './cotizaciones.service';

@Controller('cotizaciones')
export class CotizacionesController {
  constructor(
    private readonly cotizaciones: CotizacionesService,
    private readonly documentos: DocumentosProvider,
  ) {}

  /** `?emisorId=&estado=a,b&receptor_id=&origen=&q=&desde=&hasta=&orden=&direccion=&limit=&cursor=` */
  @Get()
  @Alcance('dte:leer')
  listar(@Query() query: Record<string, string>) {
    return this.cotizaciones.listar(
      validar(esquemaFiltroCotizaciones, query),
      validar(esquemaPaginacion, query),
    );
  }

  @Post()
  @Alcance('cotizaciones:escribir')
  crear(@Body() cuerpo: unknown) {
    return this.cotizaciones.crear(validar(esquemaCotizacion, cuerpo));
  }

  @Get(':id')
  @Alcance('dte:leer')
  obtener(@Param('id') id: string) {
    return this.cotizaciones.detalle(id);
  }

  @Patch(':id')
  @Alcance('cotizaciones:escribir')
  editar(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.cotizaciones.editar(id, validar(esquemaEdicionCotizacion, cuerpo));
  }

  /** `{ estado, nota? }`: enviada, aceptada, rechazada, vencida, anulada o de vuelta a borrador. */
  @Post(':id/estado')
  @HttpCode(200)
  @Alcance('cotizaciones:escribir')
  estado(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.cotizaciones.cambiarEstado(id, validar(esquemaEstadoCotizacion, cuerpo));
  }

  @Post(':id/duplicar')
  @Alcance('cotizaciones:escribir')
  duplicar(@Param('id') id: string) {
    return this.cotizaciones.duplicar(id);
  }

  /** `{ tipoDte?, lineas?, indTraslado? }`: crea un borrador de DTE con referencia COT. */
  @Post(':id/facturar')
  @Alcance('dte:emitir')
  facturar(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.cotizaciones.facturar(id, validar(esquemaFacturar, cuerpo ?? {}));
  }

  /** Encola el envío del PDF al cliente o a `{ para: [...] }`. */
  @Post(':id/enviar-correo')
  @HttpCode(202)
  @Alcance('cotizaciones:escribir')
  async enviarCorreo(@Param('id') id: string, @Body() cuerpo: unknown) {
    const datos = validar(esquemaCorreoCotizacion, cuerpo ?? {});
    await this.cotizaciones.encolarCorreo(id, datos.para);
    return { encolado: true };
  }

  @Get(':id/html')
  @Alcance('dte:leer')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'no-store, no-transform')
  async html(@Param('id') id: string) {
    await this.cotizaciones.obtener(id);
    return this.documentos.servicio.htmlCotizacion(id);
  }

  @Get(':id/pdf')
  @Alcance('dte:leer')
  async pdf(@Param('id') id: string) {
    const c = await this.cotizaciones.obtener(id);
    const pdf = await this.documentos.servicio.pdfCotizacion(id);
    return new StreamableFile(pdf, {
      type: 'application/pdf',
      disposition: `inline; filename="cotizacion-${c.numero}.pdf"`,
    });
  }
}
