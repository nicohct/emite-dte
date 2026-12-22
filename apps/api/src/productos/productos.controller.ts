import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import type { Response } from 'express';
import { Alcance, Permiso } from '../auth/decoradores';
import { z } from 'zod';
import { esquemaPaginacion } from '../comun/paginacion';
import { validar } from '../comun/validacion';
import { esquemaImportacion } from '../empresas/empresas.schemas';
import {
  esquemaActivarVarios,
  esquemaConsultaEmisor,
  esquemaFiltroProductos,
  esquemaFoto,
  esquemaFusion,
  esquemaProducto,
  esquemaProductoParcial,
} from './productos.schemas';
import { ProductosService } from './productos.service';
import { FotosProductoService } from './fotos';

@Controller('productos')
export class ProductosController {
  constructor(
    private readonly productos: ProductosService,
    private readonly fotos: FotosProductoService,
  ) {}

  /** `?emisorId=&q=&categoria=&activo=true|false|todos&origen=&orden=&direccion=&limit=&cursor=` */
  @Get()
  @Permiso('inventario:ver')
  @Alcance('catalogo:leer')
  listar(@Query() query: Record<string, string>) {
    return this.productos.listar(
      validar(esquemaFiltroProductos, query),
      validar(esquemaPaginacion, query),
    );
  }

  /** Catálogo completo con el uso de cada producto, para depurarlo en una planilla. */
  @Get('exportar')
  @Permiso('inventario:ver')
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
  @Permiso('inventario:ver')
  @Alcance('catalogo:leer')
  duplicados(@Query() query: Record<string, string>) {
    return this.productos.duplicados(validar(esquemaConsultaEmisor, query).emisorId);
  }

  /** Categorías en uso con su cantidad de productos, la más usada primero. */
  @Get('categorias')
  @Permiso('inventario:ver')
  @Alcance('catalogo:leer')
  categorias(@Query() query: Record<string, string>) {
    return this.productos.categorias(validar(esquemaConsultaEmisor, query).emisorId);
  }

  @Get('por-codigo/:codigo')
  @Permiso('inventario:ver')
  @Alcance('catalogo:leer')
  porCodigo(@Param('codigo') codigo: string, @Query('emisorId') emisorId: string) {
    return this.productos.porCodigo(validar(z.string().uuid(), emisorId), codigo);
  }

  /** Importación CSV: `{ emisorId, csvBase64, simular }`. */
  @Post('importar')
  @Permiso('inventario:crear')
  @Alcance('catalogo:escribir')
  importar(@Body() cuerpo: unknown) {
    return this.productos.importarCsv(validar(esquemaImportacion, cuerpo));
  }

  /** `{ emisorId, destinoId, origenIds }`: los orígenes quedan inactivos y como alias del destino. */
  @Post('fusionar')
  @Permiso('inventario:modificar')
  @HttpCode(200)
  @Alcance('catalogo:escribir')
  fusionar(@Body() cuerpo: unknown) {
    return this.productos.fusionar(validar(esquemaFusion, cuerpo));
  }

  /** `{ emisorId, ids, activo }`: activar o desactivar varios de una vez. */
  @Post('activar-varios')
  @Permiso('inventario:modificar')
  @HttpCode(200)
  @Alcance('catalogo:escribir')
  activarVarios(@Body() cuerpo: unknown) {
    return this.productos.activarVarios(validar(esquemaActivarVarios, cuerpo));
  }

  /** La foto del producto (JPEG, PNG o WebP). */
  @Get(':id/foto')
  @Permiso('inventario:ver')
  @Alcance('catalogo:leer')
  async foto(@Param('id') id: string, @Res({ passthrough: true }) res: Response) {
    const { bytes, mime } = await this.fotos.leer(id);
    res.setHeader('Cache-Control', 'private, max-age=300');
    return new StreamableFile(bytes, { type: mime });
  }

  /** `{ imagenBase64 }`: reemplaza la foto (JPEG, PNG o WebP, hasta 2 MB). */
  @Put(':id/foto')
  @Permiso('inventario:modificar')
  @Alcance('catalogo:escribir')
  guardarFoto(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.fotos.guardar(id, validar(esquemaFoto, cuerpo).imagenBase64);
  }

  @Delete(':id/foto')
  @Permiso('inventario:modificar')
  @Alcance('catalogo:escribir')
  quitarFoto(@Param('id') id: string) {
    return this.fotos.quitar(id);
  }

  /** Detalle con el historial de precios (más reciente primero). */
  @Get(':id')
  @Permiso('inventario:ver')
  @Alcance('catalogo:leer')
  obtener(@Param('id') id: string) {
    return this.productos.obtener(id);
  }

  @Post()
  @Permiso('inventario:crear')
  @Alcance('catalogo:escribir')
  crear(@Body() cuerpo: unknown) {
    return this.productos.crear(validar(esquemaProducto, cuerpo));
  }

  @Patch(':id')
  @Permiso('inventario:modificar')
  @Alcance('catalogo:escribir')
  actualizar(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.productos.actualizar(id, validar(esquemaProductoParcial, cuerpo));
  }
}
