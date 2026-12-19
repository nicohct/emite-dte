-- CreateEnum
CREATE TYPE "EstadoImportacion" AS ENUM ('abierta', 'cerrada');

-- CreateEnum
CREATE TYPE "MetodoProrrateo" AS ENUM ('fob', 'peso', 'cantidad', 'directo');

-- CreateEnum
CREATE TYPE "OrigenGastoImportacion" AS ENUM ('recibido', 'gasto', 'din');

-- AlterEnum
ALTER TYPE "TipoMovimientoInventario" ADD VALUE 'ajuste_costo';

-- AlterTable
ALTER TABLE "ordenes_compra" ADD COLUMN     "importacion_id" UUID;

-- AlterTable
ALTER TABLE "orden_compra_items" ADD COLUMN     "peso_kg" DECIMAL(18,3);

-- AlterTable
ALTER TABLE "movimientos_inventario" ADD COLUMN     "importacion_id" UUID,
ADD COLUMN     "valor" DECIMAL(18,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "importaciones" (
    "id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "numero" INTEGER NOT NULL,
    "nombre" TEXT,
    "moneda" VARCHAR(3) NOT NULL DEFAULT 'USD',
    "tipo_cambio" DECIMAL(18,6),
    "din_numero" TEXT,
    "din_fecha" DATE,
    "din_iva" BIGINT,
    "notas" TEXT,
    "estado" "EstadoImportacion" NOT NULL DEFAULT 'abierta',
    "cerrada_en" TIMESTAMP(3),
    "costeo" JSONB,
    "created_by_tipo" "ActorTipo" NOT NULL DEFAULT 'sistema',
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "importaciones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "importacion_gastos" (
    "id" UUID NOT NULL,
    "importacion_id" UUID NOT NULL,
    "origen" "OrigenGastoImportacion" NOT NULL,
    "concepto" TEXT NOT NULL,
    "monto" BIGINT NOT NULL,
    "metodo" "MetodoProrrateo" NOT NULL DEFAULT 'fob',
    "orden_compra_item_id" UUID,
    "recibido_id" UUID,
    "gasto_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "importacion_gastos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gastos" (
    "id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "fecha" DATE NOT NULL,
    "descripcion" TEXT NOT NULL,
    "proveedor_id" UUID,
    "proveedor" TEXT,
    "documento" TEXT,
    "categoria" TEXT,
    "moneda" VARCHAR(3) NOT NULL DEFAULT 'CLP',
    "monto_moneda" DECIMAL(18,2) NOT NULL,
    "tipo_cambio" DECIMAL(18,6),
    "monto" BIGINT NOT NULL,
    "notas" TEXT,
    "created_by_tipo" "ActorTipo" NOT NULL DEFAULT 'sistema',
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "gastos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "importaciones_emisor_id_numero_key" ON "importaciones"("emisor_id", "numero");

-- CreateIndex
CREATE INDEX "importacion_gastos_importacion_id_idx" ON "importacion_gastos"("importacion_id");

-- CreateIndex
CREATE INDEX "importacion_gastos_recibido_id_idx" ON "importacion_gastos"("recibido_id");

-- CreateIndex
CREATE INDEX "gastos_emisor_id_fecha_idx" ON "gastos"("emisor_id", "fecha");

-- AddForeignKey
ALTER TABLE "ordenes_compra" ADD CONSTRAINT "ordenes_compra_importacion_id_fkey" FOREIGN KEY ("importacion_id") REFERENCES "importaciones"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_inventario" ADD CONSTRAINT "movimientos_inventario_importacion_id_fkey" FOREIGN KEY ("importacion_id") REFERENCES "importaciones"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "importaciones" ADD CONSTRAINT "importaciones_emisor_id_fkey" FOREIGN KEY ("emisor_id") REFERENCES "emisores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "importacion_gastos" ADD CONSTRAINT "importacion_gastos_importacion_id_fkey" FOREIGN KEY ("importacion_id") REFERENCES "importaciones"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "importacion_gastos" ADD CONSTRAINT "importacion_gastos_orden_compra_item_id_fkey" FOREIGN KEY ("orden_compra_item_id") REFERENCES "orden_compra_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "importacion_gastos" ADD CONSTRAINT "importacion_gastos_recibido_id_fkey" FOREIGN KEY ("recibido_id") REFERENCES "dtes_recibidos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "importacion_gastos" ADD CONSTRAINT "importacion_gastos_gasto_id_fkey" FOREIGN KEY ("gasto_id") REFERENCES "gastos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gastos" ADD CONSTRAINT "gastos_emisor_id_fkey" FOREIGN KEY ("emisor_id") REFERENCES "emisores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gastos" ADD CONSTRAINT "gastos_proveedor_id_fkey" FOREIGN KEY ("proveedor_id") REFERENCES "empresas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

