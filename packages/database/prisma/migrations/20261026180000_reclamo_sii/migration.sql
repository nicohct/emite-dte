-- AlterTable
ALTER TABLE "dtes_recibidos" ADD COLUMN     "sii_consultado_en" TIMESTAMP(3),
ADD COLUMN     "sii_accion" TEXT,
ADD COLUMN     "sii_eventos" JSONB;

-- CreateTable
CREATE TABLE "tramites_recibidos_sii" (
    "id" UUID NOT NULL,
    "recibido_id" UUID NOT NULL,
    "accion" TEXT NOT NULL,
    "codigo_sii" INTEGER,
    "glosa" TEXT NOT NULL,
    "resultado" TEXT NOT NULL,
    "nota" TEXT,
    "created_by_tipo" "ActorTipo" NOT NULL DEFAULT 'sistema',
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tramites_recibidos_sii_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "tramites_recibidos_sii_recibido_id_idx" ON "tramites_recibidos_sii"("recibido_id");

-- AddForeignKey
ALTER TABLE "tramites_recibidos_sii" ADD CONSTRAINT "tramites_recibidos_sii_recibido_id_fkey" FOREIGN KEY ("recibido_id") REFERENCES "dtes_recibidos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
