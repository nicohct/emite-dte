import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { esquemaPaginacion } from '../comun/paginacion';
import { validar } from '../comun/validacion';
import {
  esquemaClaveIa,
  esquemaConsultaConsumoIa,
  esquemaFiltroUsosIa,
  esquemaLimitesIa,
  esquemaProveedorIa,
} from './ia.schemas';
import { IaService } from './ia.service';
import { Permiso } from '../auth/decoradores';
import { exigirTodo } from '../auth/escalada';

const esquemaParamProveedor = z.object({ proveedor: esquemaProveedorIa });

/**
 * Configuración y consumo de la IA (ADR-029). Las claves y los límites son de toda la instalación:
 * sólo los cambia un Administrador que ve todas las empresas.
 */
@Controller('ia')
export class IaController {
  constructor(private readonly ia: IaService) {}

  /** Claves por proveedor (sólo prefijos), límites, funciones con su disponibilidad y el mes en curso. */
  @Get()
  @Permiso('administracion:ver')
  estado() {
    return this.ia.estado();
  }

  /** `?mes=AAAA-MM`: gasto por día, función, modelo y emisor. */
  @Get('consumo')
  @Permiso('administracion:ver')
  consumo(@Query() query: Record<string, string>) {
    return this.ia.consumo(validar(esquemaConsultaConsumoIa, query).mes);
  }

  /** `?funcion=&emisorId=&mes=&limit=&cursor=`: cada llamada, de la más reciente a la más antigua. */
  @Get('usos')
  @Permiso('administracion:ver')
  usos(@Query() query: Record<string, string>) {
    return this.ia.usos(validar(esquemaFiltroUsosIa, query), validar(esquemaPaginacion, query));
  }

  @Put('limites')
  @Permiso('administracion:modificar')
  guardarLimites(@Body() cuerpo: unknown) {
    exigirTodo();
    return this.ia.guardarLimites(validar(esquemaLimitesIa, cuerpo));
  }

  @Put('claves/:proveedor')
  @Permiso('administracion:modificar')
  guardarClave(@Param('proveedor') proveedor: string, @Body() cuerpo: unknown) {
    exigirTodo();
    const p = validar(esquemaParamProveedor, { proveedor }).proveedor;
    return this.ia.guardarClave(p, validar(esquemaClaveIa, cuerpo));
  }

  @Delete('claves/:proveedor')
  @Permiso('administracion:modificar')
  @HttpCode(204)
  async quitarClave(@Param('proveedor') proveedor: string): Promise<void> {
    exigirTodo();
    await this.ia.quitarClave(validar(esquemaParamProveedor, { proveedor }).proveedor);
  }

  @Post('claves/:proveedor/verificar')
  @Permiso('administracion:modificar')
  @HttpCode(200)
  verificarClave(@Param('proveedor') proveedor: string) {
    exigirTodo();
    return this.ia.verificarClave(validar(esquemaParamProveedor, { proveedor }).proveedor);
  }
}
