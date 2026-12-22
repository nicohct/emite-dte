# 04 · Modelo de datos

Base: PostgreSQL. Identificadores `uuid`. Todas las tablas con `created_at`, `updated_at`. Montos en
pesos chilenos como `bigint` (el SII no acepta decimales en CLP). Las tablas de documentos nunca
se borran físicamente: se marcan y queda evento.

## Diagrama de entidades

```
emisores 1──n certificados
emisores 1──n caf 1──n folios_asignados
emisores 1──n dtes 1──n dte_items
                  dtes 1──n dte_referencias
                  dtes n──n envios_sii  (envios_sii_dtes)
                  dtes 1──n dte_eventos
                  dtes n──1 empresas (receptor)      dte_items n──0..1 productos
empresas 1──n empresa_direcciones
empresas 1──n empresa_contactos
emisores 1──n dtes_recibidos (fase posterior)
usuarios 1──n sesiones          usuarios n──0..1 roles
usuarios n──n emisores (usuarios_emisores; sin filas, todos)
emisores 1──n api_keys
emisores 1──n webhooks 1──n webhook_entregas
idempotencia (emisor, credencial, clave)
auditoria
```

## Tablas

### emisores
Datos tributarios de quien emite.

| Campo | Tipo | Nota |
|---|---|---|
| rut | text | Con dígito verificador, sin puntos (`76123456-7`) |
| razon_social, giro | text | Como están en el SII |
| actecos | int[] | Códigos de actividad económica (hasta 4 en el DTE) |
| direccion, comuna, ciudad | text | Origen del DTE |
| telefono, email | text | |
| oficina_sii | text | Unidad del SII del domicilio; va impreso ("S.I.I. - Santiago Centro") |
| nro_resolucion, fecha_resolucion | int, date | Resolución que autoriza al emisor; 0 en certificación |
| casilla_intercambio | text | Correo registrado en el SII |
| logo_path | text | Para el PDF |
| ambiente | enum(certificacion, produccion) | |

### certificados
| Campo | Nota |
|---|---|
| emisor_id | |
| rut_titular, nombre_titular | Persona natural firmante |
| pfx_cifrado | bytea, AES-256-GCM |
| pfx_password_cifrado | bytea |
| vigente_desde, vigente_hasta | Se lee del certificado al cargarlo |
| activo | Sólo uno activo por emisor para firmar |

### caf
| Campo | Nota |
|---|---|
| emisor_id, ambiente | |
| tipo_dte | 33, 34, 52, 56, 61... |
| folio_desde, folio_hasta | Rango autorizado |
| fecha_autorizacion | Para la alerta de antigüedad |
| xml_cifrado | El CAF completo (contiene la llave privada) |
| folio_siguiente | Puntero; se avanza en transacción con bloqueo de fila |
| estado | activo, agotado, anulado |

### folios_asignados
Registro de cada folio entregado, para cuadratura y para detectar huecos.
`caf_id, folio, dte_id (nullable mientras se construye), asignado_en, estado (usado, anulado)`.
Restricción única `(emisor_id, ambiente, tipo_dte, folio)`.

### folios_anulados
Registro local de los folios anulados en sii.cl («Anulación de folios»): `emisor_id, ambiente,
tipo_dte, folio, lote_id (un rango registrado de una vez), fecha_anulacion_sii (nullable), motivo,
created_by_*`. Única por (emisor, ambiente, tipo, folio). No depende de un CAF cargado: también se
anulan folios del historial de otro sistema. El asignador de folios los salta y la continuidad de
folios los muestra como explicados. Un folio con documento (con o sin XML) no se puede anular.

### empresas (clientes y proveedores)
| Campo | Nota |
|---|---|
| rut | Único por emisor; validar dígito verificador. Null sólo en un proveedor extranjero (ADR-026) |
| id_extranjero | Identificación tributaria del proveedor extranjero sin RUT (Tax ID, VAT, NIF) |
| razon_social, giro | Obligatorios en facturas |
| es_cliente, es_proveedor | bool |
| tipo_cliente | enum(empresa, consumidor_final) — campo nuevo del RCV 2026 |
| codigo_pais | ISO 3166, `CL` por defecto — campo nuevo del RCV 2026 |
| condicion_pago | enum(contado, credito) + `dias_credito` |
| notas, activo | |

`empresa_direcciones`: `empresa_id, direccion, comuna, ciudad, es_principal`.
`empresa_contactos`: `empresa_id, nombre, email, telefono, cargo`.
`empresa_correos`: `empresa_id, email, origen (manual, csv, importacion, sii, documento), activo`;
único por empresa y correo. A dónde se envían XML y PDF: a todos los activos (reemplaza a la columna
`email_dte`; un cambio de casilla agrega un correo, no lo reemplaza).

El DTE guarda un **snapshot** del receptor (`receptor_snapshot jsonb`) al momento de emitir: si el
cliente cambia de dirección después, el documento histórico no cambia.

### productos
| Campo | Nota |
|---|---|
| codigo | Único por emisor; va en `CdgItem` del DTE |
| nombre | ≤ 80 caracteres (`NmbItem`) |
| descripcion | Específica; el SII cuestiona glosas genéricas |
| tipo | enum(bien, servicio) — campo nuevo del RCV 2026 |
| unidad | `UN`, `HRS`, `KG`... (`UnmdItem`) |
| precio_neto | numeric(18,6) | Neto unitario; admite decimales como `PrcItem` (5.000 con IVA → 4.201,68) |
| exento | bool (`IndExe = 1`) |
| impuesto_adicional_codigo | nullable (`CodImpAdic`) |
| categoria_id, activo | |
| origen | enum(manual, csv, historial): de dónde salió |
| fusionado_en_id | nullable, FK a `productos`: el que lo absorbió al fusionar (ADR-022); queda inactivo y todo lo que apunte a él resuelve en aquel |

`producto_precios` (histórico): `producto_id, precio_neto, vigente_desde`. Cada cambio de precio
(API o importación) agrega una fila; el producto guarda el vigente.

`producto_alias`: `emisor_id, producto_id, alias` (único por emisor; texto normalizado: mayúsculas,
sin tildes, un espacio entre palabras). Códigos y nombres con que un producto se conoció antes de
fusionarlo, recodificarlo o renombrarlo: el importador del historial, el CSV y `por-codigo` los
resuelven al producto vigente.

### cotizaciones y cotizacion_items (ADR-023)
Documento comercial no tributario. `emisor_id, numero` (correlativo por emisor), `origen`
(propia/externa) con `origen_nombre` e `id_externo` únicos por emisor, `fecha_emision`,
`vigente_hasta`, `receptor_id` + `receptor_snapshot`, `forma_pago`, totales como en `dtes`,
`condiciones` (al PDF), `observaciones` (internas), `estado` (borrador, enviada, aceptada,
rechazada, vencida, facturada, anulada) con `estado_en` y `estado_nota`, `enviada_en`. Las líneas
son como `dte_items` más `cantidad_facturada`. `dtes.cotizacion_id` apunta a la cotización desde
la que se facturó un documento.

### ordenes_compra, orden_compra_items y recepciones (ADR-026)
Orden de compra a un proveedor, no tributaria. `emisor_id, numero` (correlativo por emisor),
`fecha_emision`, `fecha_entrega`, `lugar_entrega`, `proveedor_id` + `proveedor_snapshot` (RUT o
identificación extranjera, país, contacto y correo), `moneda` (ISO 4217; CLP con IVA, otra sin IVA
y con dos decimales), `tipo_cambio` (informativo), `incoterm`, `forma_pago`, totales en
`numeric(18,2)`, `condiciones` (al PDF), `observaciones` (internas), `estado` (borrador, enviada,
confirmada, recibida_parcial, recibida, cerrada, anulada) con `estado_en`, `estado_nota`,
`enviada_en`. Las líneas son como las de una cotización, con `producto_id` opcional (línea libre)
y `cantidad_recibida`. `orden_compra_recepciones` (fecha, nota) y `orden_compra_recepcion_items`
(línea y cantidad) registran cada entrega, que es la entrada al inventario.
`dtes_recibidos.orden_compra_id` vincula la factura del proveedor (por la referencia 801 o a mano).

### Inventario: productos y movimientos_inventario (ADR-026, etapa 2)
En `productos`: `controla_stock` (sólo bienes), `stock` y `costo_promedio` (pesos por unidad,
`numeric(18,6)`), que cada movimiento recalcula en la misma transacción con la fila bloqueada. El
stock puede quedar negativo: la emisión no espera al inventario.
`movimientos_inventario` es el kardex, append-only: `producto_id`, `fecha`, `tipo` (stock_inicial,
entrada_compra, salida_venta, ajuste, reverso), `cantidad` (con signo), `costo_unitario`,
`stock_resultante`, `costo_resultante`, el origen (`dte_id`, `orden_compra_item_id`,
`recepcion_id` sin llave foránea porque deshacer la recepción la borra) y `reverso_de_id` (único:
un movimiento se revierte una sola vez). Un error se corrige con un reverso o un ajuste.
`ajuste_costo` cambia el valor (`valor`, en pesos) sin cambiar la cantidad: el costo final de una
importación (`importacion_id`).

### importaciones, importacion_gastos y gastos (ADR-026, etapa 3)
`importaciones`: carpeta con correlativo por emisor, `nombre`, `moneda` (la de sus OC),
`tipo_cambio` (el de la DIN), `din_numero`, `din_fecha`, `din_iva` (crédito fiscal, no costo),
`notas`, `estado` (abierta, cerrada), `cerrada_en` y `costeo` (JSON por línea al cerrar: FOB en
pesos, gastos, costo final, provisional y ajuste). Las OC se unen con `ordenes_compra.importacion_id`
(a lo más una carpeta) y cada línea puede llevar `peso_kg`. `importacion_gastos`: `origen`
(recibido, gasto, din), `concepto`, `monto` (pesos al costo, sin IVA), `metodo` (fob, peso,
cantidad, directo con `orden_compra_item_id`), `recibido_id` o `gasto_id`; entre todas las
carpetas no se asigna más que el neto y exento del recibido o el monto del gasto.
`gastos`: gasto sin documento tributario chileno (fecha, descripción, proveedor del catálogo o
escrito, documento, categoría, moneda, monto en moneda, tipo de cambio y `monto` en pesos).

### dtes
| Campo | Nota |
|---|---|
| emisor_id, ambiente | En un documento importado, el ambiente de su CAF (ADR-016) |
| origen | `propio`, `SISTEMA_ANTERIOR` (historial importado), `SII_GRATUITO` u `otro` |
| tipo_dte, folio | Único por emisor+ambiente+tipo; `folio` nulo mientras es borrador |
| fecha_emision, fecha_vencimiento | date |
| forma_pago | 1 contado, 2 crédito, 3 sin costo |
| receptor_id, receptor_snapshot | FK + jsonb |
| monto_neto, monto_exento, tasa_iva, iva, monto_total | bigint / numeric |
| descuento_global_pct, descuento_global_monto | opcional |
| estado | ver máquina de estados |
| estado_sii, estado_sii_detalle | último estado reportado por el SII + glosa |
| track_id | del último envío |
| xml_dte | text (ISO-8859-1 guardado como texto) |
| xml_sha256 | integridad |
| ted | text (bloque TED para regenerar el PDF417) |
| pdf_path | ruta en el almacén de archivos |
| plantilla_version | versión de la plantilla con la que se generó el PDF |
| oficina_sii | unidad del SII del domicilio al emitir (recuadro rojo; no va en el XML). Null en el historial importado: se deduce de la comuna de origen de su XML |
| enviado_receptor_en | timestamp del correo al cliente |
| observaciones | texto libre que no va al SII |
| created_by | usuario o API key |

### dte_items
`dte_id, nro_linea, producto_id (nullable), codigo, nombre, descripcion, cantidad numeric, unidad,
precio_unitario bigint, descuento_pct, descuento_monto, monto bigint, exento bool`.

### dte_referencias
`dte_id, nro_linea, tipo_doc_ref (33, 61, 801 orden de compra...), folio_ref, fecha_ref,
codigo_ref (1 anula, 2 corrige texto, 3 corrige monto), razon`.

### envios_sii
Un sobre enviado al SII, con uno o más DTE.

| Campo | Nota |
|---|---|
| emisor_id, ambiente | |
| xml_envio | el `EnvioDTE` firmado |
| track_id | respuesta del upload |
| estado | pendiente, enviado, EPR, RPR, RCT, RSC, RFR, RCR, error_red |
| respuesta_upload, respuesta_estado | jsonb crudo de cada llamada |
| intentos, proximo_intento_en, ultimo_error | para los reintentos |
| enviado_en, resuelto_en | |

`envios_sii_dtes`: `envio_id, dte_id, estado_dte, glosa`.

### dte_eventos (historial interno)
Append-only. Es el "historial interno" pedido.

`dte_id, tipo (creado, editado, emitido, encolado, enviado_sii, estado_sii, pdf_generado,
correo_enviado, correo_rebotado, reclamo_recibido, anulado_por_nc, importado, sobre_agregado,
descartado, nota), payload jsonb,
actor_tipo (usuario, api_key, sistema), actor_id, ocurrido_en`.

### plantillas (ADR-021)
`emisor_id, nombre (único por emisor), config (JSON por secciones), capacidad ({ carta, oficio,
version }: líneas de detalle que caben en una hoja)`. En `emisores`: `plantilla_predeterminada_id`
y `plantillas_por_tipo` (`{ "52": "<id>" }`). `plantilla_config` queda sólo para leer instalaciones
anteriores.

### dtes_sin_xml (ADR-020)
Documentos emitidos que el SII registra pero cuyo XML no existe: `emisor_id, ambiente, tipo_dte,
folio, fecha_emision, receptor_rut, receptor_razon_social, monto_exento, monto_neto, iva,
monto_total, fuente (RCV), etiqueta (sistema que lo emitió), datos_fuente (la fila del registro)`.
Única por (emisor, ambiente, tipo, folio). Aparte de `dtes`: sin PDF, timbre, envíos ni correo. El
asignador de folios los salta y un XML importado del mismo folio borra la fila.

### dtes_recibidos (ADR-018)
`emisor_id` (nuestro emisor, que recibe), `ambiente, origen (correo, sii), rut_emisor,
razon_social_emisor, tipo_dte, folio, fecha_emision, montos, xml_dte, xml_sha256, firma_valida,
timbre_valido, errores[], recibido_en, plazo_reclamo, estado (pendiente, aceptado, reclamado),
estado_nota, estado_en, estado_por_id, correo_mensaje_id, correo_de, acuse_xml, acuse_enviado_en,
acuse_a, acuse_error, proveedor_id, impuestos_adicionales (JSON: tipo, tasa, monto del
`ImptoReten`), lineas_en`. Única por (emisor, ambiente, RUT emisor, tipo, folio).

`dtes_recibidos_items` y `dtes_recibidos_referencias`: las líneas y referencias del XML
recibido, como `dte_items` y `dte_referencias` pero sin vínculo al catálogo de productos (son los
productos del proveedor). Los recibidos nuevos llegan con ellas; los anteriores se completan con
`POST /recibidos/completar-lineas` (`lineas_en` null mientras falten). Sirven para el libro de
compras y las compras por producto.

### casillas_leidas
`casilla` (usuario@host/carpeta), `uid_validity, ultimo_uid, leida_en, ultimo_error`: hasta dónde se
leyó la casilla de intercambio por IMAP, sin marcar nada en el servidor.

### tareas_sii (ADR-017)
`emisor_id, tipo (respaldo, casillas, registro), estado (pendiente, en_curso, completada, error), parametros,
avance, detalle, error_codigo, error_mensaje, creado_por_tipo, creado_por_id, iniciada_en,
terminada_en`: trabajos del worker con el portal del SII, uno a la vez por emisor.

### rcv_secciones, rcv_documentos y f29_periodos (ADR-024)
El Registro de Compras y Ventas del SII por mes, cuadrado con lo propio, y la declaración.

- `rcv_secciones`: una por `(emisor, periodo AAAA-MM, operacion ventas|compras, estado REGISTRO |
  PENDIENTE | NO_INCLUIR | RECLAMADO)`. `resumen_sii` (JSON: totales oficiales por tipo de
  documento que trajo el worker con el certificado: documentos, exento, neto, IVA, no recuperable,
  uso común, activo fijo, total) y `resumen_en`; `detalle_en`, `archivo_nombre`, `archivo_sha256`,
  `cargado_por_*`, `filas`, `filas_con_error` de la última carga del CSV.
- `rcv_documentos`: el detalle del CSV de sii.cl, una fila por documento de la sección: tipo, folio,
  `rut_contraparte` y `razon_social` (cliente o proveedor), fechas de emisión, recepción en el SII,
  acuse y reclamo, `tipo_transaccion` («Del Giro», «Activo Fijo»…), exento, neto, `iva` (en compras
  el recuperable), `iva_no_recuperable` con su código, `iva_uso_comun`, neto e IVA de activo fijo,
  `iva_retenido`, `otros_impuestos` (JSON), total, referencia (`ref_tipo`, `ref_folio`), la fila
  original (`datos_fuente`) y la cuadratura: `dte_id`, `dte_sin_xml_id` o `dte_recibido_id` (sin
  clave foránea: `dtes_sin_xml` se borra al importar el XML) y `cuadratura` (coincide,
  monto_distinto, solo_sii) con `diferencias` (JSON). Única por (sección, tipo, folio, RUT). Se
  **reemplaza entera** al volver a cargar la sección (borrado en cascada): es el dato del SII, no
  un documento nuestro.
- `f29_periodos`: `(emisor, periodo)` únicos; `propuesta_sii` y `declarado` (JSON que la empresa escribe
  a mano: débito, crédito, remanente, total; total pagado, remanente para el mes siguiente, fecha) y
  `nota`. El remanente declarado del mes anterior es con el que parte el cálculo del siguiente.
- En `emisores`: `config_iva` (JSON: `diaPago` 12 o 20, `ppmTasa`, `remanenteInicial` con período
  y monto).

### usuarios, roles, api_keys, auditoria
- `usuarios`: email, hash de contraseña (scrypt), rol (admin, emisor, consulta), `rol_id`
  (ADR-033; null = el rol base equivalente a `rol`), activo, `debe_cambiar_clave` (contraseña
  temporal), `intentos_fallidos`, `bloqueado_hasta`, último acceso.
- `roles` (ADR-033): nombre, descripción, `todo`, `permisos text[]` («área:acción»). Los base
  (`clave` administrador, emisor, consulta, vendedor, bodega, contador) los siembra la migración y
  la API los deja como `ROLES_BASE` al arrancar; no se editan.
- `usuarios_emisores` (ADR-033): empresas que un usuario puede ver. Sin filas, todas.
- `sesiones`: `usuario_id, token_hash` (SHA-256 del token de la cookie), creada, último uso,
  `expira_en` (12 h sin uso, máximo 7 días), IP, user agent. Se borran al cerrar sesión, al cambiar
  la contraseña (las demás), al desactivar o restablecer al usuario.
- `api_keys`: `emisor_id`, nombre del sistema, `key_hash` (SHA-256), `prefijo` visible, alcances
  (`dte:leer`, `dte:emitir`, `catalogo:leer`, `catalogo:escribir`), activo, `revocada_en`, último
  uso y su IP, `creada_por_id`.
- `auditoria`: `tabla, registro_id, accion, antes jsonb, despues jsonb, actor, en`. Sin permiso de
  `UPDATE/DELETE` para el usuario de la aplicación.

### idempotencia
`emisor_id, credencial` (`api_key:<id>`, `usuario:<id>` o `admin`), `clave` (el `Idempotency-Key`),
únicos juntos; `operacion` (`crear_dte`, `emitir_dte`), `huella` (SHA-256 de operación, recurso y
cuerpo canónico), `estado` (`en_curso`, `completada`), `dte_id` (el documento atado a la clave,
apenas se crea), `status` y `respuesta` (texto JSON exacto, no `jsonb`, para repetirla byte a byte),
`bloqueada_hasta` (una petición en curso la retiene 2 minutos), `expira_en` (30 días).

### webhooks, webhook_entregas
- `webhooks`: `emisor_id, url, descripcion, eventos[]`, `secreto_cifrado` (`whsec_…` con
  AES-256-GCM y `MASTER_KEY`: hace falta en claro para firmar), `activo`, `creado_por_id`.
- `webhook_entregas`: una por evento y webhook. `evento, dte_id, cuerpo` (texto fijo: cada
  reintento envía los mismos bytes), `estado` (`pendiente`, `entregada`, `fallida`), `intentos`,
  `proximo_intento_en` (también hace de arriendo mientras un proceso la entrega), último status,
  error y respuesta (1000 caracteres), `entregada_en`.

### cuentas_tesoreria, pagos, pago_asignaciones

- `cuentas_tesoreria`: caja, bancos u otras, con `saldo_inicial` a `saldo_inicial_fecha`; única por
  `(emisor_id, nombre)`; se desactiva, no se borra.
- `pagos`: `sentido` (`cobro` entra, `pago` sale), `fecha`, `monto` en pesos, `medio`, `referencia`,
  `cuenta_id` y `empresa_id` opcionales; `anulado_en` y `anulado_motivo` en vez de borrar.
- `pago_asignaciones`: cuánto de un pago va a cada documento, a `dte_id` o a `recibido_id` (un
  CHECK exige uno de los dos y monto positivo). La suma no supera el monto del pago; lo que queda
  es un anticipo.
- `dtes_recibidos.fecha_vencimiento` y `categoria_gasto`; `emisores.pagos_desde`.
- `emisores.plantilla_recordatorio` (texto del recordatorio de cobro; null: el de la aplicación).
- `gastos.cuenta_id` (cuenta de tesorería de donde salió, opcional) y `gastos.recurrente`.

### cartolas, movimientos_bancarios

- `cartolas`: archivo importado a una cuenta de tesorería, con su formato, SHA-256 (único por
  cuenta), periodo, saldos que informa el banco y cuántos movimientos fueron nuevos o repetidos.
- `movimientos_bancarios`: `fecha`, `glosa`, `documento`, `monto` (abono positivo, cargo negativo),
  `saldo` informado, `huella` (única por cuenta), `estado` (`pendiente`, `conciliado`, `ignorado`) y,
  al conciliar, `pago_id` o `gasto_id` y `nota`. Se borran con su cartola.

### traspasos_tesoreria, reglas_conciliacion

- `traspasos_tesoreria`: de `cuenta_origen_id` a `cuenta_destino_id` (CHECK: distintas y monto
  positivo), por `monto` a `fecha`; entra en el saldo de ambas cuentas.
- `reglas_conciliacion`: `patron` (glosa normalizada sin números), `sentido` (`abono` o `cargo`),
  `accion` (`gasto`, `traspaso`, `ignorar`) con su categoría, descripción o cuenta; `usos`.
- `movimientos_bancarios.traspaso_id` y `creado_al_conciliar` (si la conciliación creó el pago,
  gasto o traspaso, deshacerla lo anula o lo borra).

### cuentas_tesoreria: conector Fintoc

- `fintoc_account_id`, `fintoc_link_token_cifrado` (BYTEA, cifrado con `MASTER_KEY`) y
  `fintoc_sincronizado_en`. Vacíos mientras no se conecte; el token no sale en ninguna respuesta.
### cuentas_contables, cuentas_categorias_gasto, asientos, asiento_lineas

- `cuentas_contables`: `codigo` (único por empresa, niveles separados por punto), `nombre`, `tipo`
  (activo, pasivo, patrimonio, ingreso, gasto), `imputable`, `sistema` (rol único por empresa que
  usan las reglas) y `activa`.
- `cuentas_categorias_gasto`: categoría normalizada → cuenta.
- `asientos`: `numero` correlativo por empresa (con bloqueo consultivo al numerar), `fecha`,
  `glosa`, `origen` (venta, compra, cobro, pago, gasto, traspaso, manual) y `origen_id` (único por
  empresa y origen), `firma` de lo calculado, `anulado_en` y su motivo.
- `asiento_lineas`: cuenta, `debe` o `haber` (CHECK: no negativos y no ambos), glosa.

## Máquina de estados del DTE

```
borrador ──emitir──▶ emitido ──enviar──▶ enviado_sii ──SII──▶ aceptado
   │ ↺ editar          │                     │                 aceptado_reparos
   └─descartar──▶ descartado (no se borra; nunca se firmó)
                       └─(contingencia:      └─────────────▶ rechazado ──corregir y reenviar (mismo folio)──▶ enviado_sii
                          sigue emitido y                        └──anular folio ante SII──▶ folio_anulado
                          reintenta)
aceptado ──NC con CodRef=1──▶ anulado   (el DTE original no cambia; se vincula la NC)

importado   (historial de otro sistema: estado final; se consulta, se imprime y se referencia)
```

Reglas:
- Sólo `borrador` es editable (`PATCH /dtes/{id}`, evento `editado`). Desde `emitido` en adelante el
  XML es inmutable.
- Descartar no borra: el borrador queda `descartado` con su historial (evento `descartado`).
- `aceptado_reparos` es válido tributariamente; los reparos se muestran y quedan en el evento.
- `rechazado` no consume el folio: se reenvía con el mismo folio tras corregir.

## Índices mínimos
`dtes(emisor_id, ambiente, tipo_dte, folio)` único; `dtes(receptor_id, fecha_emision)`;
`dtes(estado)`; `envios_sii(estado, proximo_intento_en)`; `dte_eventos(dte_id, ocurrido_en)`;
`empresas(emisor_id, rut)` único; `productos(emisor_id, codigo)` único;
`idempotencia(emisor_id, credencial, clave)` único; `webhook_entregas(estado, proximo_intento_en)`.
