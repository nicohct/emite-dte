-- CreateEnum
CREATE TYPE "TipoTareaSii" AS ENUM ('respaldo', 'casillas');

-- CreateEnum
CREATE TYPE "EstadoTareaSii" AS ENUM ('pendiente', 'en_curso', 'completada', 'error');

-- CreateEnum
CREATE TYPE "OrigenRecibido" AS ENUM ('correo', 'sii');

-- CreateEnum
CREATE TYPE "EstadoRecibido" AS ENUM ('pendiente', 'aceptado', 'reclamado');

-- CreateTable
CREATE TABLE "tareas_sii" (
    "id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "tipo" "TipoTareaSii" NOT NULL,
    "estado" "EstadoTareaSii" NOT NULL DEFAULT 'pendiente',
    "parametros" JSONB NOT NULL,
    "avance" JSONB NOT NULL DEFAULT '{}',
    "detalle" JSONB NOT NULL DEFAULT '[]',
    "error_codigo" TEXT,
    "error_mensaje" TEXT,
    "creado_por_tipo" "ActorTipo" NOT NULL DEFAULT 'sistema',
    "creado_por_id" TEXT,
    "iniciada_en" TIMESTAMP(3),
    "terminada_en" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tareas_sii_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dtes_recibidos" (
    "id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "ambiente" "Ambiente" NOT NULL,
    "origen" "OrigenRecibido" NOT NULL,
    "rut_emisor" TEXT NOT NULL,
    "razon_social_emisor" TEXT NOT NULL,
    "tipo_dte" INTEGER NOT NULL,
    "folio" INTEGER NOT NULL,
    "fecha_emision" DATE NOT NULL,
    "monto_neto" BIGINT NOT NULL DEFAULT 0,
    "monto_exento" BIGINT NOT NULL DEFAULT 0,
    "iva" BIGINT NOT NULL DEFAULT 0,
    "monto_total" BIGINT NOT NULL DEFAULT 0,
    "xml_dte" TEXT NOT NULL,
    "xml_sha256" TEXT NOT NULL,
    "firma_valida" BOOLEAN NOT NULL,
    "timbre_valido" BOOLEAN NOT NULL,
    "errores" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "recibido_en" TIMESTAMP(3) NOT NULL,
    "plazo_reclamo" DATE NOT NULL,
    "estado" "EstadoRecibido" NOT NULL DEFAULT 'pendiente',
    "estado_nota" TEXT,
    "estado_en" TIMESTAMP(3),
    "estado_por_id" TEXT,
    "correo_mensaje_id" TEXT,
    "correo_de" TEXT,
    "acuse_xml" TEXT,
    "acuse_enviado_en" TIMESTAMP(3),
    "acuse_a" TEXT,
    "acuse_error" TEXT,
    "proveedor_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dtes_recibidos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "casillas_leidas" (
    "id" UUID NOT NULL,
    "casilla" TEXT NOT NULL,
    "uid_validity" BIGINT NOT NULL,
    "ultimo_uid" BIGINT NOT NULL,
    "leida_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ultimo_error" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "casillas_leidas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "tareas_sii_emisor_id_created_at_idx" ON "tareas_sii"("emisor_id", "created_at");

-- CreateIndex
CREATE INDEX "dtes_recibidos_emisor_id_estado_plazo_reclamo_idx" ON "dtes_recibidos"("emisor_id", "estado", "plazo_reclamo");

-- CreateIndex
CREATE UNIQUE INDEX "dtes_recibidos_emisor_id_ambiente_rut_emisor_tipo_dte_folio_key" ON "dtes_recibidos"("emisor_id", "ambiente", "rut_emisor", "tipo_dte", "folio");

-- CreateIndex
CREATE UNIQUE INDEX "casillas_leidas_casilla_key" ON "casillas_leidas"("casilla");

-- AddForeignKey
ALTER TABLE "tareas_sii" ADD CONSTRAINT "tareas_sii_emisor_id_fkey" FOREIGN KEY ("emisor_id") REFERENCES "emisores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dtes_recibidos" ADD CONSTRAINT "dtes_recibidos_emisor_id_fkey" FOREIGN KEY ("emisor_id") REFERENCES "emisores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dtes_recibidos" ADD CONSTRAINT "dtes_recibidos_proveedor_id_fkey" FOREIGN KEY ("proveedor_id") REFERENCES "empresas"("id") ON DELETE SET NULL ON UPDATE CASCADE;
