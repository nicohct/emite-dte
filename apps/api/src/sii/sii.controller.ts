import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { Alcance, Permiso } from '../auth/decoradores';
import { validar } from '../comun/validacion';
import { ContribuyentesService } from './contribuyentes.service';
import {
  esquemaAutocompletar,
  esquemaConsultaEmisorSii,
  esquemaConsultaFoliosSii,
  esquemaTareaAnulacion,
  esquemaTareaCasillas,
  esquemaTareaRegistro,
  esquemaTareaRespaldo,
  esquemaTareaTimbraje,
} from './sii.schemas';
import { SiiService } from './sii.service';
import { TimbrajeService } from './timbraje.service';

/** Portal del SII con el certificado digital (ADR-017). Sin `@Alcance`: sólo administradores. */
@Controller()
export class SiiController {
  constructor(
    private readonly sii: SiiService,
    private readonly contribuyentes: ContribuyentesService,
    private readonly timbraje: TimbrajeService,
  ) {}

  /**
   * Autocompletado por RUT (ADR-027): la ficha registrada, o lo que dicen los documentos recibidos
   * y emitidos, la ficha del SII y, con `externo=true`, el proveedor configurado.
   */
  @Get('emisores/:emisorId/contribuyentes/:rut')
  @Permiso('ventas:crear', 'compras:crear')
  @Alcance('catalogo:escribir')
  autocompletar(
    @Param('emisorId') emisorId: string,
    @Param('rut') rut: string,
    @Query() query: Record<string, string>,
  ) {
    const p = validar(esquemaAutocompletar, { ...query, emisorId, rut });
    return this.contribuyentes.autocompletar(p.emisorId, p.rut, {
      sii: p.sii === 'true',
      externo: p.externo === 'true',
    });
  }

  /** Datos del contribuyente y resolución según el SII, para crear el emisor desde la interfaz. */
  @Post('emisores/consultar-sii')
  @Permiso('administracion:crear')
  consultarEmisor(@Body() cuerpo: unknown) {
    return this.sii.consultarEmisor(validar(esquemaConsultaEmisorSii, cuerpo));
  }

  /** «Traer desde el SII»: el worker descarga el respaldo del sistema gratuito en segundo plano. */
  @Post('emisores/:emisorId/tareas-sii/respaldo')
  @Permiso('administracion:modificar')
  crearRespaldo(@Param('emisorId') emisorId: string, @Body() cuerpo: unknown) {
    return this.sii.crearRespaldo(emisorId, validar(esquemaTareaRespaldo, cuerpo));
  }

  /** Casilla de intercambio de los clientes según el SII (todos o los de la lista). */
  @Post('emisores/:emisorId/tareas-sii/casillas')
  @Permiso('ventas:modificar', 'compras:modificar')
  @Alcance('catalogo:escribir')
  crearCasillas(@Param('emisorId') emisorId: string, @Body() cuerpo: unknown) {
    return this.sii.crearCasillas(emisorId, validar(esquemaTareaCasillas, cuerpo ?? {}));
  }

  /** Totales oficiales del Registro de Compras y Ventas por mes y estado (ADR-024). */
  @Post('emisores/:emisorId/tareas-sii/registro')
  @Permiso('finanzas:sensible')
  crearRegistro(@Param('emisorId') emisorId: string, @Body() cuerpo: unknown) {
    return this.sii.crearRegistro(emisorId, validar(esquemaTareaRegistro, cuerpo));
  }

  /** Tope de timbraje y rangos sin usar según el SII, con lo que se puede anular (ADR-028). */
  @Get('emisores/:emisorId/folios/sii')
  @Permiso('configuracion:sensible')
  consultarFolios(@Param('emisorId') emisorId: string, @Query() query: unknown) {
    return this.timbraje.consultar(emisorId, validar(esquemaConsultaFoliosSii, query).tipoDte);
  }

  /** Pedir un CAF al SII, o recuperar el que autorizó una solicitud fallida (ADR-028). */
  @Post('emisores/:emisorId/tareas-sii/timbraje')
  @Permiso('configuracion:sensible')
  crearTimbraje(@Param('emisorId') emisorId: string, @Body() cuerpo: unknown) {
    return this.sii.crearTimbraje(emisorId, validar(esquemaTareaTimbraje, cuerpo));
  }

  /** Anular en el SII un tramo de folios sin usar; lo anulado queda registrado (ADR-028). */
  @Post('emisores/:emisorId/tareas-sii/anulacion')
  @Permiso('configuracion:sensible')
  crearAnulacion(@Param('emisorId') emisorId: string, @Body() cuerpo: unknown) {
    return this.sii.crearAnulacion(emisorId, validar(esquemaTareaAnulacion, cuerpo));
  }

  @Get('emisores/:emisorId/tareas-sii')
  @Permiso('ventas:ver', 'compras:ver', 'finanzas:ver', 'configuracion:ver')
  @Alcance('catalogo:leer')
  listar(@Param('emisorId') emisorId: string) {
    return this.sii.listar(emisorId);
  }

  @Get('tareas-sii/:id')
  @Permiso('ventas:ver', 'compras:ver', 'finanzas:ver', 'configuracion:ver')
  @Alcance('catalogo:leer')
  obtener(@Param('id') id: string) {
    return this.sii.obtener(id);
  }
}
