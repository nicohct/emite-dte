import { Injectable } from '@nestjs/common';
import { cargarConfig, type Config } from '../config';

/** Configuración validada del proceso. En archivo propio para evitar importaciones circulares con el guard. */
@Injectable()
export class ConfigService {
  readonly valores: Config = cargarConfig();
}
