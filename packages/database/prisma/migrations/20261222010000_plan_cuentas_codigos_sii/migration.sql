-- ADR-035, lote 1 (núcleo legal del plan de cuentas): código del clasificador SII de las DJ 1847 y
-- 1926, código de concepto, nombre oficial y la cuenta base de la que viene cada cuenta. Aditiva: no
-- cambia nombres visibles, subcuentas propias ni asientos.
-- Rollback:
--   ALTER TABLE "cuentas_contables" DROP COLUMN "base_codigo", DROP COLUMN "nombre_oficial",
--     DROP COLUMN "concepto_sii", DROP COLUMN "codigo_sii";

ALTER TABLE "cuentas_contables"
    ADD COLUMN "codigo_sii" VARCHAR(10),
    ADD COLUMN "concepto_sii" INTEGER,
    ADD COLUMN "nombre_oficial" VARCHAR(120),
    ADD COLUMN "base_codigo" VARCHAR(20);

-- Asocia las cuentas que ya vienen del plan base (mismo código y misma clase) con su código SII.
-- Generado desde PLAN_BASE (apps/api/src/contabilidad/reglas.ts); una prueba verifica que coincidan.
UPDATE "cuentas_contables" SET "codigo_sii" = '1.00.00.00', "concepto_sii" = NULL, "nombre_oficial" = 'Activo', "base_codigo" = '1' WHERE "codigo" = '1' AND "tipo" = 'activo' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '1.01.00.00', "concepto_sii" = NULL, "nombre_oficial" = 'Activo circulante', "base_codigo" = '1.1' WHERE "codigo" = '1.1' AND "tipo" = 'activo' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '1.01.01.00', "concepto_sii" = NULL, "nombre_oficial" = 'Caja', "base_codigo" = '1.1.01' WHERE "codigo" = '1.1.01' AND "tipo" = 'activo' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '1.01.01.00', "concepto_sii" = NULL, "nombre_oficial" = 'Bancos', "base_codigo" = '1.1.02' WHERE "codigo" = '1.1.02' AND "tipo" = 'activo' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '1.01.20.00', "concepto_sii" = NULL, "nombre_oficial" = 'Clientes', "base_codigo" = '1.1.03' WHERE "codigo" = '1.1.03' AND "tipo" = 'activo' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '1.01.59.00', "concepto_sii" = NULL, "nombre_oficial" = 'IVA crédito fiscal', "base_codigo" = '1.1.04' WHERE "codigo" = '1.1.04' AND "tipo" = 'activo' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '1.01.60.00', "concepto_sii" = NULL, "nombre_oficial" = 'PPM por recuperar', "base_codigo" = '1.1.05' WHERE "codigo" = '1.1.05' AND "tipo" = 'activo' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '1.01.50.00', "concepto_sii" = NULL, "nombre_oficial" = 'Existencias', "base_codigo" = '1.1.06' WHERE "codigo" = '1.1.06' AND "tipo" = 'activo' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '1.01.99.00', "concepto_sii" = NULL, "nombre_oficial" = 'Anticipos a proveedores', "base_codigo" = '1.1.07' WHERE "codigo" = '1.1.07' AND "tipo" = 'activo' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '1.02.00.00', "concepto_sii" = NULL, "nombre_oficial" = 'Activo fijo', "base_codigo" = '1.2' WHERE "codigo" = '1.2' AND "tipo" = 'activo' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '1.02.13.00', "concepto_sii" = NULL, "nombre_oficial" = 'Maquinarias y equipos', "base_codigo" = '1.2.01' WHERE "codigo" = '1.2.01' AND "tipo" = 'activo' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '1.02.14.00', "concepto_sii" = NULL, "nombre_oficial" = 'Muebles y útiles', "base_codigo" = '1.2.02' WHERE "codigo" = '1.2.02' AND "tipo" = 'activo' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '1.02.17.00', "concepto_sii" = NULL, "nombre_oficial" = 'Vehículos', "base_codigo" = '1.2.03' WHERE "codigo" = '1.2.03' AND "tipo" = 'activo' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '2.00.00.00', "concepto_sii" = NULL, "nombre_oficial" = 'Pasivo', "base_codigo" = '2' WHERE "codigo" = '2' AND "tipo" = 'pasivo' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '2.01.00.00', "concepto_sii" = NULL, "nombre_oficial" = 'Pasivo circulante', "base_codigo" = '2.1' WHERE "codigo" = '2.1' AND "tipo" = 'pasivo' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '2.01.11.00', "concepto_sii" = NULL, "nombre_oficial" = 'Proveedores', "base_codigo" = '2.1.01' WHERE "codigo" = '2.1.01' AND "tipo" = 'pasivo' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '2.01.59.00', "concepto_sii" = NULL, "nombre_oficial" = 'IVA débito fiscal', "base_codigo" = '2.1.02' WHERE "codigo" = '2.1.02' AND "tipo" = 'pasivo' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '2.01.55.00', "concepto_sii" = NULL, "nombre_oficial" = 'Retenciones por pagar', "base_codigo" = '2.1.03' WHERE "codigo" = '2.1.03' AND "tipo" = 'pasivo' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '2.01.61.00', "concepto_sii" = NULL, "nombre_oficial" = 'Otros impuestos por pagar', "base_codigo" = '2.1.04' WHERE "codigo" = '2.1.04' AND "tipo" = 'pasivo' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '2.01.70.00', "concepto_sii" = NULL, "nombre_oficial" = 'Anticipos de clientes', "base_codigo" = '2.1.05' WHERE "codigo" = '2.1.05' AND "tipo" = 'pasivo' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '2.01.10.00', "concepto_sii" = NULL, "nombre_oficial" = 'Remuneraciones por pagar', "base_codigo" = '2.1.06' WHERE "codigo" = '2.1.06' AND "tipo" = 'pasivo' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '2.02.00.00', "concepto_sii" = NULL, "nombre_oficial" = 'Pasivo de largo plazo', "base_codigo" = '2.2' WHERE "codigo" = '2.2' AND "tipo" = 'pasivo' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '2.02.01.00', "concepto_sii" = NULL, "nombre_oficial" = 'Préstamos bancarios', "base_codigo" = '2.2.01' WHERE "codigo" = '2.2.01' AND "tipo" = 'pasivo' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '2.03.00.00', "concepto_sii" = NULL, "nombre_oficial" = 'Patrimonio', "base_codigo" = '3' WHERE "codigo" = '3' AND "tipo" = 'patrimonio' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '2.03.01.00', "concepto_sii" = NULL, "nombre_oficial" = 'Capital', "base_codigo" = '3.1.01' WHERE "codigo" = '3.1.01' AND "tipo" = 'patrimonio' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '2.03.06.00', "concepto_sii" = NULL, "nombre_oficial" = 'Resultados acumulados', "base_codigo" = '3.1.02' WHERE "codigo" = '3.1.02' AND "tipo" = 'patrimonio' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = NULL, "concepto_sii" = NULL, "nombre_oficial" = 'Resultado del ejercicio', "base_codigo" = '3.1.03' WHERE "codigo" = '3.1.03' AND "tipo" = 'patrimonio' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '3.01.00.00', "concepto_sii" = NULL, "nombre_oficial" = 'Ingresos', "base_codigo" = '4' WHERE "codigo" = '4' AND "tipo" = 'ingreso' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '3.01.01.00', "concepto_sii" = 1657, "nombre_oficial" = 'Ventas', "base_codigo" = '4.1.01' WHERE "codigo" = '4.1.01' AND "tipo" = 'ingreso' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '3.01.01.00', "concepto_sii" = 1657, "nombre_oficial" = 'Ventas exentas', "base_codigo" = '4.1.02' WHERE "codigo" = '4.1.02' AND "tipo" = 'ingreso' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '3.02.03.00', "concepto_sii" = 1660, "nombre_oficial" = 'Otros ingresos', "base_codigo" = '4.1.03' WHERE "codigo" = '4.1.03' AND "tipo" = 'ingreso' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '3.01.00.00', "concepto_sii" = NULL, "nombre_oficial" = 'Costos y gastos', "base_codigo" = '5' WHERE "codigo" = '5' AND "tipo" = 'gasto' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '3.01.02.00', "concepto_sii" = NULL, "nombre_oficial" = 'Costo de ventas', "base_codigo" = '5.1' WHERE "codigo" = '5.1' AND "tipo" = 'gasto' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '3.01.02.00', "concepto_sii" = 1661, "nombre_oficial" = 'Compras', "base_codigo" = '5.1.01' WHERE "codigo" = '5.1.01' AND "tipo" = 'gasto' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '3.01.02.00', "concepto_sii" = 1661, "nombre_oficial" = 'Compras exentas', "base_codigo" = '5.1.02' WHERE "codigo" = '5.1.02' AND "tipo" = 'gasto' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '3.01.03.00', "concepto_sii" = NULL, "nombre_oficial" = 'Gastos de administración y ventas', "base_codigo" = '5.2' WHERE "codigo" = '5.2' AND "tipo" = 'gasto' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '3.01.03.00', "concepto_sii" = 1140, "nombre_oficial" = 'Arriendos', "base_codigo" = '5.2.01' WHERE "codigo" = '5.2.01' AND "tipo" = 'gasto' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '3.01.03.00', "concepto_sii" = 1662, "nombre_oficial" = 'Remuneraciones', "base_codigo" = '5.2.02' WHERE "codigo" = '5.2.02' AND "tipo" = 'gasto' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '3.01.03.00', "concepto_sii" = 1671, "nombre_oficial" = 'Honorarios', "base_codigo" = '5.2.03' WHERE "codigo" = '5.2.03' AND "tipo" = 'gasto' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '3.01.03.00', "concepto_sii" = 1671, "nombre_oficial" = 'Servicios básicos', "base_codigo" = '5.2.04' WHERE "codigo" = '5.2.04' AND "tipo" = 'gasto' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '3.01.03.00', "concepto_sii" = 1671, "nombre_oficial" = 'Internet y telefonía', "base_codigo" = '5.2.05' WHERE "codigo" = '5.2.05' AND "tipo" = 'gasto' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '3.01.03.00', "concepto_sii" = 1671, "nombre_oficial" = 'Transporte y fletes', "base_codigo" = '5.2.06' WHERE "codigo" = '5.2.06' AND "tipo" = 'gasto' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '3.01.03.00', "concepto_sii" = 1671, "nombre_oficial" = 'Combustible', "base_codigo" = '5.2.07' WHERE "codigo" = '5.2.07' AND "tipo" = 'gasto' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '3.01.03.00', "concepto_sii" = 1671, "nombre_oficial" = 'Mantención', "base_codigo" = '5.2.08' WHERE "codigo" = '5.2.08' AND "tipo" = 'gasto' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '3.02.07.00', "concepto_sii" = 1666, "nombre_oficial" = 'Comisiones bancarias', "base_codigo" = '5.2.09' WHERE "codigo" = '5.2.09' AND "tipo" = 'gasto' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '3.05.16.00', "concepto_sii" = 1671, "nombre_oficial" = 'Impuestos y patentes', "base_codigo" = '5.2.10' WHERE "codigo" = '5.2.10' AND "tipo" = 'gasto' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '3.01.03.00', "concepto_sii" = 1671, "nombre_oficial" = 'Seguros', "base_codigo" = '5.2.11' WHERE "codigo" = '5.2.11' AND "tipo" = 'gasto' AND "base_codigo" IS NULL;
UPDATE "cuentas_contables" SET "codigo_sii" = '3.01.03.00', "concepto_sii" = 1671, "nombre_oficial" = 'Otros gastos', "base_codigo" = '5.2.99' WHERE "codigo" = '5.2.99' AND "tipo" = 'gasto' AND "base_codigo" IS NULL;
