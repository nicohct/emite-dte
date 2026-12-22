import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import {
  CartolaIlegible,
  deducirSaldos,
  huellas,
  leerCartola,
  leerFecha,
  leerMonto,
  leerMt940,
  leerTabla,
} from './lectores';

// Datos sintéticos: no corresponden a ninguna cuenta real.

describe('leerMonto', () => {
  it('entiende los formatos de los bancos', () => {
    expect(leerMonto('$ 1.234.567')).toBe(1234567);
    expect(leerMonto('-1.234')).toBe(-1234);
    expect(leerMonto('$ -12.000')).toBe(-12000);
    expect(leerMonto('(5.000)')).toBe(-5000);
    expect(leerMonto('1.234,50')).toBe(1235);
    expect(leerMonto('1,234,567')).toBe(1234567);
    expect(leerMonto('2500')).toBe(2500);
    expect(leerMonto(1500.4)).toBe(1500);
    expect(leerMonto('')).toBeNull();
    expect(leerMonto('Total')).toBeNull();
  });
});

describe('leerFecha', () => {
  it('acepta DD/MM/AAAA, DD-MM-AA, ISO y fechas de Excel', () => {
    expect(leerFecha('05/12/2026')).toBe('2026-12-05');
    expect(leerFecha('5-12-26')).toBe('2026-12-05');
    expect(leerFecha('05.12.2026 10:30')).toBe('2026-12-05');
    expect(leerFecha('2026-12-05')).toBe('2026-12-05');
    expect(leerFecha(new Date(Date.UTC(2026, 11, 5)))).toBe('2026-12-05');
    expect(leerFecha(46361)).toBe('2026-12-05');
    expect(leerFecha('31/02/2026')).toBeNull();
    expect(leerFecha('Saldo')).toBeNull();
  });
});

describe('leerTabla', () => {
  it('encuentra los encabezados bajo el preámbulo y lee cargos y abonos', () => {
    const r = leerTabla([
      ['Cartola de cuenta corriente'],
      ['Titular', 'Empresa de Prueba SpA'],
      [],
      ['Fecha', 'Descripción', 'N° Documento', 'Cargos (CLP)', 'Abonos (CLP)', 'Saldo (CLP)'],
      [
        '01/12/2026',
        'Transferencia de Cliente Uno Ltda 76.111.111-1',
        '1001',
        '',
        '119.000',
        '219.000',
      ],
      ['02/12/2026', 'Comision mantencion', '', '3.490', '', '215.510'],
      ['03/12/2026', 'Pago proveedor', '1002', '50.000', '', '165.510'],
      ['', 'Total', '', '53.490', '119.000', ''],
    ]);
    expect(r.formato).toBe('tabla');
    expect(r.movimientos.map((m) => m.monto)).toEqual([119000, -3490, -50000]);
    expect(r.movimientos[0]).toMatchObject({ documento: '1001', saldo: 219000 });
    expect(r.saldoInicial).toBe(100000);
    expect(r.saldoFinal).toBe(165510);
    expect(r.avisos[0]).toContain('1 fila');
  });

  it('con columna de monto y lo más reciente arriba, ordena del más antiguo al más nuevo', () => {
    const r = leerTabla([
      ['fecha', 'glosa', 'monto', 'saldo'],
      ['2026-12-03', 'c', '-500', '1500'],
      ['2026-12-02', 'b', '1000', '2000'],
      ['2026-12-01', 'a', '-1000', '1000'],
    ]);
    expect(r.movimientos.map((m) => m.glosa)).toEqual(['a', 'b', 'c']);
    expect(r.saldoInicial).toBe(2000);
    expect(r.saldoFinal).toBe(1500);
    expect(r.avisos).toEqual([]);
  });

  it('avisa si los saldos no cuadran y rechaza una tabla sin encabezados', () => {
    const r = deducirSaldos([
      { fecha: '2026-12-01', glosa: 'a', documento: null, monto: 100, saldo: 100 },
      { fecha: '2026-12-02', glosa: 'b', documento: null, monto: 100, saldo: 999 },
    ]);
    expect(r.cuadra).toBe(false);
    expect(() =>
      leerTabla([
        ['a', 'b'],
        ['1', '2'],
      ]),
    ).toThrow(CartolaIlegible);
  });
});

const MT940 = [
  ':20:STMT2026120',
  ':25:00000000/123456789',
  ':28C:00001/001',
  ':60F:C261130CLP100000,00',
  ':61:2612011201C119000,00NTRFNONREF//REF1',
  ':86:TRANSFERENCIA DE CLIENTE UNO LTDA',
  ':61:261202D3490,NCHGNONREF',
  ':86:COMISION MANTENCION',
  'CUENTA CORRIENTE',
  ':62F:C261202CLP215510,00',
  '-',
].join('\r\n');

describe('leerMt940', () => {
  it('lee saldos y movimientos con su glosa', () => {
    const r = leerMt940(MT940);
    expect(r.formato).toBe('mt940');
    expect(r.saldoInicial).toBe(100000);
    expect(r.saldoFinal).toBe(215510);
    expect(r.movimientos).toEqual([
      {
        fecha: '2026-12-01',
        glosa: 'TRANSFERENCIA DE CLIENTE UNO LTDA',
        documento: 'REF1',
        monto: 119000,
        saldo: null,
      },
      {
        fecha: '2026-12-02',
        glosa: 'COMISION MANTENCION CUENTA CORRIENTE',
        documento: null,
        monto: -3490,
        saldo: null,
      },
    ]);
    expect(r.avisos).toEqual([]);
  });
});

describe('leerCartola', () => {
  it('detecta MT940, CSV y Excel', async () => {
    expect((await leerCartola(Buffer.from(MT940), 'extracto.txt')).formato).toBe('mt940');
    const csv = 'Fecha;Glosa;Cargo;Abono\n01-12-2026;"Deposito; efectivo";;20.000\n';
    const r = await leerCartola(Buffer.from(csv, 'latin1'), 'cartola.csv');
    expect(r.movimientos[0]).toMatchObject({ glosa: 'Deposito; efectivo', monto: 20000 });
    const libro = new ExcelJS.Workbook();
    const hoja = libro.addWorksheet('Movimientos');
    hoja.addRow(['Fecha', 'Detalle', 'Cargos', 'Abonos']);
    hoja.addRow([new Date(Date.UTC(2026, 11, 4)), 'Pago', 7000, null]);
    const xlsx = Buffer.from((await libro.xlsx.writeBuffer()) as ArrayBuffer);
    const x = await leerCartola(xlsx, 'cartola.xlsx');
    expect(x.movimientos[0]).toMatchObject({ fecha: '2026-12-04', monto: -7000 });
  });
});

describe('huellas', () => {
  it('distingue movimientos idénticos del mismo día y es estable entre archivos', () => {
    const m = {
      fecha: '2026-12-01',
      glosa: 'Transferencia',
      documento: null,
      monto: 1000,
      saldo: null,
    };
    const a = huellas('c', [m, { ...m }]);
    expect(a[0]).not.toBe(a[1]);
    expect(huellas('c', [{ ...m, glosa: ' transferencia ' }])[0]).toBe(a[0]);
    expect(huellas('otra', [m])[0]).not.toBe(a[0]);
  });
});
