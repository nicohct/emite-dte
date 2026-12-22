import {
  Body,
  Controller,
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
import { esquemaPaginacion } from '../comun/paginacion';
import { validar } from '../comun/validacion';
import {
  esquemaAnulacionAsiento,
  esquemaAsientoManual,
  esquemaCierreAnual,
  esquemaConfigContable,
  esquemaCuentaProveedor,
  esquemaDj1847,
  esquemaCerrarPeriodo,
  esquemaCategoriaContable,
  esquemaContabilizar,
  esquemaCuentaContable,
  esquemaEdicionCuentaContable,
  esquemaEmisorContable,
  esquemaExportarInforme,
  esquemaFiltroAsientos,
  esquemaMayor,
  esquemaPeriodoContable,
} from './contabilidad.schemas';
import { CLASIFICADOR_SII, CONCEPTOS_SII } from './clasificador';
import { ContabilidadService } from './contabilidad.service';

/** Contabilidad (ADR-034). Antes de ADR-033 sólo el administrador; el Contador la tiene completa. */
@Controller('contabilidad')
export class ContabilidadController {
  constructor(private readonly contabilidad: ContabilidadService) {}

  @Get('cuentas')
  @Permiso('contabilidad:ver')
  @Alcance('admin')
  plan(@Query() query: unknown) {
    return this.contabilidad.plan(validar(esquemaEmisorContable, query).emisorId);
  }

  /** Clasificador SII de las DJ 1847 y 1926 y los códigos de concepto (ADR-035). */
  @Get('clasificador')
  @Permiso('contabilidad:ver')
  @Alcance('admin')
  clasificador() {
    return { codigos: CLASIFICADOR_SII, conceptos: CONCEPTOS_SII };
  }

  /** Versión del plan global que tiene la empresa y qué traen las pendientes (ADR-035). */
  @Get('cuentas/version')
  @Permiso('contabilidad:ver')
  @Alcance('admin')
  versionPlan(@Query() query: unknown) {
    return this.contabilidad.versionPlan(validar(esquemaEmisorContable, query).emisorId);
  }

  /** `{ emisorId }`: crea el plan base o lo lleva a la versión vigente; no cambia nombres, subcuentas ni asientos. */
  @Post('cuentas/plan-base')
  @Permiso('contabilidad:modificar')
  @Alcance('admin')
  @HttpCode(200)
  crearPlanBase(@Body() cuerpo: unknown) {
    return this.contabilidad.crearPlanBase(validar(esquemaEmisorContable, cuerpo).emisorId);
  }

  @Post('cuentas')
  @Permiso('contabilidad:crear')
  @Alcance('admin')
  crearCuenta(@Body() cuerpo: unknown) {
    return this.contabilidad.crearCuenta(validar(esquemaCuentaContable, cuerpo));
  }

  @Patch('cuentas/:id')
  @Permiso('contabilidad:modificar')
  @Alcance('admin')
  editarCuenta(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.contabilidad.editarCuenta(id, validar(esquemaEdicionCuentaContable, cuerpo));
  }

  /** Régimen tributario de la empresa y si le toca la DJ 1847. */
  @Get('config')
  @Permiso('contabilidad:ver')
  @Alcance('admin')
  config(@Query() query: unknown) {
    return this.contabilidad.config(validar(esquemaEmisorContable, query).emisorId);
  }

  @Put('config')
  @Permiso('contabilidad:modificar')
  @Alcance('admin')
  guardarConfig(@Body() cuerpo: unknown) {
    const d = validar(esquemaConfigContable, cuerpo);
    return this.contabilidad.guardarConfig(d.emisorId, d.regimen);
  }

  @Get('proveedores')
  @Permiso('contabilidad:ver')
  @Alcance('admin')
  proveedores(@Query() query: unknown) {
    return this.contabilidad.proveedores(validar(esquemaEmisorContable, query).emisorId);
  }

  /** `{ emisorId, rut, cuentaId | null }`: cuenta de las compras sin categoría de ese proveedor. */
  @Put('proveedores')
  @Permiso('contabilidad:modificar')
  @Alcance('admin')
  asignarProveedor(@Body() cuerpo: unknown) {
    const d = validar(esquemaCuentaProveedor, cuerpo);
    return this.contabilidad.asignarProveedor(d.emisorId, d.rut, d.cuentaId);
  }

  @Get('categorias')
  @Permiso('contabilidad:ver')
  @Alcance('admin')
  categorias(@Query() query: unknown) {
    return this.contabilidad.categorias(validar(esquemaEmisorContable, query).emisorId);
  }

  /** `{ emisorId, categoria, cuentaId }`: a qué cuenta va esa categoría de gasto. */
  @Put('categorias')
  @Permiso('contabilidad:modificar')
  @Alcance('admin')
  asignarCategoria(@Body() cuerpo: unknown) {
    const d = validar(esquemaCategoriaContable, cuerpo);
    return this.contabilidad.asignarCategoria(d.emisorId, d.categoria, d.cuentaId);
  }

  /** `?desde=&hasta=&origen=&cuentaId=&anulados=si|no&limit=&cursor=` */
  @Get('asientos')
  @Permiso('contabilidad:ver')
  @Alcance('admin')
  asientos(@Query() query: Record<string, string>) {
    return this.contabilidad.asientos(
      validar(esquemaFiltroAsientos, query),
      validar(esquemaPaginacion, query),
    );
  }

  /** `{ emisorId, desde, hasta }`: genera o rehace los asientos automáticos del periodo. */
  @Post('contabilizar')
  @Permiso('contabilidad:modificar')
  @Alcance('admin')
  @HttpCode(200)
  contabilizar(@Body() cuerpo: unknown) {
    const d = validar(esquemaContabilizar, cuerpo);
    return this.contabilidad.contabilizar(d.emisorId, d.desde, d.hasta);
  }

  @Post('asientos')
  @Permiso('contabilidad:sensible')
  @Alcance('admin')
  asientoManual(@Body() cuerpo: unknown) {
    return this.contabilidad.asientoManual(validar(esquemaAsientoManual, cuerpo));
  }

  @Post('asientos/:id/anular')
  @Permiso('contabilidad:sensible')
  @Alcance('admin')
  @HttpCode(200)
  anular(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.contabilidad.anularAsiento(id, validar(esquemaAnulacionAsiento, cuerpo).motivo);
  }

  @Get('libro-diario')
  @Permiso('contabilidad:ver')
  @Alcance('admin')
  diario(@Query() query: unknown) {
    const d = validar(esquemaPeriodoContable, query);
    return this.contabilidad.diario(d.emisorId, d.desde, d.hasta);
  }

  /** `?desde=&hasta=&cuentaId=`: sin cuenta, todas las que tienen movimientos o saldo. */
  @Get('libro-mayor')
  @Permiso('contabilidad:ver')
  @Alcance('admin')
  mayor(@Query() query: unknown) {
    const d = validar(esquemaMayor, query);
    return this.contabilidad.mayor(d.emisorId, d.desde, d.hasta, d.cuentaId);
  }

  @Get('balance')
  @Permiso('contabilidad:ver')
  @Alcance('admin')
  balance(@Query() query: unknown) {
    const d = validar(esquemaPeriodoContable, query);
    return this.contabilidad.balance(d.emisorId, d.desde, d.hasta);
  }

  @Get('estado-resultados')
  @Permiso('contabilidad:ver')
  @Alcance('admin')
  resultados(@Query() query: unknown) {
    const d = validar(esquemaPeriodoContable, query);
    return this.contabilidad.resultados(d.emisorId, d.desde, d.hasta);
  }

  /** `?informe=diario|mayor|balance|resultados&desde=&hasta=`: Excel. */
  @Get('informes/exportar')
  @Permiso('contabilidad:ver')
  @Alcance('admin')
  async exportar(@Query() query: unknown, @Res({ passthrough: true }) res: Response) {
    const d = validar(esquemaExportarInforme, query);
    const xlsx = await this.contabilidad.exportar(d.emisorId, d.informe, d.desde, d.hasta);
    res.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(xlsx, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="${d.informe}-${d.desde}-${d.hasta}.xlsx"`,
    });
  }

  /** `?emisorId=&anio=`: el balance de 8 columnas con códigos SII para la DJ 1847 (ADR-035). */
  @Get('dj1847')
  @Permiso('contabilidad:ver')
  @Alcance('admin')
  dj1847(@Query() query: unknown) {
    const d = validar(esquemaDj1847, query);
    return this.contabilidad.dj1847(d.emisorId, d.anio);
  }

  @Get('dj1847/exportar')
  @Permiso('contabilidad:ver')
  @Alcance('admin')
  async exportarDj1847(@Query() query: unknown, @Res({ passthrough: true }) res: Response) {
    const d = validar(esquemaDj1847, query);
    const xlsx = await this.contabilidad.exportarDj1847(d.emisorId, d.anio);
    res.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(xlsx, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="dj1847-${d.anio}.xlsx"`,
    });
  }

  @Get('cierres')
  @Permiso('contabilidad:ver')
  @Alcance('admin')
  cierres(@Query() query: unknown) {
    return this.contabilidad.cierres(validar(esquemaEmisorContable, query).emisorId);
  }

  /** `{ emisorId, hasta }`: contabiliza lo pendiente y cierra el periodo hasta esa fecha. */
  @Post('cierres')
  @Permiso('contabilidad:sensible')
  @Alcance('admin')
  cerrar(@Body() cuerpo: unknown) {
    const d = validar(esquemaCerrarPeriodo, cuerpo);
    return this.contabilidad.cerrar(d.emisorId, d.hasta);
  }

  /** `{ emisorId }`: reabre el último cierre. */
  @Post('cierres/reabrir')
  @Permiso('contabilidad:sensible')
  @Alcance('admin')
  @HttpCode(200)
  reabrir(@Body() cuerpo: unknown) {
    return this.contabilidad.reabrir(validar(esquemaEmisorContable, cuerpo).emisorId);
  }

  /** `{ emisorId, anio }`: asiento de cierre, apertura del año siguiente y cierre del periodo. */
  @Post('cierres/anual')
  @Permiso('contabilidad:sensible')
  @Alcance('admin')
  cierreAnual(@Body() cuerpo: unknown) {
    const d = validar(esquemaCierreAnual, cuerpo);
    return this.contabilidad.cierreAnual(d.emisorId, d.anio);
  }
}
