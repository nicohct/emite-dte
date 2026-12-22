import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { Alcance, Permiso } from '../auth/decoradores';
import { validar } from '../comun/validacion';
import {
  esquemaCertificado,
  esquemaEmisor,
  esquemaEmisorParcial,
  esquemaUnidadSii,
} from './emisores.schemas';
import { EmisoresService } from './emisores.service';

@Controller('emisores')
export class EmisoresController {
  constructor(private readonly emisores: EmisoresService) {}

  @Get()
  @Permiso('configuracion:ver')
  @Alcance('dte:leer')
  listar() {
    return this.emisores.listar();
  }

  /** Unidad del SII sugerida para una comuna (antes de `:id`, que la tomaría como un id). */
  @Get('unidad-sii')
  @Permiso('configuracion:ver')
  @Alcance('dte:leer')
  unidadSii(@Query() consulta: unknown) {
    return this.emisores.unidadSii(validar(esquemaUnidadSii, consulta).comuna);
  }

  @Get(':id')
  @Permiso('configuracion:ver')
  @Alcance('dte:leer')
  obtener(@Param('id') id: string) {
    return this.emisores.obtener(id);
  }

  @Post()
  @Permiso('administracion:crear')
  crear(@Body() cuerpo: unknown) {
    return this.emisores.crear(validar(esquemaEmisor, cuerpo));
  }

  @Patch(':id')
  @Permiso('configuracion:modificar')
  actualizar(@Param('id') id: string, @Body() cuerpo: unknown) {
    return this.emisores.actualizar(id, validar(esquemaEmisorParcial, cuerpo));
  }

  @Post(':id/certificados')
  @Permiso('configuracion:sensible')
  cargarCertificado(@Param('id') id: string, @Body() cuerpo: unknown) {
    const datos = validar(esquemaCertificado, cuerpo);
    return this.emisores.cargarCertificado(id, Buffer.from(datos.pfxBase64, 'base64'), datos.clave);
  }

  @Get(':id/certificados')
  @Permiso('configuracion:ver')
  @Alcance('dte:leer')
  listarCertificados(@Param('id') id: string) {
    return this.emisores.listarCertificados(id);
  }
}
