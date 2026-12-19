-- CreateEnum
CREATE TYPE "EstadoIdempotencia" AS ENUM ('en_curso', 'completada');

-- CreateEnum
CREATE TYPE "EstadoEntrega" AS ENUM ('pendiente', 'entregada', 'fallida');

-- CreateTable
CREATE TABLE "idempotencia" (
    "id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "credencial" TEXT NOT NULL,
    "clave" TEXT NOT NULL,
    "operacion" TEXT NOT NULL,
    "huella" TEXT NOT NULL,
    "estado" "EstadoIdempotencia" NOT NULL DEFAULT 'en_curso',
    "dte_id" UUID,
    "status" INTEGER,
    "respuesta" TEXT,
    "bloqueada_hasta" TIMESTAMP(3) NOT NULL,
    "expira_en" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "idempotencia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhooks" (
    "id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "url" TEXT NOT NULL,
    "descripcion" TEXT,
    "eventos" TEXT[],
    "secreto_cifrado" BYTEA NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creado_por_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "webhooks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_entregas" (
    "id" UUID NOT NULL,
    "webhook_id" UUID NOT NULL,
    "evento" TEXT NOT NULL,
    "dte_id" UUID,
    "cuerpo" TEXT NOT NULL,
    "estado" "EstadoEntrega" NOT NULL DEFAULT 'pendiente',
    "intentos" INTEGER NOT NULL DEFAULT 0,
    "proximo_intento_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ultimo_status" INTEGER,
    "ultimo_error" TEXT,
    "ultima_respuesta" TEXT,
    "entregada_en" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "webhook_entregas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idempotencia_expira_en_idx" ON "idempotencia"("expira_en");

-- CreateIndex
CREATE UNIQUE INDEX "idempotencia_emisor_id_credencial_clave_key" ON "idempotencia"("emisor_id", "credencial", "clave");

-- CreateIndex
CREATE INDEX "webhooks_emisor_id_idx" ON "webhooks"("emisor_id");

-- CreateIndex
CREATE INDEX "webhook_entregas_webhook_id_created_at_idx" ON "webhook_entregas"("webhook_id", "created_at");

-- CreateIndex
CREATE INDEX "webhook_entregas_estado_proximo_intento_en_idx" ON "webhook_entregas"("estado", "proximo_intento_en");

-- AddForeignKey
ALTER TABLE "webhooks" ADD CONSTRAINT "webhooks_emisor_id_fkey" FOREIGN KEY ("emisor_id") REFERENCES "emisores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webhook_entregas" ADD CONSTRAINT "webhook_entregas_webhook_id_fkey" FOREIGN KEY ("webhook_id") REFERENCES "webhooks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
