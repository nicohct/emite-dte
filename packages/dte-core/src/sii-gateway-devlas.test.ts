import { describe, expect, it } from 'vitest';
import type { CertificadoCargado } from './certificado';
import { devlas, type EnviadorSiiLib } from './devlas';
import {
  conTope,
  REINTENTOS_BIBLIOTECA,
  SiiError,
  SiiGatewayDevlas,
  TOPE_CONSULTA_MS,
  TOPE_ENVIO_MS,
} from './sii-gateway-devlas';

const SOBRE =
  '<EnvioDTE><RutEmisor>76000000-K</RutEmisor><RutEnvia>11111111-1</RutEnvia></EnvioDTE>';
const cert = { lib: {} } as unknown as CertificadoCargado;

function enviador(parte: Partial<EnviadorSiiLib>): EnviadorSiiLib {
  return parte as EnviadorSiiLib;
}

/** Sin red: la biblioteca rechaza con ENOTFOUND; lo que no debe pasar es que se quede esperando. */
function sinRed(): Error {
  const error = new Error('getaddrinfo ENOTFOUND maullin.sii.cl') as Error & { code: string };
  error.code = 'ENOTFOUND';
  return error;
}

describe('SiiGatewayDevlas: tiempo acotado por intento', () => {
  it('deja los reintentos internos de la biblioteca en dos por paso', () => {
    new SiiGatewayDevlas(cert, 'certificacion', { enviador: enviador({}) });
    const retry = devlas.getConfigSection('retry');
    expect(retry.maxRetries).toBe(REINTENTOS_BIBLIOTECA.maxRetries);
    expect(retry.initialDelay).toBe(REINTENTOS_BIBLIOTECA.initialDelay);
    // Lo que no se fija se conserva: los códigos de red siguen siendo reintentables.
    expect(retry.retryableErrors).toContain('ENOTFOUND');
  });

  it('los topes quedan por debajo del expireInSeconds de cada cola', () => {
    expect(TOPE_ENVIO_MS).toBeLessThan(300_000);
    expect(TOPE_CONSULTA_MS).toBeLessThan(120_000);
  });

  it('la subida que nunca responde falla con SiiError al vencer el tope', async () => {
    const g = new SiiGatewayDevlas(cert, 'certificacion', {
      enviador: enviador({ enviarDteSoap: () => new Promise(() => {}) }),
      topeEnvioMs: 20,
    });
    await expect(g.enviarSobre(SOBRE, '76000000-K', '11111111-1')).rejects.toThrow(
      /no respondió en 0 s \(subida del sobre\)/,
    );
    await expect(g.enviarSobre(SOBRE, '76000000-K', '11111111-1')).rejects.toBeInstanceOf(SiiError);
  });

  it('la consulta que nunca responde falla con el TrackID en el mensaje', async () => {
    const g = new SiiGatewayDevlas(cert, 'certificacion', {
      enviador: enviador({
        tokenSoap: 'T',
        _siiPost: () => new Promise(() => {}),
      }),
      topeConsultaMs: 20,
    });
    await expect(g.consultarEnvio('123', '76000000-K')).rejects.toThrow(/TrackID 123/);
  });

  it('un error de red de la biblioteca se propaga tal cual, sin esperar el tope', async () => {
    const g = new SiiGatewayDevlas(cert, 'certificacion', {
      enviador: enviador({ enviarDteSoap: () => Promise.reject(sinRed()) }),
      topeEnvioMs: 60_000,
    });
    const inicio = Date.now();
    await expect(g.enviarSobre(SOBRE, '76000000-K', '11111111-1')).rejects.toThrow(/ENOTFOUND/);
    expect(Date.now() - inicio).toBeLessThan(1000);
  });

  it('una respuesta a tiempo pasa sin cambios y el temporizador no queda vivo', async () => {
    const g = new SiiGatewayDevlas(cert, 'certificacion', {
      enviador: enviador({
        enviarDteSoap: async () => ({ ok: true, trackId: '42', respuesta: 'r' }),
      }),
      topeEnvioMs: 10_000,
    });
    await expect(g.enviarSobre(SOBRE, '76000000-K', '11111111-1')).resolves.toEqual({
      trackId: '42',
      respuesta: 'r',
    });
  });

  it('conTope limpia el temporizador cuando la promesa gana', async () => {
    await expect(conTope(Promise.resolve('ok'), 50, 'prueba')).resolves.toBe('ok');
  });
});
