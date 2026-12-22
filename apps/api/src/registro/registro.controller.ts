import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { Alcance, Permiso } from '../auth/decoradores';
import { validar } from '../comun/validacion';
import {
  esquemaCargaRcv,
  esquemaConfigIva,
  esquemaEmisorQuery,
  esquemaExportarRcv,
  esquemaF29,
  esquemaFiltroRcvDocumentos,
  esquemaPeriodo,
} from './registro.schemas';
import { RegistroService } from './registro.service';

const esquemaParamPeriodo = z.object({ periodo: esquemaPeriodo });
const periodoDe = (periodo: string): string => validar(esquemaParamPeriodo, { periodo }).periodo;

/** Registro de Compras y Ventas del SII e IVA del F29 (ADR-024). Las rutas fijas van antes de `:periodo`. */
@Controller('registro')
export class RegistroController {
  constructor(private readonly registro: RegistroService) {}

  @Get('periodos')
  @Permiso('finanzas:ver')
  @Alcance('dte:leer')
  periodos(@Query() query: unknown) {
    return this.registro.periodos(validar(esquemaEmisorQuery, query).emisorId);
  }

  @Get('config')
  @Permiso('finanzas:ver')
  @Alcance('dte:leer')
  config(@Query() query: unknown) {
    return this.registro.configIva(validar(esquemaEmisorQuery, query).emisorId);
  }

  @Put('config')
  @Permiso('finanzas:modificar')
  @Alcance('dte:emitir')
  guardarConfig(@Body() cuerpo: unknown) {
    return this.registro.guardarConfigIva(validar(esquemaConfigIva, cuerpo));
  }

  /** Subir los CSV de «Descargar Detalles» del RCV (ventas por mes; compras por estado). */
  @Post('cargar')
  @Permiso('finanzas:crear')
  @Alcance('dte:emitir')
  cargar(@Body() cuerpo: unknown) {
    return this.registro.cargar(validar(esquemaCargaRcv, cuerpo));
  }

  @Get(':periodo')
  @Permiso('finanzas:ver')
  @Alcance('dte:leer')
  obtener(@Param('periodo') periodo: string, @Query() query: unknown) {
    return this.registro.obtenerPeriodo(
      validar(esquemaEmisorQuery, query).emisorId,
      periodoDe(periodo),
    );
  }

  @Get(':periodo/documentos')
  @Permiso('finanzas:ver')
  @Alcance('dte:leer')
  documentos(@Param('periodo') periodo: string, @Query() query: unknown) {
    return this.registro.documentos(
      validar(esquemaFiltroRcvDocumentos, { ...(query as object), periodo: periodoDe(periodo) }),
    );
  }

  /** Asistente «Cerrar mes»: estado de cada paso del cierre del período. */
  @Get(':periodo/cierre')
  @Permiso('finanzas:ver')
  @Alcance('dte:leer')
  cierre(@Param('periodo') periodo: string, @Query() query: unknown) {
    return this.registro.cierre(validar(esquemaEmisorQuery, query).emisorId, periodoDe(periodo));
  }

  @Get(':periodo/iva')
  @Permiso('finanzas:ver')
  @Alcance('dte:leer')
  iva(@Param('periodo') periodo: string, @Query() query: unknown) {
    return this.registro.iva(validar(esquemaEmisorQuery, query).emisorId, periodoDe(periodo));
  }

  @Get(':periodo/exportar')
  @Permiso('finanzas:ver')
  @Alcance('dte:leer')
  async exportar(
    @Param('periodo') periodo: string,
    @Query() query: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const q = validar(esquemaExportarRcv, query);
    const p = periodoDe(periodo);
    res.setHeader('Cache-Control', 'no-store');
    const sufijo = q.operacion ? `_${q.operacion}` : '';
    if (q.formato === 'xlsx') {
      const xlsx = await this.registro.exportarExcel(q.emisorId, p, q.operacion);
      return new StreamableFile(xlsx, {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        disposition: `attachment; filename="rcv_${p}${sufijo}.xlsx"`,
      });
    }
    const csv = await this.registro.exportarCsv(q.emisorId, p, q.operacion);
    return new StreamableFile(csv, {
      type: 'text/csv; charset=utf-8',
      disposition: `attachment; filename="rcv_${p}${sufijo}.csv"`,
    });
  }

  /** La propuesta de F29 del SII y lo declarado, para comparar y encadenar el remanente. */
  @Put(':periodo/f29')
  @Permiso('finanzas:modificar')
  @Alcance('dte:emitir')
  f29(@Param('periodo') periodo: string, @Body() cuerpo: unknown) {
    return this.registro.guardarF29(periodoDe(periodo), validar(esquemaF29, cuerpo));
  }
}
