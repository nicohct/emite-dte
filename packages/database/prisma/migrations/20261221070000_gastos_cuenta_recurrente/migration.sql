-- Etapa 3, lote F2: gastos generales sin DTE con la cuenta de donde salieron y si se repiten cada
-- mes. Aditiva: una columna que acepta nulo con su llave foránea y otra con valor por omisión false.
--
-- Rollback (con la versión anterior de la API desplegada):
--   ALTER TABLE "gastos" DROP COLUMN "cuenta_id", DROP COLUMN "recurrente";
--   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261221070000_gastos_cuenta_recurrente';

-- AlterTable
ALTER TABLE "gastos" ADD COLUMN     "cuenta_id" UUID,
ADD COLUMN     "recurrente" BOOLEAN NOT NULL DEFAULT false;

-- AddForeignKey
ALTER TABLE "gastos" ADD CONSTRAINT "gastos_cuenta_id_fkey" FOREIGN KEY ("cuenta_id") REFERENCES "cuentas_tesoreria"("id") ON DELETE SET NULL ON UPDATE CASCADE;

