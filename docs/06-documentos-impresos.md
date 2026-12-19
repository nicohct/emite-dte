# 06 · Documentos impresos y PDF

La "representación impresa" de un DTE está normada por el SII (Manual de muestras impresas e
instructivos técnicos). La certificación incluye una etapa de revisión de muestras: hasta 20
documentos en un PDF de máximo 500 KB. Todo lo que diseñemos tiene que pasar esa revisión.

## Elementos obligatorios

1. **Recuadro rojo** en la esquina superior derecha con: `R.U.T.: 76.xxx.xxx-x`, el nombre del
   documento en mayúsculas (`FACTURA ELECTRÓNICA`, `NOTA DE CRÉDITO ELECTRÓNICA`...), `Nº <folio>` y
   `S.I.I. - <unidad del SII del domicilio del emisor>`. La unidad depende de la comuna del
   domicilio y no va en el XML: cada documento la guarda al emitirse (`dtes.oficina_sii`), y el
   historial importado usa la de la comuna de origen de su XML (la del emisor si es su misma comuna;
   si no, la tabla comuna → oficina de `@devlas/dte-sii`, armada con el directorio de oficinas de
   sii.cl). Así una mudanza no cambia lo ya emitido. «Datos del emisor» sugiere la unidad al
   escribir la comuna (`GET /emisores/unidad-sii`); el emisor la confirma en sii.cl.
2. **Datos del emisor**: razón social, giro, dirección, comuna, ciudad, teléfono y correo
   (los mismos del XML). Logo opcional.
3. **Fecha de emisión**, forma de pago y fecha de vencimiento si es a crédito.
4. **Datos del receptor**: RUT, razón social, giro, dirección, comuna, ciudad.
5. **Detalle**: código (opcional), descripción, cantidad, unidad, precio unitario, descuento,
   total por línea; ítems exentos identificados.
6. **Referencias** (obligatorio mostrarlas en NC/ND; útil siempre: orden de compra, guía). En
   NC/ND los campos mínimos son el nombre del documento, folio, fecha y motivo: la plantilla no
   deja ocultar la fecha ni la razón en esos tipos.
7. **Totales**: neto, exento, IVA 19%, impuestos adicionales si hay, total. En letras es opcional.
8. **Timbre electrónico PDF417** generado desde el bloque `TED` del XML:
   - en la parte inferior del documento;
   - tamaño mínimo 2 × 5 cm, máximo 4 × 9 cm (alto × ancho);
   - a 2 cm o más del borde izquierdo **del papel** (no del área de contenido);
   - debajo, las leyendas `Timbre Electrónico SII`, `Res. <nro> de <año>` y `Verifique documento: www.sii.cl`,
     en letra de 6 pt o más.
9. **Acuse de recibo (Ley 19.983)** en la copia **cedible** de facturas y guías: recuadro con
   nombre, RUT, fecha, recinto, firma y la frase "El acuse de recibo que se declara en este acto, de
   acuerdo a lo dispuesto en la letra b) del Art. 4°, y la letra c) del Art. 5° de la Ley 19.983,
   acredita que la entrega de mercaderías o servicio(s) prestado(s) ha(n) sido recibido(s)".
   Copia con leyenda `CEDIBLE`; original sin ella (o `CEDIBLE CON SU FACTURA` en guías).

## Reglas del SII para la hoja

Del [Manual de muestras impresas](https://www.sii.cl/factura_electronica/manual_muestras_impresas.pdf):

- **Timbre** (1.1 y 1.5): «en la parte inferior del documento, a una distancia mínima de 2
  centímetros desde el lado izquierdo», «tamaño mínimo de 2 por 5 centímetros y de un tamaño máximo
  de 4 por 9 centímetros»; el rótulo «Timbre Electrónico SII» va bajo el timbre (sirve para
  localizarlo), con margen en blanco alrededor; leyendas en letra de 6 o más.
- **Logo** (1.1.3): «Lado superior izquierdo sin interferir con la información del documento»,
  «máximo 1/5 del documento». El editor limita el logo a 110 × 40 mm, menos de la décima parte de
  una carta.
- **Textos** (1.1): «NO deben incluir textos adicionales que contengan tratos comerciales o
  convenios especiales con los clientes». Datos bancarios, condiciones generales o contacto sí; el
  editor lo advierte en la sección Textos.
- **Copia cedible**: el acuse de recibo y la leyenda de destino («CEDIBLE», en guías «CEDIBLE CON SU
  FACTURA») en la zona inferior derecha.
- **Borde sin letras** (1.1.2): 0,5 cm como mínimo; los márgenes del editor parten en 6 mm.
- **Referencias**: el manual las ubica en la zona superior, antes del detalle; la plantilla las
  admite sobre el detalle, bajo él a todo el ancho o junto a los totales.

Del [Instructivo técnico](https://www.sii.cl/factura_electronica/instructivo_emision.pdf), A.2.5:
nivel de corrección 5, compactación binaria, módulo (X) de 6,7 mils o más, filas de 3 X, zona en
blanco de 0,25 pulgadas por lado y, como recomendación, hasta 3 × 9 cm.

## Parámetros del PDF417

- Entrada: el XML del bloque `<TED>` tal cual (con la firma `FRMT`), codificado en ISO-8859-1.
- Nivel de corrección de errores 5. El código conserva su proporción (filas de 3 módulos): no se
  estira para llenar un recuadro. Para cada TED se eligen las columnas (8 a 20) con que queda de
  72 mm de ancho y entre 20 y 30 mm de alto con un módulo de 0,17 mm o más (`pdf417.ts`). Un TED
  real (~700 bytes, con el CAF) mide 72 × 27 a 28 mm. Antes de la versión 6 de la plantilla el
  código se ajustaba a una caja de 72 × 28 mm y con un TED real quedaba de unos 48 mm de ancho,
  bajo el mínimo de 5 cm.
- Va a 21 mm del borde izquierdo del papel (Chromium lo imprime unas décimas a la izquierda: se
  midió 20,6 mm), con 6,5 mm en blanco arriba, a la derecha y bajo él; el recuadro reserva 30 mm
  de alto para que la capacidad no dependa del documento.
- Las leyendas van en Arial con la letra calculada para que la línea de la resolución mida el ancho
  del código (entre 6 y 9 pt).
- Se genera con `bwip-js` como SVG (vector, sin pérdida al imprimir). Probar la lectura con un
  lector de códigos antes de enviar las muestras.

## Formatos

| Formato | Uso | Notas |
|---|---|---|
| Carta (216 × 279 mm), vertical | Facturas, NC, ND, guías, boletas | Impresora de oficina y PDF por correo. Original + copia cedible |
| Oficio (216 × 330 mm), vertical | Lo mismo, cuando el detalle es largo o la oficina usa oficio | Misma plantilla; sólo cambia `@page size` y la posición del pie |
| Térmico 80 mm (ancho continuo) | Boletas de mostrador (fase posterior) | PDF417 dentro del mínimo; fuente monoespaciada |

El tamaño se elige por emisor (predeterminado) y se puede cambiar por documento al imprimir.

## Una hoja por documento

El formato oficial de los DTE (SII, v2.5, 2026-02, sección Detalle): «El máximo de ítems es de 60
y en un documento se puede incluir sólo la cantidad de ítems que se pueda imprimir en una hoja,
respetando la normativa de impresión del SII». Cada plantilla mide cuántas líneas caben en una
hoja carta y en una oficio, y la emisión rechaza el documento que no cabe (ADR-021).

## Personalización del PDF

**ADR-021:** plantillas guardadas por emisor (predeterminada y por
tipo de documento), tres bases (clásica, compacta, destacada) y un editor por secciones: página
(papel, márgenes, tipografía, letra, colores), logo (tamaño, posición, espacios), encabezado
(estilo simple o banda, tamaños, qué datos), receptor (tabla, dos columnas o bloque; bordes,
fondo, título), detalle (columnas, títulos, colores, líneas entre filas o columnas, contorno, filas
alternas, letra, alto según el contenido o fijo hasta el pie), referencias (ubicación, título,
contorno, líneas, colores del encabezado, letra, títulos y columnas), totales (ancho, borde, fondo,
total destacado, en letras), textos (bloques con ubicación, tipos de documento, título y borde) y
acuse al lado o debajo del timbre. Lo que sigue es la propuesta
original; el nivel 2 no está hecho.

**Cotizaciones:** se imprimen con la misma plantilla, sin recuadro del SII, timbre ni
acuse. En la asignación por tipo, «Cotización» es el tipo 0 (`porTipo: { "0": id }`); sin
asignación usan la predeterminada. Los bloques de texto también aceptan el tipo 0 (por ejemplo,
condiciones que sólo van en cotizaciones). El editor elige con qué documento se ve la vista
previa: factura, exenta, guía, nota de débito, nota de crédito o cotización (`?documento=61`,
`?documento=cotizacion`… en `vista-previa` y `vista-previa.pdf`). Usa el último documento del
emisor de ese tipo o, si no hay, un ejemplo de ese tipo; parte en el primer tipo que se imprime
con la plantilla y marca con «•» los que la usan.

**Órdenes de compra (ADR-026):** misma plantilla, con la clave `801` en la
asignación (`porTipo: { "801": id }`) y en los bloques de texto. El contexto `comercial` de la
plantilla (antes `cotizacion`) trae los rótulos («Proveedor» en vez de «Señor(es)»,
«Id. tributario» si no hay RUT, «Entrega» en vez de «Vencimiento»), el texto del recuadro, datos
sueltos bajo el receptor (moneda, incoterm, lugar de entrega), las condiciones y la leyenda del
pie. Montos en la moneda de la orden (`USD 1.234,50`), sin IVA si no es CLP. Vista previa con
`?documento=orden_compra`.

Dos niveles, ambos sin tocar código:

**Nivel 1 · Ajustes desde la interfaz** (guardados por emisor en `plantilla_config`, JSON):
- logo (archivo), posición y tamaño; colores primario y de texto; tipografía entre un conjunto incluido;
- tamaño de papel predeterminado (carta/oficio) y márgenes;
- qué columnas mostrar en el detalle (código, unidad, descuento) y sus etiquetas;
- bloques de texto libres: pie de página (por ejemplo datos de transferencia bancaria),
  condiciones comerciales, nota por tipo de documento;
- mostrar u ocultar: total en letras, contacto del receptor, referencias, observaciones;
- idioma de etiquetas fijas y formato de fecha.
- Vista previa inmediata con un documento de ejemplo antes de guardar.

**Nivel 2 · Plantilla HTML propia** (para quien quiera ir más lejos): el emisor sube una plantilla
HTML/CSS que usa el mismo conjunto de variables (`{{emisor.razon_social}}`, `{{items}}`, `{{ted_svg}}`...).
El sistema valida que conserve los **bloques obligatorios del SII** (recuadro rojo, timbre PDF417
con sus leyendas, acuse de recibo en la cedible) y rechaza la plantilla si falta alguno.

Lo que **no** es personalizable: el contenido del recuadro rojo, el tamaño y posición mínimos del
PDF417, las leyendas del timbre, el texto legal del acuse de recibo y los datos tributarios.

## Implementación

- Una plantilla base HTML/CSS por familia de documento (`factura.html`, `nota.html`, `guia.html`,
  `boleta.html`), con CSS de impresión (`@page`, márgenes, saltos) y datos inyectados desde el
  XML, no desde la base (así el PDF siempre coincide con el documento legal).
- Render con **Gotenberg** (Chromium en contenedor aparte). El mismo HTML sirve
  para vista previa en la UI.
- Plantillas **versionadas**: el DTE guarda `plantilla_version` y una copia de la configuración
  usada, para regenerar un PDF idéntico años después.
- El recuadro rojo y el PDF417 no se estilizan.
- Muestras para el SII (para quien se certifique): un comando genera el PDF con los casos
  exigidos (factura con descuento, con ítems exentos, NC que anula, ND, guía) y lo comprime bajo 500 KB.

## Entrega al cliente

- Correo desde el remitente de intercambio con asunto normalizado (`Factura Electrónica N° 1042 - Empresa de Prueba SpA`),
  PDF y XML adjuntos. El XML es lo legalmente válido; el PDF es cortesía.
- Opcional: enlace de descarga autenticado en `facturacion.ejemplo.cl` para que el cliente vuelva a bajar el documento.
