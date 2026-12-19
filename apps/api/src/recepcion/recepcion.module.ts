import { Module } from '@nestjs/common';
import { EmisoresModule } from '../emisores/emisores.module';
import { RecepcionController } from './recepcion.controller';
import { RecepcionService } from './recepcion.service';

@Module({
  imports: [EmisoresModule],
  controllers: [RecepcionController],
  providers: [RecepcionService],
  exports: [RecepcionService],
})
export class RecepcionModule {}
