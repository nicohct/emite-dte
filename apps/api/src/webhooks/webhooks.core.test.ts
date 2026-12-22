import { randomBytes } from 'node:crypto';
import type { PrismaClient } from '@emite-dte/database';
import { describe, expect, it } from 'vitest';
import { Cifrador } from '../comun/cifrado';
import {
  ESPERAS_REINTENTO_S,
  MAX_INTENTOS,
  Notificador,
  destinoBloqueado,
  entregar,
  esDireccionInterna,
  firmar,
  hostsInternosPermitidos,
  leerInicio,
  nuevoSecreto,
  verificarFirma,
} from './webhooks.core';

const dnsPublico = async () => ['93.184.216.34'];

describe('destino de un webhook (sin red interna)', () => {
  it('reconoce direcciones internas, también IPv4 mapeada en IPv6', () => {
    for (const ip of [
      '127.0.0.1',
      '10.1.2.3',
      '172.18.0.5',
      '192.168.1.1',
      '169.254.169.254',
      '0.0.0.0',
      '::1',
      'fd00::1',
      'fe80::1',
      '::ffff:127.0.0.1',
    ]) {
      expect(esDireccionInterna(ip), ip).toBe(true);
    }
    for (const ip of ['93.184.216.34', '1.1.1.1', '2606:4700::1111']) {
      expect(esDireccionInterna(ip), ip).toBe(false);
    }
  });

  it('bloquea nombres que resuelven a la red interna y deja pasar los permitidos', async () => {
    const interno = async () => ['172.18.0.4'];
    expect(await destinoBloqueado('http://gotenberg:3000/forms', interno, [])).toMatch(
      /red interna/,
    );
    expect(await destinoBloqueado('http://169.254.169.254/latest', dnsPublico, [])).toMatch(
      /red interna/,
    );
    expect(await destinoBloqueado('http://[::1]:3000/', dnsPublico, [])).toMatch(/red interna/);
    expect(await destinoBloqueado('https://ejemplo.cl/hook', dnsPublico, [])).toBeNull();
    expect(
      await destinoBloqueado('http://conector:8080/webhooks', interno, ['conector']),
    ).toBeNull();
    const falla = async () => {
      throw new Error('ENOTFOUND');
    };
    expect(await destinoBloqueado('https://no-existe.test/', falla, [])).toMatch(/resolver/);
  });

  it('permite el host del conector y los de WEBHOOK_HOSTS_INTERNOS', () => {
    expect(
      hostsInternosPermitidos({
        CONECTOR_URL: 'http://conector:8080',
        CONECTOR_ALIAS: 'ci-conector',
        WEBHOOK_HOSTS_INTERNOS: ' Otro , ',
      }),
    ).toEqual(['otro', 'conector', 'ci-conector']);
  });
});

describe('firma (Standard Webhooks)', () => {
  it('coincide con el vector de prueba de la especificación', () => {
    expect(
      firmar(
        'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw', // gitleaks:allow (vector público de la especificación)
        'msg_p5jXN8AQM9LWM0D4loKWxJek',
        1614265330,
        '{"test": 2432232314}',
      ),
    ).toBe('v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=');
  });

  it('verifica firma y vigencia; rechaza otro cuerpo, otro secreto o un timestamp viejo', () => {
    const secreto = nuevoSecreto();
    expect(secreto).toMatch(/^whsec_[A-Za-z0-9+/]{43}=$/);
    const ahora = 1_800_000_000_000;
    const ts = ahora / 1000;
    const firma = firmar(secreto, 'e1', ts, '{"a":1}');
    const headers = { id: 'e1', timestamp: String(ts), firma };
    expect(verificarFirma(secreto, headers, '{"a":1}', 300, ahora)).toBe(true);
    // Varias firmas separadas por espacio (rotación del lado del receptor).
    expect(
      verificarFirma(secreto, { ...headers, firma: `v1,otra= ${firma}` }, '{"a":1}', 300, ahora),
    ).toBe(true);
    expect(verificarFirma(secreto, headers, '{"a":2}', 300, ahora)).toBe(false);
    expect(verificarFirma(nuevoSecreto(), headers, '{"a":1}', 300, ahora)).toBe(false);
    expect(verificarFirma(secreto, headers, '{"a":1}', 300, ahora + 301_000)).toBe(false);
  });
});

type Entrega = {
  id: string;
  estado: string;
  intentos: number;
  proximoIntentoEn: Date;
  cuerpo: string;
  [k: string]: unknown;
};

/** Doble de `prisma.webhookEntrega` para una entrega y su webhook. */
function escenario(
  opciones: { activo?: boolean; intentos?: number; proximoIntentoEn?: Date } = {},
) {
  const cifrador = new Cifrador(randomBytes(32));
  const secreto = nuevoSecreto();
  const webhook = {
    id: 'w1',
    url: 'https://conector.test/webhooks',
    activo: opciones.activo ?? true,
    secretoCifrado: cifrador.cifrarTexto(secreto),
  };
  const entrega: Entrega = {
    id: 'e1',
    estado: 'pendiente',
    intentos: opciones.intentos ?? 0,
    proximoIntentoEn: opciones.proximoIntentoEn ?? new Date(Date.now() - 1000),
    cuerpo: '{"id":"e1","tipo":"dte.aceptado"}',
  };
  const prisma = {
    webhookEntrega: {
      updateMany: async ({
        where,
        data,
      }: {
        where: { estado: string; proximoIntentoEn: { lte: Date } };
        data: Partial<Entrega>;
      }) => {
        if (
          entrega.estado !== where.estado ||
          entrega.proximoIntentoEn > where.proximoIntentoEn.lte
        ) {
          return { count: 0 };
        }
        Object.assign(entrega, data);
        return { count: 1 };
      },
      findUniqueOrThrow: async () => ({ ...entrega, webhook }),
      update: async ({ data }: { data: Partial<Entrega> }) => Object.assign(entrega, data),
    },
  } as unknown as PrismaClient;
  return { cifrador, secreto, entrega, prisma };
}

function http(status: number, cuerpo = 'ok') {
  const llamadas: Array<{ url: string; init: RequestInit }> = [];
  const fn = (async (url: string, init: RequestInit) => {
    llamadas.push({ url, init });
    return new Response(status === 204 || status === 304 ? null : cuerpo, { status });
  }) as unknown as typeof fetch;
  return { fn, llamadas };
}

describe('entregar', () => {
  it('envía el cuerpo fijo con headers firmados que el receptor puede verificar', async () => {
    const { cifrador, secreto, entrega, prisma } = escenario();
    const { fn, llamadas } = http(204, '');
    expect(await entregar(prisma, cifrador, 'e1', fn, dnsPublico)).toEqual({ estado: 'entregada' });
    const headers = llamadas[0]!.init.headers as Record<string, string>;
    expect(llamadas[0]!.init.body).toBe(entrega.cuerpo);
    expect(headers['webhook-id']).toBe('e1');
    expect(
      verificarFirma(
        secreto,
        {
          id: headers['webhook-id']!,
          timestamp: headers['webhook-timestamp']!,
          firma: headers['webhook-signature']!,
        },
        entrega.cuerpo,
      ),
    ).toBe(true);
    expect(entrega).toMatchObject({ estado: 'entregada', intentos: 1, ultimoStatus: 204 });
  });

  it('un error del destino se reprograma según el calendario', async () => {
    const { cifrador, entrega, prisma } = escenario();
    const r = await entregar(prisma, cifrador, 'e1', http(500, 'caído').fn, dnsPublico);
    expect(r).toEqual({ estado: 'reintentar', segundos: ESPERAS_REINTENTO_S[0] });
    expect(entrega).toMatchObject({
      estado: 'pendiente',
      intentos: 1,
      ultimoStatus: 500,
      ultimoError: 'HTTP 500',
    });
    expect(entrega.proximoIntentoEn.getTime()).toBeGreaterThan(Date.now() + 25_000);
  });

  it('una redirección no se sigue y cuenta como fallo', async () => {
    const { cifrador, entrega, prisma } = escenario();
    await entregar(prisma, cifrador, 'e1', http(302, '').fn, dnsPublico);
    expect(entrega.ultimoError).toBe('Redirección 302 (no se sigue)');
  });

  it('un error de red también se reprograma', async () => {
    const { cifrador, entrega, prisma } = escenario();
    const falla = (async () => {
      throw new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED') });
    }) as unknown as typeof fetch;
    expect((await entregar(prisma, cifrador, 'e1', falla, dnsPublico)).estado).toBe('reintentar');
    expect(entrega.ultimoError).toBe('fetch failed: connect ECONNREFUSED');
  });

  it('agotado el calendario queda fallida', async () => {
    const { cifrador, entrega, prisma } = escenario({ intentos: MAX_INTENTOS - 1 });
    expect(await entregar(prisma, cifrador, 'e1', http(503).fn, dnsPublico)).toEqual({
      estado: 'fallida',
    });
    expect(entrega).toMatchObject({ estado: 'fallida', intentos: MAX_INTENTOS });
  });

  it('no toca una entrega que otro proceso tiene o que todavía no corresponde', async () => {
    const { cifrador, prisma } = escenario({ proximoIntentoEn: new Date(Date.now() + 60_000) });
    const { fn, llamadas } = http(200);
    expect(await entregar(prisma, cifrador, 'e1', fn, dnsPublico)).toEqual({ estado: 'omitida' });
    expect(llamadas).toHaveLength(0);
  });

  it('un webhook desactivado no recibe nada', async () => {
    const { cifrador, entrega, prisma } = escenario({ activo: false });
    const { fn, llamadas } = http(200);
    expect(await entregar(prisma, cifrador, 'e1', fn, dnsPublico)).toEqual({ estado: 'fallida' });
    expect(llamadas).toHaveLength(0);
    expect(entrega.ultimoError).toBe('El webhook está desactivado');
  });
});

describe('leerInicio', () => {
  it('lee sólo el comienzo de una respuesta enorme y corta el resto', async () => {
    let enviados = 0;
    const infinito = new ReadableStream<Uint8Array>({
      pull(c) {
        enviados += 64 * 1024;
        c.enqueue(new Uint8Array(64 * 1024).fill(97));
      },
    });
    const texto = await leerInicio(new Response(infinito), 1000);
    expect(texto).toBe('a'.repeat(1000));
    expect(enviados).toBeLessThan(1024 * 1024);
  });

  it('devuelve el cuerpo completo si es corto, y vacío si no hay cuerpo', async () => {
    expect(await leerInicio(new Response('recibido'), 1000)).toBe('recibido');
    expect(await leerInicio(new Response(null, { status: 204 }), 1000)).toBe('');
  });
});

describe('Notificador', () => {
  const emisor = { id: 'em1', rut: '76000000-K', ambiente: 'certificacion' };
  const cotizacion = {
    id: 'c1',
    emisorId: 'em1',
    numero: 7,
    origen: 'externa',
    origenNombre: 'crm',
    idExterno: 'q-123',
    estado: 'aceptada',
    ocNumero: 'OC-9',
    ocFecha: new Date('2026-10-22T00:00:00Z'),
    emisor,
  };
  const dte = {
    id: 'd1',
    emisorId: 'em1',
    origen: 'propio',
    ambiente: 'certificacion',
    tipoDte: 33,
    folio: null,
    fechaEmision: new Date('2026-10-28T00:00:00Z'),
    estado: 'borrador',
    estadoSii: null,
    estadoSiiDetalle: null,
    trackId: null,
    montoNeto: 1000n,
    montoExento: 0n,
    iva: 190n,
    montoTotal: 1190n,
    receptorSnapshot: { rut: '77000000-1', razonSocial: 'Cliente de Prueba' },
    cotizacionId: 'c1',
    emisor,
    cotizacion,
  };

  function doble() {
    const entregas: Array<{ id: string; webhookId: string; evento: string; cuerpo: string }> = [];
    const encoladas: string[] = [];
    const prisma = {
      dte: { findUniqueOrThrow: async () => dte },
      cotizacion: { findUniqueOrThrow: async () => cotizacion },
      webhook: {
        findMany: async ({ where }: { where: { eventos: { has: string } } }) =>
          where.eventos.has === 'dte.correo_enviado' ? [] : [{ id: 'w1' }, { id: 'w2' }],
      },
      webhookEntrega: {
        create: async ({ data }: { data: (typeof entregas)[number] }) => {
          entregas.push(data);
          return data;
        },
      },
    } as unknown as PrismaClient;
    return { prisma, entregas, encoladas };
  }

  it('el evento de un DTE lleva la cotización de la que se facturó', async () => {
    const { prisma, entregas, encoladas } = doble();
    const n = new Notificador(prisma, async (id) => void encoladas.push(id));
    const ids = await n.dte('d1', 'dte.emitido');
    expect(ids).toHaveLength(2);
    expect(encoladas).toEqual(ids);
    const cuerpo = JSON.parse(entregas[0]!.cuerpo);
    expect(cuerpo).toMatchObject({
      tipo: 'dte.emitido',
      ambiente: 'certificacion',
      emisor: { id: 'em1', rut: '76000000-K' },
      datos: {
        dte: { id: 'd1', tipoDte: 33, montoTotal: 1190, receptor: { rut: '77000000-1' } },
        cotizacion: {
          id: 'c1',
          numero: 7,
          origenNombre: 'crm',
          idExterno: 'q-123',
          ordenCompra: { numero: 'OC-9', fecha: '2026-10-22' },
          links: { api: '/api/v1/cotizaciones/c1' },
        },
      },
    });
  });

  it('cotizacion.facturada lleva la cotización y el borrador creado', async () => {
    const { prisma, entregas } = doble();
    const n = new Notificador(prisma, async () => undefined);
    await n.cotizacion('c1', 'cotizacion.facturada', 'd1');
    const cuerpo = JSON.parse(entregas[0]!.cuerpo);
    expect(cuerpo.tipo).toBe('cotizacion.facturada');
    expect(cuerpo.datos.cotizacion.idExterno).toBe('q-123');
    expect(cuerpo.datos.dte).toMatchObject({ id: 'd1', estado: 'borrador', folio: null });
    expect(entregas[0]).toMatchObject({ webhookId: 'w1', evento: 'cotizacion.facturada' });
  });

  it('sin webhooks suscritos al evento no crea entregas', async () => {
    const { prisma, entregas } = doble();
    const n = new Notificador(prisma, async () => undefined);
    expect(await n.dte('d1', 'dte.correo_enviado')).toEqual([]);
    expect(entregas).toHaveLength(0);
  });
});
