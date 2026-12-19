-- CreateEnum
CREATE TYPE "EstadoCotizacion" AS ENUM ('borrador', 'enviada', 'aceptada', 'rechazada', 'vencida', 'facturada', 'anulada');

-- CreateEnum
CREATE TYPE "OrigenCotizacion" AS ENUM ('propia', 'externa');

-- AlterTable
ALTER TABLE "dtes" ADD COLUMN     "cotizacion_id" UUID;

-- CreateTable
CREATE TABLE "cotizaciones" (
    "id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "numero" INTEGER NOT NULL,
    "origen" "OrigenCotizacion" NOT NULL DEFAULT 'propia',
    "origen_nombre" TEXT,
    "id_externo" TEXT,
    "fecha_emision" DATE NOT NULL,
    "vigente_hasta" DATE,
    "receptor_id" UUID NOT NULL,
    "receptor_snapshot" JSONB NOT NULL,
    "forma_pago" INTEGER,
    "monto_neto" BIGINT NOT NULL DEFAULT 0,
    "monto_exento" BIGINT NOT NULL DEFAULT 0,
    "tasa_iva" DECIMAL(5,2) NOT NULL DEFAULT 19,
    "iva" BIGINT NOT NULL DEFAULT 0,
    "monto_total" BIGINT NOT NULL DEFAULT 0,
    "descuento_global_pct" DECIMAL(5,2),
    "descuento_global_monto" BIGINT,
    "condiciones" TEXT,
    "observaciones" TEXT,
    "estado" "EstadoCotizacion" NOT NULL DEFAULT 'borrador',
    "estado_en" TIMESTAMP(3),
    "estado_nota" TEXT,
    "enviada_en" TIMESTAMP(3),
    "created_by_tipo" "ActorTipo" NOT NULL DEFAULT 'sistema',
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cotizaciones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cotizacion_items" (
    "id" UUID NOT NULL,
    "cotizacion_id" UUID NOT NULL,
    "nro_linea" INTEGER NOT NULL,
    "producto_id" UUID,
    "codigo" TEXT,
    "nombre" VARCHAR(80) NOT NULL,
    "descripcion" TEXT,
    "cantidad" DECIMAL(18,6) NOT NULL,
    "unidad" TEXT,
    "precio_unitario" DECIMAL(18,6) NOT NULL,
    "descuento_pct" DECIMAL(5,2),
    "descuento_monto" BIGINT,
    "monto" BIGINT NOT NULL,
    "exento" BOOLEAN NOT NULL DEFAULT false,
    "cantidad_facturada" DECIMAL(18,6) NOT NULL DEFAULT 0,

    CONSTRAINT "cotizacion_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cotizaciones_emisor_id_numero_key" ON "cotizaciones"("emisor_id", "numero");

-- CreateIndex
CREATE UNIQUE INDEX "cotizaciones_emisor_id_origen_nombre_id_externo_key" ON "cotizaciones"("emisor_id", "origen_nombre", "id_externo");

-- CreateIndex
CREATE INDEX "cotizaciones_emisor_id_estado_fecha_emision_idx" ON "cotizaciones"("emisor_id", "estado", "fecha_emision");

-- CreateIndex
CREATE UNIQUE INDEX "cotizacion_items_cotizacion_id_nro_linea_key" ON "cotizacion_items"("cotizacion_id", "nro_linea");

-- AddForeignKey
ALTER TABLE "dtes" ADD CONSTRAINT "dtes_cotizacion_id_fkey" FOREIGN KEY ("cotizacion_id") REFERENCES "cotizaciones"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cotizaciones" ADD CONSTRAINT "cotizaciones_emisor_id_fkey" FOREIGN KEY ("emisor_id") REFERENCES "emisores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cotizaciones" ADD CONSTRAINT "cotizaciones_receptor_id_fkey" FOREIGN KEY ("receptor_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cotizacion_items" ADD CONSTRAINT "cotizacion_items_cotizacion_id_fkey" FOREIGN KEY ("cotizacion_id") REFERENCES "cotizaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cotizacion_items" ADD CONSTRAINT "cotizacion_items_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "productos"("id") ON DELETE SET NULL ON UPDATE CASCADE;
