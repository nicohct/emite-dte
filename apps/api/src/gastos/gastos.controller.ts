import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { Alcance } from '../auth/decoradores';
import { esquemaPaginacion } from '../comun/paginacion';
import { validar } from '../comun/validacion';
import { esquemaEdicionGasto, esquemaFiltroGastos, esquemaGasto } from './gastos.schemas';
import { GastosService } from './gastos.service';

@Controller('gastos')
export class GastosController {
  constructor(private readonly gastos: GastosService) {}

  /** `?emisorId=&desde=&hasta=&q=&limit=&cursor=` */
  @Get()
  @Alcance('dte:leer')
  listar(@Query() query: Record<string, string>) {
    return this.gastos.listar(
      validar(esquemaFiltroGastos, query),
      validar(esquemaPaginacion, query),
    );
  }

  @Post()
  @Alcance('dte:emitir')
  crear(@Body() cuerpo: unknown) {
    return this.gastos.crear(validar(esquemaGasto, cuerpo));
  }

  @Patch(':id')
  @Alcance('dte:emitir')
  editar(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.gastos.editar(id, validar(esquemaEdicionGasto, cuerpo));
  }

  @Delete(':id')
  @Alcance('dte:emitir')
  @HttpCode(204)
  async eliminar(@Param('id') id: string): Promise<void> {
    await this.gastos.eliminar(id);
  }
}
