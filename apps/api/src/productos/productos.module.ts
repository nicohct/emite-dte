import { Module } from '@nestjs/common';
import { ProductosController } from './productos.controller';
import { ProductosService } from './productos.service';
import { FotosProductoService } from './fotos';

@Module({
  controllers: [ProductosController],
  providers: [ProductosService, FotosProductoService],
  exports: [ProductosService],
})
export class ProductosModule {}
