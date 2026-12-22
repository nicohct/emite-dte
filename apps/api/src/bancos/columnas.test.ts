import { describe, expect, it } from 'vitest';
import { esquemaMapeoCartola } from './bancos.schemas';
import {
  CartolaIlegible,
  detectarColumnas,
  filasCsv,
  leerCartola,
  leerConColumnas,
  leerFecha,
  muestraDeFilas,
  type MapeoCartola,
} from './lectores';

// Cartola sintética de un «banco desconocido» cuyas columnas no se reconocen por nombre.
const CSV = [
  'Banco Ejemplo;;;;',
  'Cuenta 000-000;;;;',
  'F. Mov;Glosa Op;Egr.;Ingr.;Disp.',
  '03/04/2026;Transferencia recibida;;150.000;250.000',
  '05/04/2026;Pago proveedor;40.000;;210.000',
  'Totales;;40.000;150.000;',
].join('\n');

const MAPEO: MapeoCartola = {
  filaEncabezado: 2,
  columnas: { fecha: 0, glosa: 1, cargo: 2, abono: 3, saldo: 4 },
  fechas: 'dma',
  centavos: false,
  invertirSigno: false,
};

describe('lector genérico por columnas', () => {
  it('no reconoce estas columnas por su nombre y pide elegirlas', async () => {
    expect(detectarColumnas(filasCsv(CSV))).toBeNull();
    const error = await leerCartola(Buffer.from(CSV), 'cartola.csv').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CartolaIlegible);
    expect((error as CartolaIlegible).codigo).toBe('CARTOLA_SIN_COLUMNAS');
  });

  it('con las columnas elegidas lee los movimientos, salta los totales y cuadra los saldos', async () => {
    const r = await leerCartola(Buffer.from(CSV), 'cartola.csv', MAPEO);
    expect(r.formato).toBe('columnas');
    expect(r.movimientos).toMatchObject([
      { fecha: '2026-04-03', glosa: 'Transferencia recibida', monto: 150_000, saldo: 250_000 },
      { fecha: '2026-04-05', glosa: 'Pago proveedor', monto: -40_000, saldo: 210_000 },
    ]);
    expect(r.saldoInicial).toBe(100_000);
    expect(r.saldoFinal).toBe(210_000);
    expect(r.avisos.some((a) => /no cuadran/.test(a))).toBe(false);
  });

  it('una sola columna de monto con signo invertido, en centavos y con fecha mes/día', () => {
    const filas = [
      ['04/03/2026', 'Pago proveedor', '4000000'],
      ['04/05/2026', 'Transferencia recibida', '-15000000'],
    ];
    const r = leerConColumnas(filas, {
      filaEncabezado: -1,
      columnas: { fecha: 0, glosa: 1, monto: 2 },
      fechas: 'mda',
      centavos: true,
      invertirSigno: true,
    });
    expect(r.movimientos).toMatchObject([
      { fecha: '2026-04-03', monto: -40_000 },
      { fecha: '2026-04-05', monto: 150_000 },
    ]);
  });

  it('leerFecha respeta el orden de día y mes, y no acepta fechas imposibles', () => {
    expect(leerFecha('03/04/2026')).toBe('2026-04-03');
    expect(leerFecha('03/04/2026', 'mda')).toBe('2026-03-04');
    expect(leerFecha('31/02/2026')).toBeNull();
    expect(leerFecha('2026/04/03')).toBe('2026-04-03');
  });

  it('las columnas reconocidas por nombre sirven de propuesta', () => {
    const m = detectarColumnas([
      ['Titular'],
      ['Fecha', 'Descripción', 'Cargos', 'Abonos', 'Saldo'],
    ]);
    expect(m).toEqual({
      filaEncabezado: 1,
      columnas: { fecha: 0, glosa: 1, cargo: 2, abono: 3, saldo: 4 },
      fechas: 'dma',
      centavos: false,
      invertirSigno: false,
    });
  });

  it('la muestra recorta filas, columnas y textos largos', () => {
    const filas = Array.from({ length: 30 }, (_, i) => [
      `fila ${i}`,
      'x'.repeat(60),
      new Date('2026-04-03'),
    ]);
    const m = muestraDeFilas(filas);
    expect(m).toHaveLength(25);
    expect(m[0]).toEqual(['fila 0', 'x'.repeat(40), '2026-04-03']);
  });

  it('el esquema exige fecha y algún monto, y no deja dos datos en la misma columna', () => {
    expect(esquemaMapeoCartola.safeParse(MAPEO).success).toBe(true);
    expect(
      esquemaMapeoCartola.safeParse({ ...MAPEO, columnas: { fecha: 0, glosa: 1 } }).success,
    ).toBe(false);
    expect(
      esquemaMapeoCartola.safeParse({ ...MAPEO, columnas: { fecha: 0, cargo: 2, abono: 2 } })
        .success,
    ).toBe(false);
  });
});

// Cartola sintética con el formato que exporta Banco de Chile («CartolaEmitida.xls»): texto con
// «;», aunque la extensión diga Excel, montos con ceros a la izquierda y signo, y el saldo al día.
const BANCO_CHILE = [
  'Empresa Ejemplo SpA                         (11111111-1) cta:000000000000',
  'Fecha;Detalle Movimiento;Cheque o Cargo;Deposito o Abono;Saldo;Docto. Nro.;Trn;Caja;Sucursal',
  '02/11/2026;PAGO:PROVEEDOR EJEMPLO                 ;+0000012500;00000000000;+0000000087500;00000000000;0000000001;0000000001;CENTRAL        ',
  '03/11/2026;TRASPASO DE:CLIENTE EJEMPLO SPA        ;00000000000;+0000040000;+0000000127500;00000001234;0000000002;0000000001;INTERNET       ',
  '05/11/2026;COMISION MENSUAL                       ;+0000002990;00000000000;+0000000124510;00000000000;0000000003;0000000001;CENTRAL        ',
].join('\r\n');

describe('cartola de Banco de Chile', () => {
  it('reconoce sus columnas por el nombre y cuadra los saldos sin elegir nada', async () => {
    const r = await leerCartola(Buffer.from(BANCO_CHILE, 'latin1'), 'CartolaEmitida.xls');
    expect(r.formato).toBe('tabla');
    expect(r.movimientos).toMatchObject([
      { fecha: '2026-11-02', glosa: 'PAGO:PROVEEDOR EJEMPLO', monto: -12_500, saldo: 87_500 },
      { fecha: '2026-11-03', monto: 40_000, saldo: 127_500, documento: '00000001234' },
      { fecha: '2026-11-05', monto: -2_990, saldo: 124_510 },
    ]);
    expect(r.saldoInicial).toBe(100_000);
    expect(r.saldoFinal).toBe(124_510);
    expect(r.avisos.some((a) => /no cuadran/.test(a))).toBe(false);
  });
});
