import { Module } from '@nestjs/common';
import { EmisoresModule } from '../emisores/emisores.module';
import { CuentasController, PagosController } from './pagos.controller';
import { PagosService } from './pagos.service';

@Module({
  imports: [EmisoresModule],
  controllers: [CuentasController, PagosController],
  providers: [PagosService],
  exports: [PagosService],
})
export class PagosModule {}
