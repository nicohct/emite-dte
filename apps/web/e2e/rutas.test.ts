import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { rutas, type IdsHumo } from './rutas';

// La prueba de humo (e2e/humo.e2e.ts) debe recorrer cada ruta declarada en App.tsx.
describe('rutas de la prueba de humo', () => {
  it('cubren todas las rutas de App.tsx', () => {
    const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
    const declaradas = [...app.matchAll(/<Route\s+path="([^"]+)"/g)]
      .map((m) => m[1]!)
      .filter((r) => r !== '/' && r !== '*');
    const ids = Object.fromEntries(
      [
        'emisorId',
        'clienteId',
        'proveedorId',
        'productoId',
        'dteId',
        'cotizacionId',
        'ordenCompraId',
        'importacionId',
      ].map((k) => [k, 'ID']),
    ) as unknown as IdsHumo;
    const recorridas = new Set(
      rutas(ids).map((r) => r.ruta.split('?')[0]!.replace(/\/ID(?=\/|$)/g, '/:id')),
    );
    const faltan = declaradas.filter((r) => !recorridas.has(r));
    expect(faltan).toEqual([]);
  });
});
