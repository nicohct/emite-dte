import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { Alcance, Permiso } from '../auth/decoradores';
import { validar } from '../comun/validacion';
import { esquemaCaf } from '../emisores/emisores.schemas';
import { esquemaAnulacion, esquemaContinuidadQuery } from './folios.schemas';
import { FoliosService } from './folios.service';

@Controller('emisores/:emisorId')
export class FoliosController {
  constructor(private readonly folios: FoliosService) {}

  @Post('caf')
  @Permiso('configuracion:sensible')
  cargarCaf(@Param('emisorId') emisorId: string, @Body() cuerpo: unknown) {
    const datos = validar(esquemaCaf, cuerpo);
    return this.folios.cargarCaf(emisorId, datos.xml, datos.folioInicial);
  }

  @Get('folios')
  @Permiso('configuracion:ver')
  @Alcance('dte:leer')
  resumen(@Param('emisorId') emisorId: string) {
    return this.folios.resumen(emisorId);
  }

  /** Folios faltantes por tipo, con los documentos vecinos y lo anulado en el SII. */
  @Get('folios/continuidad')
  @Permiso('configuracion:ver')
  @Alcance('dte:leer')
  continuidad(@Param('emisorId') emisorId: string, @Query() query: unknown) {
    return this.folios.continuidad(emisorId, validar(esquemaContinuidadQuery, query));
  }

  /** Registra un rango ya anulado en sii.cl (sólo admin): la emisión no lo usará. */
  @Post('folios/anulados')
  @Permiso('configuracion:sensible')
  anular(@Param('emisorId') emisorId: string, @Body() cuerpo: unknown) {
    return this.folios.anular(emisorId, validar(esquemaAnulacion, cuerpo));
  }

  @Delete('folios/anulados/:loteId')
  @Permiso('configuracion:sensible')
  @HttpCode(204)
  async quitarAnulacion(
    @Param('emisorId') emisorId: string,
    @Param('loteId', ParseUUIDPipe) loteId: string,
  ): Promise<void> {
    await this.folios.quitarAnulacion(emisorId, loteId);
  }
}
