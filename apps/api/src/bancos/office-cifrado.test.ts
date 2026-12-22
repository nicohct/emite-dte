import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CartolaIlegible, leerCartola } from './lectores';
import {
  ClaveIncorrecta,
  CifradoNoSoportado,
  clavesDelRut,
  descifrarOffice,
  esOfficeCifrado,
} from './office-cifrado';
import { unzipSync, zipSync } from 'fflate';
import { LIMITES_XLSX, xlsxAcotado } from './lectores';

// Cartola sintética en Excel, cifrada con la clave «3456» por una herramienta independiente
// (msoffcrypto-tool, esquema agile de Excel 2010+). Datos inventados.
const CIFRADA = readFileSync(join(__dirname, 'fixtures', 'cartola-con-clave.xlsx'));

describe('cartolas en Excel con clave', () => {
  it('reconoce el Excel cifrado y no lo confunde con un .xlsx normal', () => {
    expect(esOfficeCifrado(CIFRADA)).toBe(true);
    expect(esOfficeCifrado(Buffer.from('PK\u0003\u0004'))).toBe(false);
  });

  it('rechaza un archivo con vueltas de hash desmedidas sin intentarlas (no cuelga la API)', () => {
    const texto = CIFRADA.toString('latin1');
    expect(texto).toContain('spinCount="100000"');
    // Mismo largo: el contenedor no cambia, sólo el número de vueltas (9e9999 = infinito).
    const trampa = Buffer.from(texto.replace('spinCount="100000"', 'spinCount="9e9999"'), 'latin1');
    const inicio = Date.now();
    expect(() => descifrarOffice(trampa, '3456')).toThrow(CifradoNoSoportado);
    const grande = Buffer.from(texto.replace('spinCount="100000"', 'spinCount="999999"'), 'latin1');
    expect(() => descifrarOffice(grande, '1111')).toThrow(ClaveIncorrecta);
    expect(Date.now() - inicio).toBeLessThan(10_000);
  });

  it('lo descifra con la clave correcta y rechaza una equivocada', () => {
    const xlsx = descifrarOffice(CIFRADA, '3456');
    expect(xlsx.subarray(0, 2).toString()).toBe('PK');
    expect(() => descifrarOffice(CIFRADA, '1111')).toThrow(ClaveIncorrecta);
  });

  it('leerCartola prueba las claves en orden y dice cuál lo abrió', async () => {
    const r = await leerCartola(CIFRADA, 'cartola.xlsx', null, ['0000', '3456']);
    expect(r.claveUsada).toBe('3456');
    expect(r.movimientos).toMatchObject([
      { fecha: '2026-04-03', glosa: 'Transferencia recibida', monto: 150_000, saldo: 250_000 },
      { fecha: '2026-04-05', glosa: 'Pago proveedor', monto: -40_000, saldo: 210_000 },
    ]);
  });

  it('sin una clave que sirva, pide la clave del archivo', async () => {
    const error = await leerCartola(CIFRADA, 'cartola.xlsx', null, ['0000']).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(CartolaIlegible);
    expect((error as CartolaIlegible).codigo).toBe('CARTOLA_CON_CLAVE');
  });

  it('las claves del RUT: últimos cuatro, primeros cuatro, sin verificador y con él', () => {
    expect(clavesDelRut('11.223.344-5')).toEqual([
      '3344',
      '1122',
      '11223344',
      '112233445',
      '11223344-5',
    ]);
    expect(clavesDelRut('1234-k')).toEqual(['1234', '1234K', '1234-K']);
    expect(clavesDelRut('no es rut')).toEqual([]);
  });
});

describe('Excel descomprimido acotado (bomba de ZIP)', () => {
  it('rechaza un .xlsx que se infla más allá del límite y deja pasar uno normal', () => {
    const bomba = Buffer.from(
      zipSync({ 'xl/worksheets/sheet1.xml': new Uint8Array(LIMITES_XLSX.porArchivo + 1) }),
    );
    expect(bomba.length).toBeLessThan(1_000_000);
    expect(() => xlsxAcotado(bomba)).toThrow(CartolaIlegible);
    const muchas: Record<string, Uint8Array> = {};
    for (let i = 0; i <= LIMITES_XLSX.entradas; i++) muchas[`x/${i}.xml`] = new Uint8Array(1);
    expect(() => xlsxAcotado(Buffer.from(zipSync(muchas)))).toThrow(CartolaIlegible);
    const normal = descifrarOffice(CIFRADA, '3456');
    expect(Object.keys(unzipSync(xlsxAcotado(normal)))).toEqual(Object.keys(unzipSync(normal)));
  });
});
