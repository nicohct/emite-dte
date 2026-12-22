# Guía de usuario de Emite DTE

## Introducción

Emite DTE es un sistema de facturación electrónica y gestión para pymes chilenas: emite documentos tributarios directo al SII y lleva compras, inventario, cobros, bancos y contabilidad en el mismo lugar. Esta guía explica, pantalla por pantalla, cómo usarlo en el día a día.

Los ejemplos usan datos inventados: el emisor es «Empresa de Prueba SpA», RUT 76.000.000-0, y los clientes y proveedores también son ficticios. Los textos entre comillas son los que aparecen en pantalla.

### Cómo está organizado el menú

El menú lateral agrupa las pantallas por área. Cada persona ve solo las áreas que su rol le permite ver.

| Grupo | Pantallas |
| --- | --- |
| (arriba) | «Inicio», «Panel de ventas» |
| Ventas | «Documentos emitidos», «Cotizaciones», «Clientes» |
| Compras | «Documentos recibidos», «Órdenes de compra», «Importaciones», «Proveedores» |
| Inventario | «Productos», «Stock y kardex» |
| Finanzas | «Esto tienes», «Flujo de caja», «Registro de compras y ventas», «Cobros y pagos», «Gastos», «Cuentas», «Bancos», «Cerrar mes» |
| Contabilidad | «Contabilidad» |
| (abajo) | «Configuración», con su propio menú: Empresa, Equipo, Integraciones y Datos |

### Atajos que conviene conocer

- **Selector de empresa:** arriba del menú se ve la empresa activa, su RUT y un punto verde («Producción») o ámbar («Certificación»). Si usted tiene acceso a más de una empresa, haga clic para cambiar. El navegador recuerda la elección.
- **Botón «Nuevo»:** crea un documento, una cotización, un cliente, una orden de compra, un proveedor o un producto desde cualquier pantalla.
- **Botón «Buscar» (Ctrl K, o ⌘K en Mac):** busca clientes, productos y documentos (escriba un número para buscar por folio) y salta a cualquier pantalla.
- **Menú de usuario (abajo):** «Mi cuenta» para cambiar su contraseña, «Tema» claro u oscuro y «Cerrar sesión».
- **«Plegar»:** reduce el menú a íconos. En el teléfono, el menú se abre con el botón de tres líneas.

## Primeros pasos

Para emitir necesita tres cosas cargadas en la empresa: el certificado digital, los folios (CAF) del SII y una plantilla del PDF. La pantalla «Inicio» le muestra la tarjeta «Falta poco para emitir» mientras falte alguna.

### Ingresar

1. Escriba su «Correo» y su «Contraseña» y presione «Ingresar».
2. Si es su primer ingreso, o un administrador le dio una contraseña temporal, aparece «Elija su contraseña». Escriba la «Contraseña temporal», luego la «Contraseña nueva» dos veces y presione «Cambiar contraseña».

Reglas de la contraseña: al menos 12 caracteres, distinta de la anterior y que no repita un solo carácter.

- Tras 5 contraseñas erradas seguidas, la cuenta se bloquea 15 minutos.
- La sesión vence tras 12 horas sin uso y, en cualquier caso, 7 días después de ingresar.
- No hay recuperación por correo: si olvidó su contraseña, pídale a un administrador que se la restablezca.

En una instalación nueva, sin usuarios, aparece «Puesta en marcha» para crear el primer administrador. Pide un «Código de puesta en marcha» que entrega quien instaló el sistema.

### La pantalla Inicio

«Inicio» resume «Lo que hay que atender hoy» en la empresa activa:

- **Alertas** con etiqueta «Urgente», «Pronto» o «Aviso»: folios por acabarse, CAF o certificado por vencer, F29 que vence en 10 días o menos y plazos de reclamo de documentos recibidos. Cada alerta lleva a la pantalla donde se resuelve.
- **«Pendientes»:** envíos trabados, rechazos y borradores.
- **«Este mes»:** venta neta e IVA estimado a pagar.
- **«Últimos clientes»**, cada uno con el botón «Facturar».

### Asistente de puesta en marcha

Está en Configuración > Datos > «Puesta en marcha», o en el botón «Continuar» de la tarjeta de Inicio. Tiene cuatro pasos, cada uno marcado «Listo», «Pendiente» u «Opcional por ahora»:

1. «Administrador»: ya está listo.
2. «Emisor y certificado digital»: crea la empresa o carga el certificado.
3. «Folios (CAF)»: carga los folios. Sin ellos puede revisar todo e importar historial, pero no emitir.
4. «Plantilla del PDF»: «Usar la plantilla por defecto» o «Abrir el editor».

El correo de intercambio (envío y recepción de documentos) lo configura quien administra el servidor; no se cambia desde una pantalla.

### Agregar una empresa

En Configuración > Empresa > «Nueva empresa»:

1. Escriba el «RUT de la empresa», elija el archivo «Certificado (.pfx o .p12)» y escriba la «Clave del certificado».
2. Presione «Consultar en el SII». El sistema trae la razón social, el giro, la dirección y la resolución.
3. Revise los «Datos según el SII», corrija lo necesario y presione «Crear emisor».

La empresa queda elegida y se abre «Folios y certificado». El «Ambiente» (certificación o producción) queda fijo según la instalación.

### Datos del emisor

El botón «Configuración» abre esta pantalla. Tiene tres tarjetas:

- **«En los documentos»:** razón social, giro, actividades económicas (hasta 4), dirección de origen, comuna, ciudad, teléfono y correo.
- **«Autorización del SII»:** número y fecha de resolución, casilla de intercambio y la unidad del SII que va en el recuadro rojo. Si la comuna sugiere otra unidad, aparece el botón «Usar «…»».
- **«Cotizaciones»:** vigencia en días (30 si se deja vacío) y condiciones que van en el PDF.

Presione «Guardar». Cambiar un dato aquí no lo cambia en el SII: un cambio de domicilio o giro se hace primero en sii.cl. Los documentos ya emitidos conservan sus datos.

### Folios y certificado

En Configuración > Empresa > «Folios y certificado». Estas acciones requieren el permiso sensible de Configuración.

**Cargar el certificado:** presione «Cargar certificado», elija el archivo .pfx o .p12, escriba su clave y presione «Cargar». El nuevo reemplaza al anterior para firmar. Con 60 días o menos de vigencia, la pantalla le avisa que lo renueve.

**Pedir folios al SII (recomendado):**

1. Presione «Pedir folios al SII».
2. Elija el «Tipo de documento» y presione «Consultar» para ver cuántos permite el SII.
3. Escriba los «Folios a pedir» y presione «Pedir N folios».

El SII los timbra al instante y no se devuelven, solo se anulan. El CAF se carga solo.

**Cargar un CAF descargado de sii.cl:** presione «Cargar CAF» y elija el XML. Si parte del rango ya se usó en otro sistema, indique el «Primer folio a usar».

Cada tipo de documento muestra cuántos folios quedan: verde, amarillo con menos de 20 y rojo en cero. El SII rechaza lo firmado con un CAF más de 6 meses después de su autorización; el sistema avisa 30 días antes. En «Continuidad de folios» puede anular en el SII los folios que no usará o registrar los que ya anuló en sii.cl.

### Plantillas del PDF

En Configuración > Empresa > «Plantillas del PDF» se edita cómo se ven los documentos impresos, con vista previa en vivo.

- Parta de una base («Clásica», «Compacta» o «Destacada») con «+ Nueva plantilla».
- Suba el logo (PNG, JPG, WebP o SVG; máximo 110 × 40 mm).
- Agregue textos fijos con «+ Agregar texto», por ejemplo datos bancarios o condiciones generales.
- Use «Asignar por tipo» para usar una plantilla distinta en cada tipo de documento.
- Revise con «Ver PDF» y presione «Guardar».

## Usuarios, roles y permisos

Cada persona entra con su propio usuario, y su rol define qué puede hacer en cada área y qué empresas ve. Se administra en Configuración > Equipo > «Usuarios y roles», con las pestañas «Usuarios» y «Roles y permisos».

### Crear un usuario

1. Presione «Nuevo usuario».
2. Escriba «Nombre» y «Correo».
3. Elija el «Rol». Debajo aparece qué permite.
4. En «Empresas que ve», deje «Todas, también las que se agreguen después» o elija «Sólo algunas» y marque las empresas.
5. Presione «Crear usuario».
6. Copie la «Contraseña temporal» con «Copiar» y entréguela a la persona por un canal seguro. No se vuelve a mostrar.

El sistema no envía invitaciones por correo. Al entrar, la persona elige su propia contraseña.

### Administrar usuarios

- **Cambiar el rol:** use el selector de la columna «Rol». Se guarda al instante.
- **Limitar empresas:** en la columna «Empresas», presione «Cambiar», marque las empresas y presione «Guardar». Solo aparece si hay más de una empresa.
- **Restablecer contraseña:** presione «Restablecer contraseña» y confirme con «Dar contraseña nueva». Esto cierra sus sesiones y quita un bloqueo por intentos fallidos.
- **Desactivar:** presione «Desactivar». Sus sesiones se cierran de inmediato. «Activar» lo revierte.

Nadie puede cambiar su propio rol ni sus empresas, ni desactivarse, y siempre debe quedar al menos un administrador activo.

### Qué significa cada permiso

Cada área tiene cuatro casillas. Al marcar «Crear», «Modificar» o «Sensible», la casilla «Ver» se marca sola.

| Permiso | Qué permite |
| --- | --- |
| Ver | Entrar a las pantallas del área. Sin él, el área no aparece en el menú. |
| Crear | Agregar registros: borradores, cotizaciones, productos, cuentas, gastos. |
| Modificar | Editar o descartar lo existente. |
| Sensible | Lo que no se deshace ante el SII o mueve plata. |

| Área | Qué es «Sensible» en esa área |
| --- | --- |
| Ventas | Emitir al SII, reenviar al SII, facturar desde una cotización |
| Compras | Aceptar o reclamar ante el SII, cerrar o reabrir el costeo de una importación |
| Inventario | Ajustar stock, cargar stock inicial |
| Finanzas | Registrar y anular cobros y pagos, conciliar y deshacer conciliaciones, traer totales del SII |
| Contabilidad | Asientos manuales y su anulación, cerrar y reabrir periodos, cierre anual, saldos de apertura |
| Configuración | Cargar certificado y CAF, pedir y anular folios |
| Administración | Usuarios, roles, API keys, webhooks e inteligencia artificial |

### Roles que vienen de fábrica

| Rol | Para quién |
| --- | --- |
| Administrador | Todo, incluidos usuarios, integraciones y configuración |
| Emisor | Ventas, Compras e Inventario completos; Finanzas sin acciones sensibles |
| Vendedor | Cotizaciones, borradores y clientes, sin emitir al SII |
| Bodega | Inventario completo y recepción de compras |
| Contador | Lee ventas y compras; Finanzas y Contabilidad completos |
| Consulta | Solo lectura |

Los roles de fábrica no se editan. Para uno a su medida, presione «Duplicar» en el más parecido (o «Nuevo rol»), cambie «Nombre» y «Descripción», marque las casillas de la matriz y presione «Guardar rol». Un rol propio se puede «Editar» o «Borrar»; no se borra mientras tenga usuarios.

Ejemplo: para una persona de cobranza, duplique «Consulta» y marque Finanzas «Crear», «Modificar» y «Sensible».

## Ventas: emitir documentos tributarios

Emite DTE emite factura (33), factura exenta (34), guía de despacho (52), nota de débito (56) y nota de crédito (61). Las boletas (39 y 41) todavía no están disponibles. Un documento emitido no se modifica ni se borra: se corrige con una nota de crédito o débito.

### Emitir una factura

Presione «Emitir documento» en «Documentos emitidos», o «Nuevo» > «Documento». Arriba elija el tipo: «Factura», «Factura exenta», «Nota de crédito», «Nota de débito» o «Guía de despacho».

1. **«1 · Cliente»:** búsquelo por razón social o RUT, o créelo con «Nuevo cliente». Si el cliente compra a crédito, la forma de pago y el vencimiento se llenan solos. Si le falta giro o dirección, el SII rechazará el documento: complete su ficha primero.
2. **«2 · Datos del documento»:** «Fecha de emisión» (no puede ser futura), «Forma de pago» («Contado», «Crédito» o «Sin costo») y «Vencimiento» si es a crédito.
3. **«3 · Detalle»:** agregue productos del catálogo por código o nombre, o una «+ Línea libre». Ajuste cantidad, precio neto y descuento por línea. La casilla «Escribir precios con IVA incluido» cambia cómo escribe los precios. «Descuento global %» aplica solo sobre lo afecto.
4. **«4 · Referencias» (opcional):** por ejemplo la orden de compra del cliente (tipo 801) o una HES.
5. Revise los totales abajo y presione «Emitir factura» (o Ctrl+Enter).
6. En «Confirmar emisión», revise el resumen y presione «Emitir ahora».

Ejemplo: Empresa de Prueba SpA factura 3 unidades a «Comercial Los Aromos Ltda.», a crédito 30 días, con la OC del cliente como referencia 801.

Si falta algo, el botón queda bloqueado y la lista bajo los totales dice qué: «Elija el cliente», «Línea 2: precio inválido», «El total es cero», etc. Un documento admite hasta 60 líneas y debe caber en una hoja; si no cabe, solo se puede guardar como borrador.

Emitir no espera al SII: el documento queda «Emitido, por enviar» y el sistema lo envía y sigue su estado. Cuando el SII lo acepta, el correo al cliente con el XML y el PDF sale solo.

### Otros tipos de documento

- **Factura exenta:** elija «Factura exenta» y todas las líneas quedan exentas. En una factura normal también puede marcar «Exento» en líneas sueltas.
- **Guía de despacho:** elija «Guía de despacho» e indique el «Tipo de traslado». Salvo que el cliente retire, complete «Transporte»: patente, RUT del transportista (o «Flota propia»), RUT y nombre del chofer. Cada dato se puede marcar «Diferido» o «Sin Dato».
- **Facturar guías:** en el detalle de la guía presione «Facturar guía». O, al elegir un cliente con guías pendientes en una factura, use el aviso «N guías de despacho sin facturar». La factura no descuenta stock de nuevo.
- **Duplicar:** en el detalle de un documento, «Duplicar» crea uno nuevo con las mismas líneas y fecha de hoy.

### Borradores

«Guardar borrador» deja el documento sin folio y sin enviarlo al SII. Desde su detalle puede «Emitir», «Editar» o «Descartar». Un borrador descartado no se borra: se conserva su historial.

### Corregir o anular con una nota de crédito o débito

En el detalle de una factura o nota de débito aceptada, presione «Nota de crédito o débito…» y elija:

| Opción | Cuándo usarla |
| --- | --- |
| Nota de crédito que anula el documento | La venta no va: copia todas las líneas |
| Nota de crédito por devolución | El cliente devolvió parte: deje solo lo devuelto, que vuelve al stock |
| Nota de crédito que corrige montos | Un precio o cantidad estaba mal |
| Nota de crédito que corrige texto (montos en cero) | Un dato del receptor o una glosa estaba mal |
| Nota de débito (aumenta montos) | Hay que cobrar más |

La nota sale prellenada con el cliente y la referencia. Revísela y emítala como cualquier documento. Si el original fue rechazado o aún espera respuesta del SII, conviene no emitir la nota todavía.

### Documentos emitidos

La lista filtra por estado («En proceso», «Aceptados», «Rechazados», «Borradores»…) y tiene «Exportar CSV». La columna «Seguimiento» muestra tres pasos: SII, correo y respuesta del cliente.

Al abrir un documento tiene: «Imprimir» y «Ver PDF» (en facturas y guías incluyen la copia cedible), «XML del DTE», «XML para el cliente», «Enviar por correo» o «Reenviar por correo», y el historial de envíos al SII.

| Estado | Qué significa |
| --- | --- |
| Borrador | Guardado sin folio; se puede editar |
| Emitido, por enviar | Con folio, firmado y en cola para el SII |
| En el SII | Enviado, esperando respuesta |
| Aceptado | El SII lo aceptó |
| Aceptado con reparos | Válido, con observaciones del SII |
| Rechazado | El SII no lo registró: hay que emitir uno nuevo |
| Importado | Emitido en otro sistema y traído a Emite DTE |
| Descartado | Borrador que no se emitirá |

Si un envío se demora, aparece «Pendientes ante el SII» en el menú. El sistema reintenta solo; tras 24 horas sin respuesta llega un aviso por correo. Ahí están «Consultar estado» y «Reenviar al SII».

**Reenviar por correo:** en el detalle, presione «Enviar por correo», marque los correos del cliente, agregue «Otros correos» si hace falta y presione «Enviar a N correos». Desde la lista puede marcar varios aceptados y usar «Enviar N por correo».

### Cotizaciones

1. En «Cotizaciones», presione «Nueva cotización».
2. Elija el cliente, la «Fecha», «Válida hasta» y la «Forma de pago».
3. Agregue el detalle y, si quiere, las «Condiciones para el cliente».
4. Presione «Guardar cotización».
5. Desde su detalle: «Ver PDF», «Enviar por correo», «Marcar aceptada» o «Marcar rechazada».

Para facturarla, use «Aceptar y facturar…» (todo) o «Facturar una parte…» (elige cantidades por línea). Puede revisar antes como borrador o emitir directo. La factura lleva la referencia a la cotización. Una cotización enviada pasa sola a «Vencida» después de su fecha de validez.

### Clientes

1. En «Clientes», presione «Nueva empresa».
2. Escriba el RUT: el sistema busca giro y dirección. Revíselos.
3. Complete «Razón social», «Giro», «Condición de pago» y «Días de crédito».
4. Agregue direcciones y «Correos DTE» (con «Consultar casilla en el SII» puede traer la casilla registrada).
5. Presione «Guardar».

Para cargar muchos, use «Importar CSV»: la única columna obligatoria es rut (opcionales: razon\_social, giro, direccion, comuna, ciudad, email\_dte, condicion\_pago, dias\_credito). Presione «Revisar archivo» y luego «Importar». Un RUT que ya existe se actualiza.

«Ver ficha» muestra las ventas por mes del cliente, sus facturas por vencer y lo que compra. El «Panel de ventas» resume lo facturado, el IVA débito y los clientes y productos principales.

## Compras

Las facturas de sus proveedores llegan solas a «Documentos recibidos», y desde ahí usted las acepta o reclama ante el SII dentro del plazo de 8 días.

### Cómo llegan los documentos recibidos

- **Por correo:** el sistema revisa la casilla de intercambio cada pocos minutos, verifica firma y timbre, y guarda cada documento una sola vez. La casilla la configura quien administra el servidor.
- **Acuse de recibo:** se envía solo al proveedor.
- **Desde el SII:** con «Traer desde el SII» (ver Herramientas de datos).

### Revisar, aceptar o reclamar

En Compras > «Documentos recibidos», el filtro «Mostrar» parte en «Por revisar (plazo abierto)». La columna «Plazo» indica los días que quedan, «Vence hoy» o «Plazo vencido» (vencido el plazo, el SII da la factura por aceptada). «Verificación» dice si el documento llegó «Íntegro».

1. Abra el menú de la fila y elija «Aceptar» o «Reclamar».
2. Para aceptar: deje marcada «Otorgar también el recibo de mercaderías o servicios (Ley 19.983)» si ya recibió lo facturado.
3. Para reclamar: elija el «Motivo» (contenido, falta parcial o falta total de mercaderías).
4. Agregue una «Nota interna» si quiere y confirme.

La decisión queda registrada en el SII con el certificado de la empresa y no se puede deshacer. Para aceptar varias facturas a la vez, márquelas y use «Aceptar en el SII…». Si el SII no responde, aparece «Reintentar lo que falta».

En guías, notas de débito y notas de crédito, el SII no registra aceptación ni reclamo: la decisión queda solo en Emite DTE.

En «Ver detalle» puede además vincular la factura con una orden de compra (o crear la orden desde la factura), indicar su vencimiento y su «Categoría de gasto» para la contabilidad.

### Órdenes de compra

1. En Compras > «Órdenes de compra», presione «Nueva orden».
2. Elija el proveedor (o «Nuevo proveedor»).
3. Complete «Fecha», «Entrega», «Lugar de entrega», «Moneda» y «Forma de pago». En moneda extranjera se pide «Tipo de cambio» e «Incoterm».
4. Agregue el detalle y, si quiere, las «Condiciones para el proveedor».
5. Presione «Guardar orden».

Desde la ficha de la orden: «Ver PDF», «Enviar por correo», «Marcar enviada», «Marcar confirmada», «Cerrar» o «Anular». «Editar» y «Anular» solo están antes de la primera recepción.

**Registrar lo que llegó:** presione «Registrar recepción…», revise la columna «Llega ahora» y confirme. Lo que lleva inventario entra al stock en ese momento. Una recepción se puede «Deshacer» mientras la orden no esté cerrada.

Si la factura del proveedor cita la orden (referencia 801), se vincula sola; si no, use «Vincular factura…».

### Importaciones

Una carpeta de importación agrupa las órdenes a un proveedor extranjero, la DIN y los gastos, para calcular el costo real de cada producto.

1. En Compras > «Importaciones», presione «+ Nueva importación» (o «Crear importación» desde una orden en moneda extranjera).
2. En «Datos y DIN», anote el tipo de cambio de la DIN, su número, fecha e IVA, y presione «Guardar datos».
3. En «Órdenes de compra», agregue las órdenes y, si reparte por peso, los kilos por línea.
4. En «Gastos», presione «+ Agregar gasto» por cada flete, seguro o agente de aduana, y elija el «Reparto»: por valor FOB, por peso, por cantidad o directo a una línea.
5. Revise el «Costeo (provisional)» y, cuando todo llegó, presione «Cerrar costeo».

Al cerrar, la diferencia con el costo provisional se carga al stock. «Reabrir» revierte el ajuste.

### Proveedores

Es la misma pantalla de Clientes, filtrada. Se crean con «Nueva empresa» marcando la casilla «Proveedor». Para un proveedor extranjero indique «País» e «Identificación tributaria».

## Inventario

El stock se lleva a costo promedio ponderado: entra con las recepciones de órdenes de compra, sale al emitir facturas o guías, y vuelve con una nota de crédito por devolución o anulación.

### Productos

1. En Inventario > «Productos», presione «Nuevo producto».
2. Complete «Código», «Nombre», «Unidad», precio y «Categoría». Marque «Exento de IVA» si corresponde.
3. Marque «Lleva inventario» si es un bien físico (un servicio no lleva). Aparecen «Stock mínimo» y «Proveedor preferido».
4. Guarde.

Para cargar o actualizar muchos, use «Importar CSV» (sirve tal cual el archivo de «Exportar CSV»): la columna obligatoria es codigo, y nombre si el producto es nuevo. Presione «Revisar archivo» y luego «Importar». «Buscar duplicados» permite fusionar productos repetidos.

### Stock y kardex

Inventario > «Stock y kardex» lista el stock por producto con filtros «Con stock», «Sin stock» y «Stock negativo».

- **Stock inicial:** «Cargar stock inicial» recibe un CSV con codigo, cantidad y costo\_unitario (neto). Solo para productos sin movimientos.
- **Kardex:** al abrir un producto ve su stock, costo promedio, valor y cada movimiento.
- **Ajustar stock:** en el kardex, presione «Ajustar stock», elija «Lo que conté» o «Sumar o restar», escriba el «Motivo» y presione «Registrar».

### Por reponer

El botón «Por reponer» muestra los productos en o bajo su stock mínimo, agrupados por proveedor preferido, con una cantidad sugerida que descuenta lo que ya viene en órdenes abiertas. «Crear orden de compra» deja la orden en borrador con el último precio pagado: revísela antes de enviarla.

## Cuentas, cobros y pagos

Primero cree sus cuentas (bancos y caja); después cada cobro, pago o gasto se registra contra una de ellas y el saldo se calcula solo.

### Crear una cuenta

1. En Finanzas > «Cuentas», presione «Nueva cuenta».
2. Escriba el «Nombre», por ejemplo «Banco Prueba corriente» o «Caja».
3. Elija el «Tipo»: «Cuenta bancaria», «Caja» u «Otra». En una cuenta bancaria indique «Banco» y «N° de cuenta».
4. Escriba el «Saldo inicial» y la fecha «Al día». Desde esa fecha se suman los cobros y se restan los pagos y gastos.
5. Presione «Guardar».

Una cuenta inactiva no recibe pagos nuevos ni cartolas, y su saldo no suma.

### Indicar desde cuándo registrar

La primera vez, «Cobros y pagos» le pide «Desde cuándo registrar cobros y pagos». Lo anterior a esa fecha se da por pagado, para no arrastrar facturas antiguas. Si prefiere revisar todo, use «Contar todo el historial».

### Registrar un cobro o un pago

Finanzas > «Cobros y pagos» tiene las pestañas «Por cobrar», «Por pagar», «Antigüedad» y «Registrados».

1. En «Por cobrar» (o «Por pagar»), haga clic en la factura.
2. Complete «Monto», «Fecha», «Medio» (transferencia, efectivo, cheque, tarjeta, depósito u otro), «Cuenta» y «Referencia».
3. Presione «Registrar».

Si paga menos que el saldo, queda como abono y la factura pasa a «Abonada». Una nota de crédito que cita la factura rebaja su saldo. Para varias de una vez, márquelas y use «Marcar cobradas» o «Marcar pagadas» (registra el saldo completo de cada una).

Si se equivocó, en «Registrados» use «Anular» y escriba el motivo. El pago deja de contar pero queda en el historial.

Lo más cómodo suele ser no registrar a mano: importe la cartola y concilie (ver Bancos), y el cobro o pago se crea al aceptar la sugerencia.

### Antigüedad de saldos y recordatorios

La pestaña «Antigüedad» ordena lo pendiente en tramos: por vencer, 1 a 30, 31 a 60, 61 a 90 y más de 90 días.

- **«Estado de cuenta»:** muestra lo abierto de un cliente y permite «Enviar por correo».
- **«Recordatorios de cobro»:** envía un correo a cada cliente con documentos vencidos. Puede «Editar plantilla» con los marcadores {cliente}, {documentos}, {total}, {vencido} y {empresa}.

## Gastos

En Finanzas > «Gastos» se anotan los gastos que no llegan con factura electrónica: arriendos, sueldos, honorarios, comisiones del banco o compras en el extranjero. Las facturas de proveedores no van aquí: llegan solas a «Documentos recibidos».

1. Presione «Nuevo gasto».
2. Complete «Descripción», «Fecha» y «Monto».
3. Elija o escriba una «Categoría» (define la cuenta contable).
4. Si fue en otra moneda (USD, EUR, CNY), indique el «Tipo de cambio».
5. En «Pagado desde», elija la cuenta de la que salió la plata.
6. Opcional: «Proveedor», «Documento» (boleta de honorarios, liquidación, recibo) y «Notas».
7. Marque «Se repite cada mes» si es fijo: así entra en la proyección de caja.
8. Guarde.

«Importar CSV» carga muchos gastos a la vez. Columnas obligatorias: fecha, descripcion, monto; opcionales: categoria, proveedor, documento, cuenta, recurrente, notas. Presione «Revisar archivo» y luego «Importar». Importar dos veces el mismo archivo duplica los gastos.

## Bancos: importar cartolas y conciliar

Sube la cartola que descarga de su banco, y el sistema le sugiere a qué factura, pago o gasto corresponde cada movimiento. Al aceptar, queda registrado el cobro o el pago. Finanzas > «Bancos» tiene las pestañas «Conciliar», «Movimientos» y «Cartolas». Antes necesita al menos una cuenta creada en «Cuentas».

### Subir una cartola

1. Presione «Subir cartola».
2. Elija la «Cuenta» y el «Archivo» (hasta 5 MB).
3. Presione «Revisar». Verá cuántos movimientos trae, el periodo, cuántos son nuevos y cuántos «ya estaban», los abonos, los cargos y una muestra.
4. Presione «Importar N movimientos» y luego «Listo».

Los movimientos quedan «Pendiente» hasta que los concilie.

| Banco o formato | Qué archivo subir |
| --- | --- |
| Santander | El CSV «Cartola cierre» o el TXT. El sistema revisa que los saldos cuadren. El formato .CA4 aún no se lee. |
| Banco de Chile | La cartola descargada (CartolaEmitida.xls). En la ventana de archivos elija «Todos los archivos» o cámbiele la extensión a .csv. |
| MT940 | Archivos .sta o .mt940. |
| Excel protegido con clave | El sistema prueba la clave guardada y variantes del RUT de la empresa. Si ninguna sirve, escriba la «Clave del archivo» (la que pide el banco para abrir la cartola) y marque «Recordar la clave en esta cuenta» si quiere. |
| Otro banco (Excel .xlsx o CSV) | Se reconocen las columnas por su nombre (fecha, glosa, cargos, abonos, saldo). Si no, se abre el lector genérico. |

No se leen los .xls antiguos de Excel 97: guárdelos como .xlsx o CSV.

**Movimientos repetidos:** el mismo archivo no se puede subir dos veces en la misma cuenta. Si dos cartolas se traslapan, los movimientos que ya estaban se saltan. Las filas de totales o pie de página se ignoran con aviso.

### Elegir columnas a mano (lector genérico)

Si el sistema no reconoce las columnas, se abre «Elegir columnas de la cartola». También puede abrirlo con «Elegir columnas a mano».

1. En «Fila con los títulos», elija la fila donde están los encabezados.
2. Indique qué columna es «Fecha» (obligatoria), «Glosa o descripción», «Saldo» y «N° de documento».
3. Indique los montos: «Cargos» y «Abonos» por separado, o «Monto» si vienen en una sola columna.
4. Elija si las fechas vienen como «Día/mes/año» o «Mes/día/año», y marque las casillas de centavos o signos si corresponde.
5. Presione «Probar con estas columnas» y, si la muestra se ve bien, importe.

La elección queda guardada para esa cuenta: las próximas cartolas se leen solas. Para cambiarla, use «Olvidarlas».

### Conciliar

En la pestaña «Conciliar», elija la cuenta. Arriba ve el saldo en la aplicación, el saldo según el banco y si «Cuadra» o hay «Diferencia».

Cada movimiento pendiente muestra hasta 5 sugerencias con un puntaje y el motivo (mismo monto, RUT o nombre en la glosa, folio en la glosa, regla aprendida). Presione «Aceptar» en la correcta.

Si ninguna sirve, use «Otra acción»:

- **«Cobrar facturas emitidas» o «Pagar facturas recibidas»:** busque por RUT o razón social, marque las facturas y ajuste el monto. Lo que sobre queda como anticipo.
- **«Gasto sin factura»:** para cargos como comisiones; pide descripción y categoría.
- **«Traspaso entre mis cuentas»:** indique a qué cuenta fue o de cuál vino la plata.
- **«Ignorar»:** para movimientos que no deben contar, con una nota.

Marque «Recordar para los movimientos con una glosa parecida» para crear una regla, y presione «Confirmar». Después, «Aplicar reglas» clasifica de una vez los pendientes que calzan.

Para corregir, en la pestaña «Movimientos» use «Deshacer»: el movimiento vuelve a pendiente y se anula o borra lo que se creó. Una cartola se puede «Borrar» desde la pestaña «Cartolas» solo si ninguno de sus movimientos está conciliado.

## Registro de compras y ventas, IVA y cierre de mes

Emite DTE compara sus documentos con el Registro de Compras y Ventas del SII y estima el IVA a pagar en el F29. La declaración se sigue haciendo en sii.cl.

### Registro de compras y ventas

En Finanzas > «Registro de compras y ventas», elija el «Mes». Las pestañas son «Ventas», «Compras» e «IVA del F29».

- **«Traer totales del SII»:** consulta el registro con el certificado de la empresa.
- **«Subir CSV del SII»:** suba los archivos que descarga en sii.cl con «Descargar Detalles» (RCV\_VENTA\_… y RCV\_COMPRA\_…). Puede subir varios a la vez; presione «Revisar» y luego «Cargar».

Cada documento muestra si «Coincide», tiene «Monto distinto» o está «Sólo SII». Puede exportar a CSV o Excel.

### IVA del F29

La pestaña «IVA del F29» estima débito fiscal, crédito fiscal, remanente del mes anterior, PPM y el total a pagar, con la fecha de vencimiento. Avisa si hay compras sin decidir.

1. En «Configuración del IVA», indique el día de pago del F29 (20 o 12), el porcentaje de PPM y el remanente inicial, y presione «Guardar configuración».
2. Después de declarar en sii.cl, anote en «Propuesta del SII y declaración» el total pagado, el remanente para el mes siguiente y la fecha, y presione «Guardar». Ese remanente se usa el mes siguiente.

### Cerrar mes

Finanzas > «Cerrar mes» es una lista de revisión del mes anterior en cinco pasos:

1. «Ventas cuadradas»
2. «Compras decididas en el SII»
3. «Recibidos decididos»
4. «IVA calculado»
5. «F29 declarado»

Cada paso aparece «Listo», «Pendiente», «Sin datos» o «Revisar». El botón «Revisar» lleva a donde se resuelve. Esta pantalla no bloquea nada: el cierre contable se hace en Contabilidad.

### Esto tienes y flujo de caja

- **«Esto tienes»:** lo que le deben, lo que debe, lo que hay en las cuentas, el IVA, las próximas 8 semanas y el resultado del mes y del año (referencial). El botón «Para el contador» descarga un Excel del mes.
- **«Flujo de caja»:** «Próximas semanas» proyecta lo que vence, el IVA y los gastos recurrentes (haga clic en una semana para ver el detalle). «Por mes» muestra lo cobrado, pagado y gastado en los últimos meses.

## Contabilidad

Los asientos se generan solos a partir de ventas, compras, cobros, pagos, gastos y traspasos cuando usted contabiliza un periodo. Usted solo agrega asientos manuales para ajustes. Está en el menú Contabilidad > «Contabilidad», con las pestañas «Asientos», «Libros y balance», «Cierres y apertura», «Plan de cuentas» y «Categorías de gasto».

### Primera vez: crear el plan de cuentas

Si la empresa aún no tiene plan, presione «Crear el plan base». El sistema carga un plan de 48 cuentas pensado para que cualquier pyme parta sin problemas, y asigna una cuenta a cada categoría de gasto. Si ya hay cuentas, solo agrega las que faltan.

| Grupo | Cuentas de ejemplo |
| --- | --- |
| 1 Activo | 1.1.01 Caja, 1.1.02 Bancos, 1.1.03 Clientes, 1.1.04 IVA crédito fiscal, 1.1.06 Existencias, 1.2.01 Maquinarias y equipos |
| 2 Pasivo | 2.1.01 Proveedores, 2.1.02 IVA débito fiscal, 2.1.03 Retenciones por pagar, 2.1.06 Remuneraciones por pagar, 2.2.01 Préstamos bancarios |
| 3 Patrimonio | 3.1.01 Capital, 3.1.02 Resultados acumulados, 3.1.03 Resultado del ejercicio |
| 4 Ingresos | 4.1.01 Ventas, 4.1.02 Ventas exentas, 4.1.03 Otros ingresos |
| 5 Costos y gastos | 5.1.01 Compras, 5.2.01 Arriendos, 5.2.02 Remuneraciones, 5.2.09 Comisiones bancarias, 5.2.99 Otros gastos |

### Plan de cuentas: crear y modificar

El plan base es un punto de partida: usted puede agregar y cambiar cuentas.

**Crear una cuenta:**

1. En la pestaña «Plan de cuentas», presione «Nueva cuenta».
2. Escriba el «Código» con números separados por punto, por ejemplo 5.2.12.
3. Escriba el «Nombre» y elija el «Tipo»: Activo, Pasivo, Patrimonio, Ingreso o Gasto.
4. Deje marcada «Recibe asientos», o desmárquela si es un título que agrupa otras cuentas.
5. Presione «Guardar».

**Modificar:** haga clic en la cuenta. Puede cambiar el «Nombre», «Recibe asientos» y «Activa». El código y el tipo no cambian después de creada.

Reglas:

- Las cuentas no se borran: se desactivan. Una cuenta inactiva no aparece al elegir cuentas, pero sigue en los libros históricos. Marque «Ver inactivas» para verlas.
- Las cuentas con la insignia «Automática» las usan los asientos automáticos: se les puede cambiar el nombre, pero no desactivarlas.
- Una cuenta con asientos no puede pasar a título.

### Categorías de gasto

En la pestaña «Categorías de gasto» elija a qué cuenta va cada categoría de los gastos y de las facturas recibidas. Sin cuenta asignada, van a Otros gastos. Un cambio se nota al volver a contabilizar el periodo.

### Contabilizar un periodo

1. En la pestaña «Asientos», elija «Desde» y «Hasta».
2. Presione «Contabilizar el periodo».
3. Revise el resultado: asientos nuevos, rehechos, anulados y sin cambios.

Puede repetirlo cuantas veces quiera: si corrigió un documento, pago o gasto, el asiento se rehace. Los asientos manuales no se tocan. Los movimientos de cartola generan asiento cuando quedan conciliados como cobro, pago, gasto o traspaso.

| Origen | Asiento que genera |
| --- | --- |
| Venta | Clientes al debe; Ventas e IVA débito al haber. La nota de crédito, al revés. |
| Compra recibida | Cuenta de la categoría (o Compras) e IVA crédito al debe; Proveedores al haber. Las reclamadas no cuentan. |
| Cobro | Banco o Caja al debe; Clientes (o Anticipos de clientes) al haber. |
| Pago | Proveedores (o Anticipos a proveedores) al debe; Banco o Caja al haber. |
| Gasto sin factura | Cuenta de la categoría al debe; Banco o Caja al haber. |
| Traspaso | De una cuenta de tesorería a otra. |

### Asiento manual

1. En «Asientos», presione «Asiento manual».
2. Elija la «Fecha» y escriba la «Glosa».
3. En cada línea, elija la cuenta y escriba el monto en «Debe» o en «Haber». Use «Agregar línea» si necesita más de dos.
4. Cuando el debe y el haber cuadran, presione «Guardar».

Para anular un asiento manual, ábralo, escriba el «Motivo para anular» y presione «Anular». Un asiento automático no se anula: se corrige su documento, pago o gasto y se vuelve a contabilizar.

### Libros y balance

En la pestaña «Libros y balance», elija el «Informe» («Libro diario», «Libro mayor», «Balance de 8 columnas» o «Estado de resultados») y las fechas. El balance indica si «Cuadra» y muestra la utilidad o pérdida del ejercicio. El botón «Excel» exporta el informe.

### Saldos de apertura

Si la empresa empieza a usar Emite DTE con el año en curso, en la pestaña «Cierres y apertura» presione «Ingresar saldos de apertura». Se abre un asiento al 1 de enero con la glosa «Saldos iniciales»: los deudores van al debe y los acreedores al haber, y la diferencia suele ir a Capital o Resultados acumulados.

### Cerrar un periodo

1. En «Cierres y apertura», elija la fecha en «Cerrar hasta» (por defecto, el último día del mes anterior).
2. Presione «Cerrar».

Antes de cerrar, el sistema contabiliza lo pendiente; si algo falla, no cierra y le dice qué corregir. Lo cerrado no se vuelve a contabilizar, no recibe asientos manuales y no se anula.

### Cierre anual

Elija el «Año» terminado y presione «Cerrar el año». El sistema lleva ingresos y gastos a Resultado del ejercicio con un asiento al 31 de diciembre, crea la apertura del año siguiente al 1 de enero y cierra hasta el 31 de diciembre.

### Reabrir

«Reabrir el último cierre» deshace solo el cierre más reciente. Si era anual, anula el asiento de cierre y la apertura del año siguiente, que se vuelven a crear al cerrar el año otra vez.

Cerrar, reabrir, el cierre anual, los saldos de apertura y los asientos manuales requieren el permiso sensible de Contabilidad (lo tienen Administrador y Contador).

## Herramientas de datos e integraciones

Estas pantallas están en «Configuración» y normalmente las usa un administrador.

### Traer desde el SII

En Configuración > Datos > «Traer desde el SII» trae lo emitido y lo recibido en el SII usando el certificado digital, sin clave tributaria.

1. Elija «Desde» y «Hasta».
2. Marque «Documentos emitidos (al historial)» y/o «Documentos recibidos de proveedores (a la bandeja de recibidos)».
3. Presione «Traer desde el SII».

El trabajo sigue aunque cierre la página, y repetirlo no duplica nada. Si el SII bloquea por demasiadas consultas, espere el tiempo que indica el mensaje y vuelva a intentar. No funciona en una instalación de certificación.

### Importar historial

En Configuración > Datos > «Importar historial» puede subir los XML (o un ZIP) de documentos emitidos en otro sistema. Presione «Revisar» y luego «Importar». Quedan como «Importado»: no se envían al SII ni usan folios. La opción «Crear productos desde las líneas» arma su catálogo a partir de esos documentos.

### Registro de cambios

Configuración > Equipo > «Registro de cambios» muestra cada cambio en catálogos y configuración, quién lo hizo y cómo estaba antes. No se edita ni se borra. Filtre por «Qué», «Acción», «Quién» y fechas, y haga clic en una fila para ver el antes y el después. Lo que pasa con un documento ante el SII está en el historial del propio documento.

### API keys y webhooks

Sirven para conectar otro sistema, como una tienda en línea o un CRM.

- **«API keys»:** presione «Nueva API key», escriba el «Sistema que la usará», marque solo los alcances necesarios y presione «Crear». La clave se muestra una sola vez. «Revocar» no se puede deshacer.
- **«Webhooks»:** presione «Nuevo webhook», escriba la URL que recibe los avisos y elija los eventos (documento emitido, aceptado, rechazado, etc.). Use «Probar» para enviar un aviso de prueba y «Ver entregas» para revisar los envíos.

### Inteligencia artificial

En Configuración > Integraciones > «Inteligencia artificial» puede guardar la clave de un proveedor de IA (se prueba antes de guardar y queda cifrada) y fijar límites de gasto mensual y diario.
