-- AlterTable
ALTER TABLE "dtes_recibidos" ADD COLUMN     "impuestos_adicionales" JSONB,
ADD COLUMN     "lineas_en" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "dtes_recibidos_items" (
    "id" UUID NOT NULL,
    "recibido_id" UUID NOT NULL,
    "nro_linea" INTEGER NOT NULL,
    "codigo" TEXT,
    "nombre" VARCHAR(80) NOT NULL,
    "descripcion" TEXT,
    "cantidad" DECIMAL(18,6),
    "unidad" TEXT,
    "precio_unitario" DECIMAL(18,6),
    "descuento_pct" DECIMAL(5,2),
    "descuento_monto" BIGINT,
    "monto" BIGINT NOT NULL,
    "exento" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "dtes_recibidos_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dtes_recibidos_referencias" (
    "id" UUID NOT NULL,
    "recibido_id" UUID NOT NULL,
    "nro_linea" INTEGER NOT NULL,
    "tipo_doc_ref" TEXT NOT NULL,
    "folio_ref" TEXT NOT NULL,
    "fecha_ref" DATE,
    "codigo_ref" INTEGER,
    "razon" TEXT,

    CONSTRAINT "dtes_recibidos_referencias_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "dtes_recibidos_items_recibido_id_nro_linea_key" ON "dtes_recibidos_items"("recibido_id", "nro_linea");

-- CreateIndex
CREATE UNIQUE INDEX "dtes_recibidos_referencias_recibido_id_nro_linea_key" ON "dtes_recibidos_referencias"("recibido_id", "nro_linea");

-- AddForeignKey
ALTER TABLE "dtes_recibidos_items" ADD CONSTRAINT "dtes_recibidos_items_recibido_id_fkey" FOREIGN KEY ("recibido_id") REFERENCES "dtes_recibidos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dtes_recibidos_referencias" ADD CONSTRAINT "dtes_recibidos_referencias_recibido_id_fkey" FOREIGN KEY ("recibido_id") REFERENCES "dtes_recibidos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
