-- Etapa 2, lote M2: condiciones y vigencia por omisión de las cotizaciones, en los datos del emisor.
-- Aditiva: dos columnas que aceptan nulo; ninguna fila cambia.
--
-- Rollback:
--   ALTER TABLE "emisores" DROP COLUMN "condiciones_cotizacion",
--     DROP COLUMN "vigencia_cotizacion_dias";
--   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261221050000_emisor_condiciones_cotizacion';

-- AlterTable
ALTER TABLE "emisores" ADD COLUMN     "condiciones_cotizacion" TEXT,
ADD COLUMN     "vigencia_cotizacion_dias" INTEGER;

