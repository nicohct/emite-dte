import { describe, expect, it } from 'vitest';
import { disposicionConNombre, limpiarNombreArchivo } from './nombre-archivo';

describe('nombre de archivo', () => {
  it('quita lo que Windows no acepta y conserva la extensión', () => {
    expect(limpiarNombreArchivo('Factura 12 - A/B: "C" <D>.pdf')).toBe('Factura 12 - A B C D.pdf');
    expect(limpiarNombreArchivo(`Factura 1 - ${'X'.repeat(300)}.pdf`)).toHaveLength(124);
    expect(limpiarNombreArchivo('...')).toBe('documento');
  });

  it('arma el header con versión ASCII y nombre completo', () => {
    expect(disposicionConNombre('Nota de crédito 7 - Ñandú SpA.pdf', 'inline')).toBe(
      'inline; filename="Nota de credito 7 - Nandu SpA.pdf"; filename*=UTF-8\'\'Nota%20de%20cr%C3%A9dito%207%20-%20%C3%91and%C3%BA%20SpA.pdf',
    );
  });

  it('no deja pasar saltos de línea ni comillas al header', () => {
    const d = disposicionConNombre('a\r\nSet-Cookie: x="1".pdf', 'inline');
    expect(d).not.toMatch(/[\r\n]/);
    expect(d.match(/"/g)).toHaveLength(2);
  });
});
