-- Etapa 4, lote B5: columnas de cartola guardadas por cuenta para bancos sin lector propio. Aditiva.
-- Rollback:
--   ALTER TABLE "cuentas_tesoreria" DROP COLUMN "mapeo_cartola";

-- AlterTable
ALTER TABLE "cuentas_tesoreria" ADD COLUMN     "mapeo_cartola" JSONB;

