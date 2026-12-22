import { Body, Controller, Delete, Get, Global, HttpCode, Module, Post, Put } from '@nestjs/common';
import { Permiso } from '../auth/decoradores';
import { exigirTodo } from '../auth/escalada';
import { validar } from '../comun/validacion';
import {
  CorreoSalidaService,
  esquemaCorreoSalida,
  esquemaPruebaCorreo,
} from './correo-salida.service';

/**
 * Correo de salida de toda la instalación. Sólo un Administrador que ve todas las empresas: el
 * servidor manda los correos de todas y su contraseña es un secreto de la instalación.
 */
@Controller('correo-salida')
export class CorreoSalidaController {
  constructor(private readonly correo: CorreoSalidaService) {}

  @Get()
  @Permiso('administracion:ver')
  estado() {
    exigirTodo();
    return this.correo.estado();
  }

  @Put()
  @Permiso('administracion:modificar')
  guardar(@Body() cuerpo: unknown) {
    exigirTodo();
    return this.correo.guardar(validar(esquemaCorreoSalida, cuerpo));
  }

  @Delete()
  @Permiso('administracion:modificar')
  quitar() {
    exigirTodo();
    return this.correo.quitar();
  }

  @Post('prueba')
  @Permiso('administracion:modificar')
  @HttpCode(200)
  probar(@Body() cuerpo: unknown) {
    exigirTodo();
    return this.correo.probar(validar(esquemaPruebaCorreo, cuerpo ?? {}).para);
  }
}

@Global()
@Module({
  controllers: [CorreoSalidaController],
  providers: [CorreoSalidaService],
  exports: [CorreoSalidaService],
})
export class CorreoModule {}
