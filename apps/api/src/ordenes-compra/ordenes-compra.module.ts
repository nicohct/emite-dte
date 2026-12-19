import { Module } from '@nestjs/common';
import { DocumentosModule } from '../documentos/documentos.module';
import { EmpresasModule } from '../empresas/empresas.module';
import { InventarioModule } from '../inventario/inventario.module';
import { ProductosModule } from '../productos/productos.module';
import { OrdenesCompraController } from './ordenes-compra.controller';
import { OrdenesCompraService } from './ordenes-compra.service';

/** Órdenes de compra a proveedores: numeración propia, recepciones y vínculo con Recibidos (ADR-026). */
@Module({
  imports: [EmpresasModule, ProductosModule, DocumentosModule, InventarioModule],
  controllers: [OrdenesCompraController],
  providers: [OrdenesCompraService],
  exports: [OrdenesCompraService],
})
export class OrdenesCompraModule {}
