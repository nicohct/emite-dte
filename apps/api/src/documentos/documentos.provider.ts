import { Injectable } from '@nestjs/common';
import { ConfigService, PrismaService } from '../comun/comun.module';
import { DocumentosService } from './documentos.service';

/** El servicio de documentos (clase sin Nest, compartida con el worker) para los controladores. */
@Injectable()
export class DocumentosProvider {
  readonly servicio: DocumentosService;

  constructor(prisma: PrismaService, config: ConfigService) {
    this.servicio = new DocumentosService(
      prisma.cliente,
      config.valores.GOTENBERG_URL,
      config.valores.FILES_DIR,
    );
  }
}
