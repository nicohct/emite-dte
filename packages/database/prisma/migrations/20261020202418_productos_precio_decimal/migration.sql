/*
  Warnings:

  - You are about to alter the column `precio_neto` on the `producto_precios` table. The data in that column could be lost. The data in that column will be cast from `BigInt` to `Decimal(18,6)`.
  - You are about to alter the column `precio_neto` on the `productos` table. The data in that column could be lost. The data in that column will be cast from `BigInt` to `Decimal(18,6)`.

*/
-- AlterTable
ALTER TABLE "producto_precios" ALTER COLUMN "precio_neto" SET DATA TYPE DECIMAL(18,6);

-- AlterTable
ALTER TABLE "productos" ALTER COLUMN "precio_neto" SET DATA TYPE DECIMAL(18,6);

-- CreateIndex
CREATE INDEX "producto_precios_producto_id_vigente_desde_idx" ON "producto_precios"("producto_id", "vigente_desde");
