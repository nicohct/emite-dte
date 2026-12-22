-- Etapa 5, lote C1 (ADR-034): plan de cuentas, cuenta por categoría de gasto y asientos. Aditiva.
-- Rollback:
--   DROP TABLE "asiento_lineas";
--   DROP TABLE "asientos";
--   DROP TABLE "cuentas_categorias_gasto";
--   DROP TABLE "cuentas_contables";
--   DROP TYPE "OrigenAsiento";
--   DROP TYPE "TipoCuentaContable";

-- CreateEnum
CREATE TYPE "TipoCuentaContable" AS ENUM ('activo', 'pasivo', 'patrimonio', 'ingreso', 'gasto');

-- CreateEnum
CREATE TYPE "OrigenAsiento" AS ENUM ('venta', 'compra', 'cobro', 'pago', 'gasto', 'traspaso', 'manual');

-- CreateTable
CREATE TABLE "cuentas_contables" (
    "id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "codigo" VARCHAR(20) NOT NULL,
    "nombre" VARCHAR(120) NOT NULL,
    "tipo" "TipoCuentaContable" NOT NULL,
    "imputable" BOOLEAN NOT NULL DEFAULT true,
    "sistema" VARCHAR(40),
    "activa" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cuentas_contables_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cuentas_categorias_gasto" (
    "id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "categoria" VARCHAR(60) NOT NULL,
    "cuenta_id" UUID NOT NULL,

    CONSTRAINT "cuentas_categorias_gasto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asientos" (
    "id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "numero" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "glosa" VARCHAR(300) NOT NULL,
    "origen" "OrigenAsiento" NOT NULL,
    "origen_id" UUID,
    "firma" CHAR(64),
    "anulado_en" TIMESTAMP(3),
    "anulado_motivo" VARCHAR(300),
    "created_by_tipo" "ActorTipo" NOT NULL,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asientos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asiento_lineas" (
    "id" UUID NOT NULL,
    "asiento_id" UUID NOT NULL,
    "cuenta_id" UUID NOT NULL,
    "debe" BIGINT NOT NULL DEFAULT 0,
    "haber" BIGINT NOT NULL DEFAULT 0,
    "glosa" VARCHAR(300),

    CONSTRAINT "asiento_lineas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cuentas_contables_emisor_id_codigo_key" ON "cuentas_contables"("emisor_id", "codigo");

-- CreateIndex
CREATE UNIQUE INDEX "cuentas_contables_emisor_id_sistema_key" ON "cuentas_contables"("emisor_id", "sistema");

-- CreateIndex
CREATE UNIQUE INDEX "cuentas_categorias_gasto_emisor_id_categoria_key" ON "cuentas_categorias_gasto"("emisor_id", "categoria");

-- CreateIndex
CREATE INDEX "asientos_emisor_id_fecha_idx" ON "asientos"("emisor_id", "fecha");

-- CreateIndex
CREATE UNIQUE INDEX "asientos_emisor_id_numero_key" ON "asientos"("emisor_id", "numero");

-- CreateIndex
CREATE UNIQUE INDEX "asientos_emisor_id_origen_origen_id_key" ON "asientos"("emisor_id", "origen", "origen_id");

-- CreateIndex
CREATE INDEX "asiento_lineas_asiento_id_idx" ON "asiento_lineas"("asiento_id");

-- CreateIndex
CREATE INDEX "asiento_lineas_cuenta_id_idx" ON "asiento_lineas"("cuenta_id");

-- AddForeignKey
ALTER TABLE "cuentas_contables" ADD CONSTRAINT "cuentas_contables_emisor_id_fkey" FOREIGN KEY ("emisor_id") REFERENCES "emisores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cuentas_categorias_gasto" ADD CONSTRAINT "cuentas_categorias_gasto_emisor_id_fkey" FOREIGN KEY ("emisor_id") REFERENCES "emisores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cuentas_categorias_gasto" ADD CONSTRAINT "cuentas_categorias_gasto_cuenta_id_fkey" FOREIGN KEY ("cuenta_id") REFERENCES "cuentas_contables"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asientos" ADD CONSTRAINT "asientos_emisor_id_fkey" FOREIGN KEY ("emisor_id") REFERENCES "emisores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asiento_lineas" ADD CONSTRAINT "asiento_lineas_asiento_id_fkey" FOREIGN KEY ("asiento_id") REFERENCES "asientos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asiento_lineas" ADD CONSTRAINT "asiento_lineas_cuenta_id_fkey" FOREIGN KEY ("cuenta_id") REFERENCES "cuentas_contables"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Cada línea va al debe o al haber, nunca a ambos, y por un monto no negativo.
ALTER TABLE "asiento_lineas" ADD CONSTRAINT "asiento_lineas_debe_o_haber" CHECK ("debe" >= 0 AND "haber" >= 0 AND NOT ("debe" > 0 AND "haber" > 0));
