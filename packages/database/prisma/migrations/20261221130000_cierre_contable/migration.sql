-- Etapa 5, lote C3: cierre de periodo contable y asientos de apertura y cierre anual. Aditiva.
-- Rollback (PostgreSQL no borra valores de un enum; se recrea el tipo sin ellos):
--   DELETE FROM "asiento_lineas" WHERE "asiento_id" IN
--     (SELECT "id" FROM "asientos" WHERE "origen" IN ('apertura', 'cierre'));
--   DELETE FROM "asientos" WHERE "origen" IN ('apertura', 'cierre');
--   DROP TABLE "cierres_contables";
--   ALTER TYPE "OrigenAsiento" RENAME TO "OrigenAsiento_old";
--   CREATE TYPE "OrigenAsiento" AS ENUM ('venta', 'compra', 'cobro', 'pago', 'gasto', 'traspaso', 'manual');
--   ALTER TABLE "asientos" ALTER COLUMN "origen" TYPE "OrigenAsiento" USING "origen"::text::"OrigenAsiento";
--   DROP TYPE "OrigenAsiento_old";

ALTER TYPE "OrigenAsiento" ADD VALUE 'apertura';
ALTER TYPE "OrigenAsiento" ADD VALUE 'cierre';

-- CreateTable
CREATE TABLE "cierres_contables" (
    "id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "hasta" DATE NOT NULL,
    "created_by_tipo" "ActorTipo" NOT NULL,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cierres_contables_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cierres_contables_emisor_id_hasta_key" ON "cierres_contables"("emisor_id", "hasta");

-- AddForeignKey
ALTER TABLE "cierres_contables" ADD CONSTRAINT "cierres_contables_emisor_id_fkey" FOREIGN KEY ("emisor_id") REFERENCES "emisores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

