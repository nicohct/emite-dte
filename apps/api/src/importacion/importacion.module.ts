import { Module } from '@nestjs/common';
import { EmisoresModule } from '../emisores/emisores.module';
import { EmpresasModule } from '../empresas/empresas.module';
import { ProductosModule } from '../productos/productos.module';
import { ImportacionController } from './importacion.controller';
import { ImportacionService } from './importacion.service';

@Module({
  imports: [EmisoresModule, EmpresasModule, ProductosModule],
  controllers: [ImportacionController],
  providers: [ImportacionService],
  exports: [ImportacionService],
})
export class ImportacionModule {}
