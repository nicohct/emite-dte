import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module';
import { CotizacionesModule } from './cotizaciones/cotizaciones.module';
import { OrdenesCompraModule } from './ordenes-compra/ordenes-compra.module';
import { ComunModule } from './comun/comun.module';
import { ConectorModule } from './conector/conector.module';
import { DocumentosModule } from './documentos/documentos.module';
import { DtesModule } from './dtes/dtes.module';
import { EmisoresModule } from './emisores/emisores.module';
import { EmpresasModule } from './empresas/empresas.module';
import { EnviosModule } from './envios/envios.module';
import { FoliosModule } from './folios/folios.module';
import { GastosModule } from './gastos/gastos.module';
import { IaModule } from './ia/ia.module';
import { ImportacionModule } from './importacion/importacion.module';
import { ImportacionesModule } from './importaciones/importaciones.module';
import { InventarioModule } from './inventario/inventario.module';
import { ProductosModule } from './productos/productos.module';
import { PuestaEnMarchaModule } from './puesta-en-marcha/puesta-en-marcha.module';
import { RecepcionModule } from './recepcion/recepcion.module';
import { RegistroModule } from './registro/registro.module';
import { ReportesModule } from './reportes/reportes.module';
import { SaludModule } from './salud/salud.module';
import { SiiModule } from './sii/sii.module';
import { SinXmlModule } from './sin-xml/sin-xml.module';
import { WebhooksModule } from './webhooks/webhooks.module';

@Module({
  imports: [
    ComunModule,
    AuthModule,
    SaludModule,
    PuestaEnMarchaModule,
    EmisoresModule,
    FoliosModule,
    EmpresasModule,
    ProductosModule,
    InventarioModule,
    GastosModule,
    IaModule,
    ImportacionesModule,
    DtesModule,
    ImportacionModule,
    SinXmlModule,
    RecepcionModule,
    RegistroModule,
    ReportesModule,
    SiiModule,
    EnviosModule,
    DocumentosModule,
    WebhooksModule,
    CotizacionesModule,
    OrdenesCompraModule,
    ConectorModule,
  ],
})
export class AppModule {}
