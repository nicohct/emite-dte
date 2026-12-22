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
import { z } from 'zod';
import { Alcance, Permiso } from '../auth/decoradores';
import { esquemaPaginacion } from '../comun/paginacion';
import { validar } from '../comun/validacion';
import {
  esquemaEdicionGasto,
  esquemaFiltroGastos,
  esquemaGasto,
  esquemaImportacionGastos,
} from './gastos.schemas';
import { GastosService } from './gastos.service';

@Controller('gastos')
export class GastosController {
  constructor(private readonly gastos: GastosService) {}

  /** Las categorías en uso, con su total, más las sugeridas que todavía no se usan. */
  @Get('categorias')
  @Permiso('finanzas:ver')
  @Alcance('dte:leer')
  categorias(@Query('emisorId') emisorId: string) {
    return this.gastos.categorias(validar(z.string().uuid(), emisorId));
  }

  /** Los mismos filtros del listado, en CSV con las columnas de la importación. */
  @Get('exportar')
  @Permiso('finanzas:ver')
  @Alcance('dte:leer')
  async exportar(
    @Query() query: Record<string, string>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const csv = await this.gastos.exportarCsv(validar(esquemaFiltroGastos, query));
    res.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(csv, {
      type: 'text/csv; charset=utf-8',
      disposition: 'attachment; filename="gastos.csv"',
    });
  }

  /** Importación CSV: `{ emisorId, csvBase64, simular }`. */
  @Post('importar')
  @Permiso('finanzas:crear')
  @Alcance('dte:emitir')
  importar(@Body() cuerpo: unknown) {
    return this.gastos.importarCsv(validar(esquemaImportacionGastos, cuerpo));
  }

  /** `?emisorId=&desde=&hasta=&q=&categoria=&cuentaId=&recurrente=si|no&limit=&cursor=` */
  @Get()
  @Permiso('finanzas:ver')
  @Alcance('dte:leer')
  listar(@Query() query: Record<string, string>) {
    return this.gastos.listar(
      validar(esquemaFiltroGastos, query),
      validar(esquemaPaginacion, query),
    );
  }

  @Post()
  @Permiso('finanzas:crear')
  @Alcance('dte:emitir')
  crear(@Body() cuerpo: unknown) {
    return this.gastos.crear(validar(esquemaGasto, cuerpo));
  }

  @Patch(':id')
  @Permiso('finanzas:modificar')
  @Alcance('dte:emitir')
  editar(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.gastos.editar(id, validar(esquemaEdicionGasto, cuerpo));
  }

  @Delete(':id')
  @Permiso('finanzas:modificar')
  @Alcance('dte:emitir')
  @HttpCode(204)
  async eliminar(@Param('id') id: string): Promise<void> {
    await this.gastos.eliminar(id);
  }
}
