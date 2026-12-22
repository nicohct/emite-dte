# 09 · Decisiones de diseño (ADR)

Decisiones que explican el diseño de Emite DTE. El código las cita por número.

## ADR-001 · Integración directa con el SII, con intermediario como plan B

**Decisión:** Integración directa con los servicios web del SII. El dominio habla con una interfaz
`SiiGateway` con dos implementaciones: `SiiDirecto` (Maullin, Palena, api.sii.cl) y
`SiiIntermediario` (un proveedor certificado), esta última sólo si hiciera falta.

**Consecuencias:** Sin costo por documento ni límites, y los datos quedan en la instalación. Si el
SII cambia algo, se toca una sola capa.

## ADR-002 · TypeScript + Node.js (NestJS, Prisma) con `@devlas/dte-sii`

**Decisión:** Node.js 22 + TypeScript en API, worker y UI, con NestJS y Prisma. El núcleo DTE usa
`@devlas/dte-sii` (MIT), encapsulada en `packages/dte-core`: ningún módulo de negocio importa la
biblioteca directamente.

**Consecuencias:** Un solo lenguaje. La implementación se puede reemplazar detrás de la interfaz;
se valida con pruebas contra Maullin.

## ADR-003 · Dominio canónico sin tilde

**Decisión:** El dominio canónico de una instalación no lleva tilde ni caracteres IDN (por
ejemplo, `facturacion.ejemplo.cl`). La variante con tilde, si se registra, sólo redirige.

## ADR-004 · PostgreSQL como única base y como cola

**Decisión:** PostgreSQL 16 para los datos y `pg-boss` para la cola de trabajos.

**Consecuencias:** Un solo servicio con estado que respaldar. La cola se puede migrar a otro
motor sin tocar el dominio.

## ADR-005 · El XML firmado es la fuente de verdad y se conserva íntegro

**Decisión:** Cada DTE guarda su XML firmado y el `EnvioDTE`, más cada respuesta cruda del SII.
El PDF se genera desde el XML, no desde las tablas. Nada firmado se edita ni se borra.

**Consecuencias:** Cumple el plazo legal de conservación de 6 años. Las tablas son índices de
consulta, no la verdad.

## ADR-006 · Tipos de documento soportados: 33, 34, 52, 39, 41, 56, 61

**Decisión:** Se soportan factura (33), factura exenta (34), guía de despacho (52), nota de débito
(56), nota de crédito (61) y boletas (39 y 41, con el mismo flujo entre sí). Quedan fuera los
documentos de exportación (110 a 112), la factura de compra (46) y la liquidación (43).

**Consecuencias:** Las boletas usan un sobre y una API del SII distintos a los del resto.

## ADR-007 · Multi-emisor desde el inicio

**Decisión:** Todas las tablas de negocio cuelgan de `emisores`, aunque la instalación tenga un
solo emisor.

## ADR-008 · Emisión local, envío asíncrono

**Decisión:** Asignar folio, timbrar y firmar es síncrono; enviar al SII, consultar estado,
generar PDF y mandar correos son trabajos en cola con reintentos exponenciales.

**Consecuencias:** El sistema emite aunque el SII no responda. Exige un panel de pendientes y una
alerta cuando algo lleva demasiado tiempo sin resolverse.

## ADR-009 · El emisor conserva su autorización al cambiar de software

**Decisión:** Un emisor ya autorizado como emisor electrónico sigue en la modalidad de sistema
propio o de mercado con su resolución vigente: cambiar de software no exige recertificar. Basta
pedir CAF nuevos y validar en Maullin. No se usa el sistema gratuito del SII ni intermediarios
que operen con la clave tributaria.

**Consecuencias:** Se conserva el control de folios, la integración por API y el diseño de los
documentos. No se debe emitir en dos sistemas a la vez.

## ADR-010 · Importar el historial emitido en otro sistema

**Decisión:** Los XML emitidos y recibidos en el sistema anterior se importan como documentos con
`origen = SISTEMA_ANTERIOR`, inmutables, con el PDF regenerado desde el XML. Clientes y productos
se importan desde CSV.

**Consecuencias:** Todo el historial se consulta en un solo lugar (ver ADR-016, ADR-017, ADR-018
y ADR-020).

## ADR-011 · Software libre: AGPL-3.0 en el núcleo, MIT en conectores y SDK

**Decisión:** Repositorio público. El núcleo se licencia bajo AGPL-3.0: quien lo usa internamente
no tiene obligaciones; quien lo modifica y lo ofrece como servicio debe publicar sus cambios.
Conectores y SDK bajo MIT, para integrarlo sin fricción con sistemas propietarios.

**Consecuencias:** Ningún dato real en el repositorio: fixtures sintéticos y `gitleaks` en CI.

## ADR-012 · Conectores separados del núcleo

**Decisión:** El núcleo expone una API con API keys, idempotencia y webhooks firmados. Cada
conector vive en su propio repositorio y traduce entre Emite DTE y un sistema externo. El núcleo
no contiene código específico de ningún sistema externo.

**Consecuencias:** Emite DTE se instala y funciona sin ningún conector.

## ADR-013 · PDF con Gotenberg

**Decisión:** Las plantillas HTML se renderizan con Gotenberg (Chromium en un contenedor aparte),
en vez de un navegador dentro del worker.

**Consecuencias:** El worker queda liviano; hay un contenedor más en el compose. La
personalización se describe en [06-documentos-impresos.md](06-documentos-impresos.md).

## ADR-014 · Sesiones en base y API keys por emisor

**Decisión:** Las sesiones de la UI se guardan en PostgreSQL (token aleatorio en cookie
`HttpOnly`, `SameSite=Lax`; en la base sólo su SHA-256), no en JWT: se revocan al instante y no
hay secreto de firma que custodiar. Contraseñas con scrypt del núcleo de Node. API keys `edte_…`
de 256 bits por emisor, con alcances; el guard global acota cada petición al emisor de la clave y
los servicios lo verifican al cargar un recurso (contexto por petición con `AsyncLocalStorage`).
Las rutas declaran su alcance y lo no declarado exige admin. El primer administrador se crea con
`pnpm --filter @emite-dte/api crear-usuario` o con la puesta en marcha (ADR-019).

**Consecuencias:** Los usuarios ven todos los emisores de la instalación. El límite por IP vive en
la memoria del proceso: con varias réplicas de la API habría que llevarlo a la base.

## ADR-015 · Idempotencia en base y webhooks con Standard Webhooks

**Decisión:** `Idempotency-Key` es obligatorio en `POST /dtes` y `POST /dtes/{id}/emitir`. Se
guarda en PostgreSQL (tabla `idempotencia`), acotado a emisor y credencial, con la huella del
cuerpo canónico y la respuesta exitosa como texto para repetirla byte a byte. El borrador creado
queda atado a la clave antes de emitir: si la emisión falla, el reintento retoma ese borrador. Las
fallas no se guardan. `emitir` bloquea la fila del DTE (`FOR UPDATE`) para que dos emisiones
simultáneas no consuman dos folios. Los webhooks son por emisor y siguen Standard Webhooks
(headers `webhook-id`, `webhook-timestamp`, `webhook-signature`; HMAC-SHA256 con secreto
`whsec_`). Cada entrega es una fila con cuerpo fijo que el worker envía por la cola; los fallos se
reprograman con un calendario de unas 28 horas y un barrido por minuto recupera las entregas cuyo
trabajo de cola se perdió.

**Consecuencias:** Ningún reintento duplica un documento. Las respuestas guardadas se conservan 30
días. El evento se registra después del cambio de estado, no en la misma transacción. Los
webhooks los administra sólo un admin.

## ADR-016 · El historial importado conserva su ambiente; cada instalación recibe sólo el suyo

**Decisión:** El `ambiente` de un documento importado es el de su CAF, leído del timbre (IDK 100
es Maullin; cualquier otro, producción), nunca el del emisor. Una instalación con
`AMBIENTE=certificacion` o `AMBIENTE=produccion` rechaza documentos de otro ambiente que el de su
emisor; sólo con `AMBIENTE=dev` se admite, con advertencia, un documento de producción en un
emisor de certificación, y queda marcado como de producción. La clave única (emisor, ambiente,
tipo, folio) y la ruta del PDF, que incluye el ambiente, los mantienen separados. Un documento
importado tiene estado `importado` y su origen (por ejemplo `SISTEMA_ANTERIOR`): nunca se envía
al SII, no crea filas en `folios_asignados`, no dispara correo ni webhooks y no pasa por la
idempotencia (reimportar el mismo contenido responde «ya importado»). El asignador de folios
salta los folios que ya tiene un documento del mismo tipo y ambiente.

**Consecuencias:** Se conservan los bytes exactos del `<DTE>` y su SHA-256. La firma se verifica
sobre el DTE como documento propio. No se valida la cadena del certificado ni la firma del SII
sobre el CAF: la verificación prueba integridad, no identidad.

## ADR-017 · Portal del SII con el certificado: emisor, respaldo del sistema gratuito y casillas

**Decisión:**

- Todo pasa por `dte-core/portal-sii.ts` (`conPortalSii`): sesión en memoria, una a la vez por
  certificado, cerrada en el SII al terminar, sin clave tributaria. Los errores se traducen a
  códigos estables (`CAPTCHA`, `BLOQUEO_WAAP`, `LIMITE_SESIONES`, `CERTIFICADO_NO_HABILITADO`,
  `INDETERMINADO`, `RED`…) con el texto del SII tal cual.
- Crear el emisor (`POST /emisores/consultar-sii`) es síncrono y no guarda nada: la pantalla crea
  el emisor con lo que el usuario revisó.
- El respaldo de DTE y las casillas son tareas del worker (`tareas_sii`), una a la vez por
  emisor, sin reintento automático. El respaldo baja de 20 en 20, del más reciente al más
  antiguo; los emitidos van al importador (ADR-016) y los recibidos a la bandeja (ADR-018).
- El respaldo sólo existe en producción: una instalación de certificación responde
  `RESPALDO_SOLO_PRODUCCION`.
- Un documento cuyo `Documento ID` es `MiPE<rut>-<n>` se importa con origen `SII_GRATUITO`.
- La casilla de intercambio de cada cliente sale de la ficha de contribuyente autorizado
  (`ce_consulta_e`), por RUT y con una pausa entre consultas. Se agrega a `empresa_correos` con
  origen `sii`, sin tocar los correos existentes.

**Consecuencias:** El SII puede activar el captcha o bloquear la IP sin aviso; la tarea queda con
el error y el respaldo se puede descargar a mano e importar. Conviene usar rangos amplios y
pocas sesiones.

## ADR-018 · Recepción mínima por la casilla de intercambio

**Decisión:**

- El worker lee la casilla por IMAP cada `IMAP_INTERVALO_SEGUNDOS` (300), por UID y en modo sólo
  lectura: no marca, mueve ni borra. Guarda hasta dónde leyó en `casillas_leidas`; la primera vez
  lee desde `IMAP_DESDE` o los últimos 30 días.
- Cada `EnvioDTE` adjunto pasa por `dte-core/importacion` (firma con C14N inclusiva o exclusiva,
  timbre con la llave del CAF). Cada documento dirigido a un emisor de la instalación queda en
  `dtes_recibidos`, inmutable, con su SHA-256, sus errores de verificación y el plazo para
  reclamar (8 días corridos desde que llegó a la casilla). Un documento repetido no se duplica.
- Acuse automático: RespuestaDTE con RecepcionEnvio, firmado con el certificado del emisor y
  enviado por SMTP a la casilla que el SII registra para el proveedor o al remitente (`From`,
  nunca `Reply-To`). Sólo para sobres con firma válida y documentos íntegros, nuevos, de menos de
  8 días, que no vengan de la propia casilla, con un tope de 20 por dirección y hora. No es la
  aceptación comercial.
- Un documento sin verificar se guarda con sus errores; el original íntegro que llegue después lo
  reemplaza. Un mensaje que falla al procesarse se anota y se salta.
- Una instalación guarda sólo documentos de su ambiente (ADR-016).
- Bandeja en `GET /recibidos`, por vencer primero. Aceptar o reclamar queda registrado y se
  tramita ante el SII (ADR-025).
- Los recibidos del respaldo del SII vienen reescritos y su firma puede no validar: se guardan
  como «copia del SII», sin abrir plazo; el original que llegue a la casilla reemplaza a la copia.

**Consecuencias:** El plazo es aproximado: el SII cuenta desde que él recibió el documento. Las
respuestas de los clientes (RespuestaDTE, EnvioRecibos) y los rebotes sólo se cuentan.

## ADR-019 · Puesta en marcha desde la web, con un código de un solo uso en el log

**Decisión:**

- Al arrancar sin ningún usuario, la API escribe en su log un código de un solo uso (100 bits,
  `XXXXX-XXXXX-XXXXX-XXXXX`). Con él, la pantalla de ingreso crea el primer administrador.
- El código sólo existe en la memoria del proceso (como hash), se consume en el primer uso
  correcto y no se reemplaza con una petición: sólo un reinicio escribe otro. Con usuarios no hay
  código. Los códigos errados se limitan por IP.
- El alta y el conteo de usuarios van en una transacción con un candado de PostgreSQL: dos altas
  simultáneas no crean dos administradores.
- El asistente reutiliza las pantallas de emisor (ADR-017), certificado, CAF y plantilla. Los CAF
  son opcionales para terminar. `GET /puesta-en-marcha/pasos` dice qué falta en cada emisor.
- La casilla SMTP/IMAP se configura en el `.env`.

**Consecuencias:** Una instalación se configura sin consola ni `API_KEY_ADMIN`. `crear-usuario` y
`cargar-emisor` siguen disponibles para operación y recuperación.

## ADR-020 · Documentos sin XML en el historial

**Decisión:** Los documentos emitidos en un sistema que no entrega sus XML se registran con los
datos del registro de ventas del SII (CSV del RCV, descargado a mano): origen `SIN_XML`, con
tipo, folio, fecha, receptor y montos tal como los informa el SII, en la tabla `dtes_sin_xml`,
aparte de `dtes`. No tienen PDF, timbre ni reenvío por correo, y nunca se envían al SII. Se
muestran en Documentos con la insignia «Sin XML» y cuentan en la continuidad de folios y en la
cuadratura.

**Consecuencias:** El historial queda completo y buscable sin mezclar lo verificado con lo que no
lo es. Si después aparece el XML, se importa como siempre y reemplaza el registro del mismo folio.

## ADR-021 · Plantillas del PDF configurables, con capacidad medida y una hoja por documento

**Decisión:**

- Un documento ocupa una sola hoja (formato oficial del SII): la capacidad depende del diseño.
- Tabla `plantillas` por emisor (nombre, configuración JSON, capacidad), con una predeterminada y
  una opcional por tipo de documento (`emisores.plantillas_por_tipo`).
- Configuración por secciones (página, logo, encabezado, receptor, detalle, totales, textos,
  timbre y acuse) con tres bases: clásica, compacta y destacada. Un solo HTML con variables CSS y
  clases. Los textos libres son bloques con ubicación, título, borde y tipos de documento.
- Los bloques del SII no tienen opciones de contenido: recuadro rojo, timbre (2 × 5 a 4 × 9 cm, a
  2 cm del borde izquierdo, al pie) con sus leyendas, y el texto legal del acuse. En notas de
  crédito y débito, la fecha y la razón de la referencia no se pueden ocultar.
- La tabla de referencias tiene formato propio (junto a los totales, bajo el detalle o sobre él).
  El detalle puede tener alto fijo hasta el pie; no cambia la capacidad.
- El acuse va al lado del timbre por omisión: debajo ocupa unos 50 mm, unas 7 líneas menos.
- Capacidad medida: al guardar una plantilla, la API genera con Gotenberg la copia cedible de un
  documento de ejemplo con N líneas y busca el mayor N que cabe en una hoja, en carta y en
  oficio. Sin medición vigente (`PLANTILLA_VERSION`), se mide en segundo plano al listar.
- Al emitir, antes de consumir el folio, se estima cuántas líneas ocupa el documento y se rechaza
  con `NO_CABE_EN_HOJA` si no cabe en la plantilla y el papel de su tipo. Sin medición vigente no
  se limita. El historial importado se imprime igual aunque no quepa.
- Un PDF con otra versión impresa se rehace al abrirlo (la huella incluye la configuración).

**Consecuencias:** La estimación de líneas es aproximada (no renderiza el documento real) y nunca
queda bajo lo real. Una plantilla HTML propia y un editor de arrastrar y soltar quedan fuera.

## ADR-022 · Alcance posterior a la emisión: libros, reportes, gestión comercial y contabilidad

**Decisión:**

1. El Registro de Compras y Ventas (RCV) del SII, el historial y la recepción completa entran al
   núcleo: módulos `registro` y `reportes`, con cuadratura contra lo propio e IVA del mes
   (ADR-024).
2. El catálogo se depura con fusión y alias: fusionar reapunta `dte_items.producto_id`, conserva
   los precios históricos y deja un alias (`producto_alias`). Los documentos no se tocan
   (ADR-005).
3. Cotizaciones básicas en el núcleo, no tributarias, con conversión a DTE; las de un sistema
   externo entran por la API con `origen` e `idExterno` (ADR-023). Órdenes de compra en ADR-026.
4. Contabilidad simplificada: ingresos y egresos, cobros y pagos, gastos sin DTE, caja, resultado
   e IVA del mes. La contabilidad con plan de cuentas y asientos está en ADR-034.

**Consecuencias:** El IVA calculado es una estimación: la declaración se hace en sii.cl.

## ADR-023 · Cotizaciones básicas en el núcleo, con conversión a DTE y API para las externas

**Decisión:**

- Tabla `cotizaciones` con numeración correlativa por emisor (la fila del emisor se bloquea al
  numerar), `origen` propia o externa (`origenNombre` + `idExterno` únicos por emisor: repetir la
  llamada devuelve la existente), cliente con snapshot, vigencia (30 días por omisión), forma de
  pago, condiciones (van al PDF) y notas internas. `cotizacion_items` como las líneas de un DTE,
  más `cantidadFacturada`.
- Totales con las mismas reglas que la factura (`calcularTotales`). El cliente no necesita giro
  ni dirección: eso se exige al facturar.
- Estados: borrador, enviada, aceptada, rechazada, vencida, facturada, anulada. Se edita en
  borrador, enviada, aceptada o vencida. `facturada` la pone el sistema cuando todas las líneas
  se llevaron a un DTE.
- `POST /cotizaciones/{id}/facturar` crea un borrador de factura, factura exenta o guía con las
  líneas pedidas (o lo pendiente) y la referencia `COT`. El DTE guarda `cotizacionId`. La
  facturación parcial descuenta por línea.
- El PDF usa el motor y la plantilla de los DTE, sin recuadro del SII, timbre ni acuse, con la
  leyenda «no es un documento tributario». No se guarda: se genera cada vez.
- Envío por correo por la cola del worker (`enviar_cotizacion`); un borrador pasa a `enviada`.
- Sistemas externos: `POST /cotizaciones` con `origen`; el webhook avisa del DTE emitido.

**Consecuencias:** Una cotización no tiene folio del SII; su número es interno.

## ADR-024 · Registro de Compras y Ventas del SII por período, cuadratura con lo propio e IVA del F29

**Decisión:**

- El detalle oficial del RCV exige captcha y no se automatiza: entra por el CSV que se descarga a
  mano en sii.cl. Los totales oficiales se traen con el certificado (`resumenRegistro`).
- Módulo `registro`, sólo para producción: una instalación de certificación responde
  `SOLO_PRODUCCION`.
- `rcv_secciones`: una fila por (emisor, período AAAA-MM, operación `ventas|compras`, estado
  `REGISTRO|PENDIENTE|NO_INCLUIR|RECLAMADO`), con el resumen oficial y los datos del archivo
  cargado. `rcv_documentos`: una fila por documento, única por (sección, tipo, folio,
  `rutContraparte`), con la fila original (`datosFuente`), el enlace a lo propio (`dteId`,
  `dteSinXmlId` o `dteRecibidoId`) y `cuadratura` (`coincide`, `monto_distinto`, `solo_sii`).
- Volver a subir un CSV reemplaza el detalle de esa sección y rehace la cuadratura: el RCV es del
  SII y no es inmutable (ADR-005 no aplica).
- `POST /registro/cargar` `{ emisorId, archivos, periodo?, operacion?, estado?, simular }`.
  Período, operación y estado se leen del nombre del archivo y se pueden corregir; un RUT distinto
  al del emisor se rechaza. Lector: `registro/rcv-csv.ts` (`leerRcv`), separador `;`, fechas
  `dd/mm/aaaa`, montos enteros.
- Totales: tarea `registro` en `tareas_sii` (`POST /emisores/{id}/tareas-sii/registro`
  `{ desde, hasta }`, sólo admin, hasta 12 meses, sin reintento automático): ventas en REGISTRO y
  compras en los cuatro estados.
- Cuadratura (`registro/cuadratura.ts`): ventas contra `dtes` y `dtes_sin_xml` por (tipo, folio);
  compras contra `dtes_recibidos` por (`rutEmisor`, tipo, folio), sin mirar el período.
  `solo_propio` se calcula al consultar y no se guarda.
- IVA (`registro/iva.ts`, al vuelo): débito desde el detalle, si no el resumen, si no lo propio
  (56 suma, 61 resta; 34 y 52 no aportan). Crédito: compras en REGISTRO, IVA recuperable más
  activo fijo de 33, 46, 56 y 914, menos 61; sin el IVA no recuperable ni el de uso común. IVA
  determinado = débito − crédito − remanente anterior; PPM opcional. Feriados en
  `registro/feriados.ts`. Siempre se muestra como estimación.
- `f29_periodos`: propuesta del SII y lo declarado, por (emisor, período). Configuración en
  `emisores.config_iva`: día de pago (12 o 20), tasa de PPM y remanente inicial.
- Rutas: `GET /registro/periodos`, `GET /registro/{periodo}`, `GET
  /registro/{periodo}/documentos`, `GET /registro/{periodo}/iva` (`dte:leer`); `POST
  /registro/cargar`, `PUT /registro/{periodo}/f29`, `PUT /registro/config` (`dte:emitir`); `GET
  /registro/{periodo}/exportar?emisorId&operacion&formato=csv|xlsx` (Excel con `exceljs`).

**Consecuencias:** Lo único automático contra el SII son los totales, en una sesión corta y sólo
cuando se pide. Los `solo_sii` de ventas se resuelven con el importador sin XML (ADR-020).

## ADR-025 · Aceptación y reclamo de recibidos por el web service del SII

**Decisión:**

- `dte-core/reclamo.ts` (`ReclamoSii`, `ReclamoSiiDevlas`), separado de `SiiGateway`, sobre el
  servicio WSREGISTRORECLAMODTE: acciones ACD, ERM, RCD, RFP y RFT, autenticado con el token SOAP
  del certificado. Códigos: 0 registrado, 7 ya registrado, -1 reintentar, el resto rechazo. Un
  reclamo manda sobre la aceptación.
- `POST /recibidos/{id}/sii` `{ accion, nota? }` espera al SII: la acción es definitiva. Sólo
  tipos 33, 34 y 43. Si el SII no responde, se consultan los eventos: si la acción está, se da
  por hecha; si no, 502 `SII_SIN_RESPUESTA` sin cambiar la bandeja. Cada intento queda en
  `tramites_recibidos_sii`, sólo con filas nuevas.
- `POST /recibidos/{id}/sii/consultar` guarda los eventos en `sii_eventos` y pone la bandeja al
  día. `sii_accion` marca lo que el SII ya registró: con ella «Deshacer» responde 409
  `TRAMITADO_EN_SII`.
- El servicio usa el ambiente del documento. Registrar sólo en el ambiente de la instalación (en
  desarrollo, sólo en certificación). Consultar se permite siempre.
- «Aceptar» registra ACD y, por omisión, ERM; «Reclamar» pide el motivo. Guías y notas siguen
  con el registro sólo local (`/registrar`), porque el SII no las tramita.

**Consecuencias:** El certificado debe estar autorizado en el SII para el emisor (códigos 14 y
17 si no). Los eventos con códigos no documentados (como `PAG`) se guardan y muestran, pero no
deciden el estado. El SII rechaza con el código 8 pasado su plazo.

## ADR-026 · Órdenes de compra propias, inventario a costo promedio e importaciones con costeo

**Decisión:**

1. Sólo órdenes de compra emitidas a proveedores: `ordenes_compra` y `orden_compra_items`, con el
   modelo de la cotización (ADR-023). La OC de un cliente se cita en la factura con la referencia
   801 y no se guarda.
2. `moneda` (CLP por omisión, o ISO 4217) y tipo de cambio opcional. En CLP, montos enteros e IVA
   como en una factura; en moneda extranjera, dos decimales y sin IVA. Incoterm opcional.
3. Una línea apunta a un producto del catálogo o es libre.
4. Estados: `borrador → enviada → confirmada → recibida_parcial / recibida → cerrada`, y
   `anulada`. Las recepciones (`orden_compra_recepciones`) fijan recibida y recibida parcial;
   cerrar es manual. Se edita en borrador, enviada o confirmada sin recepciones.
5. `dtes_recibidos.orden_compra_id`: automático cuando un recibido trae la referencia 801 con el
   número de una OC emitida al mismo RUT, o a mano. Varios recibidos por OC.
6. PDF y correo como la cotización, con la clave `801` en `plantillasPorTipo`.
7. Un proveedor con `codigoPais` distinto de `CL` puede no tener RUT: lleva `idExtranjero` y
   sólo puede ser proveedor.
8. Inventario: `controlaStock` en productos de tipo bien; movimientos con costo unitario en CLP y
   costo promedio ponderado, recalculado en la misma transacción. La salida ocurre al emitir una
   factura o una guía con indicador de traslado 1, 2, 3, 4, 8 o 9; la factura que cita una guía
   no descuenta; sólo la nota de crédito con código 1 devuelve. El stock puede quedar negativo.
   Deshacer una recepción revierte su entrada sin borrar el kardex. Un producto con inventario no
   se fusiona.
9. Importaciones: carpeta con OC de una sola moneda (una OC está en a lo más una carpeta), datos
   de la DIN y gastos que apuntan a un recibido o a la tabla `gastos`. Prorrateo por valor FOB
   (por omisión), peso, cantidad o asignación directa. El IVA de importación no es costo. Entrada
   con costo provisional y `ajuste_costo` al cerrar, repartido entre las unidades que quedan;
   reabrir revierte los ajustes. La DIN se cruza con la fila 914 del Registro por su número.

**Consecuencias:** Las OC no son documentos tributarios: su número es interno. La entrada al
inventario viene de la recepción de la OC, no de la factura del proveedor.

## ADR-027 · Autocompletado de la ficha por RUT

**Decisión:** `GET /emisores/{id}/contribuyentes/{rut}`. Si el RUT ya tiene ficha, la devuelve.
Si no, cada dato sale de la primera fuente que lo tiene:

1. El último documento recibido de ese RUT (de los cinco más recientes, uno con el texto intacto).
2. El último documento emitido a ese RUT, incluido el historial importado.
3. La ficha de contribuyente autorizado del SII (`ce_consulta_e`), con el certificado del emisor,
   sólo si falta la razón social o la casilla.
4. El agente (`sii/agente-rut.ts`), si falta giro o domicilio: Claude Haiku 5.5 con la búsqueda
   web de la API (hasta 4 búsquedas, hasta dos páginas) y una herramienta de esquema estricto.
   Cada dato lleva su URL y se acepta sólo si la página menciona ese RUT. Sin razón social, se
   reintenta con Claude Sonnet 5.5. Sólo personas jurídicas (RUT de 50 millones o más).
5. SimpleAPI-RUT, opcional, si está configurado `SIMPLEAPI_RUT_KEY`.

El formulario pide 1 a 3 en cuanto el RUT es válido y lanza 4 y 5 sin bloquear la ficha; llena
sólo los campos vacíos y muestra cada fuente. Dirección, comuna y ciudad salen juntas de una
misma fuente. Las respuestas remotas se recuerdan en memoria (12 horas el SII, 7 días las demás).
Una fuente caída no es error: la respuesta lo dice en `avisos`. No se resuelven captchas.

**Consecuencias:** El agente envía el RUT consultado al proveedor de IA y pasa por el servicio de
ADR-029. No se busca a personas naturales (Ley 19.628 y Ley 21.719). Sin clave de IA, el
autocompletado usa sólo la base y el SII.

## ADR-028 · Timbraje de folios con el certificado: pedir, recuperar y anular CAF desde Emite DTE

**Decisión:**

1. Un solo punto de entrada: `dte-core/timbraje-sii.ts`, `conTimbrajeSii(pfx, clave, rutEmisor,
   ambiente, fn)`, con `consultarTope`, `rangosSinUsar`, `solicitar`, `reobtenibles`, `reobtener`
   y `anular(tipo, desde, hasta, motivo)`, que siempre exige el tramo. La biblioteca recibe un
   directorio temporal propio (`mkdtemp`, 0700) que se borra en `finally`; una operación a la vez
   por proceso. Nunca se llaman `solicitarCafConFallback`, `solicitarCafPorTandas` ni
   `anularFolios` sin tramo (una prueba lo verifica). El ambiente sale del emisor.
2. Códigos de rechazo: `BLOQUEO_TIMBRAJE`, `TOPE_INSUFICIENTE`, `TRAMITE_PRESENCIAL`,
   `VERIFICACION_ACTIVIDADES`, `SIN_PERMISO` y `SITUACIONES_PENDIENTES`, con el texto del SII.
3. Consultar (`GET /emisores/{id}/folios/sii?tipoDte=`, admin) es síncrono y no cambia nada:
   tope, disponibles, rangos sin usar y lo anulado en el semestre. Con el worker usando el portal
   responde 409 `TAREA_SII_EN_CURSO`.
4. Pedir folios es una tarea `timbraje` de `tareas_sii`, sin reintento automático: pedir dos
   veces timbra dos rangos. El XML pasa por el mismo `cargarCaf` que un archivo subido y no toca
   el disco. Si la tarea falla después de que el SII autorizó, `modo: recuperar` busca entre los
   reobtenibles el rango no anulado por sobre todo lo conocido; si hay más de uno, no adivina.
5. Anular (tarea `anulacion`) es un tramo a la vez, sin reintento. Antes, el servidor comprueba
   que ningún folio del tramo tenga DTE, documento sin XML, folio asignado o anulación, ni esté
   en la parte sin usar de un CAF activo. Lo confirmado se registra en `folios_anulados`.
6. No hay renovación automática de CAF ni un «anular todo».

**Consecuencias:** El certificado y los CAF no pasan por terceros ni quedan en disco en claro.
Depende de páginas del portal que el SII puede cambiar: la carga manual del XML sigue disponible.
Los folios anulados en los últimos 6 meses descuentan del cupo de timbraje.

## ADR-029 · La IA pasa por un servicio central: claves cifradas, límites de gasto y registro de uso

**Decisión:** Módulo `ia` (`apps/api/src/ia/`): toda llamada a un proveedor pasa por
`IaService.ejecutar`. Ninguna función construye su cliente ni lee la clave del entorno.

1. Claves por proveedor en `ia_claves`, cifradas con `MASTER_KEY` (AES-256-GCM). Una activa por
   proveedor (Anthropic, OpenAI, Google); guardar otra revoca la anterior. Nunca se devuelven: la
   interfaz ve sólo el prefijo. Se prueban listando los modelos antes de guardar.
   `ANTHROPIC_API_KEY` del `.env` vale como respaldo cuando no hay clave en la base.
2. Registro de funciones (`funciones.ts`): cada uso declara nombre, proveedor, modelos y costo
   típico. Hoy sólo `autocompletado_rut`.
3. Registro de uso en `ia_usos`, append-only: tokens de entrada, salida y caché, búsquedas web,
   milisegundos, resultado, emisor, actor y referencia. El costo se calcula al momento con
   `precios.ts` y queda guardado; un modelo sin precio conocido cuesta 0 y se avisa en el log.
4. Límites en `ia_limites`, para la instalación (`*`) y por función: encendida o apagada,
   presupuesto mensual, límite diario, máximo de llamadas al día y porcentaje de aviso. Se revisa
   antes de cada llamada. Las ejecuciones en vuelo se reservan al costo típico y una llamada que
   falla se registra al costo típico. Una función detenida no es un error: se informa en `avisos`
   y `externoMotivo`.
5. Pantalla «Inteligencia artificial» y API en `/ia`, sólo admin.

**Consecuencias:** La clave del proveedor vive cifrada en la base y viaja en el respaldo;
`MASTER_KEY` se guarda fuera. El costo es estimado con la lista de precios en código.

## ADR-030 · El conector es un proceso aparte que consulta el sistema externo

**Decisión:**

- El conector es un proceso aparte, en su propio repositorio (MIT), que usa sólo las APIs
  públicas: consulta periódicamente un sistema externo (por ejemplo, un CRM), crea la cotización
  en Emite DTE con `origen` (nombre, `idExterno` y el número del sistema externo, que Emite DTE
  muestra y cita como folio `COT`) y recibe los webhooks firmados para anotar de vuelta folio,
  estado del SII y enlace al PDF. Nunca llama a `/dtes`: se factura desde Emite DTE (ADR-023).
- Idempotencia por `origen` + `idExterno` en Emite DTE y por `webhook-id` en el conector. Una
  falla transitoria deja el elemento pendiente sin mover el cursor; un dato inválido se registra
  como error.
- En el núcleo, tres piezas genéricas: la OC del cliente en la cotización (`ordenCompra`), que al
  facturar va como referencia 801; `datos.cotizacion` en los webhooks `dte.*` y el evento
  `cotizacion.facturada`; y el alcance `cotizaciones:escribir`, para que la clave de un sistema
  externo no pueda emitir documentos.

**Consecuencias:** Hay hasta un minuto de retraso entre el cambio en el sistema externo y su
llegada a Emite DTE. El conector se despliega como un contenedor más junto al compose, con los
webhooks por la red interna.

## ADR-031 · El conector es un hub: adaptadores, registro canónico de productos por SKU y panel

**Decisión:**

- Un solo proceso (`emite-dte-conector`) con un adaptador por sistema (Emite DTE, un CRM, una
  tienda web) y flujos que se encienden por configuración. Sin código específico de ninguna
  instalación: lo propio va en el `.env`.
- Todo por consulta periódica, nada entrante desde Internet: una pasada por minuto, cursor por
  flujo, entrega al menos una vez e idempotencia por identificador externo.
- Los pedidos de una tienda web entran por `POST /cotizaciones` con `origen`, cliente por RUT,
  ítems por SKU y el pedido como referencia 802. Una persona emite desde Emite DTE; de vuelta,
  `cotizacion.facturada` y `dte.*` anotan folio, estado y enlace al PDF en el pedido.
- Productos con registro canónico por SKU: el hub guarda por SKU la última versión conocida en
  cada sistema y lo que él mismo escribió, propaga los cambios de un campo compartido e ignora su
  propio eco. Si dos sistemas cambiaron el mismo campo desde la última pasada, marca conflicto y
  lo resuelve una persona. Campos compartidos: SKU, nombre, precio de lista y activo. El precio
  canónico es el bruto entero en pesos; el neto se deriva. Un producto sin SKU no se sincroniza.
- El hub no guarda datos que no existan en alguno de los sistemas y se reconstruye desde ellos,
  salvo las decisiones humanas del panel, que se exportan e importan en JSON.
- El panel lo sirve el conector y se ve dentro de Emite DTE, en la sección «Conector» (sólo
  admin): `/api/v1/conector/*` reenvía al `CONECTOR_URL` de la instalación, fuera del documento
  OpenAPI.

**Consecuencias:** El prerrequisito de la sincronización de productos es el SKU en todos los
sistemas. Hay hasta un minuto de retraso entre un cambio y su réplica.

## ADR-032 · El estado del sobre no basta: cada documento se confirma con el SII; un CAF vale 6 meses

**Decisión:**

- `QueryEstUp` responde el estado del envío, no el de cada documento. Un documento sólo pasa a
  `aceptado` (y sólo entonces sale el correo al receptor) cuando el SII lo confirma: la
  estadística por tipo de `QueryEstUp` (`RESP_BODY`: informados, aceptados, rechazados, reparos)
  decide cuando es unánime; si hay mezcla o no viene, se consulta cada documento con
  `QueryEstDte`. Si la confirmación falla, el envío queda sin resolver y se reintenta.
- Un documento rechazado dentro de un sobre procesado queda `rechazado` con el estado del
  documento (FAU, FNA…). La estadística y la consulta quedan en `respuesta_estado` y en el evento
  `estado_sii`.
- El gateway llama a `QueryEstUp` y `QueryEstDte` por su cuenta (`_siiPost` y el token de la
  biblioteca), porque la biblioteca descarta el cuerpo.
- Un CAF vence a los 6 meses de su autorización (`shared/caf.ts`), para todos los tipos: la API
  lo informa por CAF (`venceEl`, `vencido`, `disponibles` 0), la asignación de folios ignora los
  vencidos y responde `CAF_VENCIDO` si sólo quedan folios en uno vencido, y Folios avisa desde el
  quinto mes.
- `reverificar-sii` (CLI) repasa lo aceptado contra `QueryEstDte` y corrige la base con evento.

**Consecuencias:** Cada sobre procesado cuesta a lo más una consulta adicional por documento. El
motivo de un rechazo llega sólo por correo: la casilla de contacto registrada en el SII debe ser
una que se lea.

## ADR-033 · Permisos por área y acción, por usuario y empresa

**Decisión:**

- Matriz de siete áreas (ventas, compras, inventario, finanzas, contabilidad, configuración,
  administración) por cuatro acciones: ver, crear, modificar y **sensible**, esta última para lo
  que no se puede deshacer ante el SII o mueve plata (emitir, anular, aceptar o reclamar, registrar
  pagos, cerrar período, pedir o anular folios). Fuente única: `packages/shared/src/permisos.ts`.
- Un rol es una lista de permisos «área:acción» o `todo`. Roles base: Administrador, Emisor,
  Consulta, Vendedor, Bodega y Contador; no se editan y el administrador arma roles propios.
- Por omisión un usuario ve todas las empresas; si se le asignan algunas (`usuarios_emisores`),
  sólo ve esas.
- Cada ruta declara su permiso con `@Permiso`. Las API keys llevan permisos de la matriz, nunca
  más que quien las crea.
- Nadie escala: sólo un Administrador crea o modifica Administradores, nadie entrega permisos o
  empresas que no tiene ni cambia su propio rol (`auth/escalada.ts`).

**Consecuencias:** Cada petición con sesión lee el rol y las empresas del usuario junto con la
sesión. Un rol propio nunca es `todo` y no se borra mientras tenga usuarios.

## ADR-034 · Contabilidad con plan de cuentas y asientos automáticos

**Decisión:**

- Plan de cuentas por empresa a partir de uno base para pymes (activo, pasivo, patrimonio,
  ingresos y gastos), con cuentas de sistema para caja, bancos, clientes, proveedores, IVA, ventas
  y compras. Es editable; las cuentas de sistema no se borran.
- Asientos automáticos con una regla por tipo de movimiento (venta, compra, cobro, pago, gasto sin
  DTE y traspaso). Contabilizar es idempotente: cada asiento automático se identifica por su
  origen y se rehace o anula si el origen cambia.
- El asiento manual pide el permiso `contabilidad:sensible`, debe cuadrar y no va sobre cuentas no
  imputables.
- Informes: libro diario, libro mayor, balance de 8 columnas y estado de resultados, con
  exportación a Excel.
- Fuera del alcance: remuneraciones, corrección monetaria, renta líquida y F22, y activo fijo con
  depreciación tributaria.

**Consecuencias:** Un asiento automático no se edita a mano: se corrige el origen y se vuelve a
contabilizar.

## ADR-035 · Plan de cuentas con núcleo legal (código SII) y capa simple

**Decisión:**

- Cada cuenta del plan base lleva su código del clasificador de las DJ 1847 y 1926
  (`contabilidad/clasificador.ts`) y, si es de resultado, su código de concepto. La empresa cambia
  el nombre visible, no el código ni la clase. Una subcuenta propia hereda los códigos de su
  cuenta madre.
- Una cuenta nueva va bajo una madre de la misma clase y sólo el último nivel recibe asientos.
- El plan base tiene número de versión: una versión nueva agrega cuentas y corrige códigos SII sin
  tocar nombres visibles, subcuentas propias ni asientos.
- Un modo simple muestra categorías y grupos sin códigos; un modo contador muestra el árbol
  completo. El régimen tributario de la empresa indica si presenta la DJ 1847.
- El reporte de la DJ 1847 sale del balance de 8 columnas agrupado por código SII, con aviso de
  las cuentas con movimientos sin código.

**Consecuencias:** El sistema prepara el reporte; la declaración la presenta la empresa en el SII.
El clasificador viene del anexo 1 de la Res. Ex. 101/2017, la única versión completa publicada.
