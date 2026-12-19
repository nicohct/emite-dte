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
import { Alcance } from '../auth/decoradores';
import { z } from 'zod';
import { esquemaPaginacion } from '../comun/paginacion';
import { validar } from '../comun/validacion';
import { esquemaImportacion } from '../empresas/empresas.schemas';
import {
  esquemaActivarVarios,
  esquemaConsultaEmisor,
  esquemaFiltroProductos,
  esquemaFusion,
  esquemaProducto,
  esquemaProductoParcial,
} from './productos.schemas';
import { ProductosService } from './productos.service';

@Controller('productos')
export class ProductosController {
  constructor(private readonly productos: ProductosService) {}

  /** `?emisorId=&q=&categoria=&activo=true|false|todos&origen=&orden=&direccion=&limit=&cursor=` */
  @Get()
  @Alcance('catalogo:leer')
  listar(@Query() query: Record<string, string>) {
    return this.productos.listar(
      validar(esquemaFiltroProductos, query),
      validar(esquemaPaginacion, query),
    );
  }

  /** Catálogo completo con el uso de cada producto, para depurarlo en una planilla. */
  @Get('exportar')
  @Alcance('catalogo:leer')
  async exportar(
    @Query() query: Record<string, string>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { emisorId } = validar(esquemaConsultaEmisor, query);
    const csv = await this.productos.exportarCsv(emisorId);
    res.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(csv, {
      type: 'text/csv; charset=utf-8',
      disposition: 'attachment; filename="productos.csv"',
    });
  }

  /** Grupos de productos activos con el mismo nombre o código normalizados. */
  @Get('duplicados')
  @Alcance('catalogo:leer')
  duplicados(@Query() query: Record<string, string>) {
    return this.productos.duplicados(validar(esquemaConsultaEmisor, query).emisorId);
  }

  @Get('por-codigo/:codigo')
  @Alcance('catalogo:leer')
  porCodigo(@Param('codigo') codigo: string, @Query('emisorId') emisorId: string) {
    return this.productos.porCodigo(validar(z.string().uuid(), emisorId), codigo);
  }

  /** Importación CSV: `{ emisorId, csvBase64, simular }`. */
  @Post('importar')
  @Alcance('catalogo:escribir')
  importar(@Body() cuerpo: unknown) {
    return this.productos.importarCsv(validar(esquemaImportacion, cuerpo));
  }

  /** `{ emisorId, destinoId, origenIds }`: los orígenes quedan inactivos y como alias del destino. */
  @Post('fusionar')
  @HttpCode(200)
  @Alcance('catalogo:escribir')
  fusionar(@Body() cuerpo: unknown) {
    return this.productos.fusionar(validar(esquemaFusion, cuerpo));
  }

  /** `{ emisorId, ids, activo }`: activar o desactivar varios de una vez. */
  @Post('activar-varios')
  @HttpCode(200)
  @Alcance('catalogo:escribir')
  activarVarios(@Body() cuerpo: unknown) {
    return this.productos.activarVarios(validar(esquemaActivarVarios, cuerpo));
  }

  /** Detalle con el historial de precios (más reciente primero). */
  @Get(':id')
  @Alcance('catalogo:leer')
  obtener(@Param('id') id: string) {
    return this.productos.obtener(id);
  }

  @Post()
  @Alcance('catalogo:escribir')
  crear(@Body() cuerpo: unknown) {
    return this.productos.crear(validar(esquemaProducto, cuerpo));
  }

  @Patch(':id')
  @Alcance('catalogo:escribir')
  actualizar(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.productos.actualizar(id, validar(esquemaProductoParcial, cuerpo));
  }
}
