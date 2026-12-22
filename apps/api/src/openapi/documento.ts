import {
  OpenAPIRegistry,
  OpenApiGeneratorV31,
  type ResponseConfig,
  type RouteConfig,
} from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';
import { EVENTOS_WEBHOOK } from '../webhooks/webhooks.core';
import type { Ruta } from './inventario';
import * as R from './respuestas';
import { RUTAS, type DefRuta, type Etiqueta } from './rutas';

export type DocumentoOpenApi = ReturnType<OpenApiGeneratorV31['generateDocument']>;

const DESCRIPCION = `API de **Emite DTE**: emisión de documentos tributarios electrónicos (DTE) integrada con el SII.
La usan la propia interfaz web y los sistemas que emiten o consultan documentos.

**Autenticación.** Las integraciones usan \`Authorization: Bearer edte_…\`: una API key de un emisor
con alcances (\`dte:leer\`, \`dte:emitir\`, \`catalogo:leer\`, \`catalogo:escribir\`). La clave sólo ve
su emisor y completa el \`emisorId\` que falte. La interfaz usa la cookie de sesión \`emite_sesion\`.
Cada operación indica el alcance que exige; las de administración no admiten API keys de emisor.

**Errores.** Siempre \`{ "error": { "code", "message", "details"? } }\`, con códigos estables
(\`VALIDACION\`, \`NO_AUTENTICADO\`, \`SIN_PERMISO\`, \`NO_ENCONTRADO\`, \`SIN_FOLIOS\`, \`DTE_INMUTABLE\`…).

**Idempotencia.** \`POST /dtes\` y \`POST /dtes/{id}/emitir\` exigen \`Idempotency-Key\`. La misma clave
devuelve el mismo documento y la misma respuesta (header \`Idempotent-Replayed: true\`); con otro
cuerpo, 422; con una petición en curso, 409. La clave se acota al emisor y a la credencial y dura 30 días.

**Paginación.** Por cursor: \`?limit=50&cursor=…\` → \`{ data, next_cursor }\`.

**Montos** en pesos enteros. **Webhooks:** ver la sección *Webhooks* (eventos salientes firmados según
[Standard Webhooks](https://www.standardwebhooks.com)).`;

const ETIQUETAS: Array<{ name: Etiqueta; description: string }> = [
  {
    name: 'Documentos',
    description: 'Facturas, notas, guías: crear, emitir, consultar, descargar.',
  },
  {
    name: 'Representación impresa',
    description: 'PDF y HTML del documento; plantilla del emisor.',
  },
  { name: 'Envíos al SII', description: 'Sobres subidos al SII y sus respuestas.' },
  {
    name: 'Recibidos',
    description: 'DTE de proveedores: bandeja con el plazo para reclamar y acuse de recibo.',
  },
  {
    name: 'Registro de compras y ventas',
    description:
      'El RCV del SII por mes, cuadrado con lo propio, y el IVA del F29 estimado (ADR-024).',
  },
  {
    name: 'Reportes',
    description:
      'Panel de ventas y fichas de cliente y producto: agregados de lo emitido en producción (ADR-022).',
  },
  {
    name: 'Portal del SII',
    description:
      'Datos del contribuyente, respaldo del sistema gratuito y casillas de intercambio, con el certificado digital.',
  },
  { name: 'Clientes y proveedores', description: 'Catálogo de empresas del emisor.' },
  { name: 'Productos', description: 'Catálogo de productos y servicios con historial de precios.' },
  { name: 'Folios', description: 'CAF cargados y folios disponibles.' },
  { name: 'Emisores', description: 'Empresas que emiten y sus certificados.' },
  { name: 'Webhooks', description: 'Destinos de eventos salientes por emisor (sólo admin).' },
  { name: 'API keys', description: 'Credenciales de integraciones (sólo admin).' },
  { name: 'Usuarios', description: 'Personas que usan la interfaz (sólo admin).' },
  {
    name: 'Cobros y pagos',
    description:
      'Cuentas de tesorería, cobros de facturas emitidas, pagos de facturas recibidas y saldos por documento.',
  },
  {
    name: 'Bancos y conciliación',
    description:
      'Cartolas bancarias (MT940, CSV o Excel) importadas a una cuenta de tesorería y sus movimientos, para cruzarlos con cobros, pagos y gastos.',
  },
  {
    name: 'Contabilidad',
    description:
      'Plan de cuentas por empresa, cuenta de cada categoría de gasto y asientos: automáticos desde ventas, compras, cobros, pagos, gastos y traspasos, y manuales del contador (ADR-034).',
  },
  {
    name: 'Auditoría',
    description: 'Registro de cambios de catálogo y configuración con quién los hizo (sólo admin).',
  },
  { name: 'Autenticación', description: 'Sesión de la interfaz y credencial actual.' },
  {
    name: 'Puesta en marcha',
    description: 'Primer administrador con un código de un solo uso y pasos del asistente.',
  },
  {
    name: 'Inteligencia artificial',
    description:
      'Claves de los proveedores, límites de gasto y consumo de las funciones con IA (sólo admin, ADR-029).',
  },
  {
    name: 'Correo de salida',
    description:
      'Servidor SMTP de toda la instalación, configurado por un Administrador; sin él vale SMTP_* del .env.',
  },
  { name: 'Operación', description: 'Estado del servicio.' },
];

const ERRORES_COMUNES: Record<number, string> = {
  400: 'Datos inválidos (`VALIDACION`)',
  401: 'Sin credencial o credencial inválida (`NO_AUTENTICADO`)',
  403: 'Sin el alcance necesario (`SIN_PERMISO`) o emisor ajeno (`EMISOR_NO_PERMITIDO`)',
  404: 'No existe o pertenece a otro emisor (`NO_ENCONTRADO`)',
};

const ARCHIVOS = {
  pdf: { 'application/pdf': { schema: z.string().openapi({ format: 'binary' }) } },
  imagen: {
    'image/jpeg': { schema: z.string().openapi({ format: 'binary' }) },
    'image/png': { schema: z.string().openapi({ format: 'binary' }) },
    'image/webp': { schema: z.string().openapi({ format: 'binary' }) },
  },
  xml: { 'application/xml': { schema: z.string().openapi({ description: 'ISO-8859-1' }) } },
  html: { 'text/html': { schema: z.string() } },
  csv: {
    'text/csv': { schema: z.string().openapi({ description: 'UTF-8 con BOM, separado por ;' }) },
  },
} as const;

/**
 * Documento OpenAPI 3.1 a partir del inventario de rutas (método, ruta, permiso y código salen
 * del código) y de las definiciones de `rutas.ts`. Falla si una ruta no tiene definición o si
 * una definición no corresponde a ninguna ruta. Las rutas con `@FueraDeOpenApi` no entran.
 */
export function construirDocumento(todas: Ruta[], version = '0.1.0'): DocumentoOpenApi {
  const rutas = todas.filter((r) => r.documentada);
  const faltan = rutas.filter((r) => !RUTAS[r.clave]).map((r) => r.clave);
  const sobran = Object.keys(RUTAS).filter((k) => !rutas.some((r) => r.clave === k));
  if (faltan.length || sobran.length) {
    throw new Error(
      `OpenAPI desalineado con las rutas. Sin definición: ${faltan.join(', ') || '—'}. ` +
        `Definidas sin ruta: ${sobran.join(', ') || '—'}`,
    );
  }

  const registro = new OpenAPIRegistry();
  registro.registerComponent('securitySchemes', 'apiKey', {
    type: 'http',
    scheme: 'bearer',
    description: 'API key de un emisor: `edte_…`',
  });
  registro.registerComponent('securitySchemes', 'sesion', {
    type: 'apiKey',
    in: 'cookie',
    name: 'emite_sesion',
    description: 'Cookie de la interfaz (POST /auth/iniciar-sesion)',
  });
  registro.register('Error', R.ErrorApi);
  registro.register('EventoWebhook', R.EventoWebhook);

  for (const ruta of [...rutas].sort((a, b) => a.ruta.localeCompare(b.ruta))) {
    registro.registerPath(operacion(ruta, RUTAS[ruta.clave]!));
  }
  for (const evento of [...EVENTOS_WEBHOOK, 'webhook.prueba']) {
    registro.registerWebhook({
      method: 'post',
      path: evento,
      tags: ['Webhooks'],
      summary: `Evento ${evento}`,
      description:
        'POST JSON al URL registrado. Verificar `webhook-signature` (`v1,` + base64 de HMAC-SHA256 de `{webhook-id}.{webhook-timestamp}.{cuerpo}` con el secreto `whsec_…` decodificado) y responder 2xx en menos de 10 s. Reintentos durante ~28 h con el mismo `webhook-id`.',
      request: {
        headers: z.object({
          'webhook-id': z.string().uuid(),
          'webhook-timestamp': z.string().openapi({ example: '1792535815' }),
          'webhook-signature': z.string().openapi({ example: 'v1,…' }),
        }),
        body: { content: { 'application/json': { schema: R.EventoWebhook } } },
      },
      responses: { 200: { description: 'Recibido (cualquier 2xx)' } },
    });
  }

  return new OpenApiGeneratorV31(registro.definitions).generateDocument({
    openapi: '3.1.0',
    info: {
      title: 'Emite DTE',
      version,
      description: DESCRIPCION,
      license: { name: 'AGPL-3.0-only', identifier: 'AGPL-3.0-only' },
    },
    servers: [{ url: '/api/v1' }],
    tags: ETIQUETAS,
  });
}

function operacion(ruta: Ruta, def: DefRuta): RouteConfig {
  const path = ruta.ruta.replace(/:(\w+)/g, '{$1}');
  const nombres = [...ruta.ruta.matchAll(/:(\w+)/g)].map((m) => m[1]!);
  const params = nombres.length
    ? z.object(
        Object.fromEntries(
          nombres.map((n) => [n, /^(id|emisorId)$/.test(n) ? z.string().uuid() : z.string()]),
        ),
      )
    : undefined;

  const responses: Record<number, ResponseConfig> = {
    [ruta.status]: respuestaExitosa(def, ruta.status),
  };
  const errores: Record<number, string> =
    ruta.alcances === null ? { 400: ERRORES_COMUNES[400]! } : { ...ERRORES_COMUNES };
  if (def.idempotente) {
    errores[409] = 'Otra petición con la misma clave en curso (`IDEMPOTENCIA_EN_CURSO`)';
    errores[422] = 'La clave ya se usó con otra petición (`IDEMPOTENCY_KEY_REUTILIZADA`)';
  }
  for (const [status, texto] of Object.entries(def.errores ?? {})) {
    errores[Number(status)] = errores[Number(status)]
      ? `${errores[Number(status)]}; ${texto}`
      : texto;
  }
  for (const [status, texto] of Object.entries(errores)) {
    responses[Number(status)] = {
      description: texto,
      content: { 'application/json': { schema: R.ErrorApi } },
    };
  }

  return {
    method: ruta.metodo.toLowerCase() as RouteConfig['method'],
    path,
    tags: [def.etiqueta],
    summary: def.resumen,
    description: [permiso(ruta), def.descripcion].filter(Boolean).join('\n\n'),
    security: seguridad(ruta),
    request: {
      ...(params ? { params } : {}),
      ...(def.query ? { query: def.query } : {}),
      ...(def.idempotente
        ? {
            headers: z.object({
              'idempotency-key': z.string().min(1).max(255).openapi({
                description: 'Único por documento; repetirlo en cada reintento (p. ej. un UUID)',
                example: 'pedido-2026-00123',
              }),
            }),
          }
        : {}),
      ...(def.cuerpo
        ? { body: { required: true, content: { 'application/json': { schema: def.cuerpo } } } }
        : {}),
    },
    responses,
    'x-alcances': ruta.alcances ?? [],
    /** ADR-033: área y acción que pide la ruta (basta una). */
    'x-permisos': ruta.permisos ?? [],
  } as RouteConfig;
}

function respuestaExitosa(def: DefRuta, status: number): ResponseConfig {
  if (def.respuesta === 'vacia') return { description: 'Sin contenido' };
  if (typeof def.respuesta === 'string') {
    return { description: def.respuesta.toUpperCase(), content: ARCHIVOS[def.respuesta] };
  }
  return {
    description: status === 201 ? 'Creado' : status === 202 ? 'Aceptado' : 'OK',
    content: { 'application/json': { schema: def.respuesta } },
    ...(def.idempotente
      ? {
          headers: z.object({
            'idempotent-replayed': z.literal('true').optional().openapi({
              description: 'Presente cuando es la respuesta guardada de una petición anterior',
            }),
          }),
        }
      : {}),
  };
}

function permiso(ruta: Ruta): string {
  if (ruta.alcances === null) return '**Pública.**';
  if (ruta.alcances.includes('sesion')) return '**Permiso:** cualquier credencial válida.';
  if (ruta.alcances.includes('admin')) return '**Permiso:** administrador (usuario admin).';
  return `**Permiso:** ${ruta.alcances.map((a) => `\`${a}\``).join(' y ')}.`;
}

function seguridad(ruta: Ruta): RouteConfig['security'] {
  if (ruta.alcances === null) return [];
  return [{ sesion: [] }, { apiKey: [] }];
}
