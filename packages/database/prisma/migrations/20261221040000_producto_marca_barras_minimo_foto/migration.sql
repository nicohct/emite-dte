-- Producto con marca, código de barras, stock mínimo, proveedor preferido y foto (Etapa 2, lote M1).
-- Sólo agrega columnas que admiten null y un índice: ningún producto existente cambia. La foto se
-- guarda en disco bajo FILES_DIR (el mismo volumen de los PDF, que entra en el respaldo); aquí sólo
-- su ruta.
--
-- Para volver atrás (con la versión anterior de la API desplegada):
--   ALTER TABLE "productos" DROP CONSTRAINT "productos_proveedor_preferido_id_fkey";
--   DROP INDEX "productos_emisor_id_codigo_barras_idx";
--   ALTER TABLE "productos" DROP COLUMN "codigo_barras", DROP COLUMN "foto_path",
--     DROP COLUMN "marca", DROP COLUMN "proveedor_preferido_id", DROP COLUMN "stock_minimo";
--   DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261221040000_producto_marca_barras_minimo_foto';
--   Las fotos quedan en FILES_DIR/<emisor>/productos/ y se pueden borrar a mano.

-- AlterTable
ALTER TABLE "productos" ADD COLUMN     "codigo_barras" VARCHAR(14),
ADD COLUMN     "foto_path" TEXT,
ADD COLUMN     "marca" VARCHAR(60),
ADD COLUMN     "proveedor_preferido_id" UUID,
ADD COLUMN     "stock_minimo" DECIMAL(18,6);

-- CreateIndex
CREATE INDEX "productos_emisor_id_codigo_barras_idx" ON "productos"("emisor_id", "codigo_barras");

-- AddForeignKey
ALTER TABLE "productos" ADD CONSTRAINT "productos_proveedor_preferido_id_fkey" FOREIGN KEY ("proveedor_preferido_id") REFERENCES "empresas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

