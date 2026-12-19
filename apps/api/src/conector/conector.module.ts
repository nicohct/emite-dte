import { Module } from '@nestjs/common';
import { ConectorController } from './conector.controller';

@Module({
  controllers: [ConectorController],
})
export class ConectorModule {}
