import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { Alcance, Permiso } from '../auth/decoradores';
import { esquemaPaginacion } from '../comun/paginacion';
import { validar } from '../comun/validacion';
import {
  esquemaAplicarReglas,
  esquemaClasificar,
  esquemaConciliar,
  esquemaConectarFintoc,
  esquemaEmisorBancos,
  esquemaSincronizarFintoc,
  esquemaCuadratura,
  esquemaFiltroCartolas,
  esquemaFiltroMovimientos,
  esquemaFiltroSugerencias,
  esquemaImportarCartola,
  esquemaVistaPreviaCartola,
} from './bancos.schemas';
import { BancosService } from './bancos.service';
import { ConciliacionService } from './conciliacion.service';

@Controller('bancos')
export class BancosController {
  constructor(
    private readonly bancos: BancosService,
    private readonly conciliacion: ConciliacionService,
  ) {}

  /** Fuentes automáticas de movimientos en esta instalación (Fintoc, si está activo). */
  @Get('fuentes')
  @Permiso('finanzas:ver')
  @Alcance('dte:leer')
  fuentes() {
    return this.bancos.fuentes();
  }

  /** `{ emisorId, accountId, linkToken }`: conecta la cuenta a Fintoc; el token se guarda cifrado. */
  @Put('cuentas/:id/fintoc')
  @Permiso('finanzas:sensible')
  @Alcance('admin')
  conectarFintoc(@Param('id') id: string, @Body() cuerpo: unknown) {
    const d = validar(esquemaConectarFintoc, cuerpo);
    return this.bancos.conectarFintoc(d.emisorId, id, d.accountId, d.linkToken);
  }

  @Delete('cuentas/:id/fintoc')
  @Permiso('finanzas:sensible')
  @Alcance('admin')
  @HttpCode(204)
  async desconectarFintoc(@Param('id') id: string, @Query() query: unknown): Promise<void> {
    await this.bancos.desconectarFintoc(validar(esquemaEmisorBancos, query).emisorId, id);
  }

  /** `{ emisorId, desde?, hasta?, simular }`: trae los movimientos de Fintoc como una cartola. */
  @Post('cuentas/:id/fintoc/sincronizar')
  @Permiso('finanzas:crear')
  @Alcance('dte:emitir')
  @HttpCode(200)
  sincronizarFintoc(@Param('id') id: string, @Body() cuerpo: unknown) {
    const d = validar(esquemaSincronizarFintoc, cuerpo);
    return this.bancos.sincronizarFintoc(d.emisorId, id, d);
  }

  /** `?cuentaId=`: hasta 5 sugerencias por movimiento pendiente, con su puntaje y motivos. */
  @Get('sugerencias')
  @Permiso('finanzas:ver')
  @Alcance('dte:leer')
  sugerencias(@Query() query: unknown) {
    const d = validar(esquemaFiltroSugerencias, query);
    return this.conciliacion.sugerencias(d.emisorId, d.cuentaId);
  }

  /** Cruza con documentos (crea el cobro o pago) o con un pago ya registrado. */
  @Post('movimientos/:id/conciliar')
  @Permiso('finanzas:sensible')
  @Alcance('admin')
  @HttpCode(200)
  conciliar(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.conciliacion.conciliar(id, validar(esquemaConciliar, cuerpo));
  }

  /** Sin documento: gasto sin DTE, traspaso entre cuentas o ignorado; `recordar` aprende la regla. */
  @Post('movimientos/:id/clasificar')
  // Deja movimientos conciliados: conciliar es «finanzas:sensible» (ADR-033).
  @Permiso('finanzas:sensible')
  @Alcance('admin')
  @HttpCode(200)
  clasificar(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.conciliacion.clasificar(id, validar(esquemaClasificar, cuerpo));
  }

  /** Vuelve a pendiente; anula el pago o borra el gasto o traspaso que creó la conciliación. */
  @Post('movimientos/:id/deshacer')
  @Permiso('finanzas:sensible')
  @Alcance('admin')
  @HttpCode(200)
  deshacer(@Param('id') id: string) {
    return this.conciliacion.deshacer(id);
  }

  @Post('reglas/aplicar')
  // Deja movimientos conciliados: conciliar es «finanzas:sensible» (ADR-033).
  @Permiso('finanzas:sensible')
  @Alcance('admin')
  @HttpCode(200)
  aplicarReglas(@Body() cuerpo: unknown) {
    const d = validar(esquemaAplicarReglas, cuerpo);
    return this.conciliacion.aplicarReglas(d.emisorId, d.cuentaId);
  }

  @Get('reglas')
  @Permiso('finanzas:ver')
  @Alcance('dte:leer')
  reglas(@Query() query: unknown) {
    return this.conciliacion.reglas(validar(esquemaFiltroCartolas, query).emisorId);
  }

  @Delete('reglas/:id')
  @Permiso('finanzas:modificar')
  @Alcance('dte:emitir')
  @HttpCode(204)
  async eliminarRegla(@Param('id') id: string): Promise<void> {
    await this.conciliacion.eliminarRegla(id);
  }

  /** `?cuentaId=`: saldo en la aplicación frente al último que informó el banco. */
  @Get('cuadratura')
  @Permiso('finanzas:ver')
  @Alcance('dte:leer')
  cuadratura(@Query() query: unknown) {
    const d = validar(esquemaCuadratura, query);
    return this.conciliacion.cuadratura(d.emisorId, d.cuentaId);
  }

  /** `{ emisorId, cuentaId, nombre, archivoBase64, simular }`: CSV, Excel o MT940. */
  @Post('cartolas')
  @Permiso('finanzas:crear')
  @Alcance('dte:emitir')
  @HttpCode(200)
  importar(@Body() cuerpo: unknown) {
    return this.bancos.importar(validar(esquemaImportarCartola, cuerpo));
  }

  /** `{ emisorId, cuentaId, nombre, archivoBase64 }`: primeras filas y columnas propuestas. */
  @Post('cartolas/vista-previa')
  @Permiso('finanzas:crear')
  @Alcance('dte:emitir')
  @HttpCode(200)
  vistaPrevia(@Body() cuerpo: unknown) {
    return this.bancos.vistaPrevia(validar(esquemaVistaPreviaCartola, cuerpo));
  }

  /** `?emisorId=`: olvida las columnas de cartola guardadas para la cuenta. */
  @Delete('cuentas/:id/columnas')
  @Permiso('finanzas:modificar')
  @Alcance('dte:emitir')
  @HttpCode(204)
  async olvidarColumnas(@Param('id') id: string, @Query() query: unknown): Promise<void> {
    await this.bancos.olvidarColumnas(validar(esquemaEmisorBancos, query).emisorId, id);
  }

  /** `?emisorId=`: olvida la clave de cartola guardada para la cuenta. */
  @Delete('cuentas/:id/clave-cartola')
  @Permiso('finanzas:modificar')
  @Alcance('dte:emitir')
  @HttpCode(204)
  async olvidarClave(@Param('id') id: string, @Query() query: unknown): Promise<void> {
    await this.bancos.olvidarClave(validar(esquemaEmisorBancos, query).emisorId, id);
  }

  @Get('cartolas')
  @Permiso('finanzas:ver')
  @Alcance('dte:leer')
  cartolas(@Query() query: unknown) {
    const d = validar(esquemaFiltroCartolas, query);
    return this.bancos.cartolas(d.emisorId, d.cuentaId);
  }

  @Delete('cartolas/:id')
  @Permiso('finanzas:modificar')
  @Alcance('dte:emitir')
  @HttpCode(204)
  async eliminar(@Param('id') id: string): Promise<void> {
    await this.bancos.eliminarCartola(id);
  }

  /** `?cuentaId=&cartolaId=&estado=&desde=&hasta=&q=&limit=&cursor=` */
  @Get('movimientos')
  @Permiso('finanzas:ver')
  @Alcance('dte:leer')
  movimientos(@Query() query: Record<string, string>) {
    return this.bancos.movimientos(
      validar(esquemaFiltroMovimientos, query),
      validar(esquemaPaginacion, query),
    );
  }
}
