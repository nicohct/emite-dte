-- ADR-035, lote 3: régimen tributario de la empresa y cuenta por omisión de cada proveedor. Aditiva.
-- Rollback:
--   DROP TABLE "cuentas_proveedor";
--   ALTER TABLE "config_contable" DROP COLUMN "regimen";
--   DROP TYPE "RegimenTributario";

-- CreateEnum
CREATE TYPE "RegimenTributario" AS ENUM ('semi_integrado', 'pro_pyme', 'pro_pyme_transparente');

-- AlterTable
ALTER TABLE "config_contable" ADD COLUMN "regimen" "RegimenTributario";

-- CreateTable
CREATE TABLE "cuentas_proveedor" (
    "id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "rut" VARCHAR(12) NOT NULL,
    "cuenta_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cuentas_proveedor_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cuentas_proveedor_emisor_id_rut_key" ON "cuentas_proveedor"("emisor_id", "rut");

-- AddForeignKey
ALTER TABLE "cuentas_proveedor" ADD CONSTRAINT "cuentas_proveedor_emisor_id_fkey" FOREIGN KEY ("emisor_id") REFERENCES "emisores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cuentas_proveedor" ADD CONSTRAINT "cuentas_proveedor_cuenta_id_fkey" FOREIGN KEY ("cuenta_id") REFERENCES "cuentas_contables"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
