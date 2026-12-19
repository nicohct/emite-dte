import { describe, expect, it } from 'vitest';
import { leerRcvVentas } from './rcv';

// Cabecera como la del archivo «Descargar Detalles» de ventas del RCV (datos sintéticos).
const CABECERA =
  'Nro;Tipo Doc;Tipo Venta;Rut cliente;Razon Social;Folio;Fecha Docto;Fecha Recepcion;Fecha Acuse Recibo;Fecha Reclamo;Monto Exento;Monto Neto;Monto IVA;Monto total;IVA Retenido Total';

describe('leerRcvVentas', () => {
  it('lee facturas y notas con columnas por nombre, fechas dd/mm/aaaa y montos enteros', () => {
    const r = leerRcvVentas(
      [
        CABECERA,
        '1;33;Del Giro;76000000-0;Empresa de Prueba SpA;407;15/12/2025;15/12/2025 10:20:01;;;0;10000;1900;11900;0',
        '2;61;Del Giro;76000000-0;"Empresa ""Uno"" SpA";80;03/04/2026;03/04/2026 09:00:00;;;0;1.000;190;1.190;0',
      ].join('\r\n'),
    );
    expect(r.errores).toEqual([]);
    expect(r.filas).toEqual([
      expect.objectContaining({
        linea: 2,
        tipoDte: 33,
        folio: 407,
        fechaEmision: '2025-12-15',
        receptorRut: '76000000-0',
        receptorRazonSocial: 'Empresa de Prueba SpA',
        montoNeto: 10000,
        iva: 1900,
        montoTotal: 11900,
      }),
      expect.objectContaining({
        tipoDte: 61,
        folio: 80,
        receptorRazonSocial: 'Empresa "Uno" SpA',
        montoNeto: 1000,
        montoTotal: 1190,
      }),
    ]);
    expect(r.filas[0]!.original['Folio']).toBe('407');
  });

  it('omite boletas y resúmenes, y anota filas inválidas sin detenerse', () => {
    const r = leerRcvVentas(
      [
        CABECERA,
        '1;39;Del Giro;66666666-6;Boletas;0;31/12/2025;;;;0;106723;20277;127000;0',
        '2;33;Del Giro;76000000-1;Otra;408;16/12/2025;;;;0;1;0;1;0',
        '3;33;Del Giro;76000000-0;Otra;409;2025-13;;;;0;1;0;1;0',
        '4;33;Del Giro;76000000-0;Buena;1000;17/12/2025;;;;0;100;19;119;0',
      ].join('\n'),
    );
    expect(r.omitidas).toEqual([{ linea: 2, tipoDte: 39 }]);
    expect(r.errores.map((e) => e.linea)).toEqual([3, 4]);
    expect(r.filas.map((f) => f.folio)).toEqual([1000]);
  });

  it('rechaza un archivo que no es el detalle de ventas', () => {
    const r = leerRcvVentas('Fecha;Glosa;Monto\n01/01/2026;x;1');
    expect(r.filas).toEqual([]);
    expect(r.errores[0]!.motivo).toMatch(/faltan las columnas/);
  });
});
