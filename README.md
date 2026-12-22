# Emite DTE

Sistema libre de facturación electrónica para pymes chilenas. Emite Documentos Tributarios
Electrónicos (DTE) directamente contra el Servicio de Impuestos Internos (SII) desde un servidor
que usted controla: sin cuotas por documento, sin intermediarios y con sus XML firmados en su
propia base de datos.

Está pensado para una empresa que ya tiene certificado digital y quiere dejar de depender de un
facturador de mercado, o para quien desarrolla integraciones y necesita una API de emisión propia.

![Inicio con lo pendiente del día, alertas y el mes en curso](docs/capturas/inicio.jpg)

| Documentos con su estado ante el SII | Emisión guiada |
|---|---|
| ![Listado de documentos emitidos](docs/capturas/documentos.jpg) | ![Formulario de emisión](docs/capturas/emitir.jpg) |
| **Detalle con historial y envíos** | **PDF con timbre electrónico** |
| ![Detalle de una factura](docs/capturas/documento.jpg) | ![Factura impresa](docs/capturas/factura-pdf.jpg) |

Las capturas usan datos sintéticos (emisor «Empresa de Prueba SpA», RUT 76.000.000-0).

## Qué hace

- **Emisión**: factura (33), factura exenta (34), guía de despacho (52), nota de débito (56) y
  nota de crédito (61), con borradores, emisión guiada y `Idempotency-Key`.
- **SII**: timbre, firma y envío asíncrono con reintentos y seguimiento del estado; solicitud,
  consulta y anulación de folios (CAF) con el certificado; avisos de folios y certificado por vencer.
- **Documentos impresos**: PDF original y cedible con PDF417, en carta u oficio, con plantilla
  editable.
- **Intercambio**: correo al receptor con XML y PDF; recepción de documentos de proveedores por
  IMAP con acuse, y aceptación o reclamo ante el SII.
- **Negocio**: clientes y productos (con importación CSV), cotizaciones, órdenes de compra,
  inventario a costo promedio, importaciones con costeo, Registro de Compras y Ventas con el IVA
  del F29 estimado y panel de ventas.
- **Historial**: importa documentos emitidos en otro sistema, verificando firma y timbre, y trae
  desde el SII lo emitido en su sistema gratuito.
- **Integración**: API REST documentada con OpenAPI (`/api/v1/docs`), API keys con alcances y
  webhooks firmados.
- **Operación**: varios emisores por instalación, usuarios con roles, puesta en marcha desde el
  navegador y respaldos con aviso si fallan.

## Estado: qué está probado y qué no

Emite DTE es un proyecto joven. Lo que sigue es lo que se puede afirmar con evidencia; lo demás
está escrito pero no validado.

**Probado**

- **En producción real**: emisión contra el ambiente de producción del SII (Palena), con
  facturas aceptadas sin reparos y folios pedidos desde el propio sistema.
- **En certificación (Maullin)**: los cinco tipos (33, 34, 52, 56 y 61) aceptados a nivel de
  documento y sin reparos; solicitud, consulta y anulación de folios.
- **Pruebas automáticas**: 454 pruebas (`pnpm test`) sobre construcción del XML, totales, timbre,
  firma, sobres, folios, importación y API, con certificados y CAF sintéticos.
- **PDF**: timbre PDF417 leído por software en carta y oficio.
- **Registro de ventas**: el débito fiscal calculado coincidió al peso con seis declaraciones
  mensuales reales.
- **Despliegue**: Docker Compose en Ubuntu detrás de Cloudflare Tunnel, con respaldo diario,
  copia cifrada fuera del servidor y restauración completa ensayada.

**No probado o pendiente**

- **Boletas (39 y 41)**: no disponibles todavía.
- **Un solo contribuyente en producción**: el soporte de varios emisores existe y tiene pruebas,
  pero no se ha operado con más de una empresa real.
- **Aceptación y reclamo de documentos recibidos**: implementado; falta confirmar un registro
  aceptado por el SII. La respuesta comercial firmada al proveedor no está hecha.
- **Perfil `edge` (Caddy con TLS automático)**: incluido en el compose, no ejercitado en
  producción.
- **Volumen**: usado con decenas de documentos al mes, no con miles.
- Sin auditoría de seguridad externa.

Emite DTE no es un producto certificado por el SII ni lo necesita: en Chile la autorización para
emitir es del contribuyente, no del software. La responsabilidad tributaria por lo emitido es de
quien lo opera; valide siempre primero en el ambiente de certificación. El software se entrega
sin garantía (ver [LICENSE](LICENSE)).

## Qué necesita para emitir

1. Ser contribuyente autorizado como emisor electrónico ante el SII. Si hoy emite con un software
   de mercado, cambiar de software no exige certificarse de nuevo: el SII recomienda probar en
   Maullin y actualizar los datos de la empresa autorizada (software y casilla de intercambio).
2. Certificado digital vigente (archivo `.pfx` o `.p12`) de un usuario autorizado de la empresa.
3. Folios (CAF) del SII; se pueden pedir desde Emite DTE con el certificado.
4. Una casilla de correo para el intercambio de DTE (SMTP para enviar, IMAP para recibir).
5. Un servidor con Docker (abajo).

Lo que exige el SII está resumido en [docs/02-investigacion-sii.md](docs/02-investigacion-sii.md).

## Despliegue

Emite DTE se despliega con Docker Compose: una imagen propia (API, worker y la interfaz web) más
PostgreSQL 16 y Gotenberg. Sirve cualquier máquina Linux con Docker y Compose v2, 2 GB de RAM
libres y unos pocos GB de disco: un servidor en su oficina, un VPS o una instancia en la nube. No
hay versión alojada ni instalador para hosting compartido o plataformas sin contenedores.

### 1. Preparar

```bash
git clone https://github.com/nicohct/emite-dte.git /opt/emite-dte
cd /opt/emite-dte
cp .env.example .env && chmod 600 .env
```

En `.env`, como mínimo:

| Variable | Valor |
|---|---|
| `AMBIENTE` | `certificacion` para probar contra Maullin; `produccion` para emitir de verdad |
| `PUBLIC_URL` | La URL pública, por ejemplo `https://facturacion.miempresa.cl` |
| `DB_NAME`, `DB_PASSWORD` | Nombre y contraseña de la base (elija una contraseña larga) |
| `MASTER_KEY` | `openssl rand -base64 32`. Cifra certificado y CAF: **guárdela también fuera del servidor**; sin ella los respaldos no sirven |
| `APP_PORT` | Puerto de loopback de la aplicación (8081 por defecto) |
| `SMTP_*`, `IMAP_*` | La casilla de intercambio. Sin SMTP no se envían correos; sin IMAP no se reciben documentos |

El resto de `.env.example` es opcional y está comentado en el archivo.

### 2. Levantar y publicar

La aplicación sólo escucha en `127.0.0.1:APP_PORT`; la base y Gotenberg no publican puertos. Elija
cómo llega el tráfico HTTPS:

**A. Servidor propio sin IP pública (oficina, casa): túnel.** Levante el stack y apunte un túnel
(Cloudflare Tunnel u otro) o su proxy inverso a `http://localhost:APP_PORT`. No se abre ningún
puerto en el router. Es la configuración probada en producción.

```bash
GIT_SHA=$(git rev-parse HEAD) docker compose -p emite-dte-prod -f docker-compose.prod.yml up -d --build
```

**B. VPS o nube con IP pública: Caddy incluido.** Apunte el DNS de su dominio al servidor, agregue
`DOMAIN` y `ACME_EMAIL` al `.env`, abra los puertos 80 y 443 y levante con el perfil `edge`; Caddy
obtiene y renueva el certificado TLS.

```bash
GIT_SHA=$(git rev-parse HEAD) docker compose -p emite-dte-prod -f docker-compose.prod.yml --profile edge up -d --build
```

### 3. Puesta en marcha

Al arrancar sin usuarios, la aplicación escribe en su log un código de un solo uso:

```bash
docker compose -p emite-dte-prod -f docker-compose.prod.yml logs app | grep codigo
```

Abra `PUBLIC_URL`, cree el primer administrador con ese código y siga el asistente «Puesta en
marcha»: datos del emisor, certificado, folios y plantilla del PDF.

### 4. Certificación y producción

Pruebe primero con `AMBIENTE=certificacion`. Para tener ambos ambientes, use **dos instalaciones
separadas** (dos carpetas, dos `.env`, dos nombres de proyecto `-p`, dos `APP_PORT`): certificación
y producción nunca comparten base, volúmenes ni folios.

### 5. Respaldos y actualización

- **Respaldos**: `infra/respaldo/` trae un script y unidades de systemd para un respaldo diario
  (base, archivos y `.env`), con copia opcional a un remoto cifrado de rclone y aviso por correo si
  falla. Los XML deben conservarse seis años: mantenga una copia fuera del servidor y ensaye la
  restauración. Guarde aparte el certificado, los CAF vigentes y la `MASTER_KEY`.
- **Actualizar**: respaldo, `git pull` y el mismo comando `up -d --build`. Las migraciones de la
  base se aplican solas antes de arrancar; si una falla, la versión anterior sigue corriendo.
- **Monitoreo**: `GET /api/v1/salud` responde sin autenticación; sirve para un chequeo externo.

Los procedimientos de operación (contingencia del SII, folios, certificado) están en
[docs/procedimientos.md](docs/procedimientos.md).

## Desarrollo

Requisitos: Node 22, pnpm 9 (`corepack enable`) y Docker.

```bash
cp .env.example .env
docker compose up -d            # PostgreSQL :5432, Gotenberg :3005 y Mailpit :1025 (bandeja :8025)
pnpm install
pnpm build                      # los paquetes del workspace se consumen compilados
pnpm db:migrate                 # aplica las migraciones Prisma a la base de desarrollo
pnpm --filter @emite-dte/api crear-usuario -- --email tu@correo.cl --nombre "Tu Nombre"
                                # primer administrador; muestra una contraseña temporal
pnpm dev                        # API en http://localhost:3000/api/v1/salud (docs en /api/v1/docs)
pnpm --filter @emite-dte/api dev:worker   # worker: envío al SII, estados, PDF y correo
pnpm dev:web                    # interfaz en http://localhost:5173 (proxy /api → :3000)
```

Verificación completa: `pnpm build && pnpm typecheck && pnpm test && pnpm format:check`.

Las pruebas y los fixtures usan sólo datos sintéticos. No suba al repositorio certificados, CAF,
RUT ni documentos reales: los datos de quien opera una copia van en `privado/`, ignorado por git.

### Estructura

```
apps/api            NestJS: API REST (/api/v1) y worker (pg-boss) en la misma imagen
apps/web            React + Vite
packages/shared     RUT, tipos de DTE, totales (sin dependencias)
packages/dte-core   Construcción del XML, timbre, firma, sobres y acceso al SII
packages/database   Esquema Prisma y migraciones
packages/templates  Plantillas HTML/CSS de los documentos impresos
docker/             Dockerfile multi-etapa y Caddy opcional
infra/              Respaldo y unidades de systemd
docs/               Investigación, arquitectura y decisiones
```

### Documentación

| Documento | Qué responde |
|---|---|
| [docs/funciones.md](docs/funciones.md) | Qué puede hacer Emite DTE, en una página |
| [docs/guia-de-usuario.md](docs/guia-de-usuario.md) | Guía de usuario: cómo usar cada pantalla, de la emisión a la contabilidad |
| [docs/02-investigacion-sii.md](docs/02-investigacion-sii.md) | Lo que el SII exige: certificado, CAF, timbre, firma, sobres, envío, obligaciones |
| [docs/03-arquitectura.md](docs/03-arquitectura.md) | Stack, componentes, flujo de emisión, seguridad |
| [docs/04-modelo-de-datos.md](docs/04-modelo-de-datos.md) | Empresas, productos, DTE, folios, envíos |
| [docs/05-api-interna.md](docs/05-api-interna.md) | API REST para la interfaz y las integraciones |
| [docs/06-documentos-impresos.md](docs/06-documentos-impresos.md) | Representación impresa: reglas del SII, PDF417, personalización |
| [docs/07-despliegue.md](docs/07-despliegue.md) | Despliegue detallado: topología, variables, respaldos, copia cifrada |
| [docs/09-decisiones-adr.md](docs/09-decisiones-adr.md) | Decisiones de diseño (ADR) |
| [docs/procedimientos.md](docs/procedimientos.md) | Operación diaria y contingencias |
| [docs/fuentes.md](docs/fuentes.md) | Fuentes consultadas |

## Decisiones de diseño

- **Integración directa con el SII**, tras una interfaz (`SiiGateway`) que admite otro proveedor.
- **El XML firmado es la verdad**: se guarda íntegro y es inmutable; un documento emitido nunca se
  edita ni se borra, se emite otro.
- **Emitir nunca espera al SII**: el envío es asíncrono, con cola, reintentos y contingencia.
- **TypeScript de punta a punta**: NestJS, Prisma, PostgreSQL, pg-boss, React y Gotenberg; el
  núcleo DTE se apoya en [`@devlas/dte-sii`](https://www.npmjs.com/package/@devlas/dte-sii) (MIT).
- **Varios emisores desde el inicio**, y las integraciones como procesos aparte que usan la API.

## Licencia

El núcleo se publica bajo [AGPL-3.0](LICENSE): puede usarlo, modificarlo y ofrecerlo como
servicio, siempre que publique sus modificaciones bajo la misma licencia. Los conectores y el SDK
se publican aparte bajo MIT.
