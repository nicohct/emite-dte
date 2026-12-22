import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import type { Response } from 'express';
import { Alcance, Permiso } from '../auth/decoradores';
import { esquemaPaginacion } from '../comun/paginacion';
import { validar } from '../comun/validacion';
import { DocumentosProvider } from '../documentos/documentos.provider';
import {
  esquemaCorreoOrdenCompra,
  esquemaDesdeRecibido,
  esquemaEdicionOrdenCompra,
  esquemaEstadoOrdenCompra,
  esquemaFiltroOrdenesCompra,
  esquemaOrdenCompra,
  esquemaRecepcion,
  esquemaVincularRecibido,
} from './ordenes-compra.schemas';
import { OrdenesCompraService } from './ordenes-compra.service';

@Controller('ordenes-compra')
export class OrdenesCompraController {
  constructor(
    private readonly ordenes: OrdenesCompraService,
    private readonly documentos: DocumentosProvider,
  ) {}

  /** `?emisorId=&estado=a,b&proveedor_id=&moneda=&q=&desde=&hasta=&orden=&direccion=&limit=&cursor=` */
  @Get()
  @Permiso('compras:ver')
  @Alcance('dte:leer')
  listar(@Query() query: Record<string, string>) {
    return this.ordenes.listar(
      validar(esquemaFiltroOrdenesCompra, query),
      validar(esquemaPaginacion, query),
    );
  }

  /** CSV de lo filtrado, con los mismos parámetros que el listado. */
  @Get('exportar')
  @Permiso('compras:ver')
  @Alcance('dte:leer')
  async exportar(
    @Query() query: Record<string, string>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const csv = await this.ordenes.exportarCsv(validar(esquemaFiltroOrdenesCompra, query));
    res.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(csv, {
      type: 'text/csv; charset=utf-8',
      disposition: 'attachment; filename="ordenes-compra.csv"',
    });
  }

  @Post()
  @Permiso('compras:crear')
  @Alcance('dte:emitir')
  crear(@Body() cuerpo: unknown) {
    return this.ordenes.crear(validar(esquemaOrdenCompra, cuerpo));
  }

  /**
   * `{ recibidoId, simular?, recibir?, fecha?, lineas? }`: orden de compra desde una factura
   * recibida sin orden previa (con `simular`, sólo la propuesta).
   */
  @Post('desde-recibido')
  @Permiso('compras:crear')
  @HttpCode(200)
  @Alcance('dte:emitir')
  desdeRecibido(@Body() cuerpo: unknown) {
    return this.ordenes.desdeRecibido(validar(esquemaDesdeRecibido, cuerpo));
  }

  @Get(':id')
  @Permiso('compras:ver')
  @Alcance('dte:leer')
  obtener(@Param('id') id: string) {
    return this.ordenes.detalle(id);
  }

  @Patch(':id')
  @Permiso('compras:modificar')
  @Alcance('dte:emitir')
  editar(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.ordenes.editar(id, validar(esquemaEdicionOrdenCompra, cuerpo));
  }

  /** `{ estado, nota? }`: enviada, confirmada, cerrada, anulada o de vuelta a borrador. */
  @Post(':id/estado')
  @Permiso('compras:modificar')
  @HttpCode(200)
  @Alcance('dte:emitir')
  estado(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.ordenes.cambiarEstado(id, validar(esquemaEstadoOrdenCompra, cuerpo));
  }

  @Post(':id/duplicar')
  @Permiso('compras:crear')
  @Alcance('dte:emitir')
  duplicar(@Param('id') id: string) {
    return this.ordenes.duplicar(id);
  }

  /** `{ fecha?, lineas?, nota? }`: registra mercadería recibida (sin `lineas`, todo lo pendiente). */
  @Post(':id/recepciones')
  @Permiso('compras:modificar')
  @Alcance('dte:emitir')
  recibir(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.ordenes.recibir(id, validar(esquemaRecepcion, cuerpo ?? {}));
  }

  @Delete(':id/recepciones/:recepcionId')
  @Permiso('compras:modificar')
  @Alcance('dte:emitir')
  deshacerRecepcion(@Param('id') id: string, @Param('recepcionId') recepcionId: string) {
    return this.ordenes.deshacerRecepcion(id, recepcionId);
  }

  /** `{ recibidoId }`: vincula una factura del proveedor que está en Recibidos. */
  @Post(':id/recibidos')
  @Permiso('compras:modificar')
  @HttpCode(200)
  @Alcance('dte:emitir')
  vincular(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.ordenes.vincularRecibido(id, validar(esquemaVincularRecibido, cuerpo).recibidoId);
  }

  @Delete(':id/recibidos/:recibidoId')
  @Permiso('compras:modificar')
  @Alcance('dte:emitir')
  desvincular(@Param('id') id: string, @Param('recibidoId') recibidoId: string) {
    return this.ordenes.desvincularRecibido(id, recibidoId);
  }

  /** Encola el envío del PDF al proveedor o a `{ para: [...] }`. */
  @Post(':id/enviar-correo')
  @Permiso('compras:modificar')
  @HttpCode(202)
  @Alcance('dte:emitir')
  async enviarCorreo(@Param('id') id: string, @Body() cuerpo: unknown) {
    const datos = validar(esquemaCorreoOrdenCompra, cuerpo ?? {});
    await this.ordenes.encolarCorreo(id, datos.para);
    return { encolado: true };
  }

  @Get(':id/html')
  @Permiso('compras:ver')
  @Alcance('dte:leer')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'no-store, no-transform')
  async html(@Param('id') id: string) {
    await this.ordenes.obtener(id);
    return this.documentos.servicio.htmlOrdenCompra(id);
  }

  @Get(':id/pdf')
  @Permiso('compras:ver')
  @Alcance('dte:leer')
  async pdf(@Param('id') id: string) {
    const o = await this.ordenes.obtener(id);
    const pdf = await this.documentos.servicio.pdfOrdenCompra(id);
    return new StreamableFile(pdf, {
      type: 'application/pdf',
      disposition: `inline; filename="orden-compra-${o.numero}.pdf"`,
    });
  }
}
