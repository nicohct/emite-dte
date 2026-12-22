import { Module } from '@nestjs/common';
import { EmisoresModule } from '../emisores/emisores.module';
import { PagosModule } from '../pagos/pagos.module';
import { RegistroModule } from '../registro/registro.module';
import { FlujoController } from './flujo.controller';
import { FlujoService } from './flujo.service';

@Module({
  imports: [EmisoresModule, PagosModule, RegistroModule],
  controllers: [FlujoController],
  providers: [FlujoService],
})
export class FlujoModule {}
