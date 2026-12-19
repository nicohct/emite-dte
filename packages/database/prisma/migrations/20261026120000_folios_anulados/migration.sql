-- CreateTable
CREATE TABLE "folios_anulados" (
    "id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "ambiente" "Ambiente" NOT NULL,
    "tipo_dte" INTEGER NOT NULL,
    "folio" INTEGER NOT NULL,
    "lote_id" UUID NOT NULL,
    "fecha_anulacion_sii" DATE,
    "motivo" TEXT NOT NULL,
    "created_by_tipo" "ActorTipo" NOT NULL DEFAULT 'sistema',
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "folios_anulados_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "folios_anulados_lote_id_idx" ON "folios_anulados"("lote_id");

-- CreateIndex
CREATE UNIQUE INDEX "folios_anulados_emisor_id_ambiente_tipo_dte_folio_key" ON "folios_anulados"("emisor_id", "ambiente", "tipo_dte", "folio");

-- AddForeignKey
ALTER TABLE "folios_anulados" ADD CONSTRAINT "folios_anulados_emisor_id_fkey" FOREIGN KEY ("emisor_id") REFERENCES "emisores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
