# Roadmap

Estado resumido del proyecto. Lo que está probado y lo que no, en el [README](README.md).

## Hecho

- **Núcleo DTE**: construcción del XML, totales, timbre, firma, sobres y envío al SII con cola,
  reintentos y seguimiento del estado por documento.
- **Tipos**: factura (33), factura exenta (34), guía de despacho (52), nota de débito (56) y nota
  de crédito (61), aceptados en certificación y en uso en producción.
- **Folios**: carga de CAF, solicitud, consulta y anulación en el SII; continuidad de folios y
  avisos de vencimiento.
- **Documentos impresos**: PDF original y cedible, carta y oficio, plantillas configurables.
- **Intercambio**: correo al receptor, recepción por IMAP con acuse, aceptación y reclamo.
- **Negocio**: clientes, productos, cotizaciones, órdenes de compra, inventario a costo promedio,
  importaciones con costeo, Registro de Compras y Ventas con IVA estimado, panel de ventas.
- **Historial**: importación desde otro sistema y desde el sistema gratuito del SII.
- **Integración**: API REST con OpenAPI, API keys con alcances, webhooks firmados, conector para
  sistemas externos como proceso aparte.
- **Operación**: usuarios y roles, puesta en marcha desde el navegador, despliegue con Docker
  Compose, respaldos con aviso de falla.

## Pendiente

- Boletas electrónicas (39 y 41).
- Respuesta comercial firmada al proveedor y registro de las respuestas de los clientes.
- Cobros, pagos y gastos sin DTE: una contabilidad simplificada de ingresos y egresos.
- Asistente de certificación para empresas que parten de cero ante el SII.
- Documentos de exportación (110, 111, 112) y factura de compra (46).

## Cómo proponer cambios

Abra un issue con el caso de uso. Los cambios de arquitectura se registran como ADR en
[docs/09-decisiones-adr.md](docs/09-decisiones-adr.md).
