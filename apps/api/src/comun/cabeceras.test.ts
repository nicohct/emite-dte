import { createHash } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it } from 'vitest';
import { aJson } from './auditoria';
import { cabecerasSeguridad, hashesScriptsEnLinea, politicaWeb } from './cabeceras';

function aplicar(path: string, https: boolean): Record<string, string> {
  const cabeceras: Record<string, string> = {};
  const res = { setHeader: (k: string, v: string) => (cabeceras[k] = v) } as unknown as Response;
  let siguio = false;
  cabecerasSeguridad({ https, csp: politicaWeb([]) })({ path } as Request, res, (() => {
    siguio = true;
  }) as NextFunction);
  expect(siguio).toBe(true);
  return cabeceras;
}

describe('cabeceras de seguridad', () => {
  it('la web lleva CSP; la API no (el conector y los XML traen la suya)', () => {
    const web = aplicar('/documentos', true);
    expect(web['Content-Security-Policy']).toContain("frame-ancestors 'self'");
    expect(web['Content-Security-Policy']).toContain("object-src 'none'");
    expect(web['X-Content-Type-Options']).toBe('nosniff');
    expect(web['X-Frame-Options']).toBe('SAMEORIGIN');
    expect(web['Strict-Transport-Security']).toMatch(/max-age=/);
    const api = aplicar('/api/v1/dtes', false);
    expect(api['Content-Security-Policy']).toBeUndefined();
    expect(api['Strict-Transport-Security']).toBeUndefined();
    expect(api['X-Content-Type-Options']).toBe('nosniff');
  });

  it('permite sólo el script en línea del tema, por su hash', () => {
    const codigo = "\n      var t = localStorage.getItem('emite.tema');\n    ";
    const html = `<head><script>${codigo}</script><script type="module" src="/a.js"></script></head>`;
    const esperado = createHash('sha256').update(codigo).digest('base64');
    expect(hashesScriptsEnLinea(html)).toEqual([`'sha256-${esperado}'`]);
    expect(politicaWeb([`'sha256-${esperado}'`])).toContain(
      `script-src 'self' 'sha256-${esperado}'`,
    );
  });
});

describe('auditoría sin secretos', () => {
  it('descarta campos cifrados y hashes, aunque vengan anidados', () => {
    const fila = {
      id: 'c1',
      nombre: 'Cuenta',
      saldo: 10n,
      fintocLinkTokenCifrado: Buffer.from('x'),
      claveCartolaCifrada: Buffer.from('y'),
      claveCartola: true,
      usuario: { passwordHash: 'scrypt$…', email: 'a@ejemplo.cl' },
    };
    expect(aJson(fila)).toEqual({
      id: 'c1',
      nombre: 'Cuenta',
      saldo: '10',
      claveCartola: true,
      usuario: { email: 'a@ejemplo.cl' },
    });
  });
});
