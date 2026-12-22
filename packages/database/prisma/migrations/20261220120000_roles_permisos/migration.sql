-- Permisos por área y acción, por usuario y empresa (ADR-033, Etapa 1 lote P1).
-- Sólo agrega: ninguna columna ni fila existente cambia. `usuarios.rol` sigue mandando mientras
-- `usuarios.rol_id` sea null (todos los usuarios actuales), como el rol base equivalente
-- (admin → Administrador, emisor → Emisor, consulta → Consulta), así que nadie gana ni pierde
-- permisos. Los roles base se siembran aquí y la API los pone al día al arrancar.
--
-- Para volver atrás (con la versión anterior de la API desplegada):
--   DROP TABLE "usuarios_emisores";
--   ALTER TABLE "usuarios" DROP COLUMN "rol_id";
--   DROP TABLE "roles";
--   DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261220120000_roles_permisos';

-- AlterTable
ALTER TABLE "usuarios" ADD COLUMN     "rol_id" UUID;

-- CreateTable
CREATE TABLE "roles" (
    "id" UUID NOT NULL,
    "clave" TEXT,
    "nombre" TEXT NOT NULL,
    "descripcion" TEXT NOT NULL DEFAULT '',
    "todo" BOOLEAN NOT NULL DEFAULT false,
    "permisos" TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usuarios_emisores" (
    "usuario_id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "usuarios_emisores_pkey" PRIMARY KEY ("usuario_id","emisor_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "roles_clave_key" ON "roles"("clave");

-- CreateIndex
CREATE UNIQUE INDEX "roles_nombre_key" ON "roles"("nombre");

-- CreateIndex
CREATE INDEX "usuarios_emisores_emisor_id_idx" ON "usuarios_emisores"("emisor_id");

-- CreateIndex
CREATE INDEX "usuarios_rol_id_idx" ON "usuarios"("rol_id");

-- AddForeignKey
ALTER TABLE "usuarios" ADD CONSTRAINT "usuarios_rol_id_fkey" FOREIGN KEY ("rol_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usuarios_emisores" ADD CONSTRAINT "usuarios_emisores_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usuarios_emisores" ADD CONSTRAINT "usuarios_emisores_emisor_id_fkey" FOREIGN KEY ("emisor_id") REFERENCES "emisores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Roles base (packages/shared/src/permisos.ts, ROLES_BASE)
INSERT INTO "roles" ("id", "clave", "nombre", "descripcion", "todo", "permisos", "updated_at") VALUES
    (gen_random_uuid(), 'administrador', 'Administrador', 'Todo, incluidos usuarios, roles, integraciones y configuración', true, ARRAY[]::TEXT[], CURRENT_TIMESTAMP),
    (gen_random_uuid(), 'emisor', 'Emisor', 'Emite y gestiona documentos, cotizaciones, compras y catálogo', false, ARRAY['ventas:ver', 'ventas:crear', 'ventas:modificar', 'ventas:sensible', 'compras:ver', 'compras:crear', 'compras:modificar', 'compras:sensible', 'inventario:ver', 'inventario:crear', 'inventario:modificar', 'inventario:sensible', 'finanzas:ver', 'finanzas:crear', 'finanzas:modificar', 'configuracion:ver']::TEXT[], CURRENT_TIMESTAMP),
    (gen_random_uuid(), 'consulta', 'Consulta', 'Sólo lectura', false, ARRAY['ventas:ver', 'compras:ver', 'inventario:ver', 'finanzas:ver', 'configuracion:ver']::TEXT[], CURRENT_TIMESTAMP),
    (gen_random_uuid(), 'vendedor', 'Vendedor', 'Arma cotizaciones, borradores y clientes, sin emitir al SII', false, ARRAY['ventas:ver', 'ventas:crear', 'ventas:modificar', 'inventario:ver']::TEXT[], CURRENT_TIMESTAMP),
    (gen_random_uuid(), 'bodega', 'Bodega', 'Productos, stock y recepción de compras', false, ARRAY['inventario:ver', 'inventario:crear', 'inventario:modificar', 'inventario:sensible', 'compras:ver', 'compras:crear', 'compras:modificar']::TEXT[], CURRENT_TIMESTAMP),
    (gen_random_uuid(), 'contador', 'Contador', 'Lee ventas y compras; registro, finanzas y contabilidad completos', false, ARRAY['ventas:ver', 'compras:ver', 'inventario:ver', 'finanzas:ver', 'finanzas:crear', 'finanzas:modificar', 'finanzas:sensible', 'contabilidad:ver', 'contabilidad:crear', 'contabilidad:modificar', 'contabilidad:sensible', 'configuracion:ver']::TEXT[], CURRENT_TIMESTAMP);
