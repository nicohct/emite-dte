import { describe, expect, it } from 'vitest';
import { SECCIONES, partirGuia, slug } from './guia';
import { bloques } from './markdown';
import { TEMAS, enlaceAyuda, temaDe } from './temas';

describe('guía dentro de la aplicación', () => {
  it('se parte en las secciones de docs/guia-de-usuario.md, sin las notas de revisión', () => {
    expect(SECCIONES.length).toBeGreaterThan(8);
    expect(SECCIONES.map((s) => s.slug)).toContain('contabilidad');
    expect(SECCIONES.map((s) => s.slug)).not.toContain('notas-de-revision');
  });

  it('cada pantalla apunta a una sección y subsección que existen', () => {
    for (const [ruta, tema] of Object.entries(TEMAS)) {
      const seccion = SECCIONES.find((s) => s.slug === tema.seccion);
      expect(seccion, `${ruta} → ${tema.seccion}`).toBeDefined();
      if (tema.sub) {
        expect(
          seccion!.subsecciones.map((x) => x.slug),
          `${ruta} → ${tema.seccion}/${tema.sub}`,
        ).toContain(tema.sub);
      }
    }
  });

  it('elige la ruta más larga y distingue proveedores de clientes', () => {
    expect(temaDe('/inventario/por-reponer')?.sub).toBe('por-reponer');
    expect(temaDe('/inventario/abc')?.sub).toBe('stock-y-kardex');
    expect(temaDe('/clientes', '?tipo=proveedores')?.sub).toBe('proveedores');
    expect(temaDe('/clientes')?.sub).toBe('clientes');
    expect(temaDe('/documentos/123')?.sub).toBe('documentos-emitidos');
    expect(temaDe('/componentes')).toBeNull();
    expect(enlaceAyuda('/gastos')).toBe('/ayuda#gastos');
    expect(enlaceAyuda('/componentes')).toBe('/ayuda');
  });
});

describe('lector de Markdown', () => {
  it('quita tildes en los slugs', () => {
    expect(slug('Órdenes de compra')).toBe('ordenes-de-compra');
    expect(slug('Ventas: emitir documentos')).toBe('ventas-emitir-documentos');
  });

  it('reconoce títulos, listas, tablas e imágenes', () => {
    const b = bloques(
      [
        '### Paso uno',
        '',
        'Texto **importante**.',
        '',
        '1. Primero',
        '2. Segundo',
        '',
        '- [ ] Tarea',
        '',
        '| A | B |',
        '| --- | --- |',
        '| 1 | 2 |',
        '',
        '![Inicio](capturas/guia/inicio.png)',
      ].join('\n'),
    );
    expect(b.map((x) => x.tipo)).toEqual([
      'titulo',
      'parrafo',
      'lista',
      'lista',
      'tabla',
      'imagen',
    ]);
    expect(b[2]).toMatchObject({ ordenada: true, items: ['Primero', 'Segundo'] });
    expect(b[3]).toMatchObject({ items: ['Tarea'] });
    expect(b[4]).toMatchObject({ cabecera: ['A', 'B'], filas: [['1', '2']] });
  });

  it('ignora lo que va antes de la primera sección', () => {
    expect(partirGuia('# Título\n\nIntro\n\n## Uno\n\nHola')).toEqual([
      { slug: 'uno', titulo: 'Uno', contenido: 'Hola', subsecciones: [] },
    ]);
  });
});
