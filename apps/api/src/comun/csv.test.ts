import { describe, expect, it } from 'vitest';
import { booleanoCsv, decodificarCsv, leerCsv, normalizarEncabezado, numeroCsv } from './csv';

describe('leerCsv', () => {
  it('detecta punto y coma y normaliza encabezados', () => {
    const csv = leerCsv('RUT;Razón Social;Giro\r\n76000000-K;Empresa de Prueba;Comercio\r\n');
    expect(csv.encabezados).toEqual(['rut', 'razon_social', 'giro']);
    expect(csv.filas).toEqual([
      {
        numero: 2,
        valores: { rut: '76000000-K', razon_social: 'Empresa de Prueba', giro: 'Comercio' },
      },
    ]);
  });

  it('respeta comillas, comillas escapadas, separadores y saltos dentro de campos', () => {
    const csv = leerCsv(
      'codigo,nombre,descripcion\nA-1,"Tornillo, 3/8""","Línea 1\nLínea 2"\nA-2,Tuerca,\n',
    );
    expect(csv.filas[0]?.valores).toEqual({
      codigo: 'A-1',
      nombre: 'Tornillo, 3/8"',
      descripcion: 'Línea 1\nLínea 2',
    });
    expect(csv.filas[1]).toEqual({
      numero: 4,
      valores: { codigo: 'A-2', nombre: 'Tuerca', descripcion: '' },
    });
  });

  it('ignora líneas vacías y acepta archivos sin salto final', () => {
    const csv = leerCsv('a\tb\n\n1\t2');
    expect(csv.filas.map((f) => f.valores)).toEqual([{ a: '1', b: '2' }]);
  });
});

describe('decodificarCsv', () => {
  it('lee UTF-8 con BOM y cae a Windows-1252 si el UTF-8 no es válido', () => {
    expect(decodificarCsv(Buffer.from('﻿Razón', 'utf8'))).toBe('Razón');
    expect(decodificarCsv(Buffer.from([0x52, 0x61, 0x7a, 0xf3, 0x6e]))).toBe('Razón');
  });
});

describe('valores', () => {
  it('normaliza encabezados con acentos y espacios', () => {
    expect(normalizarEncabezado(' Correo DTE (intercambio) ')).toBe('correo_dte_intercambio');
  });

  it('interpreta sí/no', () => {
    expect(booleanoCsv('Sí')).toBe(true);
    expect(booleanoCsv('x')).toBe(true);
    expect(booleanoCsv('NO')).toBe(false);
    expect(booleanoCsv(undefined)).toBeUndefined();
    expect(() => booleanoCsv('quizás')).toThrow();
  });

  it('interpreta montos chilenos', () => {
    expect(numeroCsv('$ 12.345')).toBe(12345);
    expect(numeroCsv('4.201,68')).toBe(4201.68);
    expect(numeroCsv('4201.68')).toBe(4201.68);
    expect(numeroCsv('1.000.000')).toBe(1000000);
    expect(numeroCsv('450000')).toBe(450000);
    expect(() => numeroCsv('abc')).toThrow();
  });
});
