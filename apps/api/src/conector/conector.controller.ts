import { Controller, Get, Head, NotFoundException, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Readable } from 'node:stream';
import type { ReadableStream as StreamWeb } from 'node:stream/web';
import { principalActual } from '../auth/contexto';
import { ConfigService } from '../comun/config.service';
import { FueraDeOpenApi } from '../openapi/inventario';
import { Permiso } from '../auth/decoradores';
import { exigirTodo } from '../auth/escalada';

/** Prefijo bajo el que el navegador ve al conector. */
export const PREFIJO_CONECTOR = '/api/v1/conector';
const ESPERA_MS = 30_000;
/** Un cuerpo que el body parser no leyó (otro tipo de contenido) se junta hasta este tamaño. */
const MAXIMO_CUERPO = 10 * 1024 * 1024;

/** Del navegador al conector pasa sólo esto; nunca `Cookie` ni `Authorization`. */
const HACIA_CONECTOR = new Set(['accept', 'accept-language', 'content-type', 'origin', 'referer']);
/** Del conector al navegador pasa todo menos la sesión y las cabeceras de conexión. */
const NO_HACIA_NAVEGADOR = new Set([
  'set-cookie',
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

/**
 * Sección «Conector» (ADR-031): reenvía `/api/v1/conector/*` al panel que sirve el conector en la
 * red interna (`CONECTOR_URL`). El núcleo no sabe qué hay detrás (ADR-012): sólo exige `admin`
 * (sin `@Alcance`), agrega quién mira (`X-Emite-Usuario`) y el host que vio el navegador
 * (`X-Forwarded-Host`, con el que el conector valida el `Origin` de sus formularios).
 */
@Controller('conector')
@FueraDeOpenApi()
export class ConectorController {
  constructor(private readonly config: ConfigService) {}

  @Head('*')
  @Permiso('administracion:ver')
  cabeceras(@Req() req: Request, @Res() res: Response): Promise<void> {
    return this.reenviar(req, res);
  }

  @Get('*')
  @Permiso('administracion:ver')
  leer(@Req() req: Request, @Res() res: Response): Promise<void> {
    return this.reenviar(req, res);
  }

  @Post('*')
  @Permiso('administracion:modificar')
  enviar(@Req() req: Request, @Res() res: Response): Promise<void> {
    return this.reenviar(req, res);
  }

  private async reenviar(req: Request, res: Response): Promise<void> {
    // El conector es de toda la instalación: sólo un Administrador que ve todas las empresas.
    exigirTodo();
    const base = this.config.valores.CONECTOR_URL?.replace(/\/+$/, '');
    if (!base) {
      throw new NotFoundException({
        error: { code: 'NO_ENCONTRADO', message: 'No hay conector configurado' },
      });
    }
    const relativa = req.originalUrl.slice(
      req.originalUrl.indexOf(PREFIJO_CONECTOR) + PREFIJO_CONECTOR.length,
    );
    const destino = base + (relativa.startsWith('/') ? relativa : `/${relativa}`);

    const cuerpo = req.method === 'POST' ? await cuerpoDe(req) : undefined;
    let respuesta: globalThis.Response;
    try {
      respuesta = await fetch(destino, {
        method: req.method,
        headers: cabecerasHaciaConector(req),
        body: cuerpo,
        redirect: 'manual',
        signal: AbortSignal.timeout(ESPERA_MS),
      });
    } catch (error) {
      console.error(
        JSON.stringify({
          nivel: 'error',
          msg: 'conector sin respuesta',
          destino,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
      res.status(502).json({
        error: { code: 'CONECTOR_NO_RESPONDE', message: 'El conector no responde' },
      });
      return;
    }

    res.status(respuesta.status);
    respuesta.headers.forEach((valor, nombre) => {
      if (NO_HACIA_NAVEGADOR.has(nombre)) return;
      res.setHeader(nombre, nombre === 'location' ? reescribirUbicacion(valor, base) : valor);
    });
    if (!respuesta.body || req.method === 'HEAD') {
      res.end();
      return;
    }
    Readable.fromWeb(respuesta.body as StreamWeb)
      .on('error', () => res.destroy())
      .pipe(res);
  }
}

function cabecerasHaciaConector(req: Request): Record<string, string> {
  const salida: Record<string, string> = {};
  for (const [nombre, valor] of Object.entries(req.headers)) {
    if (valor === undefined) continue;
    if (HACIA_CONECTOR.has(nombre) || nombre.startsWith('sec-fetch-')) {
      salida[nombre] = Array.isArray(valor) ? valor.join(', ') : valor;
    }
  }
  const p = principalActual();
  salida['x-emite-usuario'] = p?.tipo === 'usuario' ? p.email : 'API_KEY_ADMIN';
  // Detrás de cloudflared o Caddy el host original llega en X-Forwarded-Host (el guard lo acepta).
  const host = [req.headers['x-forwarded-host']].flat()[0] ?? req.headers.host;
  if (host) salida['x-forwarded-host'] = host.split(',')[0]!.trim();
  salida['x-forwarded-proto'] = req.protocol;
  // Sin compresión: así content-length y el cuerpo llegan al navegador tal como salieron.
  salida['accept-encoding'] = 'identity';
  return salida;
}

/**
 * El cuerpo original, byte a byte. JSON y urlencoded ya los leyó el body parser global, que guarda
 * el original en `rawBody` (`rawBody: true` en main.ts); otro tipo de contenido sigue en el stream.
 */
async function cuerpoDe(req: Request): Promise<Buffer | undefined> {
  const crudo = (req as Request & { rawBody?: Buffer }).rawBody;
  if (crudo) return crudo;
  if ((req as Request & { _body?: boolean })._body) {
    throw new Error('El body parser leyó el cuerpo sin guardar rawBody');
  }
  if (req.readableEnded) return undefined;
  const partes: Buffer[] = [];
  let total = 0;
  for await (const parte of req as AsyncIterable<Buffer>) {
    total += parte.length;
    if (total > MAXIMO_CUERPO) throw new Error('Cuerpo demasiado grande para el conector');
    partes.push(parte);
  }
  return partes.length ? Buffer.concat(partes) : undefined;
}

/** Una `Location` absoluta con el host interno del conector se lleva al prefijo del núcleo. */
export function reescribirUbicacion(ubicacion: string, base: string): string {
  if (!/^https?:\/\//i.test(ubicacion)) return ubicacion;
  const url = new URL(ubicacion);
  const interno = new URL(base);
  if (url.origin !== interno.origin) return ubicacion;
  const raiz = interno.pathname.replace(/\/+$/, '');
  const camino = url.pathname.startsWith(raiz) ? url.pathname.slice(raiz.length) : url.pathname;
  return PREFIJO_CONECTOR + camino + url.search + url.hash;
}
