-- El origen del historial importado desde otro sistema pasa a llamarse `SISTEMA_ANTERIOR`.
-- Una base nueva ya lo crea con ese nombre; en una anterior se renombra el valor que no es
-- ninguno de los actuales.
DO $$
DECLARE
  anterior text;
BEGIN
  SELECT e.enumlabel INTO anterior
  FROM pg_enum e
  JOIN pg_type t ON t.oid = e.enumtypid
  WHERE t.typname = 'OrigenDte'
    AND e.enumlabel NOT IN ('propio', 'SISTEMA_ANTERIOR', 'SII_GRATUITO', 'otro');
  IF anterior IS NOT NULL THEN
    EXECUTE format('ALTER TYPE "OrigenDte" RENAME VALUE %L TO %L', anterior, 'SISTEMA_ANTERIOR');
  END IF;
END $$;
