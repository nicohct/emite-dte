-- Avisos por correo de pocos folios, CAF por vencer y certificado por vencer: último aviso de cada situación

-- CreateTable
CREATE TABLE "avisos_vencimiento" (
    "clave" TEXT NOT NULL,
    "nivel" INTEGER NOT NULL,
    "enviado_en" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "avisos_vencimiento_pkey" PRIMARY KEY ("clave")
);
