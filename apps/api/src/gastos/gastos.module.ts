import { Module } from '@nestjs/common';
import { GastosController } from './gastos.controller';
import { GastosService } from './gastos.service';

/** Gastos sin DTE (ADR-026): importaciones ahora, egresos en la fase 8. */
@Module({
  controllers: [GastosController],
  providers: [GastosService],
  exports: [GastosService],
})
export class GastosModule {}
