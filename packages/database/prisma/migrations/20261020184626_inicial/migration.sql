-- CreateEnum
CREATE TYPE "Ambiente" AS ENUM ('certificacion', 'produccion');

-- CreateEnum
CREATE TYPE "EstadoCaf" AS ENUM ('activo', 'agotado', 'anulado');

-- CreateEnum
CREATE TYPE "EstadoFolio" AS ENUM ('usado', 'anulado');

-- CreateEnum
CREATE TYPE "TipoCliente" AS ENUM ('empresa', 'consumidor_final');

-- CreateEnum
CREATE TYPE "CondicionPago" AS ENUM ('contado', 'credito');

-- CreateEnum
CREATE TYPE "TipoProducto" AS ENUM ('bien', 'servicio');

-- CreateEnum
CREATE TYPE "EstadoDte" AS ENUM ('borrador', 'emitido', 'enviado_sii', 'aceptado', 'aceptado_reparos', 'rechazado', 'folio_anulado', 'anulado');

-- CreateEnum
CREATE TYPE "OrigenDte" AS ENUM ('propio', 'SISTEMA_ANTERIOR', 'SII_GRATUITO', 'otro');

-- CreateEnum
CREATE TYPE "EstadoEnvio" AS ENUM ('pendiente', 'enviado', 'EPR', 'RPR', 'RCT', 'RCH', 'RSC', 'RFR', 'RCR', 'error_red');

-- CreateEnum
CREATE TYPE "ActorTipo" AS ENUM ('usuario', 'api_key', 'sistema');

-- CreateEnum
CREATE TYPE "RolUsuario" AS ENUM ('admin', 'emisor', 'consulta');

-- CreateTable
CREATE TABLE "emisores" (
    "id" UUID NOT NULL,
    "rut" TEXT NOT NULL,
    "razon_social" TEXT NOT NULL,
    "giro" TEXT NOT NULL,
    "actecos" INTEGER[],
    "direccion" TEXT NOT NULL,
    "comuna" TEXT NOT NULL,
    "ciudad" TEXT NOT NULL,
    "telefono" TEXT,
    "email" TEXT,
    "oficina_sii" TEXT,
    "nro_resolucion" INTEGER NOT NULL DEFAULT 0,
    "fecha_resolucion" DATE,
    "casilla_intercambio" TEXT,
    "logo_path" TEXT,
    "ambiente" "Ambiente" NOT NULL DEFAULT 'certificacion',
    "plantilla_config" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "emisores_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "certificados" (
    "id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "rut_titular" TEXT NOT NULL,
    "nombre_titular" TEXT NOT NULL,
    "pfx_cifrado" BYTEA NOT NULL,
    "pfx_password_cifrado" BYTEA NOT NULL,
    "vigente_desde" TIMESTAMP(3) NOT NULL,
    "vigente_hasta" TIMESTAMP(3) NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "certificados_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "caf" (
    "id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "ambiente" "Ambiente" NOT NULL,
    "tipo_dte" INTEGER NOT NULL,
    "folio_desde" INTEGER NOT NULL,
    "folio_hasta" INTEGER NOT NULL,
    "fecha_autorizacion" DATE NOT NULL,
    "xml_cifrado" BYTEA NOT NULL,
    "folio_siguiente" INTEGER NOT NULL,
    "estado" "EstadoCaf" NOT NULL DEFAULT 'activo',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "caf_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "folios_asignados" (
    "id" UUID NOT NULL,
    "caf_id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "ambiente" "Ambiente" NOT NULL,
    "tipo_dte" INTEGER NOT NULL,
    "folio" INTEGER NOT NULL,
    "dte_id" UUID,
    "estado" "EstadoFolio" NOT NULL DEFAULT 'usado',
    "asignado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "folios_asignados_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "empresas" (
    "id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "rut" TEXT NOT NULL,
    "razon_social" TEXT NOT NULL,
    "giro" TEXT,
    "es_cliente" BOOLEAN NOT NULL DEFAULT true,
    "es_proveedor" BOOLEAN NOT NULL DEFAULT false,
    "tipo_cliente" "TipoCliente" NOT NULL DEFAULT 'empresa',
    "codigo_pais" TEXT NOT NULL DEFAULT 'CL',
    "email_dte" TEXT,
    "condicion_pago" "CondicionPago" NOT NULL DEFAULT 'contado',
    "dias_credito" INTEGER NOT NULL DEFAULT 0,
    "notas" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "empresas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "empresa_direcciones" (
    "id" UUID NOT NULL,
    "empresa_id" UUID NOT NULL,
    "direccion" TEXT NOT NULL,
    "comuna" TEXT NOT NULL,
    "ciudad" TEXT NOT NULL,
    "es_principal" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "empresa_direcciones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "empresa_contactos" (
    "id" UUID NOT NULL,
    "empresa_id" UUID NOT NULL,
    "nombre" TEXT NOT NULL,
    "email" TEXT,
    "telefono" TEXT,
    "cargo" TEXT,

    CONSTRAINT "empresa_contactos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "productos" (
    "id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "codigo" TEXT NOT NULL,
    "nombre" VARCHAR(80) NOT NULL,
    "descripcion" TEXT,
    "tipo" "TipoProducto" NOT NULL DEFAULT 'bien',
    "unidad" TEXT NOT NULL DEFAULT 'UN',
    "precio_neto" BIGINT NOT NULL,
    "exento" BOOLEAN NOT NULL DEFAULT false,
    "impuesto_adicional_codigo" INTEGER,
    "categoria" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "productos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "producto_precios" (
    "id" UUID NOT NULL,
    "producto_id" UUID NOT NULL,
    "precio_neto" BIGINT NOT NULL,
    "vigente_desde" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "producto_precios_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dtes" (
    "id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "ambiente" "Ambiente" NOT NULL,
    "origen" "OrigenDte" NOT NULL DEFAULT 'propio',
    "tipo_dte" INTEGER NOT NULL,
    "folio" INTEGER,
    "fecha_emision" DATE NOT NULL,
    "fecha_vencimiento" DATE,
    "forma_pago" INTEGER NOT NULL DEFAULT 1,
    "receptor_id" UUID,
    "receptor_snapshot" JSONB NOT NULL,
    "monto_neto" BIGINT NOT NULL DEFAULT 0,
    "monto_exento" BIGINT NOT NULL DEFAULT 0,
    "tasa_iva" DECIMAL(5,2) NOT NULL DEFAULT 19,
    "iva" BIGINT NOT NULL DEFAULT 0,
    "monto_total" BIGINT NOT NULL DEFAULT 0,
    "descuento_global_pct" DECIMAL(5,2),
    "descuento_global_monto" BIGINT,
    "estado" "EstadoDte" NOT NULL DEFAULT 'borrador',
    "estado_sii" TEXT,
    "estado_sii_detalle" TEXT,
    "track_id" TEXT,
    "xml_dte" TEXT,
    "xml_sobre_sii" TEXT,
    "xml_sobre_cliente" TEXT,
    "xml_sha256" TEXT,
    "ted" TEXT,
    "pdf_path" TEXT,
    "plantilla_version" TEXT,
    "enviado_receptor_en" TIMESTAMP(3),
    "observaciones" TEXT,
    "created_by_tipo" "ActorTipo" NOT NULL DEFAULT 'sistema',
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dtes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dte_items" (
    "id" UUID NOT NULL,
    "dte_id" UUID NOT NULL,
    "nro_linea" INTEGER NOT NULL,
    "producto_id" UUID,
    "codigo" TEXT,
    "nombre" VARCHAR(80) NOT NULL,
    "descripcion" TEXT,
    "cantidad" DECIMAL(18,6) NOT NULL,
    "unidad" TEXT,
    "precio_unitario" DECIMAL(18,6) NOT NULL,
    "descuento_pct" DECIMAL(5,2),
    "descuento_monto" BIGINT,
    "monto" BIGINT NOT NULL,
    "exento" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "dte_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dte_referencias" (
    "id" UUID NOT NULL,
    "dte_id" UUID NOT NULL,
    "nro_linea" INTEGER NOT NULL,
    "tipo_doc_ref" TEXT NOT NULL,
    "folio_ref" TEXT NOT NULL,
    "fecha_ref" DATE NOT NULL,
    "codigo_ref" INTEGER,
    "razon" TEXT,

    CONSTRAINT "dte_referencias_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "envios_sii" (
    "id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "ambiente" "Ambiente" NOT NULL,
    "xml_envio" TEXT NOT NULL,
    "track_id" TEXT,
    "estado" "EstadoEnvio" NOT NULL DEFAULT 'pendiente',
    "respuesta_upload" JSONB,
    "respuesta_estado" JSONB,
    "intentos" INTEGER NOT NULL DEFAULT 0,
    "proximo_intento_en" TIMESTAMP(3),
    "ultimo_error" TEXT,
    "enviado_en" TIMESTAMP(3),
    "resuelto_en" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "envios_sii_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "envios_sii_dtes" (
    "envio_id" UUID NOT NULL,
    "dte_id" UUID NOT NULL,
    "estado_dte" TEXT,
    "glosa" TEXT,

    CONSTRAINT "envios_sii_dtes_pkey" PRIMARY KEY ("envio_id","dte_id")
);

-- CreateTable
CREATE TABLE "dte_eventos" (
    "id" UUID NOT NULL,
    "dte_id" UUID NOT NULL,
    "tipo" TEXT NOT NULL,
    "payload" JSONB,
    "actor_tipo" "ActorTipo" NOT NULL,
    "actor_id" TEXT,
    "ocurrido_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dte_eventos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usuarios" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "rol" "RolUsuario" NOT NULL DEFAULT 'consulta',
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "ultimo_acceso" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "usuarios_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "api_keys" (
    "id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "nombre" TEXT NOT NULL,
    "key_hash" TEXT NOT NULL,
    "prefijo" TEXT NOT NULL,
    "alcances" TEXT[],
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "ultimo_uso_en" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "api_keys_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auditoria" (
    "id" UUID NOT NULL,
    "tabla" TEXT NOT NULL,
    "registro_id" TEXT NOT NULL,
    "accion" TEXT NOT NULL,
    "antes" JSONB,
    "despues" JSONB,
    "actor_tipo" "ActorTipo" NOT NULL,
    "actor_id" TEXT,
    "en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auditoria_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "emisores_rut_key" ON "emisores"("rut");

-- CreateIndex
CREATE INDEX "certificados_emisor_id_activo_idx" ON "certificados"("emisor_id", "activo");

-- CreateIndex
CREATE INDEX "caf_emisor_id_ambiente_tipo_dte_estado_idx" ON "caf"("emisor_id", "ambiente", "tipo_dte", "estado");

-- CreateIndex
CREATE UNIQUE INDEX "caf_emisor_id_ambiente_tipo_dte_folio_desde_key" ON "caf"("emisor_id", "ambiente", "tipo_dte", "folio_desde");

-- CreateIndex
CREATE UNIQUE INDEX "folios_asignados_emisor_id_ambiente_tipo_dte_folio_key" ON "folios_asignados"("emisor_id", "ambiente", "tipo_dte", "folio");

-- CreateIndex
CREATE UNIQUE INDEX "empresas_emisor_id_rut_key" ON "empresas"("emisor_id", "rut");

-- CreateIndex
CREATE UNIQUE INDEX "productos_emisor_id_codigo_key" ON "productos"("emisor_id", "codigo");

-- CreateIndex
CREATE INDEX "dtes_receptor_id_fecha_emision_idx" ON "dtes"("receptor_id", "fecha_emision");

-- CreateIndex
CREATE INDEX "dtes_emisor_id_estado_idx" ON "dtes"("emisor_id", "estado");

-- CreateIndex
CREATE UNIQUE INDEX "dtes_emisor_id_ambiente_tipo_dte_folio_key" ON "dtes"("emisor_id", "ambiente", "tipo_dte", "folio");

-- CreateIndex
CREATE UNIQUE INDEX "dte_items_dte_id_nro_linea_key" ON "dte_items"("dte_id", "nro_linea");

-- CreateIndex
CREATE UNIQUE INDEX "dte_referencias_dte_id_nro_linea_key" ON "dte_referencias"("dte_id", "nro_linea");

-- CreateIndex
CREATE INDEX "envios_sii_estado_proximo_intento_en_idx" ON "envios_sii"("estado", "proximo_intento_en");

-- CreateIndex
CREATE INDEX "dte_eventos_dte_id_ocurrido_en_idx" ON "dte_eventos"("dte_id", "ocurrido_en");

-- CreateIndex
CREATE UNIQUE INDEX "usuarios_email_key" ON "usuarios"("email");

-- CreateIndex
CREATE UNIQUE INDEX "api_keys_key_hash_key" ON "api_keys"("key_hash");

-- CreateIndex
CREATE INDEX "auditoria_tabla_registro_id_idx" ON "auditoria"("tabla", "registro_id");

-- AddForeignKey
ALTER TABLE "certificados" ADD CONSTRAINT "certificados_emisor_id_fkey" FOREIGN KEY ("emisor_id") REFERENCES "emisores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "caf" ADD CONSTRAINT "caf_emisor_id_fkey" FOREIGN KEY ("emisor_id") REFERENCES "emisores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "folios_asignados" ADD CONSTRAINT "folios_asignados_caf_id_fkey" FOREIGN KEY ("caf_id") REFERENCES "caf"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "folios_asignados" ADD CONSTRAINT "folios_asignados_dte_id_fkey" FOREIGN KEY ("dte_id") REFERENCES "dtes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "empresas" ADD CONSTRAINT "empresas_emisor_id_fkey" FOREIGN KEY ("emisor_id") REFERENCES "emisores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "empresa_direcciones" ADD CONSTRAINT "empresa_direcciones_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "empresa_contactos" ADD CONSTRAINT "empresa_contactos_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "productos" ADD CONSTRAINT "productos_emisor_id_fkey" FOREIGN KEY ("emisor_id") REFERENCES "emisores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "producto_precios" ADD CONSTRAINT "producto_precios_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "productos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dtes" ADD CONSTRAINT "dtes_emisor_id_fkey" FOREIGN KEY ("emisor_id") REFERENCES "emisores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dtes" ADD CONSTRAINT "dtes_receptor_id_fkey" FOREIGN KEY ("receptor_id") REFERENCES "empresas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dte_items" ADD CONSTRAINT "dte_items_dte_id_fkey" FOREIGN KEY ("dte_id") REFERENCES "dtes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dte_items" ADD CONSTRAINT "dte_items_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "productos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dte_referencias" ADD CONSTRAINT "dte_referencias_dte_id_fkey" FOREIGN KEY ("dte_id") REFERENCES "dtes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "envios_sii" ADD CONSTRAINT "envios_sii_emisor_id_fkey" FOREIGN KEY ("emisor_id") REFERENCES "emisores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "envios_sii_dtes" ADD CONSTRAINT "envios_sii_dtes_envio_id_fkey" FOREIGN KEY ("envio_id") REFERENCES "envios_sii"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "envios_sii_dtes" ADD CONSTRAINT "envios_sii_dtes_dte_id_fkey" FOREIGN KEY ("dte_id") REFERENCES "dtes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dte_eventos" ADD CONSTRAINT "dte_eventos_dte_id_fkey" FOREIGN KEY ("dte_id") REFERENCES "dtes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_emisor_id_fkey" FOREIGN KEY ("emisor_id") REFERENCES "emisores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
