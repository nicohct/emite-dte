import { Body, Controller, Post } from '@nestjs/common';
import { validar } from '../comun/validacion';
import { esquemaImportacionDte } from './importacion.schemas';
import { ImportacionService } from './importacion.service';
import { Permiso } from '../auth/decoradores';

/** Historial emitido en otro sistema. Sin `@Alcance`: sólo administradores. */
@Controller('dtes')
export class ImportacionController {
  constructor(private readonly importacion: ImportacionService) {}

  /** `{ emisorId, nombre, contenidoBase64, simular, crearProductos }`: un XML, un sobre o un ZIP. */
  @Post('importar')
  @Permiso('administracion:modificar')
  importar(@Body() cuerpo: unknown) {
    return this.importacion.importar(validar(esquemaImportacionDte, cuerpo));
  }
}
