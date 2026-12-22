import { describe, expect, it } from 'vitest';
import type { DteDetalle, Empresa } from '../tipos';
import {
  avisoReferencia,
  calcular,
  cuerpoDte,
  cuerpoEdicion,
  documentoReferenciado,
  formDesdeDte,
  formDuplicado,
  leerNumero,
  lineaVacia,
  transporteVacio,
  type FormDte,
} from './modelo';

function form(extra: Partial<FormDte> = {}): FormDte {
  return {
    tipoDte: 33,
    fechaEmision: '2026-10-20',
    formaPago: 1,
    fechaVencimiento: '',
    receptorRut: '76000000-K',
    direccionId: '',
    contacto: '',
    lineas: [],
    referencias: [],
    descuentoGlobalPct: '',
    preciosConIva: false,
    indTraslado: '',
    tipoDespacho: '',
    amparaTraslado: false,
    transporte: transporteVacio(),
    observaciones: '',
    ...extra,
  };
}

describe('leerNumero', () => {
  it('acepta formatos chilenos', () => {
    expect(leerNumero('4.201,68')).toBe(4201.68);
    expect(leerNumero('$ 12.345')).toBe(12345);
    expect(leerNumero('4201.68')).toBe(4201.68);
    expect(leerNumero('')).toBeNaN();
  });
});

describe('calcular', () => {
  it('calcula en vivo como el servidor, con precios con IVA y una línea exenta', () => {
    const f = form({
      preciosConIva: true,
      lineas: [
        { ...lineaVacia(), nombre: 'Envío', precio: '5.000' },
        { ...lineaVacia(), nombre: 'Libro', precio: '10000', exento: true },
      ],
    });
    const { resultado, errores } = calcular(f);
    expect(errores).toEqual([]);
    expect(resultado.totales).toEqual({ neto: 4202, exento: 10000, iva: 798, total: 15000 });
  });

  it('exige referencia en notas de crédito y traslado en guías', () => {
    const linea = { ...lineaVacia(), nombre: 'X', precio: '100' };
    expect(calcular(form({ tipoDte: 61, lineas: [linea] })).errores).toContain(
      'Las notas de crédito y débito deben referenciar el documento que modifican',
    );
    expect(calcular(form({ tipoDte: 52, lineas: [linea] })).errores).toContain(
      'Indique el tipo de traslado',
    );
  });

  it('trata todas las líneas como exentas en la factura exenta (34)', () => {
    const f = form({ tipoDte: 34, lineas: [{ ...lineaVacia(), nombre: 'Curso', precio: '1000' }] });
    expect(calcular(f).resultado.totales).toEqual({ neto: 0, exento: 1000, iva: 0, total: 1000 });
  });
});

describe('cuerpoDte', () => {
  it('arma POST /dtes con receptor por RUT, producto, referencia y crédito', () => {
    const f = form({
      formaPago: 2,
      fechaVencimiento: '2026-11-19',
      direccionId: 'd1',
      lineas: [
        {
          ...lineaVacia(),
          productoId: 'p1',
          codigo: 'SRV-1',
          nombre: 'Servicio',
          cantidad: '2',
          unidad: 'hrs',
          precio: '4201,68',
          descuentoPct: '10',
        },
      ],
      referencias: [
        {
          clave: 'r',
          tipoDocumento: '801',
          folio: 'OC-1',
          fecha: '2026-10-15',
          codigo: '',
          razon: '',
        },
      ],
    });
    expect(cuerpoDte(f, 'e1', true)).toEqual({
      emisorId: 'e1',
      tipoDte: 33,
      emitir: true,
      fechaEmision: '2026-10-20',
      formaPago: 2,
      fechaVencimiento: '2026-11-19',
      receptor: { rut: '76000000-K', direccionId: 'd1' },
      items: [
        {
          productoId: 'p1',
          codigo: 'SRV-1',
          nombre: 'Servicio',
          cantidad: 2,
          unidad: 'HRS',
          precioUnitario: 4201.68,
          descuentoPorcentaje: 10,
          exento: false,
        },
      ],
      referencias: [{ tipoDocumento: '801', folio: 'OC-1', fecha: '2026-10-15' }],
    });
  });

  it('la guía lleva traslado y no forma de pago', () => {
    const f = form({
      tipoDte: 52,
      indTraslado: '5',
      lineas: [{ ...lineaVacia(), nombre: 'Equipo', precio: '0' }],
    });
    const cuerpo = cuerpoDte(f, 'e1', false);
    expect(cuerpo.guia).toEqual({ indTraslado: 5 });
    expect(cuerpo).not.toHaveProperty('formaPago');
  });

  it('la guía con despacho del emisor exige transporte; acepta «Diferido» y «Sin Dato»', () => {
    const base = {
      tipoDte: 52 as const,
      indTraslado: '1',
      tipoDespacho: '2',
      lineas: [{ ...lineaVacia(), nombre: 'Equipo', precio: '1000' }],
    };
    expect(calcular(form(base)).errores.join(' ')).toMatch(
      /Transporte: falta patente, RUT del transportista, RUT del chofer, nombre del chofer, fecha de salida/,
    );
    const f = form({
      ...base,
      transporte: {
        ...transporteVacio('2026-11-04'),
        patente: 'ab cd 12',
        rutTransportista: '76000000-0',
        rutChofer: 'Diferido',
        nombreChofer: 'Sin Dato',
      },
    });
    expect(calcular(f).errores).toEqual([]);
    expect(cuerpoDte(f, 'e1', false).transporte).toEqual({
      patente: 'ABCD12',
      rutTransportista: '76000000-0',
      rutChofer: 'Diferido',
      nombreChofer: 'Sin Dato',
      fechaSalida: '2026-11-04',
    });
    // Retira el receptor: sin transporte.
    const retira = form({ ...base, tipoDespacho: '1' });
    expect(calcular(retira).errores).toEqual([]);
    expect(cuerpoDte(retira, 'e1', false)).not.toHaveProperty('transporte');
  });

  it('la factura lleva transporte sólo si ampara el traslado', () => {
    const t = { ...transporteVacio('2026-11-04'), patente: 'ZZZZ99' };
    expect(cuerpoDte(form({ transporte: t }), 'e1', false)).not.toHaveProperty('transporte');
    expect(
      cuerpoDte(form({ transporte: t, amparaTraslado: true }), 'e1', false).transporte,
    ).toEqual({ patente: 'ZZZZ99', fechaSalida: '2026-11-04' });
  });
});

describe('edición de borradores', () => {
  const borrador = {
    tipoDte: 33,
    fechaEmision: '2026-10-20T00:00:00.000Z',
    formaPago: 2,
    fechaVencimiento: '2026-11-19T00:00:00.000Z',
    receptorSnapshot: {
      rut: '76000000-K',
      razonSocial: 'Empresa de Prueba',
      direccion: 'Sucursal 2',
      comuna: 'Maipú',
      contacto: 'Otra Persona',
    },
    items: [
      {
        nroLinea: 1,
        productoId: 'p1',
        codigo: 'SRV-1',
        nombre: 'Servicio',
        descripcion: null,
        cantidad: 1.5,
        unidad: 'HRS',
        precioUnitario: 4201.68,
        descuentoPct: 5,
        descuentoMonto: 315,
        monto: 5987,
        exento: false,
      },
    ],
    referencias: [
      {
        nroLinea: 1,
        tipoDocRef: '801',
        folioRef: 'OC-1',
        fechaRef: '2026-10-15T00:00:00.000Z',
        codigoRef: null,
        razon: null,
      },
    ],
    descuentoGlobalPct: 10,
    indTraslado: null,
    tipoDespacho: null,
    observaciones: 'Pedido 123',
  } as unknown as DteDetalle;
  const cliente = {
    direcciones: [
      { id: 'd1', direccion: 'Casa matriz', comuna: 'Santiago', esPrincipal: true },
      { id: 'd2', direccion: 'Sucursal 2', comuna: 'Maipú', esPrincipal: false },
    ],
    contactos: [{ nombre: 'Ana Prueba' }, { nombre: 'Otra Persona' }],
  } as unknown as Empresa;

  it('arma el formulario desde el borrador, con la dirección y el contacto que tenía', () => {
    const f = formDesdeDte(borrador, cliente);
    expect(f).toMatchObject({
      fechaEmision: '2026-10-20',
      formaPago: 2,
      fechaVencimiento: '2026-11-19',
      receptorRut: '76000000-K',
      direccionId: 'd2',
      contacto: 'Otra Persona',
      descuentoGlobalPct: '10',
      observaciones: 'Pedido 123',
      referencias: [{ tipoDocumento: '801', folio: 'OC-1', fecha: '2026-10-15', codigo: '' }],
    });
    expect(f.lineas[0]).toMatchObject({ cantidad: '1,5', precio: '4201,68', descuentoPct: '5' });
    // 1,5 × 4.201,68 = 6.303 − 5 % = 5.988; con el 10 % global, neto 5.389.
    expect(calcular(f).resultado.totales.neto).toBe(5389);
  });

  it('duplicar copia líneas y dirección con fecha de hoy, sin referencias ni observaciones', () => {
    const credito = { ...cliente, condicionPago: 'credito', diasCredito: 30 } as Empresa;
    const f = formDuplicado(borrador, credito, '2026-12-21');
    expect(f).toMatchObject({
      fechaEmision: '2026-12-21',
      formaPago: 2,
      fechaVencimiento: '2027-01-20',
      direccionId: 'd2',
      descuentoGlobalPct: '10',
      referencias: [],
      observaciones: '',
    });
    expect(f.lineas).toHaveLength(1);
    expect(f.lineas[0]).toMatchObject({ codigo: 'SRV-1', cantidad: '1,5' });
    const contado = { ...cliente, condicionPago: 'contado', diasCredito: 0 } as Empresa;
    expect(formDuplicado(borrador, contado, '2026-12-21')).toMatchObject({
      formaPago: 1,
      fechaVencimiento: '',
    });
  });

  it('el cuerpo del PATCH limpia explícitamente lo que el usuario quitó', () => {
    const f = {
      ...formDesdeDte(borrador, cliente),
      formaPago: 1 as const,
      referencias: [],
      descuentoGlobalPct: '',
      observaciones: '',
    };
    const c = cuerpoEdicion(f);
    expect(c).toMatchObject({
      formaPago: 1,
      fechaVencimiento: null,
      descuentoGlobalPorcentaje: null,
      guia: null,
      observaciones: null,
      referencias: [],
    });
    expect(c).not.toHaveProperty('emisorId');
    expect(c).not.toHaveProperty('emitir');
    expect(cuerpoEdicion(formDesdeDte(borrador, cliente))).toMatchObject({
      fechaVencimiento: '2026-11-19',
      descuentoGlobalPorcentaje: 10,
      observaciones: 'Pedido 123',
    });
  });
});

describe('aviso de nota contra un documento no aceptado', () => {
  it('reconoce la referencia a un documento propio sólo en notas', () => {
    expect(documentoReferenciado(61, { tipoDocumento: '33', folio: ' 50 ' })).toEqual({
      tipo: 33,
      folio: 50,
    });
    expect(documentoReferenciado(56, { tipoDocumento: '61', folio: '102' })).toEqual({
      tipo: 61,
      folio: 102,
    });
    expect(documentoReferenciado(33, { tipoDocumento: '33', folio: '50' })).toBeNull();
    expect(documentoReferenciado(61, { tipoDocumento: '801', folio: '50' })).toBeNull();
    expect(documentoReferenciado(61, { tipoDocumento: '33', folio: 'A-50' })).toBeNull();
    expect(documentoReferenciado(61, { tipoDocumento: '33', folio: '' })).toBeNull();
  });

  it('avisa si el SII rechazó el documento o aún no responde', () => {
    expect(avisoReferencia({ tipoDte: 33, folio: 50, estado: 'rechazado' })).toMatch(
      /rechazó la factura electrónica N° 50/,
    );
    expect(avisoReferencia({ tipoDte: 33, folio: 51, estado: 'enviado_sii' })).toMatch(
      /aún no tiene respuesta/,
    );
    expect(avisoReferencia({ tipoDte: 33, folio: 51, estado: 'emitido' })).toMatch(
      /aún no tiene respuesta/,
    );
    expect(avisoReferencia({ tipoDte: 61, folio: 4, estado: 'folio_anulado' })).toMatch(/anulado/);
  });

  it('no avisa por lo aceptado ni por el historial importado', () => {
    for (const estado of ['aceptado', 'aceptado_reparos', 'importado'] as const) {
      expect(avisoReferencia({ tipoDte: 33, folio: 101, estado })).toBeNull();
    }
  });
});
