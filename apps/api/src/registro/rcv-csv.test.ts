import { describe, expect, it } from 'vitest';
import { datosDelNombre, leerRcvDetalle } from './rcv-csv';

// Cabeceras como las de «Descargar Detalles» del RCV (datos sintéticos).
export const CABECERA_VENTAS =
  'Nro;Tipo Doc;Tipo Venta;Rut cliente;Razon Social;Folio;Fecha Docto;Fecha Recepcion;Fecha Acuse Recibo;Fecha Reclamo;Monto Exento;Monto Neto;Monto IVA;Monto total;IVA Retenido Total;IVA Retenido Parcial;IVA no retenido;IVA propio;IVA Terceros;RUT Emisor Liquid. Factura;Neto Comision Liquid. Factura;Exento Comision Liquid. Factura;IVA Comision Liquid. Factura;IVA fuera de plazo;Tipo Docto. Referencia;Folio Docto. Referencia;Num. Ident. Receptor Extranjero;Nacionalidad Receptor Extranjero;Credito empresa constructora;Impto. Zona Franca (Ley 18211);Garantia Dep. Envases;Indicador Venta sin Costo;Indicador Servicio Periodico;Monto No facturable;Total Monto Periodo;Venta Pasajes Transporte Nacional;Venta Pasajes Transporte Internacional;Numero Interno;Codigo Sucursal;NCE o NDE sobre Fact. de Compra;Codigo Otro Imp.;Valor Otro Imp.;Tasa Otro Imp.';

export const CABECERA_COMPRAS =
  'Nro;Tipo Doc;Tipo Compra;RUT Proveedor;Razon Social;Folio;Fecha Docto;Fecha Recepcion;Fecha Acuse;Monto Exento;Monto Neto;Monto IVA Recuperable;Monto Iva No Recuperable;Codigo IVA No Rec.;Monto Total;Monto Neto Activo Fijo;IVA Activo Fijo;IVA uso Comun;Impto. Sin Derecho a Credito;IVA No Retenido;Tabacos Puros;Tabacos Cigarrillos;Tabacos Elaborados;NCE o NDE sobre Fact. de Compra;Codigo Otro Impuesto;Valor Otro Impuesto;Tasa Otro Impuesto';

/** Fila de ventas con las 43 columnas; las que no se nombran quedan vacías. */
export function filaVentas(valores: Record<string, string>): string {
  const nombres = CABECERA_VENTAS.split(';');
  return nombres.map((n) => valores[n] ?? '').join(';');
}

export function filaCompras(valores: Record<string, string>): string {
  const nombres = CABECERA_COMPRAS.split(';');
  return nombres.map((n) => valores[n] ?? '').join(';');
}

export const VENTAS_SINTETICAS = [
  CABECERA_VENTAS,
  filaVentas({
    Nro: '1',
    'Tipo Doc': '33',
    'Tipo Venta': 'Del Giro',
    'Rut cliente': '76000000-0',
    'Razon Social': 'Empresa de Prueba SpA',
    Folio: '1008',
    'Fecha Docto': '05/01/2026',
    'Fecha Recepcion': '05/01/2026 08:48:11',
    'Fecha Acuse Recibo': '13/01/2026 12:09:32',
    'Monto Exento': '0',
    'Monto Neto': '167200',
    'Monto IVA': '31768',
    'Monto total': '198968',
    'IVA Retenido Total': '0',
  }),
  filaVentas({
    Nro: '2',
    'Tipo Doc': '61',
    'Tipo Venta': 'Del Giro',
    'Rut cliente': '76000000-0',
    'Razon Social': '"Empresa ""Uno"" SpA"',
    Folio: '75',
    'Fecha Docto': '20/01/2026',
    'Fecha Recepcion': '20/01/2026 09:00:00',
    'Fecha Reclamo': '',
    'Monto Exento': '0',
    'Monto Neto': '1.000',
    'Monto IVA': '190',
    'Monto total': '1.190',
    'Tipo Docto. Referencia': '33',
    'Folio Docto. Referencia': '1008',
  }),
  filaVentas({
    Nro: '3',
    'Tipo Doc': '39',
    'Tipo Venta': 'Del Giro',
    'Rut cliente': '',
    'Razon Social': '',
    Folio: '12',
    'Fecha Docto': '28/01/2026',
    'Monto Exento': '0',
    'Monto Neto': '8403',
    'Monto IVA': '1597',
    'Monto total': '10000',
  }),
].join('\r\n');

export const COMPRAS_SINTETICAS = [
  CABECERA_COMPRAS,
  filaCompras({
    Nro: '1',
    'Tipo Doc': '33',
    'Tipo Compra': 'Del Giro',
    'RUT Proveedor': '77000000-9',
    'Razon Social': 'Proveedor de Prueba Ltda',
    Folio: '5001',
    'Fecha Docto': '03/01/2026',
    'Fecha Recepcion': '03/01/2026 10:15:00',
    'Fecha Acuse': '11/01/2026 00:00:00',
    'Monto Exento': '0',
    'Monto Neto': '100000',
    'Monto IVA Recuperable': '19000',
    'Monto Iva No Recuperable': '0',
    'Monto Total': '119000',
  }),
  filaCompras({
    Nro: '2',
    'Tipo Doc': '33',
    'Tipo Compra': 'Activo Fijo',
    'RUT Proveedor': '77000000-9',
    'Razon Social': 'Proveedor de Prueba Ltda',
    Folio: '5002',
    'Fecha Docto': '10/01/2026',
    'Fecha Recepcion': '10/01/2026 10:15:00',
    'Monto Exento': '0',
    'Monto Neto': '500000',
    'Monto IVA Recuperable': '0',
    'Monto Iva No Recuperable': '0',
    'Monto Total': '595000',
    'Monto Neto Activo Fijo': '500000',
    'IVA Activo Fijo': '95000',
  }),
  filaCompras({
    Nro: '3',
    'Tipo Doc': '33',
    'Tipo Compra': 'Del Giro',
    'RUT Proveedor': '78000000-7',
    'Razon Social': 'Otro Proveedor SA',
    Folio: '77',
    'Fecha Docto': '15/01/2026',
    'Fecha Recepcion': '15/01/2026 18:00:00',
    'Monto Exento': '0',
    'Monto Neto': '20000',
    'Monto IVA Recuperable': '0',
    'Monto Iva No Recuperable': '3800',
    'Codigo IVA No Rec.': '3',
    'Monto Total': '23800',
    'Codigo Otro Impuesto': '15',
    'Valor Otro Impuesto': '2000',
    'Tasa Otro Impuesto': '10.00',
  }),
  // Declaración de ingreso de una importación: el SII la lista con un RUT genérico y folio largo.
  filaCompras({
    Nro: '4',
    'Tipo Doc': '914',
    'Tipo Compra': 'Del Giro',
    'RUT Proveedor': '55555555-5',
    'Razon Social': 'Aduana',
    Folio: '801000001',
    'Fecha Docto': '24/01/2026',
    'Fecha Recepcion': '24/01/2026 00:49:32',
    'Monto Neto': '100000',
    'Monto IVA Recuperable': '19000',
    'Monto Total': '119000',
  }),
  // Exenta electrónica sin montos (pasa en el CSV real).
  filaCompras({
    Nro: '5',
    'Tipo Doc': '34',
    'Tipo Compra': 'Del Giro',
    'RUT Proveedor': '78000000-7',
    'Razon Social': 'Otro Proveedor SA',
    Folio: '78',
    'Fecha Docto': '10/01/2026',
    'Fecha Recepcion': '11/01/2026 10:22:55',
  }),
].join('\r\n');

describe('leerRcvDetalle', () => {
  it('lee ventas con todas las columnas, fechas con hora, referencias y boletas sin RUT', () => {
    const r = leerRcvDetalle(VENTAS_SINTETICAS, 'ventas');
    expect(r.errores).toEqual([]);
    expect(r.filas).toHaveLength(3);
    expect(r.filas[0]).toMatchObject({
      linea: 2,
      tipoDte: 33,
      folio: 1008,
      fechaEmision: '2026-01-05',
      fechaRecepcionSii: '2026-01-05T08:48:11',
      fechaAcuse: '2026-01-13T12:09:32',
      fechaReclamo: null,
      rutContraparte: '76000000-0',
      razonSocial: 'Empresa de Prueba SpA',
      tipoTransaccion: 'Del Giro',
      montoNeto: 167200,
      iva: 31768,
      montoTotal: 198968,
      otrosImpuestos: [],
      refTipo: null,
    });
    expect(r.filas[1]).toMatchObject({
      tipoDte: 61,
      folio: 75,
      razonSocial: 'Empresa "Uno" SpA',
      montoNeto: 1000,
      montoTotal: 1190,
      refTipo: 33,
      refFolio: 1008,
    });
    expect(r.filas[2]).toMatchObject({ tipoDte: 39, folio: 12, rutContraparte: '', iva: 1597 });
    expect(r.filas[0]!.original['Monto total']).toBe('198968');
  });

  it('lee compras con IVA recuperable, no recuperable, activo fijo y otros impuestos', () => {
    const r = leerRcvDetalle(COMPRAS_SINTETICAS, 'compras');
    expect(r.errores).toEqual([]);
    expect(r.filas.map((f) => f.folio)).toEqual([5001, 5002, 77, 801000001, 78]);
    expect(r.filas[3]).toMatchObject({ tipoDte: 914, rutContraparte: '55555555-5', iva: 19000 });
    expect(r.filas[4]).toMatchObject({ tipoDte: 34, montoExento: 0, montoTotal: 0 });
    expect(r.filas[0]).toMatchObject({
      rutContraparte: '77000000-9',
      tipoTransaccion: 'Del Giro',
      iva: 19000,
      ivaNoRecuperable: 0,
      fechaAcuse: '2026-01-11T00:00:00',
    });
    expect(r.filas[1]).toMatchObject({
      tipoTransaccion: 'Activo Fijo',
      iva: 0,
      netoActivoFijo: 500000,
      ivaActivoFijo: 95000,
    });
    expect(r.filas[2]).toMatchObject({
      ivaNoRecuperable: 3800,
      codigoIvaNoRecuperable: '3',
      otrosImpuestos: [{ codigo: '15', valor: 2000, tasa: 10 }],
    });
  });

  it('informa cada fila inválida con su línea y sigue con el resto', () => {
    const r = leerRcvDetalle(
      [
        CABECERA_VENTAS,
        filaVentas({
          'Tipo Doc': '33',
          'Rut cliente': '1-1',
          Folio: '5',
          'Fecha Docto': '01/01/2026',
          'Monto total': '1',
        }),
        filaVentas({
          'Tipo Doc': '33',
          'Rut cliente': '76000000-0',
          Folio: 'x',
          'Fecha Docto': '01/01/2026',
          'Monto total': '1',
        }),
        filaVentas({
          'Tipo Doc': '33',
          'Rut cliente': '76000000-0',
          Folio: '6',
          'Fecha Docto': '2026-01-02',
          'Monto total': '1',
        }),
      ].join('\n'),
      'ventas',
    );
    expect(r.errores).toEqual([
      { linea: 2, motivo: 'RUT inválido «1-1»' },
      { linea: 3, motivo: 'folio inválido' },
    ]);
    expect(r.filas.map((f) => f.folio)).toEqual([6]);
  });

  it('rechaza un archivo de compras subido como ventas y una cabecera ajena', () => {
    expect(leerRcvDetalle(COMPRAS_SINTETICAS, 'ventas').errores[0]!.motivo).toMatch(
      /parece el detalle de compras/,
    );
    expect(leerRcvDetalle('a;b;c\n1;2;3', 'compras').errores[0]!.motivo).toMatch(
      /faltan las columnas/,
    );
  });
});

describe('datosDelNombre', () => {
  it('reconoce los nombres que pone el SII', () => {
    expect(datosDelNombre('RCV_VENTA_76000000-0_202601.csv')).toEqual({
      operacion: 'ventas',
      estado: 'REGISTRO',
      rut: '76000000-0',
      periodo: '2026-01',
    });
    expect(datosDelNombre('RCV_COMPRA_PENDIENTE_76000000-0_202602.csv')).toEqual({
      operacion: 'compras',
      estado: 'PENDIENTE',
      rut: '76000000-0',
      periodo: '2026-02',
    });
    expect(datosDelNombre('RCV_COMPRA_NO_INCLUIR_76000000-0_202602 (1).csv')?.estado).toBe(
      'NO_INCLUIR',
    );
    expect(datosDelNombre('RCV_COMPRA_RECLAMADOS_76000000-0_202602.csv')?.estado).toBe('RECLAMADO');
    expect(datosDelNombre('ventas enero.csv')).toBeNull();
  });
});
