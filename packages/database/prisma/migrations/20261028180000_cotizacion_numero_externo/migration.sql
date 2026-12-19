-- Número con que el sistema de origen (un CRM, por ejemplo) identifica la cotización, por
-- ejemplo «C-3008»: se muestra en lugar del correlativo interno y va como folio de la referencia
-- COT al facturar (ADR-030).
ALTER TABLE "cotizaciones" ADD COLUMN "numero_externo" VARCHAR(30);
