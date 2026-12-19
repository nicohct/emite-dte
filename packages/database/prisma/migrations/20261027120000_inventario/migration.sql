-- CreateEnum
CREATE TYPE "TipoMovimientoInventario" AS ENUM ('stock_inicial', 'entrada_compra', 'salida_venta', 'ajuste', 'reverso');

-- AlterTable
ALTER TABLE "productos" ADD COLUMN     "controla_stock" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "costo_promedio" DECIMAL(18,6) NOT NULL DEFAULT 0,
ADD COLUMN     "stock" DECIMAL(18,6) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "movimientos_inventario" (
    "id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "producto_id" UUID NOT NULL,
    "fecha" DATE NOT NULL,
    "tipo" "TipoMovimientoInventario" NOT NULL,
    "cantidad" DECIMAL(18,6) NOT NULL,
    "costo_unitario" DECIMAL(18,6) NOT NULL,
    "stock_resultante" DECIMAL(18,6) NOT NULL,
    "costo_resultante" DECIMAL(18,6) NOT NULL,
    "dte_id" UUID,
    "orden_compra_item_id" UUID,
    "recepcion_id" UUID,
    "reverso_de_id" UUID,
    "nota" TEXT,
    "created_by_tipo" "ActorTipo" NOT NULL DEFAULT 'sistema',
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "movimientos_inventario_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "movimientos_inventario_reverso_de_id_key" ON "movimientos_inventario"("reverso_de_id");

-- CreateIndex
CREATE INDEX "movimientos_inventario_producto_id_created_at_idx" ON "movimientos_inventario"("producto_id", "created_at");

-- CreateIndex
CREATE INDEX "movimientos_inventario_dte_id_idx" ON "movimientos_inventario"("dte_id");

-- CreateIndex
CREATE INDEX "movimientos_inventario_recepcion_id_idx" ON "movimientos_inventario"("recepcion_id");

-- AddForeignKey
ALTER TABLE "movimientos_inventario" ADD CONSTRAINT "movimientos_inventario_emisor_id_fkey" FOREIGN KEY ("emisor_id") REFERENCES "emisores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_inventario" ADD CONSTRAINT "movimientos_inventario_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "productos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_inventario" ADD CONSTRAINT "movimientos_inventario_dte_id_fkey" FOREIGN KEY ("dte_id") REFERENCES "dtes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_inventario" ADD CONSTRAINT "movimientos_inventario_orden_compra_item_id_fkey" FOREIGN KEY ("orden_compra_item_id") REFERENCES "orden_compra_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_inventario" ADD CONSTRAINT "movimientos_inventario_reverso_de_id_fkey" FOREIGN KEY ("reverso_de_id") REFERENCES "movimientos_inventario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

