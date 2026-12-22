import { Controller, Get, Query, Res, StreamableFile } from '@nestjs/common';
import type { Response } from 'express';
import { Alcance, Permiso } from '../auth/decoradores';
import { validar } from '../comun/validacion';
import {
  esquemaExportarContador,
  esquemaProyeccion,
  esquemaReal,
  esquemaResumen,
} from './flujo.schemas';
import { FlujoService } from './flujo.service';

@Controller('flujo')
export class FlujoController {
  constructor(private readonly flujo: FlujoService) {}

  /** `?meses=12`: lo cobrado, pagado y gastado por mes. */
  @Get('real')
  @Permiso('finanzas:ver')
  @Alcance('dte:leer')
  real(@Query() query: unknown) {
    const d = validar(esquemaReal, query);
    return this.flujo.real(d.emisorId, d.meses);
  }

  /** `?semanas=12`: saldo proyectado por semana. */
  @Get('proyeccion')
  @Permiso('finanzas:ver')
  @Alcance('dte:leer')
  proyeccion(@Query() query: unknown) {
    const d = validar(esquemaProyeccion, query);
    return this.flujo.proyeccion(d.emisorId, d.semanas);
  }

  /** «Esto tienes». */
  @Get('resumen')
  @Permiso('finanzas:ver')
  @Alcance('dte:leer')
  resumen(@Query() query: unknown) {
    return this.flujo.resumen(validar(esquemaResumen, query).emisorId);
  }

  /** `?periodo=AAAA-MM`: Excel con cobros, pagos, gastos y lo abierto, para el contador. */
  @Get('exportar-contador')
  @Permiso('finanzas:ver')
  @Alcance('dte:leer')
  async exportarContador(@Query() query: unknown, @Res({ passthrough: true }) res: Response) {
    const d = validar(esquemaExportarContador, query);
    const xlsx = await this.flujo.exportarContador(d.emisorId, d.periodo);
    res.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(xlsx, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="finanzas-${d.periodo}.xlsx"`,
    });
  }
}
