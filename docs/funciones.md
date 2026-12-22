# Emite DTE: qué puede hacer

Emite DTE es un sistema libre para que una pyme chilena facture electrónicamente directo con el
SII y lleve el resto de su gestión en el mismo lugar: compras, inventario, cobros, bancos y
contabilidad. Se instala en un servidor propio, sin cuotas por documento y con los XML firmados en
su base de datos.

Esta página resume las funciones. Para el paso a paso de cada pantalla, vea la
[guía de usuario](guia-de-usuario.md); para instalarlo, el [README](../README.md).

![Inicio con lo pendiente del día, alertas y el mes en curso](capturas/inicio.jpg)

## Facturación electrónica

- Factura (33), factura exenta (34), guía de despacho (52), nota de débito (56) y nota de crédito
  (61), con borradores y emisión guiada.
- Timbre, firma y envío al SII con seguimiento del estado y reintentos solos.
- Folios (CAF) pedidos al SII desde la misma aplicación, con aviso cuando se acaban o vencen.
- PDF original y cedible con el timbre electrónico, en carta u oficio, con plantilla editable.
- Envío automático del XML y el PDF al cliente cuando el SII acepta.
- Cotizaciones que se convierten en factura, completas o por partes.

## Compras

- Recepción de las facturas de proveedores por correo, con verificación de firma y timbre.
- Aceptación o reclamo ante el SII dentro del plazo, de a una o varias a la vez.
- Órdenes de compra con recepción parcial que actualiza el stock.
- Importaciones: DIN, gastos y costeo real por producto.

## Inventario

- Productos con stock a costo promedio, kardex y ajustes con motivo.
- Lista de productos por reponer que arma la orden de compra.

## Finanzas y bancos

- Cuentas por cobrar y por pagar, con abonos, antigüedad de saldos y recordatorios de cobro.
- Gastos sin factura electrónica, como arriendos, sueldos u honorarios.
- Importación de cartolas: Santander, Banco de Chile, MT940, Excel con clave y cualquier otro
  banco eligiendo las columnas una vez.
- Conciliación con sugerencias: cada movimiento propone la factura, el pago o el gasto que le
  corresponde, y aprende de lo que usted confirma.
- Registro de Compras y Ventas comparado con el del SII, IVA del F29 estimado y flujo de caja.

## Contabilidad

- Plan de cuentas base para pymes, que cada empresa puede ampliar y modificar.
- Asientos automáticos desde ventas, compras, cobros, pagos y gastos.
- Libro diario, libro mayor, balance de 8 columnas y estado de resultados, exportables a Excel.
- Cierre de periodo, cierre anual y saldos de apertura.

## Equipo y control

- Varias empresas en una misma instalación.
- Usuarios con roles por área (ver, crear, modificar y acciones sensibles) y por empresa.
- Registro de cambios que no se edita ni se borra.

## Integraciones

- API REST documentada, con claves de acceso por sistema y webhooks firmados.
- Importación del historial emitido en otro sistema y descarga de lo emitido y recibido en el SII.

## Lo que todavía no hace

- Boletas electrónicas (39 y 41).
- Versión alojada: cada empresa lo instala en su propio servidor.

El detalle de lo probado y lo pendiente está en la sección «Estado» del [README](../README.md).
