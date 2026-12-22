-- Etapa 3, lote F3: plantilla del recordatorio de cobro por emisor. Aditiva.
-- Rollback: ALTER TABLE "emisores" DROP COLUMN "plantilla_recordatorio";

-- AlterTable
ALTER TABLE "emisores" ADD COLUMN     "plantilla_recordatorio" TEXT;
