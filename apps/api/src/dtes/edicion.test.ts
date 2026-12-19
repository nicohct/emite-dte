import type { DteItem, DteReferencia } from '@emite-dte/database';
import { describe, expect, it } from 'vitest';
import { esquemaEdicion } from './dtes.schemas';
import { planEdicion, type BorradorActual } from './edicion';

// Borrador sintético guardado con dos líneas, una referencia, descuento y vencimiento.
function borrador(extra: Partial<BorradorActual> = {}): BorradorActual {
  return {
    tipoDte: 33,
    fechaEmision: new Date('2026-10-20T00:00:00Z'),
    fechaVencimiento: new Date('2026-11-19T00:00:00Z'),
    formaPago: 2,
    descuentoGlobalPct: { toString: () => '10' },
    indTraslado: null,
    tipoDespacho: null,
    transporte: null,
    observaciones: 'Pedido web 123',
    items: [
      {
        nroLinea: 1,
        productoId: 'p1',
        codigo: 'SRV-1',
        nombre: 'Servicio',
        descripcion: null,
        cantidad: { toString: () => '2' },
        unidad: 'UN',
        precioUnitario: { toString: () => '4201.68' },
        descuentoPct: { toString: () => '5' },
        descuentoMonto: 420n,
        monto: 7983n,
        exento: false,
      },
      {
        nroLinea: 2,
        productoId: null,
        codigo: null,
        nombre: 'Flete',
        descripcion: 'Despacho',
        cantidad: { toString: () => '1' },
        unidad: null,
        precioUnitario: { toString: () => '5000' },
        descuentoPct: null,
        descuentoMonto: 500n,
        monto: 4500n,
        exento: true,
      },
    ] as unknown as DteItem[],
    referencias: [
      {
        nroLinea: 1,
        tipoDocRef: '801',
        folioRef: 'OC-1',
        fechaRef: new Date('2026-10-15T00:00:00Z'),
        codigoRef: null,
        razon: null,
      },
    ] as unknown as DteReferencia[],
    ...extra,
  };
}

describe('planEdicion', () => {
  it('sin cambios conserva todo, incluidas las líneas con su descuento', () => {
    const plan = planEdicion(borrador(), esquemaEdicion.parse({}));
    expect(plan).toMatchObject({
      tipoDte: 33,
      fechaEmision: '2026-10-20',
      fechaVencimiento: '2026-11-19',
      formaPago: 2,
      descuentoGlobalPorcentaje: 10,
      guia: null,
      observaciones: 'Pedido web 123',
      referencias: [{ tipoDocumento: '801', folio: 'OC-1', fecha: '2026-10-15' }],
      campos: [],
    });
    expect(plan.items).toEqual([
      {
        productoId: 'p1',
        codigo: 'SRV-1',
        nombre: 'Servicio',
        cantidad: 2,
        unidad: 'UN',
        precioUnitario: 4201.68,
        descuentoPorcentaje: 5,
        exento: false,
      },
      // Sin porcentaje, el descuento guardado era un monto.
      {
        nombre: 'Flete',
        descripcion: 'Despacho',
        cantidad: 1,
        precioUnitario: 5000,
        descuentoMonto: 500,
        exento: true,
      },
    ]);
  });

  it('lo que viene reemplaza, null limpia y las listas se reemplazan enteras', () => {
    const plan = planEdicion(
      borrador(),
      esquemaEdicion.parse({
        emisorId: '00000000-0000-0000-0000-0000000000e1',
        formaPago: 1,
        fechaVencimiento: null,
        descuentoGlobalPorcentaje: null,
        observaciones: null,
        items: [{ nombre: 'Otra cosa', cantidad: 3, precioUnitario: 1000 }],
        referencias: [],
      }),
    );
    expect(plan).toMatchObject({
      formaPago: 1,
      fechaVencimiento: null,
      descuentoGlobalPorcentaje: undefined,
      observaciones: null,
      items: [{ nombre: 'Otra cosa', cantidad: 3, precioUnitario: 1000 }],
      referencias: [],
    });
    expect([...plan.campos].sort()).toEqual(
      [
        'formaPago',
        'fechaVencimiento',
        'descuentoGlobalPorcentaje',
        'observaciones',
        'items',
        'referencias',
      ].sort(),
    );
  });

  it('cambia el tipo y agrega o quita los datos de guía', () => {
    const guia = planEdicion(
      borrador(),
      esquemaEdicion.parse({ tipoDte: 52, guia: { indTraslado: 5 } }),
    );
    expect(guia).toMatchObject({ tipoDte: 52, guia: { indTraslado: 5 } });
    const sinGuia = planEdicion(
      borrador({ tipoDte: 52, indTraslado: 1, tipoDespacho: 2 }),
      esquemaEdicion.parse({ tipoDte: 33, guia: null }),
    );
    expect(sinGuia.guia).toBeNull();
    expect(
      planEdicion(borrador({ indTraslado: 1, tipoDespacho: 2 }), esquemaEdicion.parse({})).guia,
    ).toEqual({ indTraslado: 1, tipoDespacho: 2 });
  });

  it('el esquema rechaza campos que no se editan, como emitir', () => {
    expect(esquemaEdicion.safeParse({ emitir: true }).success).toBe(false);
    expect(esquemaEdicion.safeParse({ items: [] }).success).toBe(false);
  });
});
