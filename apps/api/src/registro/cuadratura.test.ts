import { describe, expect, it } from 'vitest';
import { cuadrarCompras, cuadrarVentas } from './cuadratura';
import type { FilaRcvDetalle } from './rcv-csv';

function fila(parcial: Partial<FilaRcvDetalle>): FilaRcvDetalle {
  return {
    linea: 2,
    tipoDte: 33,
    folio: 1,
    fechaEmision: '2026-01-05',
    fechaRecepcionSii: null,
    fechaAcuse: null,
    fechaReclamo: null,
    rutContraparte: '76000000-0',
    razonSocial: 'Empresa de Prueba',
    tipoTransaccion: 'Del Giro',
    montoExento: 0,
    montoNeto: 1000,
    iva: 190,
    ivaNoRecuperable: 0,
    codigoIvaNoRecuperable: null,
    ivaUsoComun: 0,
    netoActivoFijo: 0,
    ivaActivoFijo: 0,
    ivaRetenido: 0,
    otrosImpuestos: [],
    montoTotal: 1190,
    refTipo: null,
    refFolio: null,
    original: {},
    ...parcial,
  };
}

const montos = { montoNeto: 1000, montoExento: 0, iva: 190, montoTotal: 1190 };

describe('cuadrarVentas', () => {
  it('coincide, monto distinto y sólo SII; con XML manda sobre sin XML', () => {
    const r = cuadrarVentas(
      [fila({ folio: 1 }), fila({ folio: 2, montoTotal: 1200, iva: 200 }), fila({ folio: 3 })],
      [
        { id: 'a', fuente: 'sin_xml', tipoDte: 33, folio: 1, ...montos },
        { id: 'b', fuente: 'dte', tipoDte: 33, folio: 1, ...montos },
        { id: 'c', fuente: 'dte', tipoDte: 33, folio: 2, ...montos },
      ],
    );
    expect(r[0]).toEqual({
      cuadratura: 'coincide',
      dteId: 'b',
      dteSinXmlId: null,
      dteRecibidoId: null,
      diferencias: null,
    });
    expect(r[1]).toMatchObject({
      cuadratura: 'monto_distinto',
      dteId: 'c',
      diferencias: { iva: { sii: 200, propio: 190 }, montoTotal: { sii: 1200, propio: 1190 } },
    });
    expect(r[2]).toMatchObject({ cuadratura: 'solo_sii', dteId: null, dteSinXmlId: null });
  });
});

describe('cuadrarCompras', () => {
  it('busca por RUT, tipo y folio y suma el IVA repartido por el SII', () => {
    const r = cuadrarCompras(
      [
        fila({ rutContraparte: '77000000-9', folio: 10, iva: 100, ivaNoRecuperable: 90 }),
        fila({
          rutContraparte: '77000000-9',
          folio: 11,
          montoNeto: 0,
          iva: 0,
          netoActivoFijo: 1000,
          ivaActivoFijo: 190,
        }),
        fila({ rutContraparte: '78000000-7', folio: 10 }),
      ],
      [
        { id: 'r1', rutEmisor: '77000000-9', tipoDte: 33, folio: 10, ...montos },
        { id: 'r2', rutEmisor: '77000000-9', tipoDte: 33, folio: 11, ...montos },
      ],
    );
    expect(r.map((x) => x.cuadratura)).toEqual(['coincide', 'coincide', 'solo_sii']);
    expect(r[0]!.dteRecibidoId).toBe('r1');
  });
});
