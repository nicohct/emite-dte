# 05 · API interna

API REST JSON bajo `https://facturacion.ejemplo.cl/api/v1`. La usa la propia interfaz web y los
sistemas que necesiten emitir o consultar documentos. Se documenta con OpenAPI generado
desde el código.

## OpenAPI

`GET /api/v1/openapi.json` entrega el documento OpenAPI 3.1 y
`/api/v1/docs` la documentación navegable (Swagger UI servido por la propia API, sin CDN). Ambas
son públicas: describen la API, no dan acceso. En «Try it out» la sesión de la interfaz viaja sola
(mismo origen); con «Authorize» se prueba una API key.

Cómo se arma (`apps/api/src/openapi/`):

- **Rutas y permisos** salen de los decoradores de Nest, recorriendo los módulos de `AppModule`
  (`inventario.ts`): método, ruta, alcance que exige el guard y código de éxito (`@HttpCode`). La
  misma tabla la fija `auth/rutas.test.ts`.
- **Cuerpos y query** son los mismos esquemas zod con que se valida (`@asteasolutions/zod-to-openapi`).
- **Respuestas** se describen en `respuestas.ts`, a mano. Tras cambiar lo que devuelve una ruta,
  `pnpm --filter @emite-dte/api verificar-openapi` compara respuestas reales de la API levantada
  con esos esquemas (tipos y campos sin documentar); necesita `VERIFICAR_EMAIL`/`VERIFICAR_CLAVE` de
  un admin o `API_KEY_ADMIN`.
- **Textos y errores propios** de cada ruta van en `rutas.ts`. Una ruta nueva sin entrada ahí hace
  fallar `openapi.test.ts` (y la API no arranca): la documentación no puede quedar atrás.
- Los eventos de webhook van en la sección `webhooks` del documento, con el esquema de su cuerpo.

## Autenticación

Ver ADR-014. Toda ruta exige credencial salvo `GET /salud`,
`POST /auth/iniciar-sesion`, las tres de recuperación de contraseña y las dos de la puesta en
marcha (abajo), también en desarrollo.

- **UI**: `POST /auth/iniciar-sesion { email, clave }` deja la cookie `emite_sesion` (`HttpOnly`,
  `SameSite=Lax`, `Secure` si la petición es HTTPS o `PUBLIC_URL` lo es). La sesión vence tras 12 h
  sin uso y, como máximo, 7 días después de iniciada. `GET /auth/yo` dice quién es y qué alcances
  tiene; `POST /auth/cambiar-clave { actual, nueva }` (mínimo 12 caracteres, cierra las demás
  sesiones); `POST /auth/cerrar-sesion`. Con contraseña temporal sólo se puede cambiarla
  (`CAMBIAR_CLAVE`). Una escritura con cookie desde otro origen se rechaza (`ORIGEN_INVALIDO`).
  Tras 5 contraseñas erradas seguidas la cuenta se bloquea 15 minutos, y una IP con 20 fallos en
  15 minutos espera (`DEMASIADOS_INTENTOS`, 429).
- **Olvidé mi contraseña**: `GET /auth/recuperar-clave` dice si está disponible (hay
  correo de salida y `PUBLIC_URL`). `POST /auth/recuperar-clave { email }` responde siempre lo
  mismo y trabaja después de responder, así ni el texto ni el tiempo dicen si la cuenta existe; a
  un usuario activo le llega `PUBLIC_URL/recuperar-clave#token=…`, de un solo uso y válido 30
  minutos (se guarda sólo su SHA-256; a lo más 3 por usuario y hora, 5 solicitudes por IP cada 15
  minutos). `POST /auth/restablecer-clave { token, nueva }` cambia la contraseña, desbloquea la
  cuenta, cierra todas sus sesiones y avisa por correo (`ENLACE_INVALIDO`, `CLAVE_DEBIL`).
- **Roles**: `admin` (todo, incluidos usuarios, API keys, emisores, certificado, CAF y plantilla),
  `emisor` (`dte:leer`, `dte:emitir`, `cotizaciones:escribir`, `catalogo:leer`,
  `catalogo:escribir`) y `consulta`
  (`dte:leer`, `catalogo:leer`). Desde ADR-033 cada usuario tiene además un rol de la matriz de
  permisos por área y acción (tabla `roles`; sin rol asignado, el rol base equivalente a su rol
  fijo) y, opcionalmente, una lista de empresas: un usuario limitado sólo ve esos emisores
  (`GET /emisores` los filtra; otro `emisorId` en la ruta responde 404 y en el query o el cuerpo
  403 `EMISOR_NO_PERMITIDO`, sin completarlo; los listados sin `emisorId` se acotan a sus
  empresas). Sin lista ve todos. `GET /auth/yo` agrega `permisos { todo, lista }` y `emisores`
  (null = todos) y `usuario.rolNombre`. `alcances` se sigue calculando desde los permisos para
  pantallas antiguas (`auth/permisos.ts`, `PERMISO_DE_ALCANCE`). Roles: `GET /roles` (con
  `base` y cantidad de usuarios), `POST /roles { nombre, descripcion, permisos }`,
  `PATCH /roles/:id`, `DELETE /roles/:id` (409 `ROL_EN_USO`; los base, 400 `ROL_BASE`).
  Usuarios: `POST /usuarios` y `PATCH /usuarios/:id` aceptan `rolId` y `emisorIds` (vacío =
  todas); el listado los devuelve con `rolNombre`.
- **Integraciones**: `Authorization: Bearer edte_…`, una API key de un emisor con alcances
  `dte:leer`, `dte:emitir`, `cotizaciones:escribir` (cotizar sin emitir: la de un CRM),
  `catalogo:leer`, `catalogo:escribir`. La clave sólo ve su emisor: un
  `emisorId` distinto en la ruta, el query o el cuerpo responde 403 (`EMISOR_NO_PERMITIDO`) o 404,
  y si falta se completa con el de la clave. Se registran el último uso y la IP. Se guarda sólo
  su SHA-256; se muestra una vez al crearla y revocarla es definitivo.
- **Operación**: `API_KEY_ADMIN` (opcional) es una clave con todos los permisos para scripts como
  `cargar-emisor`. No la usa la UI.
- Cada ruta declara su área y acción con `@Permiso` (ADR-033, basta uno de los listados) y su
  alcance antiguo con `@Alcance` (sin declarar, `admin`). Un usuario se mide con los permisos de su
  rol; una API key, con sus alcances antiguos contra `@Alcance` o con sus permisos de la matriz
  contra `@Permiso` (una clave nueva puede llevar permisos «área:acción», salvo los de
  administración). La prueba `auth/rutas.test.ts` fija la tabla completa («alcance | permisos»),
  exige `@Permiso` en toda ruta no pública y verifica que con los roles base equivalentes cada
  usuario puede exactamente lo mismo que con su rol fijo. La columna «Alcance» de las tablas de
  abajo es la antigua; el permiso de cada ruta está en esa prueba.

| Método | Ruta | Alcance |
|---|---|---|
| POST | `/auth/iniciar-sesion` | público |
| GET · POST | `/auth/recuperar-clave` · `/auth/restablecer-clave` | público |
| GET · POST | `/puesta-en-marcha` · `/puesta-en-marcha/administrador` | público |
| GET | `/puesta-en-marcha/pasos` | admin |
| GET · POST | `/auth/yo` · `/auth/cerrar-sesion` · `/auth/cambiar-clave` | sesión |
| GET · POST · PATCH | `/usuarios`, `/usuarios/{id}`, `POST /usuarios/{id}/restablecer-clave` | admin |
| GET · POST | `/emisores/{id}/api-keys`; `POST /api-keys/{id}/revocar` | admin |
| GET · PUT · DELETE · POST | `/correo-salida` · `/correo-salida/prueba` (Administrador que ve todas las empresas) | admin |

| GET · POST | `/emisores/{id}/webhooks`; `PATCH /webhooks/{id}`, `POST /webhooks/{id}/…` | admin |
| POST | `/emisores/consultar-sii`, `/emisores/{id}/tareas-sii/respaldo` | admin |
| GET · POST | `/emisores/{id}/folios/sii` · `/emisores/{id}/tareas-sii/timbraje`, `/emisores/{id}/tareas-sii/anulacion` (ADR-028) | admin |
| GET | `/emisores/unidad-sii?comuna=` (unidad del SII sugerida para el recuadro rojo) | `dte:leer` |
| POST · GET | `/emisores/{id}/tareas-sii/casillas` · `/emisores/{id}/tareas-sii`, `/tareas-sii/{id}` | `catalogo:escribir` · `catalogo:leer` |
| GET | `/emisores/{id}/contribuyentes/{rut}` (autocompletado por RUT, ADR-027) | `catalogo:escribir` |
| GET · PUT · DELETE · POST | `/ia`, `/ia/consumo`, `/ia/usos` · `/ia/limites`, `/ia/claves/{proveedor}` · `/ia/claves/{proveedor}` · `/ia/claves/{proveedor}/verificar` (ADR-029) | admin |
| GET · POST | `/recibidos`, `/recibidos/resumen`, `/recibidos/exportar`, `/recibidos/{id}`, `/recibidos/{id}/xml`, `/recibidos/{id}/sii/consultar` · `/recibidos/{id}/registrar`, `/recibidos/{id}/sii` | `dte:leer` · `dte:emitir` |
| POST | `/recibidos/completar-lineas` (extrae líneas, referencias e impuestos de los recibidos antiguos) | admin |
| GET · HEAD · POST | `/conector/*`: reenvío al panel del conector (`CONECTOR_URL`, ADR-031); sin la variable, 404. No es API: queda fuera del documento OpenAPI (`@FueraDeOpenApi`) pero en la tabla de permisos | admin |

## Puesta en marcha: primer administrador y asistente

Ver ADR-019. Una instalación nueva se configura desde el navegador, sin
consola: al arrancar sin usuarios, la API escribe en su log (línea JSON con `origen:
puesta-en-marcha` y `codigo`) un código de un solo uso de 20 caracteres (`XXXXX-XXXXX-XXXXX-XXXXX`).
Sólo quien ve los logs del servidor puede crear el primer administrador.

- `GET /puesta-en-marcha` (público): `{ ambiente, necesitaAdministrador }`. La pantalla de ingreso
  lo consulta y, sin usuarios, muestra el alta.
- `POST /puesta-en-marcha/administrador { codigo, email, nombre, clave }` (público): sólo si no hay
  ningún usuario (`YA_CONFIGURADA`, 409). La contraseña la elige la persona (mínimo 12 caracteres;
  `CLAVE_DEBIL` se revisa antes de gastar el código). Código errado: `CODIGO_INVALIDO` (403); 10
  por IP en 15 minutos: `DEMASIADOS_INTENTOS` (429). Escritura con origen distinto:
  `ORIGEN_INVALIDO`. Crea el usuario con rol `admin` (auditado) y responde como el inicio de sesión,
  con la cookie.
- El código vive en la memoria de la API, sólo como hash, y se consume en el primer uso correcto.
  Si la API se reinicia sin usuarios, escribe otro y el anterior deja de servir; con usuarios no
  escribe ninguno. `crear-usuario` por consola sigue disponible.
- `GET /puesta-en-marcha/pasos` (admin): por emisor, `certificado` activo (titular y vigencia),
  `tiposConCaf` (tipos con un CAF activo del ambiente del emisor) y `plantillaGuardada`. La pantalla
  «Puesta en marcha» lo usa para guiar: emisor y certificado (con «Nuevo emisor» y
  `POST /emisores/consultar-sii`), CAF (`POST /emisores/{id}/caf`, opcional para empezar) y
  plantilla (`PATCH /emisores/{id}/plantilla`, o la de por defecto). La casilla SMTP/IMAP sigue en
  el `.env`.
- Una instalación de certificación o de producción sólo admite emisores de su ambiente:
  `POST /emisores`, `PATCH /emisores/{id}` y `POST /emisores/consultar-sii` con otro ambiente
  responden `AMBIENTE_INSTALACION` (400). Sólo `AMBIENTE=dev` admite ambos.

## Idempotencia

Ver ADR-015. `POST /dtes` y `POST /dtes/{id}/emitir` exigen el header
`Idempotency-Key` (400 `IDEMPOTENCY_KEY_REQUERIDA` si falta): un valor único por documento que el
llamador genera y repite en cada reintento, como un UUID o el número de pedido. 1 a 255 caracteres
ASCII visibles; se acepta también entre comillas (`"…"`, forma del borrador IETF).

- **Misma clave, misma petición:** devuelve el mismo documento y la misma respuesta, byte a byte,
  con el mismo código (201) y el header `Idempotent-Replayed: true`. No se crea otro borrador ni se
  consume otro folio.
- **Misma clave, otra petición** (otro cuerpo, otra ruta u otro documento en `/emitir`): 422
  `IDEMPOTENCY_KEY_REUTILIZADA`. El cuerpo se compara en JSON canónico: el orden de los campos no
  importa.
- **Petición en curso con la misma clave:** 409 `IDEMPOTENCIA_EN_CURSO`; reintentar en unos segundos.
- **Acotada al emisor y a la credencial:** dos API keys (o una API key y un usuario) con el mismo
  valor no se ven entre sí.
- **Si la petición falla:** si no alcanzó a crear nada (validación, receptor inválido), la clave
  queda libre y el reintento se procesa de nuevo. Si `POST /dtes` con `"emitir": true` creó el
  borrador y la emisión falló (sin folios, certificado), la clave queda atada a ese borrador: el
  reintento con la misma clave lo retoma y lo emite, no crea otro. Los errores no se guardan.
- Las claves duran 30 días; el worker borra las vencidas.
- Independiente de la clave, dos emisiones simultáneas del mismo borrador nunca consumen dos
  folios: la fila del DTE se bloquea al emitir y la segunda recibe 409 `DTE_INMUTABLE`.

## Webhooks

Ver ADR-015. Un administrador registra por emisor las URL que reciben
eventos (pantalla «Webhooks» o API). Eventos:

| Evento | Cuándo |
|---|---|
| `dte.emitido` | Folio asignado, timbrado y firmado |
| `dte.enviado_sii` | Sobre subido al SII (con `trackId`) |
| `dte.aceptado` | El SII aceptó (EPR) o aceptó con reparos (RPR; `conReparos: true`) |
| `dte.rechazado` | El SII rechazó (RCT, RCH, RSC, RFR, RCR) |
| `dte.correo_enviado` | XML y PDF enviados al receptor (`para`) |
| `cotizacion.facturada` | Se creó un borrador de DTE desde una cotización (`datos.cotizacion` y `datos.dte` en borrador, sin folio) |
| `webhook.prueba` | Sólo con «Probar» (`POST /webhooks/{id}/probar`), sin suscripción |

Cada entrega es un `POST` JSON firmado según [Standard Webhooks](https://www.standardwebhooks.com),
con bibliotecas de verificación en varios lenguajes:

```http
POST https://conector.example/webhooks
content-type: application/json
webhook-id: 5d88e8d6-…
webhook-timestamp: 1792535815
webhook-signature: v1,<base64 de HMAC-SHA256>

{ "id": "5d88e8d6-…", "tipo": "dte.aceptado", "creadoEn": "2026-10-20T22:36:55.537Z",
  "ambiente": "certificacion", "emisor": { "id": "…", "rut": "76000000-0" },
  "datos": { "dte": { "id": "…", "tipoDte": 33, "folio": 32, "fechaEmision": "2026-10-20",
    "estado": "aceptado", "estadoSii": "EPR", "estadoSiiDetalle": "Envio Procesado",
    "trackId": "…", "montoNeto": 10000, "montoExento": 0, "iva": 1900, "montoTotal": 11900,
    "receptor": { "rut": "…", "razonSocial": "…" },
    "links": { "api": "/api/v1/dtes/…", "xml": "/api/v1/dtes/…/xml", "pdf": "/api/v1/dtes/…/pdf" } },
    "conReparos": false,
    "cotizacion": { "id": "…", "numero": 12, "numeroExterno": "C-3008", "origen": "externa", "origenNombre": "crm",
      "idExterno": "a1b2…", "estado": "facturada", "ordenCompra": { "numero": "OC-5521", "fecha": null },
      "links": { "api": "/api/v1/cotizaciones/…" } } } }
```

- **`datos.cotizacion`** va en todo `dte.*` (null si el documento no salió de una cotización) y
  en `cotizacion.facturada`: con `origenNombre` e `idExterno` el sistema externo (ADR-023,
  ADR-030) reconoce la suya sin consultar nada.

- **Verificar:** la firma es `v1,` + base64 de HMAC-SHA256 sobre `{webhook-id}.{webhook-timestamp}.{cuerpo}`
  con los bytes del secreto `whsec_…` sin el prefijo, decodificados de base64. Rechazar timestamps
  de más de 5 minutos. Referencia: `verificarFirma` en `apps/api/src/webhooks/webhooks.core.ts`.
- **Responder 2xx** en menos de 10 s; procesar después. Otra respuesta, una redirección (no se
  siguen), un error de red o el plazo vencido es un fallo.
- **Reintentos:** 30 s, 2 min, 10 min, 30 min, 1 h, 2 h, 4 h, 8 h y 12 h tras cada fallo (10
  intentos, unas 28 horas); después la entrega queda `fallida` y se puede reintentar a mano. El
  cuerpo y el `webhook-id` son los mismos en cada intento: el receptor descarta repetidos por
  `webhook-id`. El orden de llegada no está garantizado: usar `datos.dte.estado`.
- **Secreto:** se muestra una vez al crear el webhook o al rotarlo; rotar invalida el anterior de
  inmediato. Se guarda cifrado con `MASTER_KEY`.
- Los datos del documento son los del momento del evento; el detalle completo se lee con
  `links.api` y una API key con `dte:leer`.

| Método | Ruta | Descripción |
|---|---|---|
| GET/POST | `/emisores/{id}/webhooks` | Listar / crear `{ url, descripcion?, eventos[] }` → `{ webhook, secreto }` |
| PATCH | `/webhooks/{id}` | Editar `url`, `descripcion`, `eventos`, `activo` (desactivado no recibe nada) |
| POST | `/webhooks/{id}/rotar-secreto` | Secreto nuevo `{ secreto }` |
| POST | `/webhooks/{id}/probar` | Encola un `webhook.prueba` |
| GET | `/webhooks/{id}/entregas` | Últimas entregas (`?estado=pendiente\|entregada\|fallida&limit=50`) con cuerpo, intentos y última respuesta |
| POST | `/webhooks/entregas/{id}/reintentar` | Un intento más, ahora |

## Borradores: editar y descartar

Un documento guardado sin emitir (`borrador`) se puede editar y
descartar; desde que se emite es inmutable (409 `DTE_INMUTABLE`).

```http
PATCH /api/v1/dtes/{id}
Idempotency-Key: edicion-7f3c…          (opcional)

{ "items": [{ "productoCodigo": "SRV-WEB-01", "cantidad": 2 }],
  "referencias": [], "descuentoGlobalPorcentaje": null }
```

- **Semántica de PATCH:** lo que viene reemplaza y lo que no viene se conserva; `null` limpia un
  campo opcional (`fechaVencimiento`, `descuentoGlobalPorcentaje`, `guia`, `transporte`,
  `observaciones`).
  `items` y `referencias`, si vienen, reemplazan la lista completa. El receptor se resuelve como
  en `POST /dtes` (por RUT del catálogo o completo). Se puede cambiar el tipo; no el emisor
  (`EMISOR_DISTINTO`). Un campo desconocido es error: emitir sigue siendo `POST /dtes/{id}/emitir`.
- **Transporte (Res. Ex. SII 144/2026):** `transporte` en `POST /dtes` y `PATCH` (`patente`,
  `patenteCarro`, `rutTransportista`, `rutChofer`, `nombreChofer`, `direccionDestino`,
  `comunaDestino`, `ciudadDestino`, `fechaSalida`, `horaSalida`, `fechaLlegada`). En la guía con
  despacho del emisor (`guia.tipoDespacho` 2, 3 o sin informar) son obligatorios al emitir la
  patente, ambos RUT, el nombre del chofer y la fecha de salida; cada uno acepta `"Diferido"` o
  `"Sin Dato"`. El destino, si falta, es la dirección del receptor. En facturas 33/34 es opcional
  (cuando amparan el traslado); otros tipos lo rechazan.
- **Totales siempre del servidor:** se recalculan con las líneas resultantes (también las
  conservadas) y el descuento global.
- **Traza:** evento `editado` con los campos que trajo la petición y el total antes y después.
- **`Idempotency-Key` opcional:** sin ella, repetir la misma edición deja el mismo borrador (y otro
  evento). Con ella, un reintento devuelve la misma respuesta byte a byte (`Idempotent-Replayed`)
  sin otra edición, y la misma clave con otro cuerpo es 422, como en la emisión.
- **Concurrencia:** la edición bloquea la fila del borrador; una emisión simultánea espera y, si la
  edición ganó, firma el contenido nuevo; si la emisión ganó, la edición recibe 409.
- Responde como `GET /dtes/{id}`.

`POST /dtes/{id}/descartar` (`{ motivo? }`): el borrador **no se borra**. Nunca se firmó, pero
queda trazable: pasa a `descartado` con su historial y el evento `descartado` con el motivo.
Un descartado no se edita ni se emite (409), y no aparece en `GET /dtes` salvo que se pida
`estado=descartado`. Si lo creó un `POST /dtes` con `Idempotency-Key`, la clave sigue atada a él:
un reintento de esa creación no crea otro borrador.

Ambas rutas exigen `dte:emitir`. En la UI: «Editar» abre el borrador en la emisión guiada
(«Guardar cambios» y «Emitir») y «Descartar» pide el motivo.

## Importación del historial

Ver ADR-010, ADR-016. Sólo administradores: `POST /dtes/importar`, o la
pantalla «Importar historial» (Administración), que sube los archivos uno a uno.

```http
POST /api/v1/dtes/importar
{ "emisorId": "…", "nombre": "T33F216.xml", "contenidoBase64": "…",
  "simular": true, "crearProductos": false }
```

- **Un archivo por llamada:** un DTE suelto, un sobre `EnvioDTE` con uno o más documentos, o un
  ZIP con varios XML (hasta 2000 archivos y 100 MB descomprimidos; lo que no termina en `.xml` se
  omite).
- **Verificación de cada documento:** RUT del emisor igual al del emisor elegido (y al de la
  carátula del sobre), tipo 33, 34, 52, 56 o 61, firma XMLDSig del DTE y timbre (FRMT con la
  llave pública del CAF, y coherencia entre timbre, CAF y encabezado). No se valida la cadena del
  certificado ni la firma del SII sobre el CAF.
- **Bytes exactos:** `GET /dtes/{id}/xml` entrega el `<DTE>` tal como venía (si venía en un sobre,
  con la declaración ISO-8859-1 antepuesta) y `xmlSha256` es su SHA-256. Un sobre con un solo
  documento y firma válida queda completo en `?sobre=sii` o `?sobre=cliente`.
- **Sistemas que exportan tres XML por documento:** el «firmado» puede venir reformateado después de firmar y
  su firma no valida; los dos sobres («para enviar») sí. Se importa desde un sobre; el «firmado»
  sólo vale como copia de uno ya importado (dentro de un ZIP los sobres se procesan primero).
- **Reimportar no duplica:** el mismo tipo, folio y contenido (aunque cambie el formato) responde
  `ya_importado`; si trae el sobre que faltaba, se agrega (`sobreAgregado`, evento
  `sobre_agregado`). El mismo folio con otro contenido, o uno que emitió este sistema, es error.
- **Inmutable y pasivo:** estado `importado`, `origen = SISTEMA_ANTERIOR`, evento `importado` con el archivo,
  su SHA-256 y el firmante. Nunca se envía al SII (`reenviar-sii` → 409 `DTE_IMPORTADO`), no usa
  folios de los CAF cargados, no dispara correo (`enviar-correo` → 409 `DTE_IMPORTADO`) ni webhooks, y
  no pasa por la idempotencia. El PDF se regenera desde el XML (trabajo `generar_pdf`). Sí se puede
  referenciar en una nota de crédito o débito.
- **Ambiente:** el del CAF del timbre (IDK 100 = certificación). Con `AMBIENTE=certificacion` o
  `produccion`, un documento de otro ambiente que el del emisor es error; con `AMBIENTE=dev` se
  acepta con advertencia y queda marcado con su ambiente real (ADR-016).
- **Catálogo:** el receptor crea la empresa si no existe; si existe, la actualiza (razón social,
  giro, correo, dirección principal) sólo cuando el documento es el más reciente de ese cliente, y
  si no, completa lo que falte. Con `crearProductos`, cada línea con precio crea el producto (sin
  `CdgItem`, el código sale del nombre) con el precio vigente desde la fecha del documento; uno
  existente recibe precio nuevo sólo si el documento es posterior a su último precio. Todo queda en
  `auditoria` como `importar`.
- **Simular:** `simular: true` hace todas las verificaciones y cuenta sin escribir.

Respuesta: `{ archivo, simulado, documentos[], errores[], resumen }`. Cada documento trae
`archivo, tipoDte, folio, fechaEmision, receptor, montoTotal, ambiente, sobre (sii|cliente|null),
resultado (importado|ya_importado|error), dteId, sobreAgregado, catalogo, errores[], advertencias[]`;
`errores` de primer nivel lista los archivos que no son DTE ni sobre (boletas, respuestas, CAF).

## Plantillas del PDF

Ver ADR-021. Rutas en el OpenAPI, etiqueta «Representación impresa».

| Método | Ruta | Alcance | Descripción |
|---|---|---|---|
| GET | `/plantillas/bases` | `dte:leer` | Configuración de fábrica de clásica, compacta y destacada |
| GET | `/emisores/{id}/plantillas` | `dte:leer` | Plantillas, predeterminada y asignación por tipo; mide en segundo plano las que no tienen medición vigente |
| POST | `/emisores/{id}/plantillas` | admin | `{ nombre, base \| copiarDe \| config }`; mide la capacidad |
| PUT | `/emisores/{id}/plantillas/asignacion` | admin | `{ predeterminadaId, porTipo: { "52": id \| null } }` |
| GET · PATCH · DELETE | `/plantillas/{id}` | `dte:leer` · admin · admin | Editar `{ nombre?, config? }` (con `config` vuelve a medir); no se elimina la predeterminada |
| POST | `/plantillas/{id}/medir` | admin | Volver a medir |

`GET/PATCH /emisores/{id}/plantilla` siguen y trabajan sobre la predeterminada. Al emitir, un
documento que no cabe en una hoja con la plantilla de su tipo responde `NO_CABE_EN_HOJA` (400)
antes de consumir el folio.

## Documentos sin XML (registro de ventas del SII)

Ver ADR-020. Para lo emitido en un sistema que no dejó los XML.

| Método | Ruta | Alcance | Descripción |
|---|---|---|---|
| POST | `/dtes-sin-xml/importar` | admin | `{ emisorId, etiqueta, simular, archivos: [{ nombre, contenido }] }`: CSV de «Descargar Detalles» del RCV (ventas), como texto |
| GET | `/dtes-sin-xml` | `dte:leer` | `?emisorId=&q=&tipoDte=&desde=&hasta=&limit=&cursor=` |

- Las columnas del CSV se reconocen por nombre (`Tipo Doc`, `Folio`, `Fecha Docto`, `Rut cliente`,
  `Razon Social`, montos). Se guardan 33, 34, 56 y 61; boletas y resúmenes se omiten; una fila
  inválida se informa con su línea y no detiene el resto.
- Un folio que ya tiene XML no se toca (si el total del RCV difiere, queda un aviso); uno ya
  cargado sin XML no se repite. `simular: true` devuelve el mismo informe sin guardar.
- Sólo producción (el RCV es de producción): una instalación de certificación responde
  `SOLO_PRODUCCION`. Interfaz: «Importar historial» (abajo) y «Documentos → Sin XML».

## Portal del SII: crear el emisor, traer el respaldo y las casillas

Ver ADR-017. El sistema entra al portal del SII con el certificado
digital (TLS mutuo, sin clave tributaria), siempre a través de `dte-core/portal-sii.ts`.

**Crear el emisor desde la interfaz** («Nuevo emisor», y la pantalla inicial de una instalación sin
emisores). `POST /emisores/consultar-sii` (sólo admin) con `{ rut, pfxBase64, clave, ambiente }`
responde, sin guardar nada, `{ contribuyente, autorizado, certificado, emisorExistenteId }`:
razón social, giro y actividades (hasta 4 se usan como `Acteco`), domicilio separado en dirección,
comuna y ciudad, la resolución **del ambiente pedido** (Maullin y Palena tienen números y fechas
distintos) y la ficha de contribuyente autorizado con su casilla de intercambio. La pantalla
muestra todo editable y crea el emisor (`POST /emisores`, o `PATCH` si el RUT ya existe) y carga el
certificado. La consulta espera al SII unos segundos; un error del portal responde 502
`SII_<CODIGO>` con el texto del SII. `cargar-emisor` sigue sirviendo para scripts.

**Traer desde el SII** (Administración). `POST /emisores/{id}/tareas-sii/respaldo` (sólo admin)
`{ desde, hasta, emitidos, recibidos, crearProductos, casillas }` crea una tarea que el worker ejecuta
con el certificado activo del emisor:

- Baja del «Respaldo de DTE» del sistema gratuito los XML **emitidos** y **recibidos** del rango. El
  SII entrega 20 por descarga: el rango se trocea solo, del más reciente al más antiguo.
- Los emitidos pasan por el importador (`importarArchivo`, ADR-016): verificados, inmutables, con
  origen `SII_GRATUITO` y PDF regenerado. Lo ya importado queda como tal.
- Los recibidos van a la bandeja de recibidos (ver abajo) como copia del SII.
- Con `casillas`, al final consulta la casilla de intercambio de los clientes de lo descargado.
- El respaldo existe sólo en producción: con `AMBIENTE=certificacion` responde 409
  `RESPALDO_SOLO_PRODUCCION`. En desarrollo se admite con la advertencia de ADR-016.
- Una tarea a la vez por emisor (409 `TAREA_SII_EN_CURSO`). Sin reintento automático: el error queda
  en la tarea (`errorCodigo`: `CAPTCHA`, `BLOQUEO_WAAP`, `LIMITE_SESIONES`,
  `CERTIFICADO_NO_HABILITADO`, `INDETERMINADO`, `RED`, `INTERRUMPIDA` si el worker se reinició) y se
  vuelve a lanzar a mano; no duplica nada.

`POST /emisores/{id}/tareas-sii/casillas` (`catalogo:escribir`) `{ empresaIds? }`: consulta en el
SII la ficha de contribuyente autorizado de cada cliente (todos los activos con RUT de empresa, o
los de la lista) y agrega su casilla («Mail de contacto», el mismo dato que la columna «MAIL
INTERCAMBIO» del listado de contribuyentes autorizados) a sus correos DTE con origen `sii`, activa y
sin tocar los demás. La ficha del cliente tiene «Consultar casilla en el SII» para uno solo.

`GET /emisores/{id}/contribuyentes/{rut}?sii=true&externo=false` (`catalogo:escribir`,
ADR-027): datos para crear la ficha de un RUT sin escribirlos. Si ya está registrado responde esa
ficha con `empresaId` y no consulta afuera. Si no, cada dato sale de la primera fuente que lo tiene:
el último recibido de ese RUT (el emisor según su XML), el último documento que se le emitió, la
ficha de contribuyente autorizado del SII (razón social y casilla, sólo si falta alguna) y, con
`externo=true`, el agente que busca el RUT en la web (Claude Haiku 5.5 con búsqueda web, Sonnet
5.5 si Haiku no encuentra nada; sólo personas jurídicas; con la clave y dentro de los límites de
la pantalla «Inteligencia artificial», ADR-029; de 10 a 30 segundos) y después SimpleAPI-RUT si
está configurado. Dirección, comuna y ciudad salen juntas de
una misma fuente. Un SII o una búsqueda caídos no son error: van en `avisos`. `fuentes` dice de
dónde salió lo devuelto, y para el agente trae `enlaces` (URL y campos que salieron de ella).
`externoDisponible` dice si hay a quién preguntarle afuera por ese RUT: la interfaz lanza sola la
segunda llamada cuando el RUT no está registrado y falta algo. Si la búsqueda web está detenida
(sin clave, apagada o con el presupuesto agotado), `externoMotivo` dice por qué.

## Inteligencia artificial: claves, límites y consumo (ADR-029)

Toda función que usa IA pasa por `IaService` (`apps/api/src/ia/`): él
tiene la clave, decide si la llamada cabe en los límites y registra lo que gastó. Rutas sólo para
administradores.

- `GET /ia`: estado completo. `claves`, una por proveedor (`anthropic`, `openai`, `google`) con
  `origen` (`base`: guardada cifrada; `entorno`: `ANTHROPIC_API_KEY` del `.env`; `null`: no hay),
  `prefijo`, `verificadaEn` y `ultimoUsoEn`; nunca la clave. `limites` por ámbito (`*` es toda la
  instalación). `funciones` con `disponible` y, si no, `motivo` (`No hay clave de…`, apagada,
  presupuesto mensual, límite diario, usos por día). `mes` con el gasto y las llamadas del mes en
  curso, `avisos` (presupuesto por agotarse o agotado) y `precios` (US$ por millón de tokens y por
  búsqueda web) con los que se calcula el costo.
- `PUT /ia/claves/{proveedor}` `{ clave, workspaceId?, verificar }`: cifra la clave con
  `MASTER_KEY`, revoca la anterior del mismo proveedor y no la vuelve a mostrar. Con `verificar`
  (por omisión) la prueba antes listando los modelos del proveedor; una rechazada responde 409
  `CLAVE_IA_RECHAZADA` y no se guarda; un formato que no es del proveedor, 409
  `CLAVE_IA_FORMATO`. `POST /ia/claves/{proveedor}/verificar` prueba la vigente;
  `DELETE /ia/claves/{proveedor}` la quita (si el `.env` trae una, esa vuelve a regir).
- `PUT /ia/limites` `{ "*": {…}, "autocompletado_rut": {…} }`, cada uno con `activo`,
  `presupuestoMensualUsd`, `limiteDiarioUsd`, `maxUsosDia` (null: sin tope) y `avisoPorcentaje`.
  Los topes en dólares son del mes calendario y del día en Chile. Se comprueba primero `*` y
  después la función; el costo típico de la función se suma a lo gastado para que la última
  llamada no pase del tope. Una función detenida no responde error: la ruta que la usa lo dice en
  sus `avisos`.
- `GET /ia/consumo?mes=AAAA-MM`: `total`, `porDia` (todos los días del mes, con cero), `porFuncion`,
  `porModelo`, `porEmisor` y `porResultado`. `GET /ia/usos?funcion=&emisorId=&mes=` (paginado):
  cada llamada con tokens de entrada, salida y caché, búsquedas, `costoUsd`, `ms`, `resultado`
  (`ok`, `sin_datos`, `error`) y `referencia` (el RUT buscado). El costo es el estimado al momento
  de la llamada con la tabla de precios de `ia/precios.ts`; lo histórico no se recalcula.

`POST /emisores/{id}/tareas-sii/registro` (sólo admin) `{ desde, hasta }` (meses AAAA-MM, hasta
12): en una sesión corta consulta los totales oficiales del Registro de Compras y Ventas de cada
mes (ventas en registro; compras en registro, pendiente, no incluir y reclamado) y los guarda en
las secciones del registro (ADR-024, ver abajo). Sólo producción (409 `RCV_SOLO_PRODUCCION`).

**Timbraje de folios** (ADR-028, sólo admin). Todo va con el certificado activo, en el ambiente
del emisor: Maullin o Palena.

- `GET /emisores/{id}/folios/sii?tipoDte=` espera al SII y no cambia nada. Devuelve:
  - `tope`: `maxAutor`, `foliosDisp`, `sinTope` y `bloqueado`.
  - `sinUsar`: los rangos con folios sin usar según el SII. Cada uno trae `anulables`, los tramos
    que Emite DTE deja anular.
  - `anuladosSemestre`: lo anulado en los últimos 6 meses, que baja el cupo.

  Responde 409 `TAREA_SII_EN_CURSO` si el worker usa el portal, y 502 `SII_<CODIGO>` si el portal
  falla.
- `POST /emisores/{id}/tareas-sii/timbraje` crea una tarea sin reintento.
  - `{ modo: "solicitar", tipoDte, cantidad, minCantidad? }` pide el CAF y lo carga como
    `POST /emisores/{id}/caf`.
  - `{ modo: "recuperar", tipoDte }` vuelve a bajar, sin gastar cupo, el único rango autorizado
    por sobre todo lo conocido del tipo. Se usa después de un error `INDETERMINADO`, `RED` o
    `INTERRUMPIDA`, que pueden ocurrir con los folios ya autorizados. Pedir otra vez timbraría
    otro rango.
- `POST /emisores/{id}/tareas-sii/anulacion` `{ tipoDte, desde, hasta, motivo }` anula ese tramo
  exacto en el SII y lo registra en `folios_anulados`.
  - Rechaza el tramo con 409 `FOLIO_NO_ANULABLE`, con el detalle por motivo, si algún folio tiene
    documento, está asignado, ya está anulado o es de la parte sin usar de un CAF activo. Lo
    comprueba al crear la tarea y otra vez antes de llamar al SII.
  - Lo que el SII ya recibió (`recepcionado`) no se anula y queda en `detalle`.

`GET /emisores/{id}/tareas-sii` (las últimas 20) y `GET /tareas-sii/{id}` (`catalogo:leer`)
devuelven estado, `avance` (contadores por etapa) y `detalle` (avisos por documento o cliente).

**Importar a mano**: `POST /dtes/importar` acepta también el XML del respaldo tal como lo baja
sii.cl (un `<SetDTE>` sin carátula). Un documento con `Documento ID="MiPE…"` se importa con origen
`SII_GRATUITO` aunque se indique otro origen; la respuesta trae `origen` por documento.

## Registro de compras y ventas e IVA del F29

Ver ADR-024. El RCV del SII por mes, cuadrado con lo propio, y el IVA del
F29 estimado. Sólo producción: en certificación responde `SOLO_PRODUCCION`; en desarrollo se admite.

| Método | Ruta | Alcance | Descripción |
|---|---|---|---|
| GET | `/registro/periodos` | `dte:leer` | `?emisorId=`: meses con secciones cargadas o declaración anotada |
| GET | `/registro/{periodo}` | `dte:leer` | Secciones del mes (resumen oficial, totales del detalle, conteo de cuadratura), totales propios, `soloPropio`, `f29` y `config` |
| GET | `/registro/{periodo}/cierre` | `dte:leer` | `?emisorId=`: asistente «Cerrar mes», estado de cada paso (ventas, compras, recibidos, IVA, F29) con lo que falta y dónde resolverlo |
| GET | `/registro/{periodo}/documentos` | `dte:leer` | `?emisorId=&operacion=&estado=&cuadratura=&tipoDte=&q=&limit=&cursor=`: el detalle con su cuadratura |
| GET | `/registro/{periodo}/iva` | `dte:leer` | El cálculo del IVA (ver abajo) |
| GET | `/registro/{periodo}/exportar` | `dte:leer` | `?emisorId=&formato=csv\|xlsx&operacion=`: para el contador; el Excel lleva una hoja por sección y una «IVA» |
| POST | `/registro/cargar` | `dte:emitir` | `{ emisorId, archivos: [{ nombre, contenido }], periodo?, operacion?, estado?, simular }`: los CSV de «Descargar Detalles» |
| PUT | `/registro/{periodo}/f29` | `dte:emitir` | `{ emisorId, propuestaSii?, declarado?, nota? }`: lo que dice la propuesta del SII y lo declarado |
| GET / PUT | `/registro/config` | `dte:leer` / `dte:emitir` | `{ emisorId, diaPago: 12\|20, ppmTasa, remanenteInicial: { periodo, monto } }` |

- **Carga**: período, operación y estado salen del nombre del archivo del SII
  (`RCV_VENTA_<rut>_<AAAAMM>.csv`, `RCV_COMPRA_<ESTADO>_<rut>_<AAAAMM>.csv`) o se indican a mano con un
  solo archivo; un RUT distinto del emisor se rechaza. Cada archivo **reemplaza** el detalle de su
  sección y rehace la cuadratura: ventas contra `dtes` (producción, con folio, no descartados) y
  `dtes_sin_xml` por tipo y folio; compras contra `dtes_recibidos` por RUT del proveedor, tipo y
  folio, sin mirar el período (el SII asigna la compra al mes en que él la recibió). `coincide`,
  `monto_distinto` (con `diferencias`) o `solo_sii`. `soloPropio` (lo nuestro que el SII no lista)
  se calcula al pedir el período, sólo cuando hay detalle cargado. Las columnas del CSV se
  reconocen por nombre, como en ADR-020, pero se guardan todas y todos los tipos.
- **IVA** (`iva.ts`, puro): débito fiscal con las ventas en registro (33, 39, 56 suman; 61 resta;
  34 y 52 no aportan), con la fuente en este orden: detalle cargado, resumen oficial, documentos
  propios; crédito fiscal con las compras en REGISTRO (IVA recuperable y de activo fijo de 33, 46,
  56 y 914, la declaración de ingreso de una importación; 61 resta; sin el no recuperable; el de
  uso común aparte), con detalle o resumen; menos el remanente del mes anterior (lo declarado en
  `f29_periodos`, si no el `remanenteInicial` de la configuración, si no lo estimado el mes
  anterior, hasta 12 meses atrás). PPM opcional sobre los ingresos brutos. Fecha de pago el día
  configurado del mes siguiente; si es sábado, domingo o feriado nacional (calculado por ley, sin
  los regionales ni los de elecciones) pasa al hábil siguiente. `texto` («Por las ventas y compras de enero de 2026 pagarás $X de IVA el 20 de
  febrero de 2026»), `avisos` (siempre empieza por «Estimación…») y `porDecidir` (compras en
  PENDIENTE y recibidos de la bandeja sin decidir con plazo abierto).
- Interfaz: «Registro de compras y ventas» (selector de mes; pestañas Ventas, Compras por estado
  e IVA del F29; «Subir CSV del SII», «Traer totales del SII» para admin, exportar CSV y Excel).
  En Compras, un documento vinculado abre la bandeja de recibidos buscando su folio
  (`/recibidos?q=<folio>`, todos los estados), y el filtro «Sólo SII» explica que esos documentos
  llegan por la casilla o se traen con «Traer desde el SII».

## Reportes: panel de ventas y fichas

Ver ADR-022. Agregados en SQL sobre lo que ya existe, sin tablas
nuevas. Cuentan las ventas de **producción** (33, 34, 39, 41, 56, 61, 110, 111, 112) que valen: no
borradores, descartados, rechazados ni anulados; las notas de crédito (61, 112) restan. Entran lo
emitido aquí, el historial importado y lo emitido sin XML (`dtes_sin_xml`, por cliente y no por
producto). Venta neta = afecto más exento.

| Método | Ruta | Alcance | Descripción |
|---|---|---|---|
| GET | `/reportes/panel` | `dte:leer` | `?emisorId=&anio=`: meses del año con el mismo mes del anterior, totales del año frente al mismo tramo del anterior, 10 clientes y 10 productos, documentos propios por estado, pendientes en el SII y recibidos con plazo de reclamo vigente |
| GET | `/reportes/clientes/{id}` | `dte:leer` | `?anio=`: ficha de cliente (totales, por año, por mes, productos que compra, últimos 15 documentos, facturas a crédito por vencer) |
| GET | `/reportes/productos/{id}` | `dte:leer` | `?anio=`: ficha de producto (cantidad, neto y precio promedio por mes, por año, clientes, precios del catálogo) |

- **Tramo comparable:** en el año en curso, de enero a hoy contra enero al mismo día del año
  anterior (el 29 de febrero cae en el 28); un año cerrado se compara completo (`calculos.ts`).
- **Clientes por RUT:** la ficha incluye lo emitido a su RUT sin receptor enlazado y lo sin XML.
- **Productos:** por `dte_items.producto_id` (la fusión ya reapunta las líneas). El neto es el de
  la línea, sin el descuento global del documento; en boletas se le quita el IVA.
- **Por vencer:** facturas a crédito con vencimiento desde hoy. El sistema aún no registra pagos:
  no dice si están pagadas.

## Recepción: casilla de intercambio y bandeja de recibidos

Ver ADR-018. Con `IMAP_HOST`, `IMAP_USER` e `IMAP_PASS` el worker lee la
casilla (`IMAP_CARPETA`, por omisión `INBOX`) cada `IMAP_INTERVALO_SEGUNDOS` (300), por UID y sin
marcar ni mover nada. La primera lectura parte en `IMAP_DESDE` (AAAA-MM-DD) o 30 días atrás.

- Cada `EnvioDTE` adjunto se verifica (firma con C14N inclusiva o exclusiva, timbre con la llave
  del CAF) y cada documento a nombre de un emisor de la instalación queda en `dtes_recibidos` con
  sus bytes exactos, su SHA-256, los errores de verificación y el plazo para reclamar: 8 días
  corridos desde que llegó a la casilla. Un documento repetido no se duplica.
- **Acuse de recibo automático**: RespuestaDTE (RecepcionEnvio) firmado con el certificado del
  emisor, a la casilla que el SII registra para el proveedor (si ya se consultó) o al remitente
  (`From`, nunca al `Reply-To`), por el SMTP de la instalación. Sólo si el sobre y todos sus
  documentos validan, hay documentos nuevos, el correo tiene menos de 8 días y no viene de la propia
  casilla; como máximo 20 por dirección y hora. Un envío que no valida queda en la bandeja sin acuse.
- Un documento sin verificar no se queda con la clave: el original íntegro que llegue después lo
  reemplaza. Un correo que falla al procesarse se anota en `casillas_leidas` y se salta.
- Una instalación guarda sólo documentos de su ambiente; los de otro se ignoran (y nunca reciben
  acuse). En desarrollo se guardan, sin acuse.
- Las respuestas de nuestros clientes (RespuestaDTE, EnvioRecibos) se cuentan y no se procesan aún.

| Método | Ruta | Alcance | Descripción |
|---|---|---|---|
| GET | `/recibidos` | `dte:leer` | `?emisorId=&estado=vigentes\|pendiente\|aceptado\|reclamado&q=&desde=&hasta=` (`vigentes`: pendientes con plazo abierto, por vencimiento) |
| GET | `/recibidos/{id}` | `dte:leer` | Detalle, con `diasParaReclamar` (0 = vence hoy; negativo = vencido) |
| GET | `/recibidos/{id}/xml` | `dte:leer` | El `<DTE>` tal como llegó; `?acuse=1`, el acuse devuelto |
| POST | `/recibidos/{id}/registrar` | `dte:emitir` | `{ estado: aceptado\|reclamado\|pendiente, nota? }`: deja constancia de la decisión sin tocar el SII (guías, notas, o lo hecho en sii.cl); `pendiente` no deshace lo que el SII ya registró (409 `TRAMITADO_EN_SII`) |
| POST | `/recibidos/{id}/sii` | `dte:emitir` | `{ accion: ACD\|ERM\|RCD\|RFP\|RFT, nota? }`: acepta o reclama ante el SII (definitivo, ver abajo) |
| POST | `/recibidos/{id}/sii/consultar` | `dte:leer` | Trae los eventos del SII (`siiEventos`) y pone la bandeja al día |

### Aceptación y reclamo ante el SII (ADR-025)

Por el web service WSRECLAMO con el certificado del emisor, sólo para facturas 33, 34 y 43. `ACD`
acepta el contenido, `ERM` otorga el recibo de mercaderías o servicios (Ley 19.983), `RCD` reclama
el contenido, `RFP` y `RFT` la falta parcial o total de mercaderías. La API espera al SII y
devuelve el detalle del recibido:

- Registrada (código 0, o 7 si el SII ya la tenía): la bandeja queda aceptada o reclamada y
  `siiAccion` la marca; ya no se deshace.
- Rechazada: 422 `SII_RECHAZA` con el código y el texto del SII (por ejemplo 8, plazo vencido; 11,
  ya aceptada; 14 o 17, certificado sin autorización en la empresa); `SII_REINTENTAR` si el SII
  responde -1.
- Sin respuesta: se consultan los eventos; si la acción está, se da por hecha; si no, 502
  `SII_SIN_RESPUESTA`. Consultar antes de reintentar.

Cada intento queda en `tramitesSii` del detalle. Registrar sólo en el ambiente de la instalación; en
desarrollo, sólo documentos de certificación. Para probar sin la API:
`RUT_EMISOR=… TIPO=33 FOLIO=… pnpm --filter @emite-dte/dte-core exec tsx scripts/reclamo-sii.ts`
(consulta; con `ACCION=` y `CONFIRMAR_SII=1`, registra).

Los recibidos del respaldo del SII son una copia que el SII reescribe (cambia las tildes por «?» y
quita espacios de nombres): en muchos la firma no valida aunque nadie los alteró. Quedan con la
nota «Copia del respaldo del SII», con la fecha de emisión como recepción (no abren plazo), y si
después llega el original a la casilla, lo reemplaza.

Para probar en desarrollo sin la casilla real: una casilla IMAP local (por ejemplo GreenMail en
Docker, SMTP 3025 e IMAP 3143) y `pnpm --filter @emite-dte/dte-core exec tsx
scripts/sobre-prueba-recepcion.ts <rutReceptor> <folio> [produccion]`, que arma un sobre sintético
de un proveedor de prueba; se envía como adjunto a la casilla y el acuse llega a Mailpit.

## Convenciones

- Paginación por cursor: `?limit=50&cursor=...`. Respuesta `{ data: [], next_cursor }`.
- Errores: `{ error: { code, message, details[] } }` con códigos estables (`RECEPTOR_INVALIDO`,
  `SIN_FOLIOS`, `TOTALES_NO_CUADRAN`, `DTE_INMUTABLE`...).
- Fechas `YYYY-MM-DD`; timestamps ISO 8601 con zona `-03:00`/`-04:00`.
- Montos en pesos enteros.

## Endpoints

### Catálogos
| Método | Ruta | Descripción |
|---|---|---|
| GET/POST | `/empresas` | Listar (`emisorId`, `q` razón social o RUT, `rut`, `es_cliente`, `es_proveedor`, `activo=true\|false\|todos`, `orden=razon_social\|rut\|reciente`, `direccion`) / crear con `direcciones[]`, `contactos[]` y `correosDte[]` |
| GET/PATCH | `/empresas/{id}` | Detalle / editar (si vienen, `direcciones`, `contactos` y `correosDte` reemplazan la lista: con `id` se actualizan, sin `id` se crean) |
| GET | `/empresas/por-rut/{rut}?emisorId=` | Búsqueda directa desde otros sistemas |
| POST | `/empresas/importar` | CSV `{ emisorId, csvBase64, simular }` → `{ filas, creadas, actualizadas, errores[] }` |
| GET/POST | `/productos` | Listar (`emisorId`, `q` código/nombre/descripción, `categoria`, `activo`, `origen=manual\|csv\|historial`, `orden=nombre\|codigo\|precio\|reciente`, `direccion`) con el `uso` de cada uno (documentos, cantidad, última vez, clientes) / crear |
| GET/PATCH | `/productos/{id}` | Detalle con historial de precios y `movimientosInventario` (con `controlaStock` o con movimientos, `fusionar` lo rechaza como origen) / editar (un precio nuevo queda en el historial; cambiar el código o el nombre deja el anterior como alias; `categoria: null` la quita; `origen: "manual"`, el único valor admitido, adopta como catálogo vigente un producto del historial o de un CSV) |
| GET | `/productos/por-codigo/{codigo}?emisorId=` | Búsqueda directa; también por alias (código o nombre antiguo); un fusionado responde con el que lo absorbió |
| GET | `/productos/exportar?emisorId=` | CSV del catálogo completo con el uso y las columnas vacías `fusionar_en` y `codigo_nuevo` |
| GET | `/productos/duplicados?emisorId=` | Grupos de activos con el mismo nombre o código normalizados |
| POST | `/productos/importar` | CSV, igual que empresas, más `codigo_nuevo` y `fusionar_en` (ver abajo) |
| POST | `/productos/fusionar` | `{ emisorId, destinoId, origenIds[] }`: las líneas pasan al destino, los orígenes quedan inactivos y como alias |
| POST | `/productos/activar-varios` | `{ emisorId, ids[], activo }` |

**Correos DTE.** Una empresa tiene varios correos para los DTE (`correosDte: [{ email, activo,
origen }]`, origen `manual`, `csv`, `importacion`, `sii` o `documento`): su casilla de
intercambio y otros. Los documentos se envían a todos los activos. Un correo nuevo nunca reemplaza
a otro: si el cliente cambia de casilla, se agrega la nueva y la anterior sigue activa hasta que
alguien la desactive. `emailDte` (un solo correo) sigue como atajo: al escribir agrega ese correo
activo sin tocar los demás (lo usan el CSV, `POST /dtes` con el receptor completo y las
integraciones); al leer es el primer correo activo. Al importar el historial, el correo de un
documento entra activo si es el más reciente de ese cliente y desactivado si no, para no volver a
escribirle a una casilla que el cliente ya cambió. En el XML (`CorreoRecep`, admite uno) va el
primer activo. En la UI, cada documento aceptado tiene ✉ en el listado (ventana con los correos del
cliente marcados) y se pueden marcar varios para reenviarlos de una vez.

**Importación CSV.** Separador `;`, `,` o tabulación; UTF-8 o Windows-1252 (lo que guarda Excel);
encabezados sin importar mayúsculas ni tildes. Cada fila se valida por separado; `simular: true`
cuenta sin escribir. Empresas, por `rut`: `razon_social`, `giro`, `direccion`, `comuna`, `ciudad`,
`email_dte` (o `correo`; se agrega a los correos DTE de la empresa), `tipo_cliente` (`empresa`/`consumidor final`), `codigo_pais`,
`condicion_pago`, `dias_credito` (o `plazo`; si es mayor que 0 implica crédito), `es_cliente`,
`es_proveedor`, `contacto`, `contacto_email`, `telefono`, `notas`. Un RUT existente actualiza sólo
las columnas con valor y reemplaza la dirección principal. Productos, por `codigo`: `nombre`,
`descripcion`, `tipo` (`bien`/`servicio`), `unidad`, `precio_neto` o `precio_bruto` (con IVA, se
lleva a neto con dos decimales), `exento`, `categoria`, `impuesto_adicional`, `marca`,
`codigo_barras` (o `ean`), `stock_minimo`, `activo`. Stock inicial (`POST /inventario/importar`), por
`codigo`: `cantidad` y `costo_unitario` (pesos por unidad); cada producto debe existir y no tener
movimientos, y si no llevaba inventario pasa a llevarlo. Montos como `$ 12.345`, `4.201,68` o
`4201.68`.

**Depuración del catálogo (ADR-022).** «Exportar CSV» entrega todos los productos con su origen y
su uso; se edita en una planilla y se vuelve a importar. `codigo_nuevo` cambia el código (el viejo
queda como alias) y `fusionar_en` absorbe la fila en el producto con ese código: se procesa al
final del archivo, así que el destino puede ser una fila creada o recodificada más abajo. Fusionar
reapunta `dte_items.producto_id` al destino, conserva los precios históricos de cada uno, deja al
absorbido inactivo con `fusionadoEnId` y registra su código y su nombre en `producto_alias`; una
línea del historial o un CSV con el nombre viejo cae en el producto correcto. Los documentos no
cambian (sus líneas guardan nombre y código como se firmaron). No se deshace.

### Cotizaciones (ADR-023)
| Método | Ruta | Descripción |
|---|---|---|
| GET/POST | `/cotizaciones` | Listar (`emisorId`, `estado=a,b`, `receptor_id`, `origen`, `q` número, RUT o razón social, `desde`, `hasta`, `orden=fecha\|numero\|total\|cliente\|vigencia`, `direccion`) / crear con `receptor`, `items`, `vigenteHasta` o `diasVigencia`, `formaPago`, `condiciones`, `observaciones`, `ordenCompra: { numero, fecha? }` (la OC del cliente) y, desde otro sistema, `origen: { nombre, idExterno, numero? }` (`numero` es el de ese sistema, «C-3008»: se muestra y va como folio de la referencia COT en vez del correlativo) |
| GET/PATCH | `/cotizaciones/{id}` | Detalle con líneas y los DTE facturados desde ella / editar mientras esté abierta |
| POST | `/cotizaciones/{id}/estado` | `{ estado, nota? }` |
| POST | `/cotizaciones/{id}/duplicar` | Copia como borrador nuevo |
| POST | `/cotizaciones/{id}/facturar` | `{ tipoDte?: 33\|34\|52, lineas?: [{ nroLinea, cantidad }] }` → borrador de DTE con referencia `COT` (y `801` si la cotización trae la OC del cliente), que se emite con `POST /dtes/{id}/emitir` |
| POST | `/cotizaciones/{id}/enviar-correo` | `{ para? }`: PDF al contacto o a los correos DTE del cliente (cola del worker) |
| GET | `/cotizaciones/{id}/pdf`, `/cotizaciones/{id}/html` | Con la plantilla del emisor, sin bloques del SII |

Permisos: leer con `dte:leer`; crear, editar, cambiar estado, duplicar y enviar con
`cotizaciones:escribir` (lo que necesita un CRM, sin poder emitir; ADR-030); facturar con
`dte:emitir`. Un CRM que repite `POST /cotizaciones` con el mismo `origen` recibe la que ya existe.

### Órdenes de compra (ADR-026)
| Método | Ruta | Descripción |
|---|---|---|
| GET/POST | `/ordenes-compra` | Listar (`emisorId`, `estado=a,b`, `proveedor_id`, `moneda`, `q` número, RUT, identificación o razón social, `desde`, `hasta`, `orden=fecha\|numero\|total\|proveedor\|entrega`, `direccion`; trae `totales` por moneda de todo lo filtrado) / crear con `proveedorId`, `contacto?`, `items` (con o sin producto del catálogo; el precio de compra va en la línea), `moneda`, `tipoCambio`, `incoterm`, `fechaEntrega`, `lugarEntrega`, `formaPago`, `condiciones`, `observaciones` |
| GET | `/ordenes-compra/exportar` | CSV con los mismos filtros |
| GET/PATCH | `/ordenes-compra/{id}` | Detalle con líneas, recepciones, facturas vinculadas y avance / editar en borrador, enviada o confirmada sin recepciones |
| POST | `/ordenes-compra/{id}/estado` | `{ estado: borrador\|enviada\|confirmada\|cerrada\|anulada, nota? }`; anular sólo sin recepciones |
| POST | `/ordenes-compra/{id}/duplicar` | Copia como borrador nuevo |
| POST/DELETE | `/ordenes-compra/{id}/recepciones[/{recepcionId}]` | `{ fecha?, lineas?: [{ nroLinea, cantidad }], nota? }` (sin `lineas`, todo lo pendiente) / deshacer una recepción |
| POST/DELETE | `/ordenes-compra/{id}/recibidos[/{recibidoId}]` | `{ recibidoId }`: vincular una factura del mismo RUT que está en Recibidos / desvincular |
| POST | `/ordenes-compra/desde-recibido` | `{ recibidoId, simular?, recibir?, fecha?, lineas?: [{ nroLinea, productoId?, omitir? }] }`: orden confirmada desde una factura recibida sin orden previa, vinculada y, con `recibir`, recibida |
| POST | `/ordenes-compra/{id}/enviar-correo` | `{ para? }`: PDF al contacto o a los correos del proveedor (cola del worker) |
| GET | `/ordenes-compra/{id}/pdf`, `/ordenes-compra/{id}/html` | Con la plantilla asignada al 801 o la predeterminada |

Permisos como las cotizaciones: leer con `dte:leer`, el resto con `dte:emitir`. Una factura que
llega a Recibidos con la referencia 801 y el número de una orden emitida al mismo RUT se vincula
sola. `/empresas` acepta un proveedor extranjero sin `rut` (`codigoPais` distinto de CL,
`esCliente: false`, `idExtranjero`); si no, 400 `EMPRESA_SIN_RUT`.

La recepción acepta `tipoCambio` (pesos por unidad) para valorizar la entrada al inventario de una
orden en otra moneda; sin él usa el de la orden, y sin ninguno responde 400
`TIPO_CAMBIO_REQUERIDO` si alguna línea recibida lleva inventario.

### Importaciones y gastos sin DTE (ADR-026, etapa 3)
| Método | Ruta | Descripción |
|---|---|---|
| GET/POST | `/importaciones` | Listar (`emisorId`, `estado=abierta\|cerrada`, `q` número, nombre o DIN) / crear con `nombre`, `ordenCompraIds`, `tipoCambio`, `dinNumero`, `dinFecha`, `dinIva`, `notas` |
| GET/PATCH/DELETE | `/importaciones/{id}` | Detalle con OC, gastos, fila 914 del Registro y costeo (guardado o calculado al momento, con `errorCosteo`) / editar datos y DIN / borrar una abierta (sus OC quedan libres) |
| POST/DELETE | `/importaciones/{id}/ordenes[/{ordenCompraId}]` | `{ ordenCompraId }`: agregar una OC (misma moneda; no en otra carpeta ni anulada) / quitarla |
| POST | `/importaciones/{id}/pesos` | `{ lineas: [{ ordenCompraItemId, pesoKg }] }` |
| POST/DELETE | `/importaciones/{id}/gastos[/{gastoId}]` | `{ origen: recibido\|gasto\|din, concepto?, monto?, metodo, ordenCompraItemId?, recibidoId?, gastoId?, gasto? }` / quitar |
| POST | `/importaciones/{id}/cerrar`, `/importaciones/{id}/reabrir` | Cerrar el costeo (todas las OC recibidas o cerradas y el tipo de cambio) y ajustar el inventario / revertir los ajustes |
| GET/POST | `/gastos` | Gastos sin DTE (`desde`, `hasta`, `q`, paginado) / crear |
| PATCH/DELETE | `/gastos/{id}` | Editar / borrar; 409 `GASTO_EN_USO` si está en una carpeta |

Permisos como las órdenes de compra: leer con `dte:leer`, el resto con `dte:emitir`. El costo final
de cada línea con producto que llegó es su FOB (valor con descuentos por el tipo de cambio de la
DIN) más su parte de cada gasto; las líneas sin producto que llegaron se reparten como un gasto más
por FOB. Al cerrar, la diferencia con lo que entró al costo provisional de las recepciones se carga
al valor del stock (`ajuste_costo`). Las OC de una carpeta cerrada no reciben ni deshacen
recepciones (409 `IMPORTACION_CERRADA`).

### Inventario (ADR-026, etapa 2)
| Método | Ruta | Descripción |
|---|---|---|
| GET | `/inventario` | Productos con `controlaStock` (`emisorId`, `q`, `estado=todos\|con_stock\|sin_stock\|negativo`, `activo`, `orden=nombre\|codigo\|stock\|costo\|valor`, `direccion`), con `totales` (productos, valor, negativos) |
| GET | `/inventario/exportar` | CSV con los mismos filtros |
| GET | `/inventario/productos/{id}` | Saldo, kardex paginado (lo más reciente primero) y últimos precios de compra |
| GET | `/inventario/precios-compra` | `emisorId`, `productoId`, `proveedorId?`: último precio de cada proveedor en sus OC (no borrador ni anuladas) |
| POST | `/inventario/movimientos` | `{ productoId, tipo: stock_inicial\|ajuste, fecha?, cantidad \| stockContado, costoUnitario?, nota? }` |
| POST | `/inventario/importar` | `{ csvBase64, fecha?, simular? }`: stock inicial de muchos productos desde un CSV |
| GET | `/inventario/por-reponer` | Productos con stock igual o bajo su mínimo, con la cantidad sugerida y el último precio |

Leer con `catalogo:leer`; registrar con `catalogo:escribir`. `controlaStock` se activa en
`PATCH /productos/{id}` (400 `SERVICIO_SIN_INVENTARIO` en un servicio). Las entradas vienen de las
recepciones de OC; las salidas, de la emisión: facturas y boletas (33, 34, 39, 41, 110) y guías
con indicador de traslado 1, 2, 3, 4, 8 o 9; la factura que cita una guía no saca otra vez y la nota
de crédito con código 1 (anula) devuelve lo que sacó cada documento citado. Un producto con
inventario no se fusiona en otro (409 `PRODUCTO_CON_INVENTARIO`).

### Cobros y pagos

Cuentas de tesorería (caja y bancos) y pagos repartidos entre documentos. Saldo de un documento =
total − notas de crédito que lo citan − lo asignado en pagos vigentes. Vence en su
`fechaVencimiento` o, sin ella, en la emisión más los días de crédito de la contraparte si compra a
crédito. Lo emitido o recibido antes de `emisores.pagos_desde` se da por pagado (historial cobrado
fuera). Un pago no se borra: se anula con su motivo. Registrar, marcar y anular exigen
`finanzas:sensible` (Administrador y Contador).

| Método | Ruta | Descripción |
|---|---|---|
| GET/POST | `/tesoreria/cuentas` | Cuentas con su saldo (inicial + cobrado − pagado desde la fecha del inicial) / crear `{ nombre, tipo, banco?, numero?, saldoInicial, saldoInicialFecha }` |
| PATCH | `/tesoreria/cuentas/{id}` | Editar; `activa: false` en vez de borrar |
| GET | `/pagos/documentos` | `?sentido=cobro\|pago&estado=abiertos\|pendiente\|parcial\|vencida\|pagada\|todos&q=&empresaId=&desde=&hasta=`: documentos con saldo y estado, por vencimiento |
| GET/PUT | `/pagos/config` | `{ pagosDesde }` |
| GET/POST | `/pagos` | Cobros y pagos registrados / registrar `{ sentido, fecha, monto, medio, referencia?, cuentaId?, empresaId?, asignaciones: [{ dteId \| recibidoId, monto }] }` |
| POST | `/pagos/marcar-pagadas` | `{ sentido, fecha, medio, cuentaId?, documentos: [ids] }`: un pago por documento por su saldo |
| POST | `/pagos/{id}/anular` | `{ motivo }` |
| PATCH | `/recibidos/{id}/vencimiento` | `{ fechaVencimiento?, categoriaGasto? }` |
| GET | `/pagos/antiguedad` | `?sentido=cobro\|pago`: lo abierto por contraparte en tramos por vencer, 0-30, 31-60, 61-90 y más de 90 días vencido |
| GET | `/pagos/estado-cuenta` | `?empresaId=&sentido=`: documentos con saldo, últimos 10 pagos, tramos y correos a los que se enviaría |
| POST | `/pagos/estado-cuenta/enviar` | `{ empresaId, para? }`: encola el estado de cuenta por correo (202). Sin `para`, a los correos DTE activos o, sin ellos, a los contactos |
| POST | `/pagos/recordatorios` | `{ empresaIds?, simular }`: un recordatorio por cliente con algo vencido, con `emisores.plantilla_recordatorio` (`{cliente}`, `{documentos}`, `{total}`, `{vencido}`, `{empresa}`). `simular` (por omisión `true`) sólo los arma |

Cada estado de cuenta o recordatorio encolado queda en el registro de cambios de la empresa (a
quién y qué asunto). El texto se fija al encolarlo: sale lo mismo que se vio en la vista previa.

### Contabilidad (ADR-034)

Plan de cuentas por empresa a partir del plan base (`POST /contabilidad/cuentas/plan-base`), con
cuentas de sistema que usan las reglas (caja, bancos, clientes, proveedores, IVA débito y crédito,
ventas, compras, anticipos, retenciones, otros gastos). Reglas de asiento:

| Origen | Debe | Haber |
|---|---|---|
| Venta (33, 34, 39, 41, 56) | Clientes (total) | Ventas (neto), ventas exentas, IVA débito; lo que sobra, otros impuestos por pagar |
| Nota de crédito emitida (61) | Lo inverso de la venta | |
| Compra (33, 34, 46, 56) | Cuenta de su categoría o compras (neto), compras exentas, IVA crédito | Proveedores (total); una retención, a retenciones por pagar |
| Cobro | Banco o caja (según la cuenta de tesorería) | Clientes (asignado) y anticipos de clientes (resto) |
| Pago | Proveedores (asignado) y anticipos a proveedores (resto) | Banco o caja |
| Gasto sin DTE | Cuenta de su categoría u otros gastos | Banco o caja (sin cuenta, banco) |
| Traspaso | Cuenta de destino | Cuenta de origen (si son la misma cuenta contable, no hay asiento) |

Contabilizar un periodo es idempotente: cada asiento automático guarda la huella de lo calculado y
se rehace si cambia, o se anula si su origen ya no cuenta. Todas las rutas piden permisos del área
contabilidad (alcance antiguo `admin`).

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/contabilidad/clasificador` | Clasificador SII de las DJ 1847 y 1926 y códigos de concepto (ADR-035) |
| GET | `/contabilidad/cuentas` | Plan ordenado por código, con nivel, líneas, código SII efectivo (propio o heredado) y `sinCodigoSii` |
| GET | `/contabilidad/cuentas/version` | Versión del plan global aplicada y vigente, qué traen las pendientes, cuántas cuentas se agregarían o corregirían y los conflictos con cuentas propias |
| POST | `/contabilidad/cuentas/plan-base` | Crea el plan base o lo lleva a la versión vigente: agrega cuentas, corrige códigos SII y nombres oficiales, asigna las categorías sugeridas; no cambia nombres visibles, subcuentas ni asientos |
| POST/PATCH | `/contabilidad/cuentas`, `/contabilidad/cuentas/{id}` | Agregar `{ codigo, nombre, tipo, imputable, codigoSii?, conceptoSii? }` bajo una madre de la misma clase, o `{ madre, nombre }` (modo simple: código siguiente y clase de la madre); editar nombre visible, imputable, activa y, en cuentas propias, los códigos SII (las de sistema no se desactivan; las del plan base no cambian su código SII) |
| GET/PUT | `/contabilidad/categorias` | Cuenta de cada categoría de gasto `{ categoria, cuentaId \| null }` |
| GET/PUT | `/contabilidad/proveedores` | Cuenta de las compras sin categoría de cada proveedor `{ rut, cuentaId \| null }` (sin regla, compras) |
| GET/PUT | `/contabilidad/config` | Régimen tributario `{ regimen: semi_integrado \| pro_pyme \| pro_pyme_transparente \| null }`, versión del plan y si le toca la DJ 1847 |
| POST | `/contabilidad/contabilizar` | `{ desde, hasta }` (hasta un año): creados, rehechos, anulados, sin cambios y errores |
| GET | `/contabilidad/asientos` | `?desde=&hasta=&origen=&cuentaId=&anulados=` |
| POST | `/contabilidad/asientos` | Asiento manual cuadrado (`contabilidad:sensible`) |
| POST | `/contabilidad/asientos/{id}/anular` | Sólo manuales `{ motivo }` |

Libros e informes, con `contabilidad:ver`, sobre los asientos vigentes de
`?emisorId=&desde=&hasta=` (hasta un año). El saldo de cada cuenta se da en su sentido natural
(activo y gasto, debe menos haber; los demás, al revés).

| Método | Ruta | Qué hace |
| --- | --- | --- |
| GET | `/contabilidad/libro-diario` | Asientos del periodo en orden (hasta 5.000) con sus totales |
| GET | `/contabilidad/libro-mayor` | Por cuenta: saldo anterior, movimientos con saldo acumulado y saldo final (`&cuentaId=` para una sola) |
| GET | `/contabilidad/balance` | Balance de 8 columnas: sumas, saldos, inventario y resultados, con la utilidad o pérdida que cuadra cada pareja y `cuadra` |
| GET | `/contabilidad/estado-resultados` | Ingresos y costos y gastos agrupados por título de dos niveles, con el resultado |
| GET | `/contabilidad/informes/exportar` | `&informe=diario\|mayor\|balance\|resultados`, en Excel |
| GET | `/contabilidad/dj1847` | `?emisorId=&anio=`: balance de 8 columnas del año con el código del clasificador SII y el concepto de cada cuenta, totales por código SII y lo que falta para declarar (ADR-035). La empresa presenta la DJ en el SII |
| GET | `/contabilidad/dj1847/exportar` | El mismo reporte en Excel: balance por cuenta, totales por código SII y cuentas por completar |

Para el balance del ejercicio use `desde` el 1 de enero. El balance suma lo contabilizado en el
rango; los saldos que vienen de antes entran por los asientos de apertura.

Cierres y apertura. Cerrar un periodo hasta una fecha impide contabilizar, agregar o
anular asientos con fecha hasta ese día (`PERIODO_CERRADO`); contabilizar un rango que lo toca parte
el día siguiente al cierre y lo informa en `desde`. Antes de cerrar se contabiliza lo pendiente y,
si algo no se pudo asentar, no se cierra. El cierre anual crea un asiento al 31 de diciembre que
deja en cero ingresos y gastos contra «Resultado del ejercicio» (3.1.03, que se agrega al plan si
falta) y una apertura al 1 de enero con los saldos de activo, pasivo y patrimonio. Los saldos de
apertura de una empresa que empieza a llevar la contabilidad aquí son un asiento manual con
`apertura: true`. En los informes, el cierre anual no cuenta en el balance ni en el estado de
resultados (dejaría los resultados en cero), y la apertura de un año sólo cuenta si el rango parte
ese día: si el rango incluye el año anterior, sus movimientos ya traen esos saldos. El libro mayor
calcula el saldo anterior con toda la historia, incluido el cierre, y no repite la apertura anual.

| Método | Ruta | Qué hace |
| --- | --- | --- |
| GET | `/contabilidad/cierres` | Cerrado hasta, cierres hechos y años con asiento de cierre (`contabilidad:ver`) |
| POST | `/contabilidad/cierres` | `{ hasta }`: contabiliza lo pendiente y cierra (`contabilidad:sensible`) |
| POST | `/contabilidad/cierres/reabrir` | Reabre el último cierre; si era anual, anula su cierre y la apertura siguiente |
| POST | `/contabilidad/cierres/anual` | `{ anio }`: asiento de cierre, apertura del año siguiente y cierre al 31 de diciembre |

### Bancos: cartolas

Los bancos no documentan sus formatos de cartola, así que hay tres lectores: MT940; una tabla en
CSV o Excel (.xlsx) cuyas columnas se reconocen por su nombre (fecha; descripción, glosa o
detalle; cargos y abonos, o monto; documento; saldo, con sus variantes), con los encabezados en
cualquiera de las primeras 40 filas; y la plantilla genérica `fecha;glosa;cargo;abono;documento;saldo`,
que es un caso de la tabla. Los .xls antiguos se rechazan con un mensaje para guardarlos como .xlsx.
Un movimiento lleva una huella (fecha, monto, glosa, documento y su orden entre los idénticos del
día): si ya llegó en otra cartola de la misma cuenta, no se repite. El mismo archivo dos veces en
la misma cuenta da 409. Con columna de saldo o en MT940 se revisa que los saldos cuadren.

Santander tiene lector propio, porque su CSV trae los montos en centavos y la tabla
genérica los leería cien veces más grandes. Se reconoce por el contenido, no por el nombre, en
sus dos exportaciones: el CSV `;` de la cartola de cierre y el TXT de ancho fijo (fechas `dd/mm`,
el año sale del periodo). Se valida con los saldos (inicial más movimientos igual al final, y cada
saldo diario al cierre de su día), no con los totales de cargos y abonos de la cabecera, que el
banco no siempre calcula como la suma de los movimientos. El CA4 de ancho fijo se rechaza con un
mensaje para descargar el CSV o el TXT. El CSV y el TXT de una misma cartola dan las mismas
huellas, así que subir los dos no duplica movimientos.

Para un banco sin lector propio cuyas columnas no se reconocen por nombre, la importación responde
`CARTOLA_SIN_COLUMNAS` y la pantalla ofrece elegirlas a mano: `POST
/bancos/cartolas/vista-previa` devuelve las primeras 25 filas y una propuesta, y `POST
/bancos/cartolas` acepta `mapeo` (fila de títulos, columna de cada dato, orden de día y mes, montos
en centavos y signo invertido en una sola columna de monto). Al importar de verdad, las columnas
quedan guardadas en la cuenta (`columnasCartola: true` en tesorería) y las próximas cartolas se
leen con ellas sin preguntar; `DELETE /bancos/cuentas/{id}/columnas` las olvida. El orden de
lectura es: lector propio (MT940, Santander), columnas guardadas de la cuenta, columnas reconocidas
por nombre. El reconocimiento por nombre no sabe si los montos vienen en centavos: para un banco
así hay que elegir las columnas y marcarlo.

Banco de Chile no necesita lector propio: su «CartolaEmitida.xls» es texto separado por
`;` aunque la extensión diga Excel, con una línea de titular antes de los encabezados, montos con
ceros a la izquierda y signo, y el saldo en cada fila. Sus columnas («Cheque o Cargo», «Deposito o
Abono», «Detalle Movimiento», «Docto. Nro.») se reconocen por nombre, y un número de documento en
puros ceros queda vacío. El PDF de cartola de ese banco no se lee: hay que descargar el Excel.

Excel con clave: un .xlsx protegido (cifrado «agile» de Excel 2010 en adelante) se
descifra en memoria. Se prueban, en orden, la `clave` que viene en la petición, la guardada de la
cuenta y las que suelen salir del RUT de la empresa (últimos cuatro dígitos antes del verificador,
primeros cuatro, RUT sin verificador y con él). Si ninguna sirve responde `CARTOLA_CON_CLAVE` y la
pantalla pide la clave. La que abre el archivo se guarda cifrada con `MASTER_KEY` en la cuenta
(salvo `recordarClave: false`), nunca vuelve en una respuesta ni en la auditoría (la cuenta sólo
informa `claveCartola: true`) y se olvida con `DELETE /bancos/cuentas/{id}/clave-cartola`. La
protección antigua de Excel 2007 no se abre y se pide quitar la clave. Los PDF con clave van con el
lector de PDF, que no existe todavía.

| Método | Ruta | Descripción |
|---|---|---|
| POST | `/bancos/cartolas` | `{ cuentaId, nombre, archivoBase64, simular }` (hasta 5 MB): resumen con nuevos, duplicados, abonos, cargos, saldos y muestra (`finanzas:crear`) |
| GET | `/bancos/cartolas` | `?cuentaId=`: las 200 más recientes con sus pendientes |
| DELETE | `/bancos/cartolas/{id}` | Con sus movimientos, si ninguno está conciliado (`finanzas:modificar`) |
| GET | `/bancos/movimientos` | `?cuentaId=&cartolaId=&estado=pendiente\|conciliado\|ignorado&desde=&hasta=&q=`, con totales por estado |

### Bancos: conciliación

Para cada movimiento pendiente, hasta 5 sugerencias con puntaje (0 a 100) y motivos: una regla
aprendida (90), un cobro o pago ya registrado por el mismo monto y sin movimiento (hasta 85, menos
2 por día de diferencia), un documento abierto (mismo monto 50; abono parcial 15; a 3 días del
vencimiento 15; RUT en la glosa 25 o nombre 15; folio 15; emitido después del movimiento −30) o
varias facturas de una contraparte que suman el monto (45 más RUT o nombre). Conciliar crea el
cobro o pago en la cuenta del movimiento; deshacer lo anula. Anular un pago
conciliado devuelve su movimiento a pendiente; un gasto conciliado no se borra (409
`GASTO_CONCILIADO`). Los traspasos entre cuentas propias suman en una y restan en la otra.

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/bancos/sugerencias` | `?cuentaId=`: pendientes (hasta 200) con sus sugerencias |
| POST | `/bancos/movimientos/{id}/conciliar` | `{ tipo: "documentos", asignaciones }` o `{ tipo: "pago", pagoId }` (`finanzas:sensible`) |
| POST | `/bancos/movimientos/{id}/clasificar` | `{ tipo: "gasto", descripcion?, categoria? }` (sólo cargos), `{ tipo: "traspaso", cuentaId }` o `{ tipo: "ignorar", nota? }`; `recordar` guarda la regla |
| POST | `/bancos/movimientos/{id}/deshacer` | Vuelve a pendiente; anula o borra lo que creó la conciliación (`finanzas:sensible`) |
| POST | `/bancos/reglas/aplicar` | `{ cuentaId? }`: clasifica los pendientes que calzan con una regla |
| GET/DELETE | `/bancos/reglas`, `/bancos/reglas/{id}` | Reglas aprendidas |
| GET | `/bancos/cuadratura` | `?cuentaId=`: saldo en la aplicación, último saldo del banco, pendientes y diferencia |

### Bancos: conector opcional con Fintoc

Apagado por omisión: existe sólo si la instalación define `FINTOC_SECRET_KEY` con la clave de su
propia cuenta en Fintoc (cada pyme contrata su plan; la aplicación no crea cuentas). Cada cuenta de
tesorería se conecta con su id en Fintoc y su link token, que se guarda cifrado con `MASTER_KEY`
y nunca se devuelve. Sincronizar trae los movimientos como una cartola más (formato `fintoc`). Se
usa sólo `GET /v1/accounts/{id}/movements`; no se probó contra la API real.

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/bancos/fuentes` | `{ fintoc: { habilitado } }` |
| PUT/DELETE | `/bancos/cuentas/{id}/fintoc` | Conectar `{ accountId, linkToken }` o desconectar (`finanzas:sensible`) |
| POST | `/bancos/cuentas/{id}/fintoc/sincronizar` | `{ desde?, hasta?, simular }` (`finanzas:crear`) |

### Flujo de caja

Sale de lo registrado (pagos, gastos sin DTE, documentos abiertos y el cálculo del IVA del
Registro); cuadrarlo con el banco viene con la conciliación. Todas piden `finanzas:ver`.

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/flujo/real` | `?meses=12`: por mes, cobrado, pagado a proveedores, gastos sin DTE y neto (sin pagos anulados) |
| GET | `/flujo/proyeccion` | `?semanas=12` (4 a 26): semanas de lunes a domingo desde la actual. Saldo inicial = cuentas activas; entra lo que vence por cobrar; sale lo que vence por pagar, el F29 del mes anterior si aún no vence y el del mes en curso (con lo registrado hasta hoy) y los gastos recurrentes (el último de cada uno, repetido cada mes). Lo vencido cae en la primera semana; lo posterior a la última se informa en `fuera` |
| GET | `/flujo/resumen` | «Esto tienes»: por cobrar, por pagar, saldo en cuentas, IVA y resultado aproximado del mes y del año (ventas netas − compras netas − gastos sin DTE, sin costo de ventas) |
| GET | `/flujo/exportar-contador` | `?periodo=AAAA-MM`: Excel con cobros, pagos y gastos del mes y lo abierto por cobrar y por pagar a hoy |

### Gastos sin DTE

Lo que se paga sin factura electrónica (arriendo, sueldos, honorarios, comisiones, cuentas del
extranjero). Un gasto con `cuentaId` descuenta del saldo de esa cuenta desde la fecha del saldo
inicial (`gastado` en `/tesoreria/cuentas`). `recurrente` marca los que se repiten cada mes para la
proyección de caja.

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/gastos` | `?q=&categoria=&cuentaId=&recurrente=si\|no&desde=&hasta=`; trae `totales { gastos, monto }` de todo lo filtrado |
| GET | `/gastos/categorias` | Las usadas con su total, más las sugeridas sin uso |
| GET | `/gastos/exportar` | CSV con los mismos filtros y las columnas de la importación |
| POST | `/gastos/importar` | `{ csvBase64, simular }`: columnas `fecha` (DD-MM-AAAA o AAAA-MM-DD), `descripcion`, `monto` (pesos); opcionales `categoria`, `proveedor`, `documento`, `cuenta` (nombre de una cuenta activa), `recurrente`, `notas`. Cada fila crea un gasto |
| POST/PATCH/DELETE | `/gastos`, `/gastos/{id}` | Crear, editar (un texto vacío borra el campo; `cuentaId: null` quita la cuenta) y borrar |

### Documentos
| Método | Ruta | Descripción |
|---|---|---|
| POST | `/dtes` | Crear borrador (o crear y emitir con `"emitir": true`) |
| GET | `/dtes` | Listar: `tipo`, `estado`, `origen`, `receptor_id`, `desde`, `hasta`, `periodo` (AAAA-MM), `folio`, `q`, `monto_min`, `monto_max`, `producto` (código o nombre en las líneas), `creado_por`, `correo=si\|no`, `forma_pago`, `vence_desde`, `vence_hasta`, `ref_tipo`, `ref_folio`, `cotizacion_id`; `orden=fecha\|folio\|tipo\|receptor\|total\|estado\|creado\|vencimiento` y `direccion` (por omisión fecha, más reciente primero) |
| GET | `/dtes/resumen`, `/dtes/exportar` | Totales de lo filtrado (notas de crédito restadas) y CSV (hasta 20.000 filas), con los mismos parámetros que el listado |
| POST | `/dtes/importar` | Importar historial de otro sistema (sólo admin, ver arriba) |
| GET | `/dtes/{id}` | Detalle con ítems, referencias y último estado SII |
| PATCH | `/dtes/{id}` | Editar un borrador (ver «Borradores») |
| POST | `/dtes/{id}/descartar` | Descartar un borrador `{ motivo? }`: queda `descartado`, no se borra |
| POST | `/dtes/{id}/emitir` | Folio + TED + firma; encola envío y PDF |
| POST | `/dtes/{id}/reenviar-sii` | Reencolar envío (tras corrección o contingencia) |
| GET | `/dtes/{id}/xml` | XML firmado (`application/xml`) |
| GET | `/dtes/{id}/pdf` | PDF (`?copia=cedible` para la copia con acuse de recibo) |
| GET | `/dtes/{id}/pdf/{nombre}` | El mismo PDF; `nombre` (`Factura 1250 - Cliente.pdf`) es el que propone el navegador al guardar. Lo usa «Ver PDF» |
| POST | `/dtes/{id}/enviar-correo` | Enviar PDF + XML a los correos DTE activos del receptor (o a `{ "para": [...] }`) |
| GET | `/dtes/{id}/eventos` | Historial interno completo |
| POST | `/dtes/{id}/nota-credito` | Atajo: crea NC 61 referenciando este documento (`codigo_ref` 1/2/3) |

### Envíos y folios
| Método | Ruta | Descripción |
|---|---|---|
| GET | `/envios-sii` | Sobres enviados, estado, TrackID |
| GET | `/envios-sii/pendientes` | Documentos sin estado final del SII, con su último envío, horas desde la emisión y si la cola los tiene en curso (contingencia) |
| GET | `/envios-sii/{id}` | Respuestas crudas del SII |
| POST | `/envios-sii/{id}/consultar-estado` | Forzar consulta a QueryEstUp |
| GET | `/folios` | Disponibles por tipo y CAF, alertas de agotamiento |
| POST | `/folios/caf` | Cargar un CAF (multipart XML); se valida y cifra |
| GET | `/emisores/{id}/folios/continuidad` | Folios sin documento por tipo, en rangos, con los documentos vecinos (su fecha ubica el mes) y si están anulados; parte en el inicio del CAF más bajo o en 1 si hay historial anterior (`desde` lo fija) |
| POST | `/emisores/{id}/folios/anulados` | Registrar un rango ya anulado en sii.cl (sólo admin); 409 `FOLIO_USADO` o `FOLIO_YA_ANULADO`. La emisión salta esos folios. Para anular en el SII desde aquí: `tareas-sii/anulacion` (ADR-028) |
| DELETE | `/emisores/{id}/folios/anulados/{loteId}` | Quitar un registro de anulación mal escrito (sólo admin; no toca el SII) |
| GET/POST | `/certificados` | Listar / cargar PFX (multipart + clave; sólo admin) |

### Operación
| Método | Ruta | Descripción |
|---|---|---|
| GET | `/salud` | Estado de base, cola, acceso al SII, certificado |
| GET | `/resumen` | Contadores para el panel (por estado, pendientes, folios) |

### Inteligencia artificial (ADR-029, sólo admin)
| Método | Ruta | Descripción |
|---|---|---|
| GET | `/ia` | Claves por proveedor (prefijos), límites, funciones con su disponibilidad, gasto del mes y precios |
| GET | `/ia/consumo?mes=` | Gasto por día, función, modelo y emisor |
| GET | `/ia/usos?funcion=&emisorId=&mes=` | Cada llamada con tokens, búsquedas, costo y resultado |
| PUT | `/ia/limites` | Encendido, presupuesto mensual, límite diario y usos por día, por ámbito |
| PUT · DELETE | `/ia/claves/{proveedor}` | Guardar (cifrada, probada antes) o quitar la clave |
| POST | `/ia/claves/{proveedor}/verificar` | Probar la clave vigente con el proveedor |

## Ejemplo: crear y emitir una factura

```http
POST /api/v1/dtes
Authorization: Bearer edte_...
Idempotency-Key: pedido-2026-00123
Content-Type: application/json

{
  "tipoDte": 33,
  "emitir": true,
  "fechaEmision": "2026-10-20",
  "formaPago": 2,
  "fechaVencimiento": "2026-11-19",
  "receptor": { "rut": "76000000-0" },
  "items": [
    { "productoCodigo": "SRV-WEB-01", "cantidad": 1, "precioUnitario": 450000 },
    { "nombre": "Hosting anual plan Pro", "descripcion": "Hosting del sitio, período 2026-2027",
      "cantidad": 1, "unidad": "UN", "precioUnitario": 120000 }
  ],
  "referencias": [{ "tipoDocumento": "801", "folio": "OC-5521", "fecha": "2026-10-15" }],
  "observaciones": "Pedido web 00123"
}
```

Respuesta `201`, la misma de `GET /dtes/{id}` (sin XML):

```json
{
  "id": "6f1c...",
  "tipoDte": 33,
  "folio": 1042,
  "estado": "emitido",
  "estadoSii": null,
  "montoNeto": 570000,
  "montoExento": 0,
  "iva": 108300,
  "montoTotal": 678300,
  "emitido": true,
  "items": [ ... ],
  "referencias": [ ... ],
  "envios": []
}
```

Con una API key no hace falta `emisorId`: se completa con el de la clave. Un reintento con la misma
`Idempotency-Key` devuelve exactamente esta respuesta.

El receptor puede venir por `rut` (se busca en `empresas`; `direccionId` elige otra dirección que
la principal) o completo (`rut, razonSocial, giro, direccion, comuna, ciudad, correo`), en cuyo caso
se crea la empresa o se actualizan su razón social, giro, correo y dirección principal. El documento
guarda un snapshot; el giro va truncado a 40 caracteres (`GiroRecep`). Sin `formaPago`, se usa la
condición del cliente (crédito → 2 con vencimiento a `dias_credito`). Las líneas con
`productoCodigo` o `productoId` toman del catálogo lo que no traigan (nombre, descripción, unidad,
precio neto, exento) y quedan vinculadas al producto.

## Validaciones antes de emitir

- RUT válido (módulo 11) para emisor y receptor; receptor con razón social, giro, dirección y comuna.
- Al menos un ítem; máximo 60; nombres ≤ 80 caracteres; cantidades > 0.
- Totales recalculados en el servidor: neto = suma de ítems afectos menos descuentos; IVA = redondeo
  de neto × 19%; total = neto + exento + IVA. Si el cliente mandó totales, deben coincidir.
- NC/ND con al menos una referencia a un documento existente del mismo receptor.
- Folios disponibles para el tipo; certificado vigente; CAF no vencido.
- Fecha de emisión no futura y no anterior al rango permitido (el SII rechaza fechas muy antiguas).
