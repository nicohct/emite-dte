-- Registro de Compras y Ventas del SII e IVA del F29 (ADR-024)

-- AlterEnum
ALTER TYPE "TipoTareaSii" ADD VALUE 'registro';

-- CreateEnum
CREATE TYPE "OperacionRcv" AS ENUM ('ventas', 'compras');

-- CreateEnum
CREATE TYPE "EstadoRcv" AS ENUM ('REGISTRO', 'PENDIENTE', 'NO_INCLUIR', 'RECLAMADO');

-- CreateEnum
CREATE TYPE "CuadraturaRcv" AS ENUM ('coincide', 'monto_distinto', 'solo_sii');

-- AlterTable
ALTER TABLE "emisores" ADD COLUMN     "config_iva" JSONB NOT NULL DEFAULT '{}';

-- CreateTable
CREATE TABLE "rcv_secciones" (
    "id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "periodo" TEXT NOT NULL,
    "operacion" "OperacionRcv" NOT NULL,
    "estado" "EstadoRcv" NOT NULL,
    "resumen_sii" JSONB,
    "resumen_en" TIMESTAMP(3),
    "detalle_en" TIMESTAMP(3),
    "archivo_nombre" TEXT,
    "archivo_sha256" TEXT,
    "cargado_por_tipo" "ActorTipo",
    "cargado_por_id" TEXT,
    "filas" INTEGER NOT NULL DEFAULT 0,
    "filas_con_error" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rcv_secciones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rcv_documentos" (
    "id" UUID NOT NULL,
    "seccion_id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "periodo" TEXT NOT NULL,
    "operacion" "OperacionRcv" NOT NULL,
    "estado" "EstadoRcv" NOT NULL,
    "tipo_dte" INTEGER NOT NULL,
    "folio" INTEGER NOT NULL,
    "rut_contraparte" TEXT NOT NULL,
    "razon_social" TEXT NOT NULL,
    "fecha_emision" DATE NOT NULL,
    "fecha_recepcion_sii" TIMESTAMP(3),
    "fecha_acuse" TIMESTAMP(3),
    "fecha_reclamo" TIMESTAMP(3),
    "tipo_transaccion" TEXT,
    "monto_exento" BIGINT NOT NULL DEFAULT 0,
    "monto_neto" BIGINT NOT NULL DEFAULT 0,
    "iva" BIGINT NOT NULL DEFAULT 0,
    "iva_no_recuperable" BIGINT NOT NULL DEFAULT 0,
    "codigo_iva_no_recuperable" TEXT,
    "iva_uso_comun" BIGINT NOT NULL DEFAULT 0,
    "neto_activo_fijo" BIGINT NOT NULL DEFAULT 0,
    "iva_activo_fijo" BIGINT NOT NULL DEFAULT 0,
    "iva_retenido" BIGINT NOT NULL DEFAULT 0,
    "otros_impuestos" JSONB,
    "monto_total" BIGINT NOT NULL,
    "ref_tipo" INTEGER,
    "ref_folio" INTEGER,
    "datos_fuente" JSONB NOT NULL,
    "dte_id" UUID,
    "dte_sin_xml_id" UUID,
    "dte_recibido_id" UUID,
    "cuadratura" "CuadraturaRcv" NOT NULL,
    "diferencias" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rcv_documentos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "f29_periodos" (
    "id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "periodo" TEXT NOT NULL,
    "propuesta_sii" JSONB,
    "declarado" JSONB,
    "nota" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "f29_periodos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "rcv_secciones_emisor_id_periodo_operacion_estado_key" ON "rcv_secciones"("emisor_id", "periodo", "operacion", "estado");

-- CreateIndex
CREATE INDEX "rcv_documentos_emisor_id_periodo_operacion_idx" ON "rcv_documentos"("emisor_id", "periodo", "operacion");

-- CreateIndex
CREATE UNIQUE INDEX "rcv_documentos_seccion_id_tipo_dte_folio_rut_contraparte_key" ON "rcv_documentos"("seccion_id", "tipo_dte", "folio", "rut_contraparte");

-- CreateIndex
CREATE UNIQUE INDEX "f29_periodos_emisor_id_periodo_key" ON "f29_periodos"("emisor_id", "periodo");

-- AddForeignKey
ALTER TABLE "rcv_secciones" ADD CONSTRAINT "rcv_secciones_emisor_id_fkey" FOREIGN KEY ("emisor_id") REFERENCES "emisores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rcv_documentos" ADD CONSTRAINT "rcv_documentos_seccion_id_fkey" FOREIGN KEY ("seccion_id") REFERENCES "rcv_secciones"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "f29_periodos" ADD CONSTRAINT "f29_periodos_emisor_id_fkey" FOREIGN KEY ("emisor_id") REFERENCES "emisores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
