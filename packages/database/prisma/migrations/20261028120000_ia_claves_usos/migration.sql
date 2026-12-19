-- Inteligencia artificial (ADR-029): claves de proveedores cifradas, límites de gasto y registro de uso

-- CreateEnum
CREATE TYPE "ProveedorIa" AS ENUM ('anthropic', 'openai', 'google');

-- CreateEnum
CREATE TYPE "ResultadoIa" AS ENUM ('ok', 'sin_datos', 'error');

-- CreateTable
CREATE TABLE "ia_claves" (
    "id" UUID NOT NULL,
    "proveedor" "ProveedorIa" NOT NULL,
    "clave_cifrada" BYTEA NOT NULL,
    "prefijo" TEXT NOT NULL,
    "workspace_id" TEXT,
    "verificada_en" TIMESTAMP(3),
    "ultimo_uso_en" TIMESTAMP(3),
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creada_por_id" TEXT,
    "revocada_en" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ia_claves_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ia_limites" (
    "funcion" TEXT NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "presupuesto_mensual_usd" DECIMAL(12,4),
    "limite_diario_usd" DECIMAL(12,4),
    "max_usos_dia" INTEGER,
    "aviso_porcentaje" INTEGER NOT NULL DEFAULT 80,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ia_limites_pkey" PRIMARY KEY ("funcion")
);

-- CreateTable
CREATE TABLE "ia_usos" (
    "id" UUID NOT NULL,
    "emisor_id" UUID,
    "funcion" TEXT NOT NULL,
    "proveedor" "ProveedorIa" NOT NULL,
    "modelo" TEXT NOT NULL,
    "referencia" TEXT,
    "tokens_entrada" INTEGER NOT NULL DEFAULT 0,
    "tokens_salida" INTEGER NOT NULL DEFAULT 0,
    "tokens_cache_lectura" INTEGER NOT NULL DEFAULT 0,
    "tokens_cache_escritura" INTEGER NOT NULL DEFAULT 0,
    "busquedas" INTEGER NOT NULL DEFAULT 0,
    "costo_usd" DECIMAL(12,6) NOT NULL,
    "ms" INTEGER NOT NULL,
    "resultado" "ResultadoIa" NOT NULL,
    "error" TEXT,
    "actor_tipo" "ActorTipo" NOT NULL,
    "actor_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ia_usos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ia_claves_proveedor_activo_idx" ON "ia_claves"("proveedor", "activo");

-- CreateIndex
CREATE INDEX "ia_usos_created_at_idx" ON "ia_usos"("created_at");

-- CreateIndex
CREATE INDEX "ia_usos_funcion_created_at_idx" ON "ia_usos"("funcion", "created_at");

-- CreateIndex
CREATE INDEX "ia_usos_emisor_id_created_at_idx" ON "ia_usos"("emisor_id", "created_at");
