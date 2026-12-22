import { Module } from '@nestjs/common';
import { BancosController } from './bancos.controller';
import { BancosService } from './bancos.service';
import { ConciliacionService } from './conciliacion.service';
import { GastosModule } from '../gastos/gastos.module';
import { PagosModule } from '../pagos/pagos.module';

@Module({
  imports: [PagosModule, GastosModule],
  controllers: [BancosController],
  providers: [BancosService, ConciliacionService],
  exports: [BancosService],
})
export class BancosModule {}
