import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import type { Response } from 'express';
import { Alcance, Permiso } from '../auth/decoradores';
import { z } from 'zod';
import { esquemaPaginacion } from '../comun/paginacion';
import { validar } from '../comun/validacion';
import {
  esquemaEmpresa,
  esquemaEmpresaParcial,
  esquemaFiltroEmpresas,
  esquemaImportacion,
} from './empresas.schemas';
import { EmpresasService } from './empresas.service';

@Controller('empresas')
export class EmpresasController {
  constructor(private readonly empresas: EmpresasService) {}

  /** Los mismos filtros del listado, en CSV con las columnas de la importación. */
  @Get('exportar')
  @Permiso('ventas:ver', 'compras:ver')
  @Alcance('catalogo:leer')
  async exportar(
    @Query() query: Record<string, string>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const csv = await this.empresas.exportarCsv(validar(esquemaFiltroEmpresas, query));
    res.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(csv, {
      type: 'text/csv; charset=utf-8',
      disposition: 'attachment; filename="empresas.csv"',
    });
  }

  /** `?emisorId=&q=&rut=&es_cliente=&es_proveedor=&activo=true|false|todos&limit=&cursor=` */
  @Get()
  @Permiso('ventas:ver', 'compras:ver')
  @Alcance('catalogo:leer')
  listar(@Query() query: Record<string, string>) {
    return this.empresas.listar(
      validar(esquemaFiltroEmpresas, query),
      validar(esquemaPaginacion, query),
    );
  }

  @Get('por-rut/:rut')
  @Permiso('ventas:ver', 'compras:ver')
  @Alcance('catalogo:leer')
  porRut(@Param('rut') rut: string, @Query('emisorId') emisorId: string) {
    return this.empresas.porRut(validar(z.string().uuid(), emisorId), rut);
  }

  /** Importación CSV: `{ emisorId, csvBase64, simular }`. */
  @Post('importar')
  @Permiso('ventas:crear', 'compras:crear')
  @Alcance('catalogo:escribir')
  importar(@Body() cuerpo: unknown) {
    return this.empresas.importarCsv(validar(esquemaImportacion, cuerpo));
  }

  @Get(':id')
  @Permiso('ventas:ver', 'compras:ver')
  @Alcance('catalogo:leer')
  obtener(@Param('id') id: string) {
    return this.empresas.obtener(id);
  }

  @Post()
  @Permiso('ventas:crear', 'compras:crear')
  @Alcance('catalogo:escribir')
  crear(@Body() cuerpo: unknown) {
    return this.empresas.crear(validar(esquemaEmpresa, cuerpo));
  }

  @Patch(':id')
  @Permiso('ventas:modificar', 'compras:modificar')
  @Alcance('catalogo:escribir')
  actualizar(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.empresas.actualizar(id, validar(esquemaEmpresaParcial, cuerpo));
  }
}
