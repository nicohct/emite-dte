-- Etapa 4, lote B6: clave cifrada para abrir las cartolas protegidas de una cuenta. Aditiva.
-- Rollback:
--   ALTER TABLE "cuentas_tesoreria" DROP COLUMN "clave_cartola_cifrada";

-- AlterTable
ALTER TABLE "cuentas_tesoreria" ADD COLUMN     "clave_cartola_cifrada" BYTEA;

