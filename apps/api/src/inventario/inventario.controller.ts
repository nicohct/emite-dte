import { Body, Controller, Get, Param, Post, Query, Res, StreamableFile } from '@nestjs/common';
import type { Response } from 'express';
import { Alcance, Permiso } from '../auth/decoradores';
import { esquemaPaginacion } from '../comun/paginacion';
import { validar } from '../comun/validacion';
import { z } from 'zod';

const esquemaConsultaEmisorInventario = z.object({ emisorId: z.string().uuid() });
import {
  esquemaFiltroInventario,
  esquemaImportacionStock,
  esquemaMovimiento,
  esquemaPreciosCompra,
} from './inventario.schemas';
import { InventarioService } from './inventario.service';

@Controller('inventario')
export class InventarioController {
  constructor(private readonly inventario: InventarioService) {}

  /** Productos que llevan inventario. `?emisorId=&q=&estado=&activo=&orden=&direccion=` */
  @Get()
  @Permiso('inventario:ver')
  @Alcance('catalogo:leer')
  listar(@Query() query: Record<string, string>) {
    return this.inventario.listar(validar(esquemaFiltroInventario, query));
  }

  /** CSV de lo filtrado, con los mismos parámetros que el listado. */
  @Get('exportar')
  @Permiso('inventario:ver')
  @Alcance('catalogo:leer')
  async exportar(
    @Query() query: Record<string, string>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const csv = await this.inventario.exportarCsv(validar(esquemaFiltroInventario, query));
    res.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(csv, {
      type: 'text/csv; charset=utf-8',
      disposition: 'attachment; filename="inventario.csv"',
    });
  }

  /** Último precio de compra por proveedor. `?emisorId=&productoId=&proveedorId=` */
  /** Productos con stock igual o bajo su mínimo, con la compra sugerida. `?emisorId=` */
  @Get('por-reponer')
  @Permiso('inventario:ver')
  @Alcance('catalogo:leer')
  porReponer(@Query() query: Record<string, string>) {
    return this.inventario.porReponer(validar(esquemaConsultaEmisorInventario, query).emisorId);
  }

  @Get('precios-compra')
  @Permiso('inventario:ver')
  @Alcance('catalogo:leer')
  preciosCompra(@Query() query: Record<string, string>) {
    return this.inventario.preciosCompra(validar(esquemaPreciosCompra, query));
  }

  /** Saldo, kardex paginado y últimos precios de compra. `?limit=&cursor=` */
  @Get('productos/:id')
  @Permiso('inventario:ver')
  @Alcance('catalogo:leer')
  producto(@Param('id') id: string, @Query() query: Record<string, string>) {
    return this.inventario.producto(id, validar(esquemaPaginacion, query));
  }

  /** Stock inicial o ajuste. */
  @Post('movimientos')
  @Permiso('inventario:sensible')
  @Alcance('catalogo:escribir')
  registrar(@Body() cuerpo: unknown) {
    return this.inventario.registrar(validar(esquemaMovimiento, cuerpo));
  }

  /** Stock inicial de muchos productos desde un CSV. `{ emisorId, csvBase64, fecha?, simular? }` */
  @Post('importar')
  @Permiso('inventario:sensible')
  @Alcance('catalogo:escribir')
  importar(@Body() cuerpo: unknown) {
    return this.inventario.importarStockInicial(validar(esquemaImportacionStock, cuerpo));
  }
}
