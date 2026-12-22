import { describe, expect, it } from 'vitest';
import { camposCambiados } from './auditoria.module';

describe('camposCambiados', () => {
  it('lista los campos distintos, sin las marcas de tiempo', () => {
    expect(
      camposCambiados(
        { nombre: 'A', precioNeto: '10', updatedAt: '1' },
        { nombre: 'B', precioNeto: '10', updatedAt: '2', categoria: 'X' },
      ),
    ).toEqual(['categoria', 'nombre']);
  });

  it('en un alta son todos los que trae', () => {
    expect(camposCambiados(null, { id: '1', nombre: 'A', notas: null })).toEqual(['id', 'nombre']);
  });
});
