-- CreateEnum
CREATE TYPE "OrigenProducto" AS ENUM ('manual', 'csv', 'historial');

-- AlterTable
ALTER TABLE "productos" ADD COLUMN     "fusionado_en_id" UUID,
ADD COLUMN     "origen" "OrigenProducto" NOT NULL DEFAULT 'manual';

-- CreateTable
CREATE TABLE "producto_alias" (
    "id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "producto_id" UUID NOT NULL,
    "alias" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "producto_alias_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "producto_alias_emisor_id_alias_key" ON "producto_alias"("emisor_id", "alias");

-- CreateIndex
CREATE INDEX "producto_alias_producto_id_idx" ON "producto_alias"("producto_id");

-- CreateIndex
CREATE INDEX "productos_emisor_id_fusionado_en_id_idx" ON "productos"("emisor_id", "fusionado_en_id");

-- AddForeignKey
ALTER TABLE "productos" ADD CONSTRAINT "productos_fusionado_en_id_fkey" FOREIGN KEY ("fusionado_en_id") REFERENCES "productos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "producto_alias" ADD CONSTRAINT "producto_alias_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "productos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Origen de lo que ya existe: un producto citado por un documento del historial importado nació
-- de ese historial; uno creado por la importación CSV (auditoría «importar» sin documentos
-- importados) viene de un CSV; el resto es manual.
UPDATE "productos" p SET "origen" = 'historial'
WHERE EXISTS (
  SELECT 1 FROM "dte_items" di JOIN "dtes" d ON d."id" = di."dte_id"
  WHERE di."producto_id" = p."id" AND d."origen" <> 'propio'
);
UPDATE "productos" p SET "origen" = 'csv'
WHERE p."origen" = 'manual' AND EXISTS (
  SELECT 1 FROM "auditoria" a
  WHERE a."tabla" = 'productos' AND a."registro_id" = p."id"::text AND a."accion" = 'importar' AND a."antes" IS NULL
);
