import { describe, expect, it } from 'vitest';
import { DocumentoInvalidoError, construirDatosSii, validarDocumento } from './documento';
import { RECEPTOR_PRUEBA, facturaPrueba } from './pruebas/fixtures';

describe('validarDocumento', () => {
  it('acepta una factura mínima', () => {
    expect(validarDocumento(facturaPrueba())).toEqual([]);
  });

  it('detecta RUT inválido, folio inválido, fecha inválida y sin líneas', () => {
    const errores = validarDocumento(
      facturaPrueba({
        folio: 0,
        fechaEmision: '20-10-2026',
        items: [],
        receptor: { ...RECEPTOR_PRUEBA, rut: '1-1' },
      }),
    );
    expect(errores).toEqual(
      expect.arrayContaining([
        'RUT del receptor inválido',
        'Folio inválido',
        'Fecha de emisión inválida (AAAA-MM-DD)',
        'El documento no tiene líneas',
      ]),
    );
  });

  it('exige referencia en notas de crédito y débito', () => {
    expect(validarDocumento(facturaPrueba({ tipo: 61 }))).toContain(
      'El tipo 61 exige al menos una referencia',
    );
    expect(
      validarDocumento(
        facturaPrueba({
          tipo: 61,
          referencias: [
            { tipoDocumento: '33', folio: '10', fecha: '2026-10-01', codigo: 1, razon: 'Anula' },
          ],
        }),
      ),
    ).toEqual([]);
  });
});

describe('construirDatosSii', () => {
  it('produce el encabezado, detalle y totales con los nombres del SII', () => {
    const { datos, calculo } = construirDatosSii(facturaPrueba());
    expect(datos.Encabezado).toMatchObject({
      IdDoc: { TipoDTE: 33, Folio: 15, FchEmis: '2026-10-20', FmaPago: 1 },
      Emisor: {
        RUTEmisor: '76000000-0',
        RznSoc: 'EMPRESA DE PRUEBA SPA',
        Acteco: 469000,
        CmnaOrigen: 'Santiago',
      },
      Receptor: {
        RUTRecep: '60803000-K',
        RznSocRecep: 'SERVICIO DE IMPUESTOS INTERNOS',
        DirRecep: 'TEATINOS 120',
      },
      Totales: { MntNeto: 1000, TasaIVA: 19, IVA: 190, MntTotal: 1190 },
    });
    expect(datos.Detalle).toEqual([
      {
        NroLinDet: 1,
        NmbItem: 'Servicio de prueba',
        QtyItem: 1,
        UnmdItem: 'UN',
        PrcItem: 1000,
        MontoItem: 1000,
      },
    ]);
    expect(calculo.totales.total).toBe(1190);
  });

  it('omite MntNeto, TasaIVA e IVA en un documento totalmente exento', () => {
    const { datos } = construirDatosSii(
      facturaPrueba({
        tipo: 34,
        items: [{ nombre: 'Exento', cantidad: 1, precioUnitario: 5000, exento: true }],
      }),
    );
    expect(datos.Encabezado).toMatchObject({ Totales: { MntExe: 5000, MntTotal: 5000 } });
    const totales = (datos.Encabezado as { Totales: Record<string, unknown> }).Totales;
    expect(totales).not.toHaveProperty('MntNeto');
    expect(totales).not.toHaveProperty('IVA');
    expect(datos.Detalle).toEqual([expect.objectContaining({ IndExe: 1 })]);
  });

  it('traduce referencias y descuento global', () => {
    const { datos } = construirDatosSii(
      facturaPrueba({
        descuentoGlobalPorcentaje: 10,
        referencias: [
          { tipoDocumento: '801', folio: 'OC-55', fecha: '2026-10-15', razon: 'Orden de compra' },
        ],
      }),
    );
    expect(datos.DscRcgGlobal).toEqual([
      { NroLinDR: 1, TpoMov: 'D', GlosaDR: 'Descuento global', TpoValor: '%', ValorDR: 10 },
    ]);
    expect(datos.Referencia).toEqual([
      {
        NroLinRef: 1,
        TpoDocRef: '801',
        FolioRef: 'OC-55',
        FchRef: '2026-10-15',
        RazonRef: 'Orden de compra',
      },
    ]);
    expect(datos.Encabezado).toMatchObject({ Totales: { MntNeto: 900, IVA: 171, MntTotal: 1071 } });
  });

  it('lanza DocumentoInvalidoError con la lista de errores', () => {
    expect(() => construirDatosSii(facturaPrueba({ items: [] }))).toThrow(DocumentoInvalidoError);
  });

  it('guía de despacho: exige indicador de traslado y lo pone en IdDoc', () => {
    expect(validarDocumento(facturaPrueba({ tipo: 52 }))).toContain(
      'La guía de despacho exige el indicador de traslado (guia.indTraslado)',
    );
    const { datos } = construirDatosSii(
      facturaPrueba({ tipo: 52, folio: 101, guia: { indTraslado: 1, tipoDespacho: 1 } }),
    );
    expect(datos.Encabezado).toMatchObject({
      IdDoc: { TipoDTE: 52, Folio: 101, TipoDespacho: 1, IndTraslado: 1 },
    });
    // Retiro del receptor (TipoDespacho 1): sin área de transporte.
    expect(datos.Encabezado).not.toHaveProperty('Transporte');
  });
});

describe('transporte (Res. Ex. SII 144/2026)', () => {
  const TRANSPORTE = {
    patente: 'abcd12',
    patenteCarro: 'JK1234',
    rutTransportista: '76.000.000-0',
    rutChofer: '11111111-1',
    nombreChofer: 'Chofer de Prueba',
    fechaSalida: '2026-11-04',
    horaSalida: '08:30',
    fechaLlegada: '2026-11-05',
  };

  it('la guía con despacho del emisor exige los datos del traslado', () => {
    const errores = validarDocumento(
      facturaPrueba({ tipo: 52, guia: { indTraslado: 1, tipoDespacho: 2 } }),
    );
    expect(errores.join(' ')).toMatch(
      /patente del vehículo, RUT del transportista, RUT del chofer, nombre del chofer, fecha de salida/,
    );
    // Sin TipoDespacho también se exigen: sólo el retiro del receptor los libera.
    expect(validarDocumento(facturaPrueba({ tipo: 52, guia: { indTraslado: 5 } }))).not.toEqual([]);
  });

  it('pone <Transporte> entre Receptor y Totales, en el orden del XSD', () => {
    const { datos } = construirDatosSii(
      facturaPrueba({
        tipo: 52,
        guia: { indTraslado: 1, tipoDespacho: 2 },
        transporte: TRANSPORTE,
      }),
    );
    const enc = datos.Encabezado as Record<string, unknown>;
    expect(Object.keys(enc)).toEqual(['IdDoc', 'Emisor', 'Receptor', 'Transporte', 'Totales']);
    expect(enc.Transporte).toEqual({
      Patente: 'ABCD12',
      PatenteCarro: 'JK1234',
      RUTTrans: '76000000-0',
      Chofer: { RUTChofer: '11111111-1', NombreChofer: 'Chofer de Prueba' },
      DirDest: 'TEATINOS 120',
      CmnaDest: 'Santiago',
      CiudadDest: 'Santiago',
      FchSalida: '2026-11-04',
      HraSalida: '08:30:00',
      FchLlegada: '2026-11-05',
    });
    expect(Object.keys(enc.Transporte as object)).toEqual([
      'Patente',
      'PatenteCarro',
      'RUTTrans',
      'Chofer',
      'DirDest',
      'CmnaDest',
      'CiudadDest',
      'FchSalida',
      'HraSalida',
      'FchLlegada',
    ]);
  });

  it('acepta «Diferido» y «Sin Dato»: literal en texto, omitido en RUT y fechas', () => {
    const doc = facturaPrueba({
      tipo: 52,
      guia: { indTraslado: 2, tipoDespacho: 3 },
      transporte: {
        patente: 'Diferido',
        rutTransportista: 'Sin Dato',
        rutChofer: 'Diferido',
        nombreChofer: 'Diferido',
        fechaSalida: 'Diferido',
        direccionDestino: 'Bodega 3, Av. Prueba 100',
        comunaDestino: 'Quilicura',
      },
    });
    expect(validarDocumento(doc)).toEqual([]);
    const enc = construirDatosSii(doc).datos.Encabezado as Record<string, unknown>;
    expect(enc.Transporte).toEqual({
      Patente: 'Diferido',
      DirDest: 'Bodega 3, Av. Prueba 100',
      CmnaDest: 'Quilicura',
    });
  });

  it('valida formatos y largos', () => {
    const errores = validarDocumento(
      facturaPrueba({
        tipo: 52,
        guia: { indTraslado: 1, tipoDespacho: 2 },
        transporte: {
          ...TRANSPORTE,
          patente: 'MUY-LARGA-123',
          rutChofer: '1-1',
          fechaSalida: '04-11-2026',
          horaSalida: '25:00',
        },
      }),
    );
    expect(errores).toEqual(
      expect.arrayContaining([
        'Transporte: patente de más de 8 caracteres',
        'Transporte: RUT del chofer inválido',
        'Transporte: fecha de salida inválida (AAAA-MM-DD)',
        'Transporte: hora de salida inválida (HH:MM)',
      ]),
    );
  });

  it('la factura los lleva si vienen, pero no los exige; las notas no los aceptan', () => {
    expect(validarDocumento(facturaPrueba())).toEqual([]);
    const enc = construirDatosSii(facturaPrueba({ transporte: TRANSPORTE })).datos
      .Encabezado as Record<string, unknown>;
    expect(enc.Transporte).toMatchObject({ Patente: 'ABCD12', DirDest: 'TEATINOS 120' });
    expect(
      validarDocumento(
        facturaPrueba({
          tipo: 61,
          transporte: TRANSPORTE,
          referencias: [{ tipoDocumento: '33', folio: '1', fecha: '2026-10-01', codigo: 1 }],
        }),
      ),
    ).toContain('El tipo 61 no lleva datos de transporte (sólo 33, 34 y 52)');
  });
});

describe('códigos de la línea', () => {
  const xmlDe = (items: Parameters<typeof facturaPrueba>[0]['items']) =>
    JSON.stringify(construirDatosSii(facturaPrueba({ items })));

  it('el código interno va como INT1 y el código de barras como segundo CdgItem', () => {
    const datos = construirDatosSii(
      facturaPrueba({
        items: [
          {
            nombre: 'Fregadora',
            codigo: 'LIK-M2',
            codigoBarras: '4006381333931',
            cantidad: 1,
            precioUnitario: 1000,
          },
        ],
      }),
    ) as unknown as { datos: { Detalle: Array<{ CdgItem: unknown }> } };
    expect(JSON.stringify(datos)).toContain(
      '"CdgItem":[{"TpoCodigo":"INT1","VlrCodigo":"LIK-M2"},{"TpoCodigo":"EAN13","VlrCodigo":"4006381333931"}]',
    );
  });

  it('un código de barras inválido no va al SII', () => {
    expect(
      xmlDe([
        {
          nombre: 'X',
          codigo: 'X1',
          codigoBarras: '4006381333932',
          cantidad: 1,
          precioUnitario: 1,
        },
      ]),
    ).not.toContain('EAN13');
  });
});
