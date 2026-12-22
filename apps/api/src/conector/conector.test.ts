import 'reflect-metadata';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Module, type INestApplication } from '@nestjs/common';
import { APP_GUARD, NestFactory, Reflector } from '@nestjs/core';
import type { NextFunction, Request, Response } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AutenticacionGuard } from '../auth/auth.guard';
import { AuthService } from '../auth/auth.service';
import { conContexto, type Principal } from '../auth/contexto';
import { ConfigService } from '../comun/config.service';
import { cargarConfig } from '../config';
import { ConectorController, reescribirUbicacion } from './conector.controller';
import { concesionDeUsuario } from '../auth/permisos';

// vitest (esbuild) no emite los tipos de los constructores: se declaran para la inyección de Nest.
Reflect.defineMetadata('design:paramtypes', [ConfigService], ConectorController);
Reflect.defineMetadata(
  'design:paramtypes',
  [Reflector, AuthService, ConfigService],
  AutenticacionGuard,
);

function usuario(rol: 'admin' | 'emisor'): Principal {
  return {
    tipo: 'usuario',
    id: 'u1',
    email: `${rol}@prueba.test`,
    nombre: 'Prueba',
    rol,
    sesionId: 's1',
    debeCambiarClave: false,
    concesion: concesionDeUsuario(rol, null),
    emisores: null,
  };
}

const SESIONES: Record<string, Principal> = { admin: usuario('admin'), emisor: usuario('emisor') };

interface Recibida {
  method: string;
  url: string;
  headers: IncomingHttpHeaders;
  cuerpo: Buffer;
}

/** Doble del conector: guarda lo que recibe y responde según la ruta. */
const IMAGEN = Buffer.from(Array.from({ length: 2048 }, (_, i) => (i * 37) % 256));
let recibidas: Recibida[] = [];
const doble: Server = createServer((req, res) => {
  const partes: Buffer[] = [];
  req.on('data', (p: Buffer) => partes.push(p));
  req.on('end', () => {
    recibidas.push({
      method: req.method!,
      url: req.url!,
      headers: req.headers,
      cuerpo: Buffer.concat(partes),
    });
    if (req.url!.startsWith('/panel/imagen/')) {
      res.writeHead(200, { 'content-type': 'image/webp', 'cache-control': 'no-store' });
      res.end(IMAGEN);
    } else if (req.method === 'POST' && req.url === '/panel/productos/decidir') {
      res.writeHead(303, { location: '../productos?ok=1', 'set-cookie': 'x=1' });
      res.end();
    } else if (req.url === '/panel/absoluta') {
      res.writeHead(302, { location: `${urlDoble}/panel/estado?a=1` });
      res.end();
    } else {
      res.writeHead(201, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'content-security-policy': "frame-ancestors 'self'",
      });
      res.end('<h1>Panel</h1>');
    }
  });
});
let urlDoble = '';

const valores = { ...cargarConfig({}), CONECTOR_URL: undefined as string | undefined };
const auth = {
  autenticarSesion: async (token: string) => SESIONES[token] ?? null,
  autenticarBearer: async () => null,
};

@Module({
  controllers: [ConectorController],
  providers: [
    { provide: ConfigService, useValue: { valores } },
    { provide: AuthService, useValue: auth },
    { provide: APP_GUARD, useClass: AutenticacionGuard },
  ],
})
class ModuloPrueba {}

let app: INestApplication;
let api = '';

beforeAll(async () => {
  await new Promise<void>((listo) => doble.listen(0, '127.0.0.1', listo));
  urlDoble = `http://127.0.0.1:${(doble.address() as AddressInfo).port}`;
  // Igual que main.ts: body parser con rawBody, contexto por petición y prefijo global.
  app = await NestFactory.create(ModuloPrueba, { bodyParser: true, rawBody: true, logger: false });
  app.use((_req: Request, _res: Response, next: NextFunction) => conContexto({}, next));
  app.setGlobalPrefix('api/v1');
  await app.listen(0, '127.0.0.1');
  api = `http://127.0.0.1:${((app.getHttpServer() as Server).address() as AddressInfo).port}`;
});

afterAll(async () => {
  await app.close();
  await new Promise((listo) => doble.close(listo));
});

beforeEach(() => {
  recibidas = [];
  valores.CONECTOR_URL = urlDoble;
});

function pedir(ruta: string, sesion?: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (sesion) headers.set('cookie', `emite_sesion=${sesion}; otra=1`);
  return fetch(`${api}/api/v1/conector${ruta}`, { redirect: 'manual', ...init, headers });
}

describe('sección «Conector»: reenvío al panel', () => {
  it('reenvía el GET con quién mira y el host del navegador, sin la cookie', async () => {
    const r = await pedir('/panel/?q=x', 'admin', { headers: { accept: 'text/html' } });
    expect(r.status).toBe(201);
    expect(await r.text()).toBe('<h1>Panel</h1>');
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('content-security-policy')).toBe("frame-ancestors 'self'");
    const [llegada] = recibidas;
    expect(llegada).toMatchObject({ method: 'GET', url: '/panel/?q=x' });
    expect(llegada!.headers['x-emite-usuario']).toBe('admin@prueba.test');
    expect(llegada!.headers['x-forwarded-host']).toBe(new URL(api).host);
    expect(llegada!.headers.accept).toBe('text/html');
    expect(llegada!.headers.cookie).toBeUndefined();
    expect(llegada!.headers.authorization).toBeUndefined();
  });

  it('sin sesión responde 401 y con rol emisor 403, sin llegar al conector', async () => {
    expect((await pedir('/panel/')).status).toBe(401);
    expect((await pedir('/panel/', 'emisor')).status).toBe(403);
    expect(recibidas).toHaveLength(0);
  });

  it('un POST urlencoded llega intacto y el 303 vuelve con su Location relativa', async () => {
    const cuerpo = 'sku=AB-1&decision=web&nota=%C3%B1and%C3%BA+%26+m%C3%A1s';
    const r = await pedir('/panel/productos/decidir', 'admin', {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        origin: api,
      },
      body: cuerpo,
    });
    expect(r.status).toBe(303);
    expect(r.headers.get('location')).toBe('../productos?ok=1');
    expect(r.headers.get('set-cookie')).toBeNull();
    const [llegada] = recibidas;
    expect(llegada!.cuerpo.toString()).toBe(cuerpo);
    expect(llegada!.headers['content-type']).toBe('application/x-www-form-urlencoded');
    expect(llegada!.headers.origin).toBe(api);
  });

  it('un POST JSON y uno de otro tipo de contenido también pasan byte a byte', async () => {
    const json = '{ "sku": "AB-1",  "valor": 1 }';
    await pedir('/panel/accion', 'admin', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: api },
      body: json,
    });
    await pedir('/panel/accion', 'admin', {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream', origin: api },
      body: IMAGEN,
    });
    expect(recibidas[0]!.cuerpo.toString()).toBe(json);
    expect(recibidas[1]!.cuerpo.equals(IMAGEN)).toBe(true);
  });

  it('un POST desde otro origen lo rechaza el núcleo antes del conector', async () => {
    const r = await pedir('/panel/accion', 'admin', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://otro.test' },
      body: '{}',
    });
    expect(r.status).toBe(403);
    expect(recibidas).toHaveLength(0);
  });

  it('devuelve una imagen binaria byte a byte', async () => {
    const r = await pedir('/panel/imagen/AB-1', 'admin');
    expect(r.headers.get('content-type')).toBe('image/webp');
    expect(Buffer.from(await r.arrayBuffer()).equals(IMAGEN)).toBe(true);
  });

  it('HEAD pasa como HEAD y sin cuerpo', async () => {
    const r = await pedir('/panel/', 'admin', { method: 'HEAD' });
    expect(r.status).toBe(201);
    expect(recibidas[0]!.method).toBe('HEAD');
  });

  it('una Location absoluta con el host interno se lleva al prefijo del núcleo', async () => {
    const r = await pedir('/panel/absoluta', 'admin');
    expect(r.status).toBe(302);
    expect(r.headers.get('location')).toBe('/api/v1/conector/panel/estado?a=1');
    expect(reescribirUbicacion('https://otro.test/x', 'http://conector:8080')).toBe(
      'https://otro.test/x',
    );
    expect(reescribirUbicacion('http://conector:8080/base/p?q', 'http://conector:8080/base')).toBe(
      '/api/v1/conector/p?q',
    );
  });

  it('sin CONECTOR_URL la ruta no existe', async () => {
    valores.CONECTOR_URL = undefined;
    const r = await pedir('/panel/', 'admin');
    expect(r.status).toBe(404);
    expect(recibidas).toHaveLength(0);
  });

  it('si el conector no responde, 502 con un mensaje en español', async () => {
    valores.CONECTOR_URL = 'http://127.0.0.1:9';
    const r = await pedir('/panel/', 'admin');
    expect(r.status).toBe(502);
    expect(await r.json()).toEqual({
      error: { code: 'CONECTOR_NO_RESPONDE', message: 'El conector no responde' },
    });
  });
});
