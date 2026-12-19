import { Module } from '@nestjs/common';
import { EmisoresController } from './emisores.controller';
import { EmisoresService } from './emisores.service';

@Module({
  controllers: [EmisoresController],
  providers: [EmisoresService],
  exports: [EmisoresService],
})
export class EmisoresModule {}
