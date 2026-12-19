import { Module } from '@nestjs/common';
import { EmisoresModule } from '../emisores/emisores.module';
import { FoliosController } from './folios.controller';
import { FoliosService } from './folios.service';

@Module({
  imports: [EmisoresModule],
  controllers: [FoliosController],
  providers: [FoliosService],
  exports: [FoliosService],
})
export class FoliosModule {}
