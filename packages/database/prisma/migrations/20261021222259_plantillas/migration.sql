-- AlterTable
ALTER TABLE "emisores" ADD COLUMN     "plantilla_predeterminada_id" UUID,
ADD COLUMN     "plantillas_por_tipo" JSONB NOT NULL DEFAULT '{}';

-- CreateTable
CREATE TABLE "plantillas" (
    "id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "nombre" TEXT NOT NULL,
    "config" JSONB NOT NULL,
    "capacidad" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "plantillas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "plantillas_emisor_id_nombre_key" ON "plantillas"("emisor_id", "nombre");

-- AddForeignKey
ALTER TABLE "plantillas" ADD CONSTRAINT "plantillas_emisor_id_fkey" FOREIGN KEY ("emisor_id") REFERENCES "emisores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Datos: la configuración que cada emisor tenía (versión 1, plana) pasa a una plantilla
-- «Mi plantilla», que queda como predeterminada. La aplicación la convierte al leerla.
INSERT INTO "plantillas" ("id", "emisor_id", "nombre", "config", "created_at", "updated_at")
SELECT gen_random_uuid(), "id", 'Mi plantilla', COALESCE("plantilla_config", '{}'::jsonb), now(), now()
FROM "emisores";

UPDATE "emisores" e
SET "plantilla_predeterminada_id" = p."id"
FROM "plantillas" p
WHERE p."emisor_id" = e."id" AND p."nombre" = 'Mi plantilla';
