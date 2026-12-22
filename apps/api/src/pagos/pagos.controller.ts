import { Body, Controller, Get, HttpCode, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { Alcance, Permiso } from '../auth/decoradores';
import { esquemaPaginacion } from '../comun/paginacion';
import { validar } from '../comun/validacion';
import {
  esquemaAnulacion,
  esquemaAntiguedad,
  esquemaConfigPagos,
  esquemaEnviarEstadoCuenta,
  esquemaEstadoCuenta,
  esquemaRecordatorios,
  esquemaCuenta,
  esquemaEdicionCuenta,
  esquemaEmisorQuery,
  esquemaFiltroDocumentos,
  esquemaFiltroPagos,
  esquemaMarcarPagadas,
  esquemaPago,
} from './pagos.schemas';
import { PagosService } from './pagos.service';

/** Cuentas de tesorería (caja y bancos). */
@Controller('tesoreria/cuentas')
export class CuentasController {
  constructor(private readonly pagos: PagosService) {}

  /** `?emisorId=`: cuentas con su saldo. */
  @Get()
  @Permiso('finanzas:ver')
  @Alcance('dte:leer')
  listar(@Query() query: unknown) {
    return this.pagos.cuentas(validar(esquemaEmisorQuery, query).emisorId);
  }

  @Post()
  @Permiso('finanzas:crear')
  @Alcance('dte:emitir')
  crear(@Body() cuerpo: unknown) {
    return this.pagos.crearCuenta(validar(esquemaCuenta, cuerpo));
  }

  @Patch(':id')
  @Permiso('finanzas:modificar')
  @Alcance('dte:emitir')
  actualizar(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.pagos.actualizarCuenta(id, validar(esquemaEdicionCuenta, cuerpo));
  }
}

/** Cobros de facturas emitidas y pagos de facturas recibidas. */
@Controller('pagos')
export class PagosController {
  constructor(private readonly pagos: PagosService) {}

  /** `?emisorId=&sentido=&cuentaId=&empresaId=&desde=&hasta=&anulados=&limit=&cursor=` */
  @Get()
  @Permiso('finanzas:ver')
  @Alcance('dte:leer')
  listar(@Query() query: Record<string, string>) {
    return this.pagos.listar(validar(esquemaFiltroPagos, query), validar(esquemaPaginacion, query));
  }

  /** `?emisorId=&sentido=cobro|pago&estado=&empresaId=&q=&desde=&hasta=`: documentos con su saldo. */
  @Get('documentos')
  @Permiso('finanzas:ver')
  @Alcance('dte:leer')
  documentos(@Query() query: unknown) {
    return this.pagos.documentos(validar(esquemaFiltroDocumentos, query));
  }

  @Get('config')
  @Permiso('finanzas:ver')
  @Alcance('dte:leer')
  config(@Query() query: unknown) {
    return this.pagos.config(validar(esquemaEmisorQuery, query).emisorId);
  }

  /** `{ emisorId, pagosDesde }`: lo emitido o recibido antes se da por pagado. */
  @Put('config')
  @Permiso('finanzas:modificar')
  @Alcance('dte:emitir')
  guardarConfig(@Body() cuerpo: unknown) {
    return this.pagos.guardarConfig(validar(esquemaConfigPagos, cuerpo));
  }

  /** `?sentido=cobro|pago`: lo abierto por contraparte en tramos de 0-30, 31-60, 61-90 y más de 90 días vencido. */
  @Get('antiguedad')
  @Permiso('finanzas:ver')
  @Alcance('dte:leer')
  antiguedad(@Query() query: unknown) {
    const d = validar(esquemaAntiguedad, query);
    return this.pagos.antiguedad(d.emisorId, d.sentido);
  }

  /** `?empresaId=&sentido=cobro|pago`: documentos abiertos, últimos pagos y correos sugeridos. */
  @Get('estado-cuenta')
  @Permiso('finanzas:ver')
  @Alcance('dte:leer')
  estadoCuenta(@Query() query: unknown) {
    const d = validar(esquemaEstadoCuenta, query);
    return this.pagos.estadoCuenta(d.emisorId, d.empresaId, d.sentido);
  }

  /** `{ emisorId, empresaId, para? }`: encola el estado de cuenta por correo al cliente. */
  @Post('estado-cuenta/enviar')
  @Permiso('finanzas:modificar')
  @Alcance('dte:emitir')
  @HttpCode(202)
  enviarEstadoCuenta(@Body() cuerpo: unknown) {
    return this.pagos.enviarEstadoCuenta(validar(esquemaEnviarEstadoCuenta, cuerpo));
  }

  /** `{ emisorId, empresaIds?, simular }`: un recordatorio por cliente con algo vencido. */
  @Post('recordatorios')
  @Permiso('finanzas:modificar')
  @Alcance('dte:emitir')
  @HttpCode(200)
  recordatorios(@Body() cuerpo: unknown) {
    return this.pagos.recordatorios(validar(esquemaRecordatorios, cuerpo));
  }

  /** Registra un cobro o un pago repartido entre documentos. */
  @Post()
  @Permiso('finanzas:sensible')
  @Alcance('admin')
  registrar(@Body() cuerpo: unknown) {
    return this.pagos.registrar(validar(esquemaPago, cuerpo));
  }

  /** El saldo completo de varios documentos como pagado: un pago por documento. */
  @Post('marcar-pagadas')
  @Permiso('finanzas:sensible')
  @HttpCode(200)
  @Alcance('admin')
  marcarPagadas(@Body() cuerpo: unknown) {
    return this.pagos.marcarPagadas(validar(esquemaMarcarPagadas, cuerpo));
  }

  /** `{ motivo }`: el pago deja de contar; queda en el historial. */
  @Post(':id/anular')
  @Permiso('finanzas:sensible')
  @HttpCode(200)
  @Alcance('admin')
  anular(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.pagos.anular(id, validar(esquemaAnulacion, cuerpo).motivo);
  }
}
