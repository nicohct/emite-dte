-- Etapa 4, lote B1: cartolas bancarias y sus movimientos. Aditiva.
-- Rollback:
--   DROP TABLE "movimientos_bancarios";
--   DROP TABLE "cartolas";
--   DROP TYPE "EstadoMovimientoBancario";

-- CreateEnum
CREATE TYPE "EstadoMovimientoBancario" AS ENUM ('pendiente', 'conciliado', 'ignorado');

-- CreateTable
CREATE TABLE "cartolas" (
    "id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "cuenta_id" UUID NOT NULL,
    "formato" VARCHAR(30) NOT NULL,
    "archivo_nombre" VARCHAR(200) NOT NULL,
    "archivo_sha256" CHAR(64) NOT NULL,
    "desde" DATE NOT NULL,
    "hasta" DATE NOT NULL,
    "saldo_inicial" BIGINT,
    "saldo_final" BIGINT,
    "movimientos" INTEGER NOT NULL,
    "nuevos" INTEGER NOT NULL,
    "duplicados" INTEGER NOT NULL,
    "created_by_tipo" "ActorTipo" NOT NULL,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cartolas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "movimientos_bancarios" (
    "id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "cuenta_id" UUID NOT NULL,
    "cartola_id" UUID NOT NULL,
    "fecha" DATE NOT NULL,
    "glosa" VARCHAR(300) NOT NULL,
    "documento" VARCHAR(60),
    "monto" BIGINT NOT NULL,
    "saldo" BIGINT,
    "huella" CHAR(64) NOT NULL,
    "estado" "EstadoMovimientoBancario" NOT NULL DEFAULT 'pendiente',
    "pago_id" UUID,
    "gasto_id" UUID,
    "nota" VARCHAR(300),
    "conciliado_en" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "movimientos_bancarios_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "cartolas_emisor_id_created_at_idx" ON "cartolas"("emisor_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "cartolas_cuenta_id_archivo_sha256_key" ON "cartolas"("cuenta_id", "archivo_sha256");

-- CreateIndex
CREATE INDEX "movimientos_bancarios_cuenta_id_estado_fecha_idx" ON "movimientos_bancarios"("cuenta_id", "estado", "fecha");

-- CreateIndex
CREATE INDEX "movimientos_bancarios_pago_id_idx" ON "movimientos_bancarios"("pago_id");

-- CreateIndex
CREATE INDEX "movimientos_bancarios_gasto_id_idx" ON "movimientos_bancarios"("gasto_id");

-- CreateIndex
CREATE UNIQUE INDEX "movimientos_bancarios_cuenta_id_huella_key" ON "movimientos_bancarios"("cuenta_id", "huella");

-- AddForeignKey
ALTER TABLE "cartolas" ADD CONSTRAINT "cartolas_emisor_id_fkey" FOREIGN KEY ("emisor_id") REFERENCES "emisores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cartolas" ADD CONSTRAINT "cartolas_cuenta_id_fkey" FOREIGN KEY ("cuenta_id") REFERENCES "cuentas_tesoreria"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_bancarios" ADD CONSTRAINT "movimientos_bancarios_emisor_id_fkey" FOREIGN KEY ("emisor_id") REFERENCES "emisores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_bancarios" ADD CONSTRAINT "movimientos_bancarios_cuenta_id_fkey" FOREIGN KEY ("cuenta_id") REFERENCES "cuentas_tesoreria"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_bancarios" ADD CONSTRAINT "movimientos_bancarios_cartola_id_fkey" FOREIGN KEY ("cartola_id") REFERENCES "cartolas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_bancarios" ADD CONSTRAINT "movimientos_bancarios_pago_id_fkey" FOREIGN KEY ("pago_id") REFERENCES "pagos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_bancarios" ADD CONSTRAINT "movimientos_bancarios_gasto_id_fkey" FOREIGN KEY ("gasto_id") REFERENCES "gastos"("id") ON DELETE SET NULL ON UPDATE CASCADE;
