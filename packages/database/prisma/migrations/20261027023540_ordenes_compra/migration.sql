-- CreateEnum
CREATE TYPE "EstadoOrdenCompra" AS ENUM ('borrador', 'enviada', 'confirmada', 'recibida_parcial', 'recibida', 'cerrada', 'anulada');

-- AlterTable
ALTER TABLE "dtes_recibidos" ADD COLUMN     "orden_compra_id" UUID;

-- AlterTable
ALTER TABLE "empresas" ADD COLUMN     "id_extranjero" TEXT,
ALTER COLUMN "rut" DROP NOT NULL;

-- CreateTable
CREATE TABLE "ordenes_compra" (
    "id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "numero" INTEGER NOT NULL,
    "fecha_emision" DATE NOT NULL,
    "fecha_entrega" DATE,
    "lugar_entrega" TEXT,
    "proveedor_id" UUID NOT NULL,
    "proveedor_snapshot" JSONB NOT NULL,
    "moneda" VARCHAR(3) NOT NULL DEFAULT 'CLP',
    "tipo_cambio" DECIMAL(18,6),
    "incoterm" VARCHAR(3),
    "forma_pago" INTEGER,
    "monto_neto" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "monto_exento" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "tasa_iva" DECIMAL(5,2) NOT NULL DEFAULT 19,
    "iva" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "monto_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "descuento_global_pct" DECIMAL(5,2),
    "descuento_global_monto" DECIMAL(18,2),
    "condiciones" TEXT,
    "observaciones" TEXT,
    "estado" "EstadoOrdenCompra" NOT NULL DEFAULT 'borrador',
    "estado_en" TIMESTAMP(3),
    "estado_nota" TEXT,
    "enviada_en" TIMESTAMP(3),
    "created_by_tipo" "ActorTipo" NOT NULL DEFAULT 'sistema',
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ordenes_compra_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orden_compra_items" (
    "id" UUID NOT NULL,
    "orden_compra_id" UUID NOT NULL,
    "nro_linea" INTEGER NOT NULL,
    "producto_id" UUID,
    "codigo" TEXT,
    "nombre" VARCHAR(80) NOT NULL,
    "descripcion" TEXT,
    "cantidad" DECIMAL(18,6) NOT NULL,
    "unidad" TEXT,
    "precio_unitario" DECIMAL(18,6) NOT NULL,
    "descuento_pct" DECIMAL(5,2),
    "descuento_monto" DECIMAL(18,2),
    "monto" DECIMAL(18,2) NOT NULL,
    "exento" BOOLEAN NOT NULL DEFAULT false,
    "cantidad_recibida" DECIMAL(18,6) NOT NULL DEFAULT 0,

    CONSTRAINT "orden_compra_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orden_compra_recepciones" (
    "id" UUID NOT NULL,
    "orden_compra_id" UUID NOT NULL,
    "fecha" DATE NOT NULL,
    "nota" TEXT,
    "created_by_tipo" "ActorTipo" NOT NULL DEFAULT 'sistema',
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "orden_compra_recepciones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orden_compra_recepcion_items" (
    "id" UUID NOT NULL,
    "recepcion_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "cantidad" DECIMAL(18,6) NOT NULL,

    CONSTRAINT "orden_compra_recepcion_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ordenes_compra_emisor_id_estado_fecha_emision_idx" ON "ordenes_compra"("emisor_id", "estado", "fecha_emision");

-- CreateIndex
CREATE UNIQUE INDEX "ordenes_compra_emisor_id_numero_key" ON "ordenes_compra"("emisor_id", "numero");

-- CreateIndex
CREATE UNIQUE INDEX "orden_compra_items_orden_compra_id_nro_linea_key" ON "orden_compra_items"("orden_compra_id", "nro_linea");

-- CreateIndex
CREATE INDEX "orden_compra_recepciones_orden_compra_id_idx" ON "orden_compra_recepciones"("orden_compra_id");

-- CreateIndex
CREATE UNIQUE INDEX "orden_compra_recepcion_items_recepcion_id_item_id_key" ON "orden_compra_recepcion_items"("recepcion_id", "item_id");

-- CreateIndex
CREATE INDEX "dtes_recibidos_orden_compra_id_idx" ON "dtes_recibidos"("orden_compra_id");

-- AddForeignKey
ALTER TABLE "dtes_recibidos" ADD CONSTRAINT "dtes_recibidos_orden_compra_id_fkey" FOREIGN KEY ("orden_compra_id") REFERENCES "ordenes_compra"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ordenes_compra" ADD CONSTRAINT "ordenes_compra_emisor_id_fkey" FOREIGN KEY ("emisor_id") REFERENCES "emisores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ordenes_compra" ADD CONSTRAINT "ordenes_compra_proveedor_id_fkey" FOREIGN KEY ("proveedor_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orden_compra_items" ADD CONSTRAINT "orden_compra_items_orden_compra_id_fkey" FOREIGN KEY ("orden_compra_id") REFERENCES "ordenes_compra"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orden_compra_items" ADD CONSTRAINT "orden_compra_items_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "productos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orden_compra_recepciones" ADD CONSTRAINT "orden_compra_recepciones_orden_compra_id_fkey" FOREIGN KEY ("orden_compra_id") REFERENCES "ordenes_compra"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orden_compra_recepcion_items" ADD CONSTRAINT "orden_compra_recepcion_items_recepcion_id_fkey" FOREIGN KEY ("recepcion_id") REFERENCES "orden_compra_recepciones"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orden_compra_recepcion_items" ADD CONSTRAINT "orden_compra_recepcion_items_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "orden_compra_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
