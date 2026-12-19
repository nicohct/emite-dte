-- CreateTable
CREATE TABLE "dtes_sin_xml" (
    "id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "ambiente" "Ambiente" NOT NULL,
    "tipo_dte" INTEGER NOT NULL,
    "folio" INTEGER NOT NULL,
    "fecha_emision" DATE NOT NULL,
    "receptor_rut" TEXT NOT NULL,
    "receptor_razon_social" TEXT NOT NULL,
    "monto_exento" BIGINT NOT NULL DEFAULT 0,
    "monto_neto" BIGINT NOT NULL DEFAULT 0,
    "iva" BIGINT NOT NULL DEFAULT 0,
    "monto_total" BIGINT NOT NULL,
    "fuente" TEXT NOT NULL,
    "etiqueta" TEXT NOT NULL,
    "datos_fuente" JSONB NOT NULL,
    "created_by_tipo" "ActorTipo" NOT NULL DEFAULT 'sistema',
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dtes_sin_xml_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "dtes_sin_xml_emisor_id_fecha_emision_idx" ON "dtes_sin_xml"("emisor_id", "fecha_emision");

-- CreateIndex
CREATE UNIQUE INDEX "dtes_sin_xml_emisor_id_ambiente_tipo_dte_folio_key" ON "dtes_sin_xml"("emisor_id", "ambiente", "tipo_dte", "folio");

-- AddForeignKey
ALTER TABLE "dtes_sin_xml" ADD CONSTRAINT "dtes_sin_xml_emisor_id_fkey" FOREIGN KEY ("emisor_id") REFERENCES "emisores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
