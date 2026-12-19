# 02 · Investigación: lo que exige el SII

Los puntos marcados con **[verificar]** provienen
de fuentes secundarias (proveedores, bibliotecas) y deben confirmarse en sii.cl antes de implementar.
Las fuentes están en [fuentes.md](fuentes.md).

## 1. Tipos de DTE

| Código | Documento | En Emite DTE |
|---|---|---|
| 33 | Factura electrónica | Sí |
| 34 | Factura no afecta o exenta electrónica | Sí (desde 2026 toda venta exenta debe emitirse como DTE 34) |
| 56 | Nota de débito electrónica | Sí |
| 61 | Nota de crédito electrónica | Sí |
| 52 | Guía de despacho electrónica | Sí |
| 39 | Boleta electrónica | Pendiente (en producción va por la API REST) |
| 41 | Boleta exenta electrónica | No |
| 43 | Liquidación factura | No |
| 46 | Factura de compra | No |
| 110 / 111 / 112 | Factura / ND / NC de exportación | Sólo si aplica |

Las notas de crédito y débito **siempre** llevan una referencia al documento que modifican, con
código de referencia 1 (anula), 2 (corrige texto) o 3 (corrige montos).

## 1b. Las dos modalidades del SII

| | Sistema de mercado / propio | Sistema gratuito del SII |
|---|---|---|
| Software | Del contribuyente o de un proveedor | Del SII, en sii.cl |
| Folios | El contribuyente pide y administra CAF | Los asigna el SII automáticamente |
| Firma | Certificado digital en el software | Certificado digital centralizado en el SII; se opera con RUT y clave |
| Certificación | Sí, una vez por contribuyente; cambiar de software no la repite | No |
| Integración | Servicios web oficiales (SOAP/REST) | Ninguna; las apps "con RUT y clave" automatizan el portal con un robot |
| Volumen | Alto; emisión masiva y contingencia | "Bajo volumen", documento por documento |

Para cambiar de modalidad hay que solicitarlo al SII; no se puede estar en ambas a la vez para el
mismo tipo de documento **[verificar]**. Las **boletas tienen su propio sistema gratuito** (código 890
en la consulta de contribuyente autorizado): una empresa puede facturar con sistema de mercado y a la
vez emitir boletas en el sistema gratuito de boletas del SII.

## 2. Requisitos previos del emisor

- Inicio de actividades vigente; contribuyente de primera categoría; contribuyente de IVA con
  **verificación de actividad positiva** (obligatoria antes del primer timbraje de 33, 52 y 56).
- No estar querellado ni condenado por delito tributario.
- La postulación la hace el **representante legal con certificado digital**, quien designa al
  Usuario Administrador de DTE y a los usuarios autorizados (firmantes).

## 3. Piezas técnicas

### 3.1 Certificado digital (firma electrónica simple)

- Se emite a una **persona natural** (RUT del representante legal o de un usuario autorizado), no a la empresa.
- Formato PFX/PKCS#12 con clave. Vigencia típica 1 a 3 años. Referencia de precio: ~$24.000 CLP + IVA por 3 años.
- Proveedores acreditados habituales: E-Sign, Acepta, E-CertChile, TOC. **[verificar]** lista vigente en sii.cl.
- Se usa para: autenticarse en el SII (semilla/token), firmar cada DTE y cada sobre de envío.
- Operativamente: el sistema debe soportar varios certificados por emisor y avisar antes del vencimiento.

### 3.2 CAF: Código de Autorización de Folios

- Archivo XML que el SII entrega por **tipo de documento y rango de folios**. Contiene el rango,
  la fecha de autorización, una **llave privada RSA** y la firma del SII.
- Se pide en sii.cl > Factura electrónica > Timbraje electrónico (formulario base 3230), por un
  firmante autorizado con certificado digital. En certificación se piden en Maullin; en producción, en Palena.
- Regla operativa: cada folio se usa una sola vez; los folios se asignan en orden; el sistema debe
  pedir un nuevo CAF antes de agotar el actual.
- **Un CAF vale 6 meses** (confirmado en Maullin): el SII rechaza el DTE cuyo
  `TmstFirma` esté a más de 6 meses de la fecha de autorización del CAF, con el código
  `CAF-3-517 RECHAZO- CAF Vencido` y la glosa «A partir del 01.07.2018 el plazo es de 6 meses».
  El rechazo es **por documento**: el sobre igual queda «EPR - Envío Procesado» y el detalle sólo
  llega por correo a la casilla de contacto (`DTEMAIL<trackid>.txt` y `.xml`) o se deduce de la
  estadística de `QueryEstUp` y de `QueryEstDte`. Pedir rangos para 6 meses y anular el sobrante.
- Es una llave privada: debe guardarse **cifrada** y respaldada. Perderla implica anular folios.

### 3.3 Estructura del DTE (XML)

Esquema oficial `DTE_v10.xsd` (más `EnvioDTE_v10.xsd`, `SiiTypes_v10.xsd`, `xmldsignature_v10.xsd`).

```
DTE
 └─ Documento (ID="F<folio>T<tipo>")
     ├─ Encabezado
     │   ├─ IdDoc      (TipoDTE, Folio, FchEmis, FmaPago, FchVenc...)
     │   ├─ Emisor     (RUTEmisor, RznSoc, GiroEmis, Acteco, DirOrigen, CmnaOrigen, CiudadOrigen)
     │   ├─ Receptor   (RUTRecep, RznSocRecep, GiroRecep, DirRecep, CmnaRecep, CiudadRecep)
     │   └─ Totales    (MntNeto, MntExe, TasaIVA, IVA, MntTotal)
     ├─ Detalle × N    (NroLinDet, NmbItem, DscItem, QtyItem, UnmdItem, PrcItem, DescuentoMonto, MontoItem, IndExe)
     ├─ DscRcgGlobal   (descuentos/recargos globales, opcional)
     ├─ Referencia × N (TpoDocRef, FolioRef, FchRef, CodRef, RazonRef) — obligatoria en 56/61
     ├─ TED            (timbre electrónico, ver 3.4)
     └─ TmstFirma
 └─ Signature (XMLDSig del documento completo)
```

Reglas prácticas: codificación **ISO-8859-1**; montos en pesos **enteros** (sin decimales en CLP);
máximo 60 líneas de detalle por DTE; `NmbItem` hasta 80 caracteres; el IVA se calcula sobre el
neto total (no por línea), pero las diferencias de redondeo generan reparos: validar antes de firmar.

### 3.4 TED: Timbre Electrónico

Bloque `TED` dentro del DTE. Contiene `DD` (datos del documento: RUT emisor, tipo, folio, fecha,
RUT y razón social del receptor, monto total, primer ítem, el CAF completo y timestamp) y `FRMT`,
la firma **SHA1withRSA** de `DD` hecha con la **llave privada del CAF**. Este mismo bloque TED es
lo que se imprime como código de barras **PDF417** en la representación impresa.

### 3.5 Firma digital del DTE y del sobre

Confirmado con un XML real aceptado por el SII:

- XMLDSig enveloped con `rsa-sha1` y digest `sha1`. SHA256 no se usa.
- Canonicalización **C14N inclusiva** (`http://www.w3.org/TR/2001/REC-xml-c14n-20010315`), no exclusiva.
- `Reference URI="#F<folio>T<tipo>"` para el documento y `URI="#SetDoc"` para el sobre.
- `KeyInfo` lleva la clave pública RSA y el certificado X.509 del firmante.
- Se firma primero cada `Documento` y después el `SetDTE` del sobre, ambos con el mismo certificado.

### 3.6 Sobre de envío

- `EnvioDTE` → `SetDTE` → `Caratula` (RutEmisor, RutEnvia = RUT del firmante, RutReceptor =
  `60803000-K` cuando se envía al SII, FchResol, NroResol, TmstFirmaEnv, SubTotDTE por tipo) + los DTE.
- `NroResol` y `FchResol` son el número y fecha de la resolución que autoriza al emisor. Para todo
  contribuyente certificado desde 2014 es la resolución general **N° 80 del 2014-08-22**.
  En certificación se usa `NroResol = 0` y la fecha de postulación.
- Por cada DTE existen **dos sobres**: uno para el SII (`RutReceptor = 60803000-K`) y otro para el
  cliente (`RutReceptor = RUT del cliente`), ambos firmados. El sistema guarda los tres XML
  (documento firmado, envío al SII y envío al cliente).
- Boletas usan un sobre distinto (`EnvioBOLETA`) y, en producción, la API REST.
- `TpoDocRef` acepta tipos de DTE (33, 52, 61...) y códigos de documentos no tributarios: 801 orden
  de compra, 802 nota de pedido, 803 contrato, 804 resolución, 805/806 ChileCompra, 807 DUS,
  808 B/L, 809 AWB, 810 MIC/DTA, 811 carta de porte, 812 resolución SNA, 813 pasaporte,
  814 certificado de depósito, 815 vale de prenda, y también códigos libres de hasta 3 caracteres
  (por ejemplo `COT` para cotización o `HES` para hoja de entrada de servicio). El sistema debe
  permitir los oficiales y los libres.

### 3.7 Envío al SII (facturas y documentos afectos a certificación)

1. `GET /DTEWS/CrSeed.jws` → semilla.
2. Firmar la semilla con el certificado → `GetTokenFromSeed.jws` → **token** (vigencia limitada; cachearlo).
3. `POST /cgi_dte/UPL/DTEUpload` (multipart, cookie `TOKEN=`, User-Agent específico) → **TrackID**.
4. Consultar `QueryEstUp.jws` (estado del envío) y `QueryEstDte.jws` (estado por documento).
   El procesamiento tarda desde minutos hasta horas.

Estados relevantes del envío: `EPR` procesado, `RPR` aceptado con reparos, `RCT`/`RCH` rechazado,
`RSC` rechazado por esquema, `RFR` rechazado por firma, `RCR` rechazado por carátula.
Un DTE rechazado no existe tributariamente: se corrige y se reenvía **con el mismo folio**.

| Ambiente | Host | Uso |
|---|---|---|
| Certificación | `https://maullin.sii.cl` | Set de pruebas, simulación, intercambio |
| Producción | `https://palena.sii.cl` | Operación real |
| Boletas producción (REST) | `https://api.sii.cl/recursos/v1/boleta.electronica.{semilla,token,envio}` | Sólo producción; en certificación las boletas van por SOAP **[verificar]** |

Incidentes conocidos: el 5 de octubre de 2026 la API de semilla de boletas respondió 500 por horas;
los servicios SOAP devuelven `EPROTO` de forma intermitente. El sistema debe reintentar con
backoff y nunca perder un documento ya firmado.

### 3.8 Intercambio con otros contribuyentes

- Cada emisor registra una **casilla de correo de intercambio** en el SII. Por ella se reciben los
  DTE de proveedores (XML adjunto) y se envían los propios a los clientes.
- Al recibir un DTE hay que responder con: `EnvioRecibos` (acuse de recibo de mercaderías/servicios,
  Ley 19.983) y `RespuestaDTE` (recepción del sobre y aceptación/rechazo comercial).
- El receptor tiene **8 días** desde la recepción en el SII para reclamar; si no, la factura queda
  irrevocablemente aceptada. También existe un servicio web de aceptación/reclamo sobre el RCV.
- La etapa "Intercambio de información" de la certificación prueba exactamente esto.

### 3.9 Obligaciones posteriores a la emisión

- Entregar el **XML** al receptor (y habitualmente un PDF). El XML es el documento legal; conservar 6 años.
- El **Registro de Compras y Ventas (RCV)** lo construye el SII desde los DTE recibidos; el
  contribuyente lo revisa y complementa mensualmente. Los antiguos libros electrónicos (IECV) ya no
  se envían en operación, pero **[verificar]** si el set de pruebas de certificación aún los incluye
  (el manual oficial de certificación, antiguo, sí los pide).
- Boletas: envío al SII por API REST (`api.sii.cl`, sobre `EnvioBOLETA`).
  **[verificar]** si el Reporte de Consumo de Folios (RCOF) sigue
  siendo exigible o si el envío individual lo reemplazó.
- Contingencia: si el SII no está disponible, se emite igual (folio, firma, PDF) y se envía después; el
  sistema debe registrar la contingencia y reintentar.

## 4. Proceso de certificación (sistema propio)

Un emisor que ya es emisor electrónico no se certifica de nuevo al cambiar de software: el SII sólo
recomienda pruebas en el ambiente de certificación (FAQ 001_003_6485). Conserva el acceso a Maullin,
donde pide CAF de prueba y envía documentos hasta que salgan sin reparos. Lo que sigue aplica a un
emisor que aún no está certificado, y a las boletas, que requieren una certificación adicional.

Según la página oficial del SII, en orden:

1. **Postulación.** El representante legal postula en sii.cl con certificado digital. Se habilita
   el acceso a Maullin con Usuario Administrador y usuarios autorizados. Se piden CAF de prueba.
2. **Set de pruebas asignado por el SII.** El SII genera un archivo con casos de prueba según el giro
   y los documentos a certificar (típicamente: set básico 33/56/61 con casos de descuentos, exentos,
   referencias; set de guías 52; sets opcionales de libros, compra, exportación, boletas). El envío
   debe ser recibido **sin rechazos ni reparos**. Se puede reintentar las veces que haga falta.
3. **Set de simulación.** Documentos con datos representativos de la operación real.
4. **Intercambio de información.** El SII envía DTE a la casilla de intercambio; hay que responder
   acuse de recibo y aceptación/rechazo según las definiciones del SII.
5. **Muestras de impresión.** Hasta 20 documentos impresos en un PDF de máximo 500 KB, con el PDF417.
6. **Declaración de cumplimiento de requisitos.** Se declara contar con procedimientos auditables para:
   gestión de CAF, foliación controlada, respaldo, envío al SII, intercambio, cuadratura de envíos
   y administración de contingencias. (El sistema debe implementar cada uno, no sólo declararlo.)
7. **Registro como emisor electrónico** (Res. Ex. SII N°80 de 2014). Los DTE son válidos desde el
   período de la declaración.

Reglas: el SII elimina del ambiente de certificación a quien no registre actividad en 6 meses.
No hay plazos oficiales por etapa; la experiencia de proveedores habla de 2 a 6 semanas totales
si el software ya funciona.

## 5. Cambios recientes a tener en cuenta (2026)

- Toda venta exenta debe emitirse como DTE 34 (ya no en papel).
- El RCV incorpora campos nuevos: código de país del cliente, indicador bien/servicio y tipo de
  cliente (consumidor final o empresa). El modelo de cliente los tiene.
- El SII cuestiona glosas genéricas ("servicios varios"): el catálogo de productos debe forzar descripciones específicas.
- Multas del art. 97 del Código Tributario por DTE mal emitidos o no emitidos.

### 5.1 Traslado de bienes: Res. Ex. SII N° 144 de 2026 (vigente desde el 1-11-2026)

Fuente: [Res. Ex. SII N° 144, 23-10-2026](https://www.sii.cl/normativa_legislacion/resoluciones/2026/reso144.pdf)
y [formato DTE 2.5, 2026-02](https://www.sii.cl/factura_electronica/factura_mercado/formato_dte_202602.pdf)
con su `schema_dte.zip` (19-02-2026). Deja sin efecto la Res. 154 de 2025 (prorrogada por la
Res. 52 de 2026).

- **A quién:** guía de despacho (52) y factura que **ampara el traslado** de bienes. No aplica a
  boletas (resolutivo 14°) ni cuando el comprador retira en el local del vendedor (15°: la factura
  basta; en la guía es `TipoDespacho` 1).
- **Qué datos (resolutivo 1°), en el área `<Transporte>`:** origen (dirección y comuna del emisor,
  `DirOrigen`/`CmnaOrigen`), destino efectivo (`DirDest`, `CmnaDest`, `CiudadDest`), chofer
  (`Chofer/RUTChofer` + `NombreChofer`), RUT del transportista (`RUTTrans`), patente del vehículo
  (`Patente`) y del carro o remolque (`PatenteCarro`, nuevo en 2.5), fecha y hora de salida
  (`FchSalida`, `HraSalida`, nuevas; la hora es opcional según el 7°.4) y fecha de llegada
  (`FchLlegada`, nueva; necesaria en traslados de más de un día). Orden del XSD: Patente,
  PatenteCarro, RUTTrans, Chofer, DirDest, CmnaDest, CiudadDest, Aduana, FchSalida, HraSalida,
  FchLlegada. Más una descripción clara de los bienes con cantidad, unidad, peso o volumen y precio
  (en traslados que no son venta el precio puede omitirse indicando el motivo).
- **Dato desconocido (4°):** se informa «Diferido» o «Sin Dato». El XSD sólo lo admite en campos de
  texto (`Patente`, `PatenteCarro`: 8 caracteres justos; `NombreChofer`); `RUTTrans`, `RUTChofer`,
  `FchSalida` son RUT o fecha y no lo aceptan, y `<Chofer>` exige su RUT. El SII no ha publicado
  cómo marcarlos en el XML: Emite DTE los omite en el XML y guarda la marca en `dtes.transporte`
  para la versión impresa.
- **Transporte tercerizado (5°, 10°):** el transportista completa lo faltante con una **guía de
  despacho tercerizada (GDT)** que referencia la original (con `RUTOtr` si es de otro
  contribuyente) e indica el tipo de traslado «Traslado Tercerizado», o con el **Anexo de
  Transporte Tercerizado (ATT)** por servicio web. Plazo para implementarlos: **1-5-2027**.
- **Nuevos tipos de traslado sin código:** la resolución nombra «Traslado prolongado, importa
  venta», «Traslado prolongado, no venta» y «Traslado Tercerizado», pero el formato 2.5 y el XSD
  sólo tienen `IndTraslado` 1 a 9 (el 7 pasa a llamarse «Devolución de mercaderías»). Pendiente
  del SII: anexo de llenado, nuevo formato/XSD y manual del ATT.
- **Otras reglas:** una guía por traslado y vehículo (7°.1); cambiar un dato exige un documento
  nuevo que referencie al anterior (nota de crédito para la factura; la guía se anula en el
  Registro de Guías); el documento se envía al SII antes del traslado y se exhibe en un
  dispositivo, o impreso si no hay cobertura (9°).
- **Trámite del contribuyente (16°):** informar en sii.cl el **modelo operacional de transporte**
  a más tardar el **31-01-2027** (si no, se asume autogestionado).
- **Res. Ex. SII N° 121 de 2026 (04-09-2026):** el SII agrega validaciones de esquema y de negocio
  a la recepción (estados aceptado, aceptado con reparos, rechazado), incluida la trazabilidad de
  traslados; el detalle y su calendario se publican en «Instructivo sobre validaciones de DTE».

## 6. Bibliotecas evaluadas

| Biblioteca | Lenguaje | Licencia | Estado (oct-2026) | Notas |
|---|---|---|---|---|
| `@devlas/dte-sii` | Node.js (CJS + tipos TS) | MIT | v2.16, activa, CI en Node 18/20/22 | 33/34/39/41/43/46/52/56/61, TED, firma, SOAP+REST, folios y CAF, RCV, reclamo, módulo de certificación. Normaliza acentos en el TED; exige `TZ=America/Santiago` |
| LibreDTE `libredte-lib-core` | PHP 8.5 | AGPL-3.0 | Activa (última actualización oct-2026) | La más madura del ecosistema; AGPL obliga a publicar el código del sistema si se expone por red. Tiene bridge Python y dispatcher |
| Implementación propia | cualquiera | — | — | xmlsec + lxml (Python) o xml-crypto (Node). 2 a 4 semanas extra sólo para llegar al punto de partida de las anteriores |

Decisión y justificación en [09-decisiones-adr.md](09-decisiones-adr.md) (ADR-002).

## 7. Proveedores intermediarios (plan B)

| Proveedor | Modelo | Referencia de precio (oct-2026) |
|---|---|---|
| OpenFactura (Haulmer) | Plan anual, API ilimitada | Pyme $360.000 CLP/año + IVA; Grandes $1.200.000 |
| SimpleAPI | Por peticiones; o instalación propia | 500 gratis; 10.000 por 5 UF; on-premise 70 UF pago único |
| LibreDTE SaaS, Facto, Nubox | Planes mensuales | Verificar al momento de decidir |
