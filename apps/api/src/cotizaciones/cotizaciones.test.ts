import { describe, expect, it } from 'vitest';
import { folioCotizacion, referenciasDeFacturar } from './cotizaciones.service';

const dia = (s: string) => new Date(`${s}T00:00:00Z`);

describe('referencias al facturar una cotización', () => {
  it('sin OC del cliente, sólo la COT con la fecha de la cotización', () => {
    expect(
      referenciasDeFacturar({
        numero: 12,
        numeroExterno: null,
        fechaEmision: dia('2026-10-20'),
        ocNumero: null,
        ocFecha: null,
      }),
    ).toEqual([{ tipoDocumento: 'COT', folio: '12', fecha: '2026-10-20' }]);
  });

  it('con OC del cliente agrega la 801 con su fecha', () => {
    expect(
      referenciasDeFacturar({
        numero: 12,
        numeroExterno: null,
        fechaEmision: dia('2026-10-20'),
        ocNumero: 'OC-4455',
        ocFecha: dia('2026-10-22'),
      }),
    ).toEqual([
      { tipoDocumento: 'COT', folio: '12', fecha: '2026-10-20' },
      { tipoDocumento: '801', folio: 'OC-4455', fecha: '2026-10-22' },
    ]);
  });

  it('la OC sin fecha toma la de la cotización', () => {
    const refs = referenciasDeFacturar({
      numero: 1,
      numeroExterno: null,
      fechaEmision: dia('2026-10-20'),
      ocNumero: '77',
      ocFecha: null,
    });
    expect(refs[1]).toEqual({ tipoDocumento: '801', folio: '77', fecha: '2026-10-20' });
  });

  it('una externa cita el número de su sistema de origen', () => {
    expect(folioCotizacion({ numero: 3, numeroExterno: 'C-3008' })).toBe('C-3008');
    expect(
      referenciasDeFacturar({
        numero: 3,
        numeroExterno: 'C-3008',
        fechaEmision: dia('2026-10-26'),
        ocNumero: null,
        ocFecha: null,
      }),
    ).toEqual([{ tipoDocumento: 'COT', folio: 'C-3008', fecha: '2026-10-26' }]);
  });

  it('si el número externo no cabe en FolioRef (18) se cita el correlativo', () => {
    expect(folioCotizacion({ numero: 3, numeroExterno: 'COT-2026-000000000031' })).toBe('3');
    expect(folioCotizacion({ numero: 3, numeroExterno: null })).toBe('3');
  });
});
