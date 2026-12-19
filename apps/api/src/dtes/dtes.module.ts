import { Module } from '@nestjs/common';
import { DocumentosModule } from '../documentos/documentos.module';
import { EmisoresModule } from '../emisores/emisores.module';
import { EmpresasModule } from '../empresas/empresas.module';
import { FoliosModule } from '../folios/folios.module';
import { InventarioModule } from '../inventario/inventario.module';
import { ProductosModule } from '../productos/productos.module';
import { WebhooksModule } from '../webhooks/webhooks.module';
import { DtesController } from './dtes.controller';
import { DtesService } from './dtes.service';
import { IdempotenciaService } from './idempotencia';

@Module({
  imports: [
    EmisoresModule,
    DocumentosModule,
    FoliosModule,
    EmpresasModule,
    ProductosModule,
    InventarioModule,
    WebhooksModule,
  ],
  exports: [DtesService],
  controllers: [DtesController],
  providers: [DtesService, IdempotenciaService],
})
export class DtesModule {}
