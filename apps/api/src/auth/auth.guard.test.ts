import { HttpException, type ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import type { ConfigService } from '../comun/config.service';
import { AutenticacionGuard } from './auth.guard';
import type { AuthService } from './auth.service';
import {
  conContexto,
  exigirEmisor,
  principalActual,
  type Alcance,
  type Principal,
} from './contexto';

const EMISOR_A = '00000000-0000-0000-0000-00000000000a';
const EMISOR_B = '00000000-0000-0000-0000-00000000000b';

const PRINCIPALES: Record<string, Principal> = {
  'Bearer clave-a': {
    tipo: 'api_key',
    id: 'k1',
    emisorId: EMISOR_A,
    nombre: 'Prueba',
    alcances: ['dte:leer', 'dte:emitir'],
  },
  'Bearer admin': { tipo: 'admin' },
};

function usuario(rol: 'admin' | 'emisor' | 'consulta', debeCambiarClave = false): Principal {
  return {
    tipo: 'usuario',
    id: 'u1',
    email: 'ana@prueba.test',
    nombre: 'Ana',
    rol,
    sesionId: 's1',
    debeCambiarClave,
  };
}

interface Peticion {
  method?: string;
  authorization?: string;
  cookie?: string;
  origin?: string;
  params?: Record<string, string>;
  query?: Record<string, unknown>;
  body?: unknown;
}

function preparar(opciones: { publico?: boolean; alcances?: Alcance[]; sesion?: Principal }) {
  const auth = {
    autenticarBearer: async (token: string) => PRINCIPALES[`Bearer ${token}`] ?? null,
    autenticarSesion: async (token: string) =>
      token === 'buena' ? (opciones.sesion ?? null) : null,
  } as unknown as AuthService;
  const reflector = {
    getAllAndOverride: (clave: string) =>
      clave === 'publico' ? opciones.publico : opciones.alcances,
  } as unknown as Reflector;
  const config = { valores: { PUBLIC_URL: undefined } } as unknown as ConfigService;
  return new AutenticacionGuard(reflector, auth, config);
}

async function probar(
  guard: AutenticacionGuard,
  p: Peticion,
): Promise<{
  codigo: string | null;
  req: Required<Pick<Peticion, 'query'>> & Peticion;
  principal?: Principal;
}> {
  const req = {
    method: p.method ?? 'GET',
    headers: {
      host: 'localhost:3000',
      ...(p.authorization ? { authorization: p.authorization } : {}),
      ...(p.cookie ? { cookie: p.cookie } : {}),
      ...(p.origin ? { origin: p.origin } : {}),
    },
    params: p.params ?? {},
    query: p.query ?? {},
    body: p.body,
    ip: '127.0.0.1',
  };
  const ctx = {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
  return conContexto({}, async () => {
    try {
      await guard.canActivate(ctx);
      return { codigo: null, req: req as never, principal: principalActual() };
    } catch (error) {
      if (!(error instanceof HttpException)) throw error;
      const cuerpo = error.getResponse() as { error: { code: string } };
      return { codigo: cuerpo.error.code, req: req as never };
    }
  });
}

describe('AutenticacionGuard', () => {
  it('deja pasar rutas públicas sin credencial', async () => {
    expect((await probar(preparar({ publico: true }), {})).codigo).toBeNull();
  });

  it('sin credencial o con una inválida responde 401, y un Bearer malo no cae a la cookie', async () => {
    const g = preparar({ alcances: ['dte:leer'], sesion: usuario('admin') });
    expect((await probar(g, {})).codigo).toBe('NO_AUTENTICADO');
    expect((await probar(g, { cookie: 'emite_sesion=mala' })).codigo).toBe('NO_AUTENTICADO');
    expect(
      (await probar(g, { authorization: 'Bearer otra', cookie: 'emite_sesion=buena' })).codigo,
    ).toBe('NO_AUTENTICADO');
    expect((await probar(g, { cookie: 'emite_sesion=buena' })).codigo).toBeNull();
  });

  it('una ruta sin @Alcance exige admin', async () => {
    const g = (rol: 'admin' | 'emisor') => preparar({ sesion: usuario(rol) });
    expect((await probar(g('emisor'), { cookie: 'emite_sesion=buena' })).codigo).toBe(
      'SIN_PERMISO',
    );
    expect((await probar(g('admin'), { cookie: 'emite_sesion=buena' })).codigo).toBeNull();
    expect((await probar(g('emisor'), { authorization: 'Bearer admin' })).codigo).toBeNull();
    expect((await probar(g('emisor'), { authorization: 'Bearer clave-a' })).codigo).toBe(
      'SIN_PERMISO',
    );
  });

  it('aplica los alcances del rol', async () => {
    const cookie = 'emite_sesion=buena';
    const consulta = preparar({ alcances: ['dte:emitir'], sesion: usuario('consulta') });
    expect((await probar(consulta, { cookie, method: 'POST' })).codigo).toBe('SIN_PERMISO');
    const lectura = preparar({ alcances: ['dte:leer'], sesion: usuario('consulta') });
    expect((await probar(lectura, { cookie })).codigo).toBeNull();
  });

  it('con contraseña temporal sólo permite las rutas de sesión', async () => {
    const sesion = usuario('admin', true);
    const cookie = 'emite_sesion=buena';
    expect((await probar(preparar({ alcances: ['dte:leer'], sesion }), { cookie })).codigo).toBe(
      'CAMBIAR_CLAVE',
    );
    expect(
      (await probar(preparar({ alcances: ['sesion'], sesion }), { cookie })).codigo,
    ).toBeNull();
  });

  it('rechaza escrituras con cookie desde otro origen', async () => {
    const g = preparar({ alcances: ['dte:emitir'], sesion: usuario('emisor') });
    const base = { cookie: 'emite_sesion=buena', method: 'POST' };
    expect((await probar(g, { ...base, origin: 'https://malo.test' })).codigo).toBe(
      'ORIGEN_INVALIDO',
    );
    expect((await probar(g, { ...base, origin: 'http://localhost:3000' })).codigo).toBeNull();
    expect(
      (await probar(g, { ...base, method: 'GET', origin: 'https://malo.test' })).codigo,
    ).toBeNull();
  });

  it('acota una API key a su emisor en la ruta, el query y el cuerpo', async () => {
    const g = preparar({ alcances: ['dte:emitir'] });
    const clave = { authorization: 'Bearer clave-a' };
    expect((await probar(g, { ...clave, params: { emisorId: EMISOR_B } })).codigo).toBe(
      'NO_ENCONTRADO',
    );
    expect((await probar(g, { ...clave, query: { emisorId: EMISOR_B } })).codigo).toBe(
      'EMISOR_NO_PERMITIDO',
    );
    expect(
      (await probar(g, { ...clave, method: 'POST', body: { emisorId: EMISOR_B } })).codigo,
    ).toBe('EMISOR_NO_PERMITIDO');

    const completo = await probar(g, { ...clave, method: 'POST', body: { tipoDte: 33 } });
    expect(completo.codigo).toBeNull();
    expect(completo.req.query.emisorId).toBe(EMISOR_A);
    expect(completo.req.body).toEqual({ tipoDte: 33, emisorId: EMISOR_A });
  });
});

describe('exigirEmisor', () => {
  it('sólo restringe a las API keys, y fuera de una petición no restringe', async () => {
    expect(() => exigirEmisor(EMISOR_B)).not.toThrow();
    await conContexto({ principal: PRINCIPALES['Bearer clave-a'] }, async () => {
      expect(() => exigirEmisor(EMISOR_A)).not.toThrow();
      expect(() => exigirEmisor(EMISOR_B)).toThrow();
    });
    await conContexto({ principal: usuario('consulta') }, async () => {
      expect(() => exigirEmisor(EMISOR_B)).not.toThrow();
    });
  });
});
