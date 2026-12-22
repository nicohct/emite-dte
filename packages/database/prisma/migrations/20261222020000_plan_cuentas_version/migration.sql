-- ADR-035, lote 2: versión del plan global aplicada a cada empresa. Aditiva.
-- Rollback:
--   DROP TABLE "config_contable";

-- CreateTable
CREATE TABLE "config_contable" (
    "emisor_id" UUID NOT NULL,
    "plan_version" INTEGER NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "config_contable_pkey" PRIMARY KEY ("emisor_id")
);

-- AddForeignKey
ALTER TABLE "config_contable" ADD CONSTRAINT "config_contable_emisor_id_fkey" FOREIGN KEY ("emisor_id") REFERENCES "emisores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Las empresas que ya crearon su plan tienen la versión 1 (la del lote 1, con códigos SII).
INSERT INTO "config_contable" ("emisor_id", "plan_version", "updated_at")
SELECT DISTINCT "emisor_id", 1, CURRENT_TIMESTAMP FROM "cuentas_contables" WHERE "base_codigo" IS NOT NULL;
