import { Module } from '@nestjs/common';
import { GastosModule } from '../gastos/gastos.module';
import { InventarioModule } from '../inventario/inventario.module';
import { ImportacionesController } from './importaciones.controller';
import { ImportacionesService } from './importaciones.service';

/** Importaciones con costeo: OC, DIN, gastos prorrateados y ajuste del inventario (ADR-026). */
@Module({
  imports: [GastosModule, InventarioModule],
  controllers: [ImportacionesController],
  providers: [ImportacionesService],
})
export class ImportacionesModule {}
