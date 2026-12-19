import type { Type } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Express, Request, Response } from 'express';
import { join } from 'node:path';
import { getAbsoluteFSPath } from 'swagger-ui-dist';
import { construirDocumento } from './documento';
import { controladoresDe, inventario } from './inventario';

const PAGINA = `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Emite DTE · API</title>
    <link rel="stylesheet" href="/api/v1/docs/swagger-ui.css" />
    <style>body { margin: 0; } .swagger-ui .topbar { display: none; }</style>
  </head>
  <body>
    <div id="swagger-ui"></div>
    <script src="/api/v1/docs/swagger-ui-bundle.js"></script>
    <script src="/api/v1/docs/inicio.js"></script>
  </body>
</html>
`;

// La sesión de la interfaz viaja sola (mismo origen); con «Authorize» se prueba una API key.
const INICIO = `window.ui = SwaggerUIBundle({
  url: '/api/v1/openapi.json',
  dom_id: '#swagger-ui',
  deepLinking: true,
  docExpansion: 'none',
  persistAuthorization: false,
});
`;

/**
 * Publica `GET /api/v1/openapi.json` y la documentación navegable en `/api/v1/docs` (Swagger UI
 * servido desde node_modules, sin CDN). Son rutas de Express fuera de Nest: públicas, no pasan por
 * el guard ni aparecen en el inventario. El documento se arma al arrancar: si una ruta no tiene
 * definición, la API no arranca (lo mismo detecta `openapi.test.ts` antes).
 */
export function servirOpenApi(app: NestExpressApplication, modulo: Type, version: string): void {
  const documento = construirDocumento(inventario(controladoresDe(modulo)), version);
  const json = JSON.stringify(documento);
  const http = app.getHttpAdapter().getInstance() as Express;

  http.get('/api/v1/openapi.json', (_req: Request, res: Response) => {
    res.type('application/json').send(json);
  });
  http.get(['/api/v1/docs', '/api/v1/docs/'], (_req: Request, res: Response) => {
    res.type('text/html').send(PAGINA);
  });
  http.get('/api/v1/docs/inicio.js', (_req: Request, res: Response) => {
    res.type('application/javascript').send(INICIO);
  });
  // Sólo los dos archivos que usa la página: el paquete trae además una demo que carga Petstore.
  const dist = getAbsoluteFSPath();
  for (const archivo of ['swagger-ui.css', 'swagger-ui-bundle.js']) {
    http.get(`/api/v1/docs/${archivo}`, (_req: Request, res: Response) => {
      res.sendFile(join(dist, archivo), { maxAge: '1d' });
    });
  }
}
