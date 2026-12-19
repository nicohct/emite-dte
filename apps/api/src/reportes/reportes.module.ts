import { Module } from '@nestjs/common';
import { EmisoresModule } from '../emisores/emisores.module';
import { ReportesController } from './reportes.controller';
import { ReportesService } from './reportes.service';

/** Historial e inteligencia de negocios (ADR-022, fase 6). */
@Module({
  imports: [EmisoresModule],
  controllers: [ReportesController],
  providers: [ReportesService],
})
export class ReportesModule {}
