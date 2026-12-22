import {
  Body,
  Controller,
  Delete,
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
import { Alcance, Permiso } from '../auth/decoradores';
import { validar } from '../comun/validacion';
import {
  esquemaAgregarOrden,
  esquemaEdicionImportacion,
  esquemaFiltroImportaciones,
  esquemaGastoImportacion,
  esquemaImportacion,
  esquemaPesos,
} from './importaciones.schemas';
import { ImportacionesService } from './importaciones.service';

@Controller('importaciones')
export class ImportacionesController {
  constructor(private readonly importaciones: ImportacionesService) {}

  /** Las carpetas del filtro en CSV, con sus órdenes de compra y el total de gastos. */
  @Get('exportar')
  @Permiso('compras:ver')
  @Alcance('dte:leer')
  async exportar(
    @Query() query: Record<string, string>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const csv = await this.importaciones.exportarCsv(validar(esquemaFiltroImportaciones, query));
    res.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(csv, {
      type: 'text/csv; charset=utf-8',
      disposition: 'attachment; filename="importaciones.csv"',
    });
  }

  /** `?emisorId=&estado=&q=` */
  @Get()
  @Permiso('compras:ver')
  @Alcance('dte:leer')
  listar(@Query() query: Record<string, string>) {
    return this.importaciones.listar(validar(esquemaFiltroImportaciones, query));
  }

  @Post()
  @Permiso('compras:crear')
  @Alcance('dte:emitir')
  crear(@Body() cuerpo: unknown) {
    return this.importaciones.crear(validar(esquemaImportacion, cuerpo));
  }

  /** Con el costeo: el guardado si está cerrada, el calculado al momento si está abierta. */
  @Get(':id')
  @Permiso('compras:ver')
  @Alcance('dte:leer')
  obtener(@Param('id') id: string) {
    return this.importaciones.detalle(id);
  }

  @Patch(':id')
  @Permiso('compras:modificar')
  @Alcance('dte:emitir')
  editar(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.importaciones.editar(id, validar(esquemaEdicionImportacion, cuerpo));
  }

  @Delete(':id')
  @Permiso('compras:modificar')
  @Alcance('dte:emitir')
  @HttpCode(204)
  async eliminar(@Param('id') id: string): Promise<void> {
    await this.importaciones.eliminar(id);
  }

  @Post(':id/ordenes')
  @Permiso('compras:modificar')
  @Alcance('dte:emitir')
  agregarOrden(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.importaciones.agregarOrden(id, validar(esquemaAgregarOrden, cuerpo).ordenCompraId);
  }

  @Delete(':id/ordenes/:ordenCompraId')
  @Permiso('compras:modificar')
  @Alcance('dte:emitir')
  quitarOrden(@Param('id') id: string, @Param('ordenCompraId') ordenCompraId: string) {
    return this.importaciones.quitarOrden(id, ordenCompraId);
  }

  @Post(':id/pesos')
  @Permiso('compras:modificar')
  @Alcance('dte:emitir')
  @HttpCode(200)
  pesos(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.importaciones.pesos(id, validar(esquemaPesos, cuerpo));
  }

  @Post(':id/gastos')
  @Permiso('compras:modificar')
  @Alcance('dte:emitir')
  agregarGasto(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.importaciones.agregarGasto(id, validar(esquemaGastoImportacion, cuerpo));
  }

  @Delete(':id/gastos/:gastoId')
  @Permiso('compras:modificar')
  @Alcance('dte:emitir')
  quitarGasto(@Param('id') id: string, @Param('gastoId') gastoId: string) {
    return this.importaciones.quitarGasto(id, gastoId);
  }

  @Post(':id/cerrar')
  @Permiso('compras:sensible')
  @Alcance('dte:emitir')
  @HttpCode(200)
  cerrar(@Param('id') id: string) {
    return this.importaciones.cerrar(id);
  }

  @Post(':id/reabrir')
  @Permiso('compras:sensible')
  @Alcance('dte:emitir')
  @HttpCode(200)
  reabrir(@Param('id') id: string) {
    return this.importaciones.reabrir(id);
  }
}
