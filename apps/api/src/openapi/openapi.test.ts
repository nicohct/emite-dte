import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { AppModule } from '../app.module';
import { construirDocumento } from './documento';
import { controladoresDe, inventario, type Ruta } from './inventario';

const rutas = inventario(controladoresDe(AppModule));
const documento = construirDocumento(rutas);

type Operacion = {
  security?: unknown[];
  parameters?: Array<{ name: string; in: string; required?: boolean }>;
  requestBody?: { content: Record<string, { schema: Record<string, unknown> }> };
  responses: Record<string, unknown>;
  'x-alcances': string[];
};

function op(metodo: string, ruta: string): Operacion {
  const camino = documento.paths?.[ruta] as Record<string, Operacion> | undefined;
  const o = camino?.[metodo];
  if (!o) throw new Error(`No está ${metodo} ${ruta}`);
  return o;
}

describe('documento OpenAPI', () => {
  it('documenta exactamente las rutas de la aplicación', () => {
    const operaciones = Object.values(documento.paths ?? {}).flatMap((p) => Object.keys(p ?? {}));
    expect(operaciones).toHaveLength(rutas.filter((r) => r.documentada).length);
    expect(() =>
      construirDocumento([...rutas, { ...rutas[0]!, clave: 'GET /nueva' } as Ruta]),
    ).toThrow(/Sin definición: GET \/nueva/);
    expect(() => construirDocumento(rutas.slice(1))).toThrow(/Definidas sin ruta/);
  });

  it('lleva el permiso de cada ruta como lo aplica el guard', () => {
    expect(op('post', '/dtes')['x-alcances']).toEqual(['dte:emitir']);
    expect(op('get', '/usuarios')['x-alcances']).toEqual(['admin']);
    expect(op('get', '/salud').security).toEqual([]);
    expect(op('post', '/auth/iniciar-sesion').security).toEqual([]);
    expect(op('get', '/dtes').security).toEqual([{ sesion: [] }, { apiKey: [] }]);
  });

  it('exige Idempotency-Key en la emisión y documenta sus errores', () => {
    for (const [metodo, ruta] of [
      ['post', '/dtes'],
      ['post', '/dtes/{id}/emitir'],
    ] as const) {
      const o = op(metodo, ruta);
      expect(o.parameters).toContainEqual(
        expect.objectContaining({ name: 'idempotency-key', in: 'header', required: true }),
      );
      expect(Object.keys(o.responses)).toEqual(expect.arrayContaining(['201', '409', '422']));
    }
    expect(op('get', '/dtes/{id}').parameters).not.toContainEqual(
      expect.objectContaining({ name: 'idempotency-key' }),
    );
  });

  it('toma los cuerpos de los esquemas de validación', () => {
    const cuerpo = op('post', '/dtes').requestBody!.content['application/json']!.schema;
    expect(cuerpo.required).toEqual(expect.arrayContaining(['tipoDte', 'receptor', 'items']));
    expect(Object.keys(cuerpo.properties as object)).toEqual(
      expect.arrayContaining(['emitir', 'referencias', 'guia', 'emisorId']),
    );
    expect(op('get', '/dtes/{id}/pdf').responses['200']).toMatchObject({
      content: { 'application/pdf': {} },
    });
    expect(op('post', '/auth/cerrar-sesion').responses['204']).toBeDefined();
  });

  it('describe los eventos de webhook', () => {
    expect(Object.keys(documento.webhooks ?? {})).toEqual(
      expect.arrayContaining(['dte.emitido', 'dte.aceptado', 'dte.rechazado', 'webhook.prueba']),
    );
  });

  it('no deja referencias colgando', () => {
    const texto = JSON.stringify(documento);
    const referencias = [...texto.matchAll(/"\$ref":"#\/components\/schemas\/([^"]+)"/g)].map(
      (m) => m[1]!,
    );
    expect(referencias.length).toBeGreaterThan(20);
    for (const r of new Set(referencias)) expect(documento.components?.schemas).toHaveProperty(r);
  });
});
