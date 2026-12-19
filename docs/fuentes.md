# Fuentes consultadas

## Oficiales (SII y ChileAtiende)

- Proceso de certificación, etapas y declaración de cumplimiento: https://www.sii.cl/servicios_online/1039-proceso_certificacion-1184.html
- Ambiente de certificación (Maullin), opciones del postulante: https://www.sii.cl/factura_electronica/factura_mercado/menu_certificacion.html
- Menú de facturación electrónica en Maullin: https://maullin.sii.cl/dte/menu.html
- Inscripción de un sistema de facturación electrónica (requisitos): https://www.chileatiende.gob.cl/fichas/3007-inscripcion-de-un-sistema-de-facturacion-electronica
- Solicitud de folios electrónicos y timbraje: https://www.chileatiende.gob.cl/fichas/3217-solicitud-de-folios-electronicos-y-timbraje-de-documentos
- Instructivo técnico de emisión (formato DTE, TED): https://www.sii.cl/factura_electronica/factura_mercado/instructivo_emision.pdf
- Manual de muestras impresas: https://www.sii.cl/factura_electronica/manual_muestras_impresas.pdf
- Manual del ambiente de certificación (antiguo; menciona IECV en el set de pruebas): https://www.sii.cl/servicios_online/docs/manual_certificacion.pdf
- Instrucciones para construir el set de pruebas: https://www.sii.cl/servicios_online/docs/inst_set_pruebas.pdf
- FAQ timbre electrónico PDF417: https://www.sii.cl/preguntas_frecuentes/factura_electronica/001_003_0537.htm

## Modalidades y cambio de software

- FAQ SII: cambiar de proveedor de software no requiere nueva certificación: https://www.sii.cl/preguntas_frecuentes/factura_electronica/001_003_6485.htm
- SII: sistemas de facturación disponibles (gratuito vs mercado): https://www.sii.cl/factura_electronica/como_fact_elect.htm
- SII: procedimiento de postulación, certificación y autorización: https://www.sii.cl/factura_electronica/factura_mercado/proc_postulacion.htm
- ChileAtiende: emisión de DTE con el sistema gratuito del SII: https://www.chileatiende.gob.cl/fichas/13505-emision-de-documentos-tributarios-electronicos-dte-sistema-de-facturacion-gratuito-del-sii
- LibreDTE: el SII autoriza a la empresa, no al software: https://www.libredte.cl/blog/2024-01-05-sii-certifica-o-autoriza-a-los-software-de-facturacion
- Manual de un proveedor para actualizar el nombre del software en el SII (Orion ERP): https://orionerp.cl/web/content/65756?download=true
- BaseAPI, ejemplo de intermediario que opera con RUT y clave sobre el sistema gratuito: https://baseapi.cl/api-sii · https://baseapi.cl/blog/factura-electronica-chile-guia-completa-2026
- Datos de un contribuyente por RUT (ADR-027). SimpleAPI-RUT: https://www.simpleapi.cl/Productos/SimpleAPI-RUT · https://www.simpleapi.cl/Precios · https://documentacion.simpleapi.cl (carpeta «RUT»). Descartados: API Gateway (https://apigateway.cl/products/sii/contribuyentes), Khipu Tax Situation (https://docs.khipu.com/en/apis/v1/cl/services/sii.cl/openapi/other/taxsituation) y el scraper de Apify (https://apify.com/scrapers_lat/sii-chile-taxpayer-scraper). Agente: búsqueda web de la API de Claude (https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool, US$10 por 1.000 búsquedas); comparadas: Serper (https://serper.dev), Brave Search API (https://brave.com/search/api/), SerpApi (https://serpapi.com/pricing), Google Custom Search, cerrada a clientes nuevos (https://developers.google.com/custom-search/v1/overview)

## Bibliotecas

- `@devlas/dte-sii` (Node, MIT): https://github.com/devlas-cl/dte-sii
  - Incidente API boletas 5-oct-2026 y reintentos: https://github.com/devlas-cl/dte-sii/pull/23
- LibreDTE lib-core (PHP, AGPL): https://github.com/LibreDTE/libredte-lib-core · docs: https://core.libredte.cl/docs/lib/instalacion
- LibreDTE dispatcher (puente a otros lenguajes): https://github.com/LibreDTE/libredte-lib-core-dispatcher
- Ejemplo de emisor de boletas con LibreDTE: https://github.com/josejaratecnored-blip/emisor-boletas-libredte

## Guías técnicas de terceros (contrastar con el SII)

- Guía de integración boleta/factura 2026 (hosts, firma SHA1, errores comunes): https://www.blackend.dev/blog/integracion-boleta-electronica-sii-guia-tecnica
- Certificación paso a paso (6 etapas): https://pcreballing.cl/blog/certificacion-facturacion-electronica-sii-paso-a-paso
- Certificación (Simplo): https://simplo.cl/herramientas/facturacion-electronica/guias/certificacion-sii-facturacion-electronica/
- Certificación (Timbra): https://timbra.cl/blog/certificacion-sii-paso-a-paso
- Validez y antigüedad del CAF (Laudus, no confirmado oficialmente): https://laudus.cl/contenidos/contabilidad-sii/validez-del-timbraje-electronico-caf/
- Solicitar folios desde el SII (LibreDTE): https://www.libredte.cl/docs/procesos-sii/solicitar-folios-desde-la-pagina-del-sii
- Generar timbre PDF417 (SimpleAPI): https://www.simpleapi.cl/Tutoriales/GenerarTimbrePDF417
- Cambios 2026 (Cintax; sin citar resoluciones): https://cintax.cl/2026/06/23/facturacion-electronica-2026-cambios-sii/
- Checklist DTE 2026 (Codigonext): https://www.codigonext.com/recursos/factura-electronica-chile-requisitos-sii-2026/

## Proveedores de IA (ADR-027, ADR-029)

- Precios de Claude (tokens, caché y búsqueda web): https://docs.anthropic.com/en/docs/about-claude/pricing
- Claves de API de Anthropic: https://console.anthropic.com/settings/keys · OpenAI: https://platform.openai.com/api-keys · Google AI Studio: https://aistudio.google.com/apikey

## Proveedores intermediarios (plan B)

- OpenFactura precios: https://www.openfactura.cl/factura-electronica/precios/ · Haulmer partners: https://www.haulmer.com/partners/precios · API: https://www.haulmer.dev/factura-electronica
- SimpleAPI: https://www.simpleapi.cl/ · precios: https://www.simpleapi.cl/Precios · certificación de contribuyentes: https://www.simpleapi.cl/Certificacion
- Comparativa de software (Minimal Consulting): https://www.minimalconsulting.com/blog/mejor-software-facturacion-electronica-chile-sii
