-- Auditoría de seguridad (21-12-2026): la auditoría de cuentas de tesorería guardaba el token de
-- Fintoc y la clave de las cartolas (cifrados). Se quitan de los registros existentes; desde esta
-- versión `auditar` descarta todo campo cifrado o hash.
-- Rollback: no aplica (se borran datos que no debían estar; el esquema no cambia).

UPDATE "auditoria"
SET "antes" = "antes" - 'fintocLinkTokenCifrado' - 'claveCartolaCifrada',
    "despues" = "despues" - 'fintocLinkTokenCifrado' - 'claveCartolaCifrada'
WHERE "tabla" = 'cuentas_tesoreria'
  AND (
    COALESCE("antes" ?| ARRAY['fintocLinkTokenCifrado', 'claveCartolaCifrada'], false)
    OR COALESCE("despues" ?| ARRAY['fintocLinkTokenCifrado', 'claveCartolaCifrada'], false)
  );
