import { Module } from '@nestjs/common';
import { EmisoresModule } from '../emisores/emisores.module';
import { RegistroController } from './registro.controller';
import { RegistroService } from './registro.service';

/** Registro de Compras y Ventas del SII e IVA del F29 (ADR-024). */
@Module({
  imports: [EmisoresModule],
  controllers: [RegistroController],
  providers: [RegistroService],
  exports: [RegistroService],
})
export class RegistroModule {}
