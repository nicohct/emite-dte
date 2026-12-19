-- Orden de compra del cliente en la cotización (referencia 801 al facturar) y alcance
-- `cotizaciones:escribir` para las API keys de los CRM (ADR-030)

-- AlterTable
ALTER TABLE "cotizaciones" ADD COLUMN "oc_numero" VARCHAR(18),
ADD COLUMN "oc_fecha" DATE;

-- Las claves que ya podían crear cotizaciones (con dte:emitir) conservan ese permiso.
UPDATE "api_keys"
SET "alcances" = array_append("alcances", 'cotizaciones:escribir')
WHERE 'dte:emitir' = ANY ("alcances")
  AND NOT ('cotizaciones:escribir' = ANY ("alcances"));
