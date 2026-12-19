import { Controller, Get } from '@nestjs/common';
import { Publico } from '../auth/decoradores';
import { cargarConfig } from '../config';

export interface RespuestaSalud {
  ok: boolean;
  nombre: string;
  ambiente: string;
  sha: string;
  hora: string;
}

@Controller('salud')
export class SaludController {
  @Get()
  @Publico()
  salud(): RespuestaSalud {
    const config = cargarConfig();
    return {
      ok: true,
      nombre: 'emite-dte',
      ambiente: config.AMBIENTE,
      sha: config.GIT_SHA,
      hora: new Date().toISOString(),
    };
  }
}
