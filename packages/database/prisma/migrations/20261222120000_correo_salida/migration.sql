-- Correo de salida configurable por un Administrador y recuperación de contraseña por correo.
-- Aditiva: sin fila en "correo_salida" todo sigue con SMTP_* del .env.
-- Rollback: DROP TABLE "recuperaciones_clave"; DROP TABLE "correo_salida";

-- CreateTable
CREATE TABLE "recuperaciones_clave" (
    "id" UUID NOT NULL,
    "usuario_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "creada_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expira_en" TIMESTAMP(3) NOT NULL,
    "usada_en" TIMESTAMP(3),
    "ip" TEXT,

    CONSTRAINT "recuperaciones_clave_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "correo_salida" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "host" TEXT NOT NULL,
    "puerto" INTEGER NOT NULL DEFAULT 587,
    "seguridad" TEXT NOT NULL DEFAULT 'auto',
    "usuario" TEXT,
    "clave_cifrada" BYTEA,
    "remitente" TEXT NOT NULL,
    "nombre_remitente" TEXT,
    "avisos_para" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "verificado_en" TIMESTAMP(3),
    "ultimo_error" TEXT,
    "actualizado_por" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "correo_salida_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "recuperaciones_clave_token_hash_key" ON "recuperaciones_clave"("token_hash");

-- CreateIndex
CREATE INDEX "recuperaciones_clave_usuario_id_creada_en_idx" ON "recuperaciones_clave"("usuario_id", "creada_en");

-- AddForeignKey
ALTER TABLE "recuperaciones_clave" ADD CONSTRAINT "recuperaciones_clave_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;
