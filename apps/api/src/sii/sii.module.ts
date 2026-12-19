import { Module } from '@nestjs/common';
import { EmisoresModule } from '../emisores/emisores.module';
import { EmpresasModule } from '../empresas/empresas.module';
import { FoliosModule } from '../folios/folios.module';
import { IaModule } from '../ia/ia.module';
import { ImportacionModule } from '../importacion/importacion.module';
import { RecepcionModule } from '../recepcion/recepcion.module';
import { RegistroModule } from '../registro/registro.module';
import { ContribuyentesService } from './contribuyentes.service';
import { SiiController } from './sii.controller';
import { SiiService } from './sii.service';
import { TimbrajeService } from './timbraje.service';

@Module({
  imports: [
    EmisoresModule,
    EmpresasModule,
    FoliosModule,
    IaModule,
    ImportacionModule,
    RecepcionModule,
    RegistroModule,
  ],
  controllers: [SiiController],
  providers: [SiiService, ContribuyentesService, TimbrajeService],
})
export class SiiModule {}
