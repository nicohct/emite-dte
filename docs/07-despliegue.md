# 07 · Despliegue

Cómo instalar Emite DTE en un servidor propio con Docker Compose. Los dominios son de ejemplo
(`facturacion.ejemplo.cl` para producción, `pruebas.ejemplo.cl` para certificación).

## Requisitos

- Linux con Docker y Compose. Con unas decenas de documentos al mes el sistema consume una fracción
  mínima de los recursos de cualquier servidor.
- Un dominio y una forma de publicar HTTPS: un túnel (por ejemplo Cloudflare Tunnel) si el servidor
  no tiene IP pública, o el Caddy incluido (`--profile edge`) si la tiene.
- Una casilla de correo para el intercambio de DTE (SMTP e IMAP).

## Topología

```
Internet ──HTTPS──▶ túnel o Caddy
                      ├─ facturacion.ejemplo.cl → http://localhost:8091  (facturador-prod)
                      └─ pruebas.ejemplo.cl     → http://localhost:8092  (facturador-cert, Maullin)

facturador-cert / facturador-prod (un proyecto compose cada uno)
├─ app       127.0.0.1:<APP_PORT> → API + SPA
├─ worker    sin puerto
├─ postgres  sin puerto
└─ gotenberg sin puerto
```

- Sólo `app` publica un puerto, y sólo en `127.0.0.1`.
- Certificación y producción son dos instalaciones: un proyecto compose, una carpeta, un `.env` y
  volúmenes propios para cada una (por ejemplo `/opt/facturador-cert` y `/opt/facturador`). Nunca
  comparten base, volúmenes ni CAF.
- Cada instalación tiene su `PUBLIC_URL`: la API rechaza escrituras con sesión desde otro origen.
- Con Cloudflare Tunnel, el hostname público es un CNAME creado por el túnel y no convive con otros
  registros del mismo nombre.

## Variables de entorno

Ver `.env.example`. Las críticas:

| Variable | Uso |
|---|---|
| `AMBIENTE` | `certificacion` o `produccion`; decide los hosts del SII |
| `APP_PORT` | Puerto de loopback que publica `app` |
| `DATABASE_URL` | PostgreSQL interno |
| `MASTER_KEY` | Clave AES para cifrar PFX y CAF. Generar con `openssl rand -base64 32`; guardarla fuera del servidor |
| `PUBLIC_URL` | URL pública de la instalación |
| `GOTENBERG_URL` | `http://gotenberg:3000` |
| `SMTP_*`, `IMAP_*` | La casilla de intercambio (`dte@ejemplo.cl`) para enviar y recibir. Use el host real del servidor de correo (el del certificado TLS), con SMTP 465 e IMAP 993 |
| `IMAP_DESDE` | Primera lectura de la casilla (AAAA-MM-DD): lo anterior no se lee |
| `IMAP_INTERVALO_SEGUNDOS`, `IMAP_CARPETA` | Cada cuánto se lee (300) y qué carpeta (`INBOX`). La lectura no marca ni mueve correos: dos instalaciones pueden leer la misma casilla y cada una guarda sólo los documentos de su ambiente (ADR-018) |
| `ANTHROPIC_API_KEY` | Opcional y de respaldo (ADR-027, ADR-029): key de Claude para el agente que busca en la web giro y dirección de un RUT nuevo. Con una key de usuario (`sk-ant-usr-…`), agregar `ANTHROPIC_WORKSPACE_ID`. La clave guardada desde la pantalla «Inteligencia artificial» manda sobre esta variable; ahí también se ponen los topes de gasto. Vacía y sin clave guardada, no se busca en la web |
| `SIMPLEAPI_RUT_KEY` | Opcional (ADR-027): API key de SimpleAPI-RUT para completar giro y domicilio de un RUT nuevo. Vacía, el autocompletado usa sólo la base y la ficha del SII |
| `CONECTOR_URL` | Opcional (ADR-031): `http://conector:8080`. Enciende la sección «Conector» de Administración (sólo admin), que muestra el panel del conector por la red interna del compose. Necesita el servicio `conector` arriba (`--profile conector up -d`); vacía, la sección no existe. El conector nunca se publica a Internet |
| `AVISO_CORREO` | A quién avisa el sistema (respaldo fallido, folios, certificado, envíos atrasados). Vacía: la dirección de `SMTP_FROM` |
| `FILES_DIR` | Volumen de XML y PDF |
| `TZ` | `America/Santiago` |

## Puesta en marcha

1. Clonar el repositorio en la carpeta de la instalación y crear el `.env` (`chmod 600`) desde
   `.env.example`: `AMBIENTE`, `DB_NAME`, `DB_PASSWORD`, `APP_PORT`, `PUBLIC_URL` y una
   `MASTER_KEY` nueva (copiarla también fuera del servidor).
2. Levantar:
   `GIT_SHA=$(git rev-parse HEAD) docker compose -p facturador-cert -f docker-compose.prod.yml up -d --build`.
   El servicio `migrar` aplica las migraciones antes de que arranquen `app` y `worker`.
3. Publicar el hostname hacia `http://localhost:<APP_PORT>` (ruta del túnel, o Caddy).
4. Primer administrador desde el navegador (ADR-019): al arrancar sin usuarios, `app` escribe un
   código de un solo uso en su log
   (`docker compose -p facturador-cert -f docker-compose.prod.yml logs app | grep codigo`). La
   pantalla de ingreso pide ese código, el nombre, el correo y la contraseña; luego el asistente
   «Puesta en marcha» guía emisor y certificado, CAF y plantilla.
5. Probar en certificación (Maullin) hasta que los documentos salgan sin reparos.
6. Repetir en la carpeta de producción con `AMBIENTE=produccion`, cargar el certificado, los CAF
   de producción y la resolución del emisor, y emitir el primer documento.
7. Activar el respaldo, su copia externa y un monitor de `GET /api/v1/salud`.

Por consola también se puede crear un usuario
(`docker compose … run --rm app node dist/cli/crear-usuario.js --email … --nombre "…"`).

## Respaldos

- `infra/respaldo/respaldo.sh <proyecto>` deja `pg_dump -Fc` (verificado con `pg_restore --list`),
  un tar del volumen de archivos y una copia del `.env` en `/var/backups/<proyecto>`, con permisos
  600 y 30 días de retención. Se instala como timer diario de systemd con las unidades
  `facturador-respaldo@.service` y `.timer` de la misma carpeta (instrucciones en el archivo).
- **Aviso si falla:** el servicio tiene `OnFailure=facturador-respaldo-aviso@%i.service`, que corre
  `infra/respaldo/aviso-falla.sh` y manda un correo con las últimas 40 líneas del journal. Sale
  con curl (sin Docker, para que avise también si la base o Docker no responden), por el `SMTP_*`
  del `.env`, a `AVISO_CORREO`. Probar con
  `bash infra/respaldo/aviso-falla.sh facturador-prod --prueba`. No cubre que el timer deje de
  correr o que el servidor esté apagado: para eso, el monitor externo.
- **Copia fuera del servidor:** los XML deben conservarse 6 años. Con `RESPALDO_RCLONE` en el
  `.env`, el respaldo se copia además a un remoto de rclone.
- Respaldo manual y fuera de línea de: certificado PFX con su clave, CAF vigentes y `MASTER_KEY`.
- Probar una restauración completa en un contenedor limpio cada trimestre.

### Copia externa con rclone

- **Qué sube:** la base (`db_*.dump`, con los XML emitidos y recibidos) y el `.env`. Los PDF no:
  se rehacen desde los XML.
- **Cifrada:** el `.env` lleva la `MASTER_KEY` y la base guarda el certificado y los CAF cifrados
  con ella; juntos permiten firmar como el emisor. Por eso `RESPALDO_RCLONE` debe apuntar a un
  remoto **crypt** de rclone (nombres y contenido cifrados) sobre el almacenamiento elegido. Sus
  dos claves se guardan fuera del servidor: sin ellas la copia no sirve.
- **Retención** (`respaldo.sh`, paso 5): `diarios/` recibe cada respaldo y borra lo de más de 31
  días; `mensuales/` recibe el primero de cada mes y borra lo de más de 6 años. Copia y borrado
  por antigüedad, nunca `sync` (si la carpeta local se perdiera, un sync vaciaría el remoto). Cada
  corrida baja y compara lo subido (`rclone check --download`).

Ejemplo con Google Drive, con el usuario del timer (`rclone config`):

- `gdrive`: tipo `drive`, scope `drive.file` (rclone sólo ve los archivos que él mismo creó). En
  un servidor sin navegador, responder `n` a la autenticación automática y correr en otro equipo
  el comando `rclone authorize` que muestra.
- `respaldo-cifrado`: tipo `crypt`, remote `gdrive:emite-dte`, filename encryption `standard`,
  directory name encryption `true`, contraseña y salt generadas por rclone. Guardar las dos antes
  de confirmar.
- En el `.env`: `RESPALDO_RCLONE=respaldo-cifrado:facturador-prod`.

**Restaurar** (si el servidor se pierde): en cualquier equipo con rclone, crear los mismos dos
remotos con las claves guardadas, bajar el último diario
(`rclone copy respaldo-cifrado:facturador-prod/diarios ./ --include "db_<fecha>.dump" --include
"env_<fecha>"`), levantar la instalación con ese `.env` y `pg_restore` del dump. Los PDF se
regeneran al abrirlos.

## Seguridad

- En el host: SSH con llave y sin puertos entrantes más que los del borde.
- En el compose: contenedores sin privilegios, logs limitados (`max-size 10m`, `max-file 3`) y
  `restart: unless-stopped`.
- Monitor externo de `https://facturacion.ejemplo.cl/api/v1/salud` cada 5 minutos, con aviso por
  correo.

## Operación

- Actualizar: respaldo manual → `git pull` en la carpeta de la instalación →
  `GIT_SHA=$(git rev-parse HEAD) docker compose -p facturador-prod -f docker-compose.prod.yml up -d --build`.
  El servicio `migrar` aplica las migraciones pendientes y `app` espera a que termine bien; si una
  migración falla, la versión anterior sigue corriendo.
- La imagen se construye sólo con el código: `.dockerignore` deja fuera `privado/`, `.env`,
  `archivos/`, certificados y `node_modules`. XML y PDF van al volumen `archivos`
  (`FILES_DIR=/data/archivos`).
- Logs: `docker compose -p facturador-prod -f docker-compose.prod.yml logs -f worker`.
- Contingencia del SII: el sistema sigue emitiendo; «Envíos pendientes» muestra lo que espera al
  SII, el worker reintenta y su barrido reencola lo que agotó los reintentos (hasta 7 días). Si un
  documento pasa más de 24 horas sin respuesta, correo a `AVISO_CORREO` (ver
  [procedimientos.md](procedimientos.md)).
- Folios y certificado: en producción el worker avisa a `AVISO_CORREO` cuando quedan pocos folios,
  un CAF está por vencer o el certificado vence en 60 días o menos (ver
  [procedimientos.md](procedimientos.md), «CAF y folios»).
- Conector (opcional): `--profile conector` levanta el servicio `conector`, construido desde su
  repositorio clonado junto a esta carpeta, con sus credenciales en `conector.env`.

## Conector opcional con Fintoc

`FINTOC_SECRET_KEY` (vacía por omisión) activa el conector con Fintoc en «Bancos». Va en el `.env`
de la instalación con la clave secreta de la cuenta que la empresa contrató en Fintoc; sin ella,
las cartolas se suben a mano. El link token de cada cuenta se guarda cifrado con `MASTER_KEY`, así
que cambiar `MASTER_KEY` obliga a conectar de nuevo las cuentas.
