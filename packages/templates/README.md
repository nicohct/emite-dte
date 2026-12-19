# Plantillas de documentos

Plantillas HTML/CSS que el worker rellena con los datos del XML y manda a Gotenberg para obtener el
PDF. Reglas y elementos obligatorios del SII en `docs/06-documentos-impresos.md`.

- `src/base.css`: reglas de impresión comunes (`@page` carta/oficio, recuadro rojo, timbre).
- `src/factura.html`: 33, 34, 56, 61 (cambian título y bloques).
- `src/guia.html`: 52.
- `src/boleta.html`: 39, 41.

Los bloques marcados `data-sii="obligatorio"` no pueden faltar en una plantilla personalizada;
el validador de plantillas (fase 2) los comprueba antes de aceptarla.
