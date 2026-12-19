# 03 · Arquitectura

## Principios

1. **El XML firmado es la verdad.** Todo lo demás (filas en la base, PDF, correos) se deriva de él
   o lo referencia. Nunca se modifica un XML firmado; se emite otro documento.
2. **Emitir no depende del SII.** Asignar folio, timbrar y firmar es local e inmediato. El envío al
   SII es asíncrono, con cola y reintentos. Así funciona también en contingencia.
3. **Las llaves son el activo más sensible.** Certificado PFX y CAF viven cifrados en reposo,
   se descifran sólo en memoria del proceso que firma, y se respaldan fuera del servidor.
4. **Todo deja rastro.** Cada cambio de estado de un documento es un evento inmutable con usuario,
   fecha, origen y payload.
5. **El SII está detrás de una interfaz.** El dominio no sabe si habla con Maullin, Palena,
   `api.sii.cl` o un proveedor intermediario.
6. **Ningún dato de quien opera el sistema en el código.** El software es libre y genérico; todo lo de una empresa es
   configuración cargada desde la interfaz (emisor, certificado, CAF, plantillas, correos).
7. **Pocas piezas.** Una pyme debe poder instalarlo con `docker compose up`: app, worker,
   PostgreSQL y un renderizador de PDF. Sin Redis, sin MinIO, sin colas externas.

## Stack

El backend va en TypeScript porque la biblioteca DTE con licencia permisiva y mantenida
(`@devlas/dte-sii`) es de Node (ADR-002).

| Capa | Elección | Por qué |
|---|---|---|
| Lenguaje | TypeScript estricto, Node.js 22 LTS, pnpm monorepo | Una sola base para API, worker y UI |
| API / backend | NestJS | Módulos, validación con esquemas, OpenAPI generado |
| Base de datos | PostgreSQL 16 | Transacciones para folios, JSONB para snapshots |
| ORM / migraciones | Prisma | Migraciones versionadas |
| Cola de trabajos | `pg-boss` (sobre PostgreSQL) | Evita Redis; suficiente para cientos de documentos al día |
| Núcleo DTE | `@devlas/dte-sii` tras la interfaz `SiiGateway` | MIT; firma, TED, SOAP y REST, estado, CAF, certificación |
| UI | React + Vite (SPA) | Servida como estáticos por la misma imagen |
| PDF | Plantillas HTML/CSS → **Gotenberg** (Chromium) | Contenedor aparte, sin Chromium dentro del worker |
| PDF417 | `bwip-js` | Timbre como SVG a partir del bloque TED |
| Correo | Nodemailer (SMTP) + ImapFlow (casilla de intercambio) | Enviar DTE a clientes; recibir DTE de proveedores |
| Contenedores | Docker Compose | `docker-compose.yml` (dev) y `docker-compose.prod.yml` |
| Borde | Un túnel (Cloudflare Tunnel) o el Caddy opcional para un servidor con IP pública | Ver [07-despliegue.md](07-despliegue.md) |

Alternativa documentada: PHP 8.5 + LibreDTE (AGPL). Ver ADR-002.

## Componentes

```
  Internet ──HTTPS──▶ Cloudflare ──túnel──▶ cloudflared (equipo) ──▶ 127.0.0.1:<puerto>
                                                                          │
  Conector (opcional) ──API key──▶ /api/v1 ◀───────────────────────────────┤
                                                                          ▼
                                          ┌─────────────────────────────────────────┐
                                          │ app (NestJS): API /api/v1 + SPA React    │
                                          └───────────────┬─────────────────────────┘
                 ┌────────────────────────┬───────────────┼─────────────────────┐
                 ▼                        ▼               ▼                     ▼
        ┌─────────────────┐   ┌──────────────────┐  ┌────────────┐   ┌──────────────────┐
        │ PostgreSQL      │   │ worker (pg-boss) │  │ Gotenberg  │   │ Volumen archivos │
        │ catálogos, DTE, │   │ envío SII, poll  │  │ HTML → PDF │   │ XML, PDF, CAF y  │
        │ folios, eventos │   │ estado, correo,  │  │            │   │ PFX cifrados     │
        │ cola de trabajos│   │ IMAP, PDF        │  └────────────┘   └──────────────────┘
        └─────────────────┘   └────────┬─────────┘
                                       │
                           ┌───────────┴───────────┐
                           ▼                       ▼
                   ┌──────────────┐        ┌──────────────────┐
                   │ SiiGateway   │        │ MailGateway      │
                   │ maullin /    │        │ SMTP / IMAP      │
                   │ palena /     │        │ dte@ejemplo.cl   │
                   │ api.sii.cl   │        │                  │
                   └──────────────┘        └──────────────────┘
```

### Módulos del backend (hexagonal, por contexto de negocio)

- `emisores`: datos tributarios, certificados, resolución, casilla, ambiente. Multi-emisor.
- `catalogos`: empresas (con direcciones y contactos) y productos/servicios.
- `folios`: CAF cargados, asignación transaccional, alertas de agotamiento y antigüedad.
- `dte`: construcción, validación, timbrado, firma, persistencia del XML (DTE, sobre SII, sobre cliente), estados, referencias.
- `envios`: sobres, cola de envío, TrackID, consulta de estado, cuadratura, modo contingencia.
- `boletas`: variante del flujo con `EnvioBOLETA` y API REST; consumo de folios si aplica.
- `documentos`: plantillas, personalización, PDF, PDF417, envío por correo.
- `intercambio`: recepción de DTE de proveedores por IMAP, `EnvioRecibos`, `RespuestaDTE`, aceptación/reclamo.
- `importacion`: historial emitido en otro sistema (XML) y catálogos desde CSV.
- `webhooks`: eventos salientes para conectores (`dte.emitido`, `dte.aceptado`, `dte.rechazado`...).
- `auditoria`: eventos inmutables y consulta de historial.
- `auth`: usuarios, roles (admin, emisor, consulta), API keys con alcances.

Dentro de cada módulo: `domain` (reglas puras), `application` (casos de uso), `infrastructure`
(Prisma, `@devlas/dte-sii`, correo, archivos, Gotenberg).

### Estructura del repositorio

```
emite-dte/
├─ apps/
│  ├─ api/          NestJS (API + worker, misma imagen, distinto comando)
│  └─ web/          React + Vite
├─ packages/
│  ├─ database/     Prisma schema y migraciones
│  ├─ dte-core/     SiiGateway, construcción de XML, TED, validaciones (sin Nest)
│  ├─ shared/       tipos y validadores compartidos (RUT, montos, DTO)
│  └─ templates/    plantillas HTML de documentos y su esquema de personalización
├─ docker/          Dockerfiles, compose
├─ docs/            esta documentación
└─ privado/         (gitignored) datos del emisor que opera esta copia
```

`dte-core` no depende de Nest ni de Prisma: es lo que alguien puede usar aunque no quiera el
sistema completo, y lo que se prueba contra Maullin sin levantar nada más.

## Conectores

El núcleo **no conoce a ningún sistema externo**. Un conector es un proceso aparte, en su propio
repositorio (`emite-dte-conector`, MIT; ADR-012 y ADR-030), que, en el caso de un CRM:

1. toma del CRM las cotizaciones **aceptadas** (consulta periódica, con la OC del cliente y las
   líneas compradas);
2. las crea en Emite DTE con `POST /api/v1/cotizaciones` (`origen: { nombre, idExterno, numero }`,
   `ordenCompra`, cliente por RUT, ítems con el SKU como código; ADR-023), donde se facturan como
   cualquier cotización: la factura sale con las referencias COT y 801;
3. recibe por webhook del facturador `cotizacion.facturada` y los `dte.*` (folio, enviado,
   aceptado o rechazado por el SII, correo), cada uno con `datos.cotizacion`, y los anota en el
   negocio del CRM con el enlace al PDF.

Para que eso funcione, el facturador expone: API con API keys y alcances (el de un CRM es
`cotizaciones:escribir` + `dte:leer`: puede cotizar, no emitir), idempotencia por `origen` +
`idExterno` y por `Idempotency-Key`, webhooks firmados (Standard Webhooks) con reintentos, y
descarga de PDF/XML por URL autenticada. Cualquier otro sistema (tienda web, cotizador,
contabilidad) se integra igual.

El conector puede ser un **hub** de varios sistemas, con adaptadores, registro canónico de
productos por SKU y panel propio (ADR-031). El núcleo sigue sin saber de ninguno.

Despliegue: `docker-compose.prod.yml` trae el servicio `conector` bajo el perfil `conector`
(`--profile conector up -d --build`), construido desde el repositorio del conector
(`emite-dte-conector`) clonado junto a la carpeta de Emite DTE, con sus credenciales en
`conector.env` (600) al lado del `.env`. `CONECTOR_ALIAS` le agrega otro nombre de red, para
webhooks registrados con un nombre anterior. Sin el perfil, el compose es el de siempre.

El panel del conector se ve dentro de Emite DTE: con `CONECTOR_URL=http://conector:8080` en el
`.env`, la API reenvía `GET`, `HEAD` y `POST /api/v1/conector/*` al conector (sólo admin, sin
pasar la cookie, con `X-Emite-Usuario` y `X-Forwarded-Host`) y la web muestra «Conector» en
Administración, un iframe del mismo origen a `/api/v1/conector/panel/`. El núcleo no interpreta
nada de lo que pasa (`apps/api/src/conector/`).

## Flujo de emisión de una factura

```
1. Crear borrador      POST /api/v1/dtes  → valida receptor, ítems, totales (estado: borrador)
2. Emitir              POST /api/v1/dtes/{id}/emitir
   2.1 Transacción:    SELECT ... FOR UPDATE sobre el CAF activo → folio siguiente → marcar usado
   2.2 Construir XML   (ISO-8859-1, esquema DTE_v10)
   2.3 TED             firmar DD con llave privada del CAF (SHA1withRSA)
   2.4 Firma           XMLDSig rsa-sha1, C14N inclusiva, con el PFX del firmante
   2.5 Persistir       xml_dte, hash, estado: emitido · evento "emitido"
   2.6 Encolar         jobs "enviar_sii", "generar_pdf", "sobre_cliente"
3. Worker envío        arma EnvioDTE (receptor 60803000-K), firma sobre, token, upload → TrackID
4. Worker estado       consulta QueryEstUp hasta estado final → aceptado | reparos | rechazado · evento
5. Worker PDF          HTML desde el XML + personalización del emisor → Gotenberg → PDF (original y cedible)
6. Worker correo       sobre para el cliente (receptor = RUT cliente) + PDF al correo del receptor · evento
7. Webhook             notifica a los conectores suscritos
8. Rechazado           se notifica; corrección y reenvío con el mismo folio, o anulación de folio
```

Boletas siguen el mismo flujo con `EnvioBOLETA` y la API REST en producción (SOAP en Maullin).

## Seguridad

- **Secretos**: `MASTER_KEY` en `.env` (permisos 600). PFX y CAF cifrados con AES-256-GCM antes
  de guardarse; la clave del PFX nunca se persiste en claro.
- **Acceso**: UI con sesión y contraseña fuerte (segundo factor en fase posterior); API keys por
  sistema integrado, con alcance y rotación; webhooks firmados.
- **Red**: en el servidor nada se publica fuera de loopback; el túnel de Cloudflare es el único ingreso.
  PostgreSQL, Gotenberg y el worker no se exponen. Salida permitida a `*.sii.cl`, `api.sii.cl`, SMTP/IMAP.
- **Auditoría**: tabla append-only; el usuario de la aplicación no tiene `UPDATE/DELETE` sobre ella.
- **Respaldo**: dump diario + sincronización del volumen de archivos a un destino fuera del servidor,
  retención mínima de 6 años para XML (obligación legal). Prueba de restauración trimestral.
- **Zona horaria**: `TZ=America/Santiago` en todos los contenedores.
- **Repositorio público**: sin datos reales en fixtures ni pruebas; `privado/` ignorado; revisión
  de secretos antes de cada push (`gitleaks` en CI).

## Ambientes

| Ambiente | Para qué | SII | Dónde |
|---|---|---|---|
| `dev` | Desarrollo local | Maullin | máquina del desarrollador |
| `certificacion` | Pruebas en Maullin con CAF de prueba | Maullin | Servidor, proyecto compose `facturador-cert` |
| `produccion` | Operación real | Palena / api.sii.cl | Servidor, proyecto compose `facturador-prod` |

Bases, volúmenes y CAF separados por ambiente. Nunca se mezclan folios.

## Observabilidad

- Logs JSON con `dte_id`, `track_id`, `folio`, sin contenido de XML ni llaves.
- Panel en la UI: documentos por estado, envíos pendientes, folios disponibles por tipo,
  vencimiento del certificado, últimos errores del SII.
- Alertas por correo: folios por agotarse, CAF a 30 días de vencer (vale 6 meses), certificado a
  60 días de vencer y documentos sin respuesta del SII hace más de 24 horas (hechas, a
  `AVISO_CORREO`); respaldo fallido (script del servidor); buzón de intercambio sin leer (falta).
