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

const esquemaParamProveedor = z.object({ proveedor: esquemaProveedorIa });

/** Configuración y consumo de la IA (ADR-029). Sólo administradores: sin `@Alcance`, el guard exige `admin`. */
@Controller('ia')
export class IaController {
  constructor(private readonly ia: IaService) {}

  /** Claves por proveedor (sólo prefijos), límites, funciones con su disponibilidad y el mes en curso. */
  @Get()
  estado() {
    return this.ia.estado();
  }

  /** `?mes=AAAA-MM`: gasto por día, función, modelo y emisor. */
  @Get('consumo')
  consumo(@Query() query: Record<string, string>) {
    return this.ia.consumo(validar(esquemaConsultaConsumoIa, query).mes);
  }

  /** `?funcion=&emisorId=&mes=&limit=&cursor=`: cada llamada, de la más reciente a la más antigua. */
  @Get('usos')
  usos(@Query() query: Record<string, string>) {
    return this.ia.usos(validar(esquemaFiltroUsosIa, query), validar(esquemaPaginacion, query));
  }

  @Put('limites')
  guardarLimites(@Body() cuerpo: unknown) {
    return this.ia.guardarLimites(validar(esquemaLimitesIa, cuerpo));
  }

  @Put('claves/:proveedor')
  guardarClave(@Param('proveedor') proveedor: string, @Body() cuerpo: unknown) {
    const p = validar(esquemaParamProveedor, { proveedor }).proveedor;
    return this.ia.guardarClave(p, validar(esquemaClaveIa, cuerpo));
  }

  @Delete('claves/:proveedor')
  @HttpCode(204)
  async quitarClave(@Param('proveedor') proveedor: string): Promise<void> {
    await this.ia.quitarClave(validar(esquemaParamProveedor, { proveedor }).proveedor);
  }

  @Post('claves/:proveedor/verificar')
  @HttpCode(200)
  verificarClave(@Param('proveedor') proveedor: string) {
    return this.ia.verificarClave(validar(esquemaParamProveedor, { proveedor }).proveedor);
  }
}
