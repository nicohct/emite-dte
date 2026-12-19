import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { Alcance } from '../auth/decoradores';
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

  /** `?emisorId=&estado=&q=` */
  @Get()
  @Alcance('dte:leer')
  listar(@Query() query: Record<string, string>) {
    return this.importaciones.listar(validar(esquemaFiltroImportaciones, query));
  }

  @Post()
  @Alcance('dte:emitir')
  crear(@Body() cuerpo: unknown) {
    return this.importaciones.crear(validar(esquemaImportacion, cuerpo));
  }

  /** Con el costeo: el guardado si está cerrada, el calculado al momento si está abierta. */
  @Get(':id')
  @Alcance('dte:leer')
  obtener(@Param('id') id: string) {
    return this.importaciones.detalle(id);
  }

  @Patch(':id')
  @Alcance('dte:emitir')
  editar(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.importaciones.editar(id, validar(esquemaEdicionImportacion, cuerpo));
  }

  @Delete(':id')
  @Alcance('dte:emitir')
  @HttpCode(204)
  async eliminar(@Param('id') id: string): Promise<void> {
    await this.importaciones.eliminar(id);
  }

  @Post(':id/ordenes')
  @Alcance('dte:emitir')
  agregarOrden(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.importaciones.agregarOrden(id, validar(esquemaAgregarOrden, cuerpo).ordenCompraId);
  }

  @Delete(':id/ordenes/:ordenCompraId')
  @Alcance('dte:emitir')
  quitarOrden(@Param('id') id: string, @Param('ordenCompraId') ordenCompraId: string) {
    return this.importaciones.quitarOrden(id, ordenCompraId);
  }

  @Post(':id/pesos')
  @Alcance('dte:emitir')
  @HttpCode(200)
  pesos(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.importaciones.pesos(id, validar(esquemaPesos, cuerpo));
  }

  @Post(':id/gastos')
  @Alcance('dte:emitir')
  agregarGasto(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.importaciones.agregarGasto(id, validar(esquemaGastoImportacion, cuerpo));
  }

  @Delete(':id/gastos/:gastoId')
  @Alcance('dte:emitir')
  quitarGasto(@Param('id') id: string, @Param('gastoId') gastoId: string) {
    return this.importaciones.quitarGasto(id, gastoId);
  }

  @Post(':id/cerrar')
  @Alcance('dte:emitir')
  @HttpCode(200)
  cerrar(@Param('id') id: string) {
    return this.importaciones.cerrar(id);
  }

  @Post(':id/reabrir')
  @Alcance('dte:emitir')
  @HttpCode(200)
  reabrir(@Param('id') id: string) {
    return this.importaciones.reabrir(id);
  }
}
