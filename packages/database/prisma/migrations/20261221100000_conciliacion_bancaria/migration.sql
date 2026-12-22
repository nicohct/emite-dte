-- Etapa 4, lote B2: conciliación bancaria (traspasos entre cuentas y reglas aprendidas). Aditiva.
-- Rollback:
--   ALTER TABLE "movimientos_bancarios" DROP COLUMN "traspaso_id", DROP COLUMN "creado_al_conciliar";
--   DROP TABLE "reglas_conciliacion";
--   DROP TABLE "traspasos_tesoreria";
--   DROP TYPE "AccionReglaConciliacion";

-- CreateEnum
CREATE TYPE "AccionReglaConciliacion" AS ENUM ('gasto', 'traspaso', 'ignorar');

-- AlterTable
ALTER TABLE "movimientos_bancarios" ADD COLUMN     "creado_al_conciliar" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "traspaso_id" UUID;

-- CreateTable
CREATE TABLE "traspasos_tesoreria" (
    "id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "cuenta_origen_id" UUID NOT NULL,
    "cuenta_destino_id" UUID NOT NULL,
    "fecha" DATE NOT NULL,
    "monto" BIGINT NOT NULL,
    "nota" VARCHAR(300),
    "created_by_tipo" "ActorTipo" NOT NULL,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "traspasos_tesoreria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reglas_conciliacion" (
    "id" UUID NOT NULL,
    "emisor_id" UUID NOT NULL,
    "patron" VARCHAR(120) NOT NULL,
    "sentido" VARCHAR(5) NOT NULL,
    "accion" "AccionReglaConciliacion" NOT NULL,
    "categoria" VARCHAR(60),
    "descripcion" VARCHAR(200),
    "cuenta_destino_id" UUID,
    "usos" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reglas_conciliacion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "traspasos_tesoreria_cuenta_origen_id_idx" ON "traspasos_tesoreria"("cuenta_origen_id");

-- CreateIndex
CREATE INDEX "traspasos_tesoreria_cuenta_destino_id_idx" ON "traspasos_tesoreria"("cuenta_destino_id");

-- CreateIndex
CREATE UNIQUE INDEX "reglas_conciliacion_emisor_id_patron_sentido_key" ON "reglas_conciliacion"("emisor_id", "patron", "sentido");

-- CreateIndex
CREATE INDEX "movimientos_bancarios_traspaso_id_idx" ON "movimientos_bancarios"("traspaso_id");

-- AddForeignKey
ALTER TABLE "movimientos_bancarios" ADD CONSTRAINT "movimientos_bancarios_traspaso_id_fkey" FOREIGN KEY ("traspaso_id") REFERENCES "traspasos_tesoreria"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "traspasos_tesoreria" ADD CONSTRAINT "traspasos_tesoreria_emisor_id_fkey" FOREIGN KEY ("emisor_id") REFERENCES "emisores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "traspasos_tesoreria" ADD CONSTRAINT "traspasos_tesoreria_cuenta_origen_id_fkey" FOREIGN KEY ("cuenta_origen_id") REFERENCES "cuentas_tesoreria"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "traspasos_tesoreria" ADD CONSTRAINT "traspasos_tesoreria_cuenta_destino_id_fkey" FOREIGN KEY ("cuenta_destino_id") REFERENCES "cuentas_tesoreria"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reglas_conciliacion" ADD CONSTRAINT "reglas_conciliacion_emisor_id_fkey" FOREIGN KEY ("emisor_id") REFERENCES "emisores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Un traspaso va entre dos cuentas distintas y por un monto positivo.
ALTER TABLE "traspasos_tesoreria" ADD CONSTRAINT "traspasos_cuentas_distintas" CHECK ("cuenta_origen_id" <> "cuenta_destino_id");
ALTER TABLE "traspasos_tesoreria" ADD CONSTRAINT "traspasos_monto_positivo" CHECK ("monto" > 0);
