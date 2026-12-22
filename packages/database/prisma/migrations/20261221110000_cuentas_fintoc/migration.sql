-- Etapa 4, lote B3: conector opcional con Fintoc por cuenta de tesorería. Aditiva.
-- Rollback: ALTER TABLE "cuentas_tesoreria" DROP COLUMN "fintoc_account_id", DROP COLUMN "fintoc_link_token_cifrado", DROP COLUMN "fintoc_sincronizado_en";

-- AlterTable
ALTER TABLE "cuentas_tesoreria" ADD COLUMN     "fintoc_account_id" VARCHAR(60),
ADD COLUMN     "fintoc_link_token_cifrado" BYTEA,
ADD COLUMN     "fintoc_sincronizado_en" TIMESTAMP(3);
