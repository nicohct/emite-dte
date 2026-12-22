-- Etapa 3, lote F1: cuentas de tesorería, cobros y pagos con su reparto entre documentos, y el
-- vencimiento y la categoría de gasto de los documentos recibidos.
-- Aditiva: tres tablas y tres tipos nuevos, dos columnas que aceptan nulo en dtes_recibidos y una
-- en emisores.
--
-- Rollback (con la versión anterior de la API desplegada):
--   DROP TABLE "pago_asignaciones";
--   DROP TABLE "pagos";
--   DROP TABLE "cuentas_tesoreria";
--   DROP TYPE "MedioPago"; DROP TYPE "SentidoPago"; DROP TYPE "TipoCuentaTesoreria";
--   ALTER TABLE "dtes_recibidos" DROP COLUMN "categoria_gasto", DROP COLUMN "fecha_vencimiento";
--   ALTER TABLE "emisores" DROP COLUMN "pagos_desde";
--   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261221060000_tesoreria_pagos';

-- CreateEnum
CREATE TYPE "TipoCuentaTesoreria" AS ENUM ('banco', 'caja', 'otra');

-- CreateEnum
CREATE TYPE "SentidoPago" AS ENUM ('cobro', 'pago');

-- CreateEnum
CREATE TYPE "MedioPago" AS ENUM ('transferencia', 'efectivo', 'cheque', 'tarjeta', 'deposito', 'otro');

-- AlterTable
ALTER TABLE "emisores" ADD COLUMN     "pagos_desde" DATE;

-- AlterTable
ALTER TABLE "dtes_recibidos" ADD COLUMN     "categoria_gasto" VARCHAR(60),
ADD COLUMN     "fecha_vencimiento" DATE;

-- CreateTable
CREATE TABLE "cuentas_tesoreria" (
    "id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "nombre" VARCHAR(60) NOT NULL,
    "tipo" "TipoCuentaTesoreria" NOT NULL DEFAULT 'banco',
    "banco" VARCHAR(60),
    "numero" VARCHAR(30),
    "moneda" VARCHAR(3) NOT NULL DEFAULT 'CLP',
    "saldo_inicial" BIGINT NOT NULL DEFAULT 0,
    "saldo_inicial_fecha" DATE NOT NULL,
    "activa" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cuentas_tesoreria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pagos" (
    "id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "sentido" "SentidoPago" NOT NULL,
    "fecha" DATE NOT NULL,
    "monto" BIGINT NOT NULL,
    "medio" "MedioPago" NOT NULL DEFAULT 'transferencia',
    "referencia" VARCHAR(100),
    "cuenta_id" UUID,
    "empresa_id" UUID,
    "notas" TEXT,
    "anulado_en" TIMESTAMP(3),
    "anulado_motivo" TEXT,
    "created_by_tipo" "ActorTipo" NOT NULL DEFAULT 'sistema',
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pagos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pago_asignaciones" (
    "id" UUID NOT NULL,
    "pago_id" UUID NOT NULL,
    "dte_id" UUID,
    "recibido_id" UUID,
    "monto" BIGINT NOT NULL,

    CONSTRAINT "pago_asignaciones_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cuentas_tesoreria_emisor_id_nombre_key" ON "cuentas_tesoreria"("emisor_id", "nombre");

-- CreateIndex
CREATE INDEX "pagos_emisor_id_fecha_idx" ON "pagos"("emisor_id", "fecha");

-- CreateIndex
CREATE INDEX "pagos_cuenta_id_idx" ON "pagos"("cuenta_id");

-- CreateIndex
CREATE INDEX "pago_asignaciones_pago_id_idx" ON "pago_asignaciones"("pago_id");

-- CreateIndex
CREATE INDEX "pago_asignaciones_dte_id_idx" ON "pago_asignaciones"("dte_id");

-- CreateIndex
CREATE INDEX "pago_asignaciones_recibido_id_idx" ON "pago_asignaciones"("recibido_id");

-- AddForeignKey
ALTER TABLE "cuentas_tesoreria" ADD CONSTRAINT "cuentas_tesoreria_emisor_id_fkey" FOREIGN KEY ("emisor_id") REFERENCES "emisores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pagos" ADD CONSTRAINT "pagos_emisor_id_fkey" FOREIGN KEY ("emisor_id") REFERENCES "emisores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pagos" ADD CONSTRAINT "pagos_cuenta_id_fkey" FOREIGN KEY ("cuenta_id") REFERENCES "cuentas_tesoreria"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pagos" ADD CONSTRAINT "pagos_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pago_asignaciones" ADD CONSTRAINT "pago_asignaciones_pago_id_fkey" FOREIGN KEY ("pago_id") REFERENCES "pagos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pago_asignaciones" ADD CONSTRAINT "pago_asignaciones_dte_id_fkey" FOREIGN KEY ("dte_id") REFERENCES "dtes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pago_asignaciones" ADD CONSTRAINT "pago_asignaciones_recibido_id_fkey" FOREIGN KEY ("recibido_id") REFERENCES "dtes_recibidos"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Cada asignación va a una factura emitida o a una recibida, nunca a ambas, y por un monto positivo.
ALTER TABLE "pago_asignaciones" ADD CONSTRAINT "pago_asignaciones_un_documento"
  CHECK (("dte_id" IS NULL) <> ("recibido_id" IS NULL));
ALTER TABLE "pago_asignaciones" ADD CONSTRAINT "pago_asignaciones_monto_positivo" CHECK ("monto" > 0);
ALTER TABLE "pagos" ADD CONSTRAINT "pagos_monto_positivo" CHECK ("monto" > 0);
