-- Varios correos DTE por empresa. El correo único de cada empresa pasa a la tabla nueva (activo,
-- origen manual) antes de quitar la columna: ninguna empresa pierde su correo.

-- CreateEnum
CREATE TYPE "OrigenCorreo" AS ENUM ('manual', 'csv', 'importacion', 'sii', 'documento');

-- CreateTable
CREATE TABLE "empresa_correos" (
    "id" UUID NOT NULL,
    "empresa_id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "origen" "OrigenCorreo" NOT NULL DEFAULT 'manual',
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "empresa_correos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "empresa_correos_empresa_id_email_key" ON "empresa_correos"("empresa_id", "email");

-- AddForeignKey
ALTER TABLE "empresa_correos" ADD CONSTRAINT "empresa_correos_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Traslado del correo existente
INSERT INTO "empresa_correos" ("id", "empresa_id", "email", "origen", "activo", "created_at", "updated_at")
SELECT gen_random_uuid(), "id", lower(trim("email_dte")), 'manual', true, "created_at", CURRENT_TIMESTAMP
FROM "empresas"
WHERE "email_dte" IS NOT NULL AND trim("email_dte") <> '';

-- AlterTable
ALTER TABLE "empresas" DROP COLUMN "email_dte";
