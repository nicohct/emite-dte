import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { Alcance, Permiso } from '../auth/decoradores';
import { validar } from '../comun/validacion';
import { esquemaConsultaReporte } from './reportes.schemas';
import { ReportesService } from './reportes.service';

const esquemaAnio = esquemaConsultaReporte.pick({ anio: true });

/** Panel de ventas y fichas de cliente y producto (ADR-022, fase 6). */
@Controller('reportes')
export class ReportesController {
  constructor(private readonly reportes: ReportesService) {}

  @Get('panel')
  @Permiso('ventas:ver')
  @Alcance('dte:leer')
  panel(@Query() query: unknown) {
    const q = validar(esquemaConsultaReporte, query);
    return this.reportes.panel(q.emisorId, q.anio, q.periodo);
  }

  @Get('clientes/:id')
  @Permiso('ventas:ver')
  @Alcance('dte:leer')
  cliente(@Param('id', ParseUUIDPipe) id: string, @Query() query: unknown) {
    return this.reportes.fichaCliente(id, validar(esquemaAnio, query).anio);
  }

  @Get('productos/:id')
  @Permiso('ventas:ver', 'inventario:ver')
  @Alcance('dte:leer')
  producto(@Param('id', ParseUUIDPipe) id: string, @Query() query: unknown) {
    return this.reportes.fichaProducto(id, validar(esquemaAnio, query).anio);
  }
}
