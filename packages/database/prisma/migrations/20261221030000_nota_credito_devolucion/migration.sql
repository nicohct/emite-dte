-- Nota de crédito por devolución parcial con reingreso al stock (Etapa 2, lote Q5).
-- Sólo agrega: una columna con valor por omisión `false` (ningún documento existente cambia) y un
-- valor nuevo del tipo de movimiento de inventario.
--
-- Para volver atrás (con la versión anterior de la API desplegada):
--   ALTER TABLE "dtes" DROP COLUMN "devuelve_stock";
--   PostgreSQL no quita un valor de un enum: `devolucion_venta` queda sin uso, lo que no molesta a
--   la versión anterior. Si hay movimientos con ese tipo, se conservan en el kardex.
--   DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261221030000_nota_credito_devolucion';

-- AlterEnum
ALTER TYPE "TipoMovimientoInventario" ADD VALUE 'devolucion_venta';

-- AlterTable
ALTER TABLE "dtes" ADD COLUMN     "devuelve_stock" BOOLEAN NOT NULL DEFAULT false;
