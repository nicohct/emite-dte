import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { Alcance, Permiso } from '../auth/decoradores';
import { esquemaPaginacion } from '../comun/paginacion';
import { validar } from '../comun/validacion';
import { esquemaVencimientoRecibido } from '../pagos/pagos.schemas';
import {
  RecepcionService,
  esquemaFiltroRecibidos,
  esquemaRegistroRecibido,
  esquemaTramiteSii,
} from './recepcion.service';

const esquemaCompletar = z.object({
  emisorId: z.string().uuid().optional(),
  limite: z.number().int().min(1).max(1000).default(200),
});

/** DTE recibidos de proveedores (ADR-018): bandeja con el plazo para reclamar. */
@Controller('recibidos')
export class RecepcionController {
  constructor(private readonly recepcion: RecepcionService) {}

  /** `?emisorId=&estado=vigentes|pendiente|aceptado|reclamado&tipo=&origen=&q=&desde=&hasta=&periodo=&monto_min=&monto_max=&orden=&direccion=&limit=&cursor=` */
  @Get()
  @Permiso('compras:ver')
  @Alcance('dte:leer')
  listar(@Query() query: Record<string, string>) {
    return this.recepcion.listar(
      validar(esquemaFiltroRecibidos, query),
      validar(esquemaPaginacion, query),
    );
  }

  /** Totales de lo filtrado (las notas de crédito restan) y cuántos recibidos faltan por completar. */
  @Get('resumen')
  @Permiso('compras:ver')
  @Alcance('dte:leer')
  resumen(@Query() query: Record<string, string>) {
    return this.recepcion.resumen(validar(esquemaFiltroRecibidos, query));
  }

  /** CSV de lo filtrado, con los mismos parámetros que el listado. */
  @Get('exportar')
  @Permiso('compras:ver')
  @Alcance('dte:leer')
  async exportar(
    @Query() query: Record<string, string>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const csv = await this.recepcion.exportarCsv(validar(esquemaFiltroRecibidos, query));
    res.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(csv, {
      type: 'text/csv; charset=utf-8',
      disposition: 'attachment; filename="recibidos.csv"',
    });
  }

  /** `{ emisorId?, limite? }`: extrae líneas, referencias e impuestos de los recibidos antiguos. */
  @Post('completar-lineas')
  @Permiso('administracion:modificar')
  @HttpCode(200)
  completarLineas(@Body() cuerpo: unknown) {
    const datos = validar(esquemaCompletar, cuerpo ?? {});
    return this.recepcion.completarLineas(datos.emisorId, datos.limite);
  }

  /** Detalle con líneas, referencias e impuestos adicionales del XML. */
  @Get(':id')
  @Permiso('compras:ver')
  @Alcance('dte:leer')
  obtener(@Param('id') id: string) {
    return this.recepcion.obtener(id);
  }

  /** `?acuse=1`: el acuse de recibo que se devolvió al emisor. */
  @Get(':id/xml')
  @Permiso('compras:ver')
  @Alcance('dte:leer')
  async xml(
    @Param('id') id: string,
    @Query('acuse') acuse: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const cual = acuse === '1' || acuse === 'true' ? 'acuse' : 'dte';
    const { fila, xml } = await this.recepcion.xml(id, cual);
    // Como los emitidos: descarga, nunca un documento que el navegador interprete.
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    // El RUT viene del documento recibido: en el nombre del archivo sólo dígitos y K.
    const rut = fila.rutEmisor.replace(/[^0-9Kk]/g, '').slice(0, 10);
    return new StreamableFile(Buffer.from(xml, 'latin1'), {
      type: 'application/xml; charset=ISO-8859-1',
      disposition: `attachment; filename="${rut}_T${fila.tipoDte}F${fila.folio}${cual === 'acuse' ? '_acuse' : ''}.xml"`,
    });
  }

  /** `{ fechaVencimiento?, categoriaGasto? }`: cuándo se paga al proveedor y cómo se clasifica. */
  @Patch(':id/vencimiento')
  @Permiso('compras:modificar')
  @Alcance('dte:emitir')
  vencimiento(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.recepcion.vencimiento(id, validar(esquemaVencimientoRecibido, cuerpo));
  }

  /** `{ estado: aceptado|reclamado|pendiente, nota? }`: registra la decisión comercial. */
  @Post(':id/registrar')
  @Permiso('compras:modificar')
  @Alcance('dte:emitir')
  registrar(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.recepcion.registrar(id, validar(esquemaRegistroRecibido, cuerpo));
  }

  /** `{ accion: ACD|ERM|RCD|RFP|RFT, nota? }`: acepta o reclama ante el SII (definitivo). */
  @Post(':id/sii')
  @Permiso('compras:sensible')
  @HttpCode(200)
  @Alcance('dte:emitir')
  tramitarEnSii(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.recepcion.tramitarEnSii(id, validar(esquemaTramiteSii, cuerpo));
  }

  /** Trae del SII los eventos de aceptación o reclamo del documento. */
  @Post(':id/sii/consultar')
  @Permiso('compras:ver')
  @HttpCode(200)
  @Alcance('dte:leer')
  consultarSii(@Param('id') id: string) {
    return this.recepcion.consultarSii(id);
  }
}
