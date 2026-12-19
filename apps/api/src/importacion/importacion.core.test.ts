import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import {
  LIMITES_ZIP,
  codigoProductoDesdeNombre,
  decidirAmbiente,
  expandirArchivo,
} from './importacion.core';

describe('decidirAmbiente (ADR-016)', () => {
  it('el mismo ambiente siempre pasa', () => {
    expect(decidirAmbiente('produccion', 'produccion', 'produccion')).toEqual({});
    expect(decidirAmbiente('certificacion', 'certificacion', 'certificacion')).toEqual({});
  });

  it('certificación y producción no se mezclan en una instalación real', () => {
    expect(decidirAmbiente('produccion', 'certificacion', 'certificacion').error).toMatch(
      /no comparten base/,
    );
    expect(decidirAmbiente('certificacion', 'produccion', 'produccion').error).toMatch(
      /no comparten base/,
    );
  });

  it('en desarrollo se admite con advertencia', () => {
    const r = decidirAmbiente('produccion', 'certificacion', 'dev');
    expect(r.error).toBeUndefined();
    expect(r.advertencia).toMatch(/desarrollo/);
  });

  it('sin ambiente legible es un error', () => {
    expect(decidirAmbiente(null, 'produccion', 'dev').error).toBeDefined();
  });
});

describe('codigoProductoDesdeNombre', () => {
  it('normaliza el nombre a un código del catálogo', () => {
    expect(codigoProductoDesdeNombre('Cañería de cobre ½"')).toBe('CANERIA-DE-COBRE');
    expect(codigoProductoDesdeNombre('  Servicio técnico  ')).toBe('SERVICIO-TECNICO');
  });

  it('acorta los nombres largos con una huella que los distingue', () => {
    const a = codigoProductoDesdeNombre('Barredora industrial a batería modelo S1050 con cargador');
    const b = codigoProductoDesdeNombre('Barredora industrial a batería modelo S1050 sin cargador');
    expect(a.length).toBeLessThanOrEqual(35);
    expect(a).toMatch(/^BARREDORA-INDUSTRIAL-A-BATER-[0-9A-F]{6}$/);
    expect(a).not.toBe(b);
    expect(
      codigoProductoDesdeNombre('Barredora industrial a batería modelo S1050 con cargador'),
    ).toBe(a);
  });

  it('un nombre sin letras ni números recibe un código propio', () => {
    expect(codigoProductoDesdeNombre('***')).toMatch(/^ITEM-[0-9A-F]{6}$/);
  });
});

describe('expandirArchivo', () => {
  it('un XML pasa tal cual', () => {
    const xml = Buffer.from('<DTE/>', 'latin1');
    expect(expandirArchivo('a.xml', xml)).toEqual({
      archivos: [{ nombre: 'a.xml', contenido: xml }],
      errores: [],
    });
  });

  it('un ZIP entrega sus XML en orden, conserva los bytes y omite lo demás', () => {
    const latin1 = new Uint8Array(Buffer.from('<DTE>Ñ</DTE>', 'latin1'));
    const zip = Buffer.from(
      zipSync({
        'b.xml': strToU8('<DTE>b</DTE>'),
        'carpeta/a.XML': latin1,
        'leame.txt': strToU8('hola'),
        '__MACOSX/._a.xml': strToU8('basura'),
      }),
    );
    const r = expandirArchivo('lote.zip', zip);
    expect(r.archivos.map((a) => a.nombre)).toEqual(['lote.zip/b.xml', 'lote.zip/carpeta/a.XML']);
    expect(r.archivos[1]!.contenido.equals(Buffer.from(latin1))).toBe(true);
    expect(r.errores).toEqual([
      { archivo: 'lote.zip/leame.txt', mensaje: 'No es un XML; se omite' },
    ]);
  });

  it('rechaza un ZIP que descomprimido excede los límites', () => {
    const grande = new Uint8Array(LIMITES_ZIP.porArchivo + 1);
    const r = expandirArchivo('bomba.zip', Buffer.from(zipSync({ 'a.xml': grande })));
    expect(r.archivos).toEqual([]);
    expect(r.errores[0]!.mensaje).toMatch(/demasiado grande/);
  });

  it('informa un ZIP dañado', () => {
    const zip = Buffer.from(zipSync({ 'a.xml': strToU8('<DTE/>') }));
    const r = expandirArchivo('roto.zip', zip.subarray(0, 20));
    expect(r.archivos).toEqual([]);
    expect(r.errores[0]!.mensaje).toMatch(/ZIP ilegible/);
  });
});
