import { Module } from '@nestjs/common';
import { DocumentosModule } from '../documentos/documentos.module';
import { DtesModule } from '../dtes/dtes.module';
import { EmisoresModule } from '../emisores/emisores.module';
import { EmpresasModule } from '../empresas/empresas.module';
import { ProductosModule } from '../productos/productos.module';
import { WebhooksModule } from '../webhooks/webhooks.module';
import { CotizacionesController } from './cotizaciones.controller';
import { CotizacionesService } from './cotizaciones.service';

/** Cotizaciones: documentos comerciales no tributarios que se facturan con referencia COT (ADR-023). */
@Module({
  imports: [
    EmisoresModule,
    EmpresasModule,
    ProductosModule,
    DtesModule,
    DocumentosModule,
    WebhooksModule,
  ],
  controllers: [CotizacionesController],
  providers: [CotizacionesService],
  exports: [CotizacionesService],
})
export class CotizacionesModule {}
