import { describe, expect, it } from 'vitest';
import { reporteDj1847, type CuentaDj } from './dj1847';

const cuenta = (c: Partial<CuentaDj> & Pick<CuentaDj, 'id' | 'codigo' | 'tipo'>): CuentaDj => ({
  nombre: c.codigo,
  debe: 0,
  haber: 0,
  sistema: null,
  codigoSii: null,
  conceptoSii: null,
  ...c,
});

describe('reporte DJ 1847', () => {
  const cuentas = [
    cuenta({ id: 'a', codigo: '1.1.01', tipo: 'activo', debe: 100, codigoSii: '1.01.01.00' }),
    cuenta({ id: 'b', codigo: '1.1.02', tipo: 'activo', debe: 50, codigoSii: '1.01.01.00' }),
    cuenta({
      id: 'c',
      codigo: '4.1.01',
      tipo: 'ingreso',
      haber: 200,
      codigoSii: '3.01.01.00',
      conceptoSii: 1657,
    }),
    cuenta({ id: 'd', codigo: '5.2.12', tipo: 'gasto', debe: 50, codigoSii: '3.01.03.00' }),
    cuenta({ id: 'e', codigo: '9.1', tipo: 'gasto', debe: 0 }),
    cuenta({
      id: 'f',
      codigo: '3.1.03',
      tipo: 'patrimonio',
      sistema: 'resultado_ejercicio',
      debe: 0,
    }),
  ];

  it('suma por código SII y deja fuera las cuentas sin movimientos', () => {
    const r = reporteDj1847(cuentas);
    expect(r.filas.map((f) => f.codigo)).toEqual(['1.1.01', '1.1.02', '4.1.01', '5.2.12']);
    expect(r.porCodigoSii.find((t) => t.codigoSii === '1.01.01.00')).toMatchObject({
      nombre: 'Disponible',
      deudor: 150,
    });
    expect(r.cuadra).toBe(true);
  });

  it('avisa lo que falta para declarar', () => {
    const r = reporteDj1847(cuentas);
    expect(r.faltantes).toEqual([
      { id: 'd', codigo: '5.2.12', nombre: '5.2.12', motivo: 'Sin código de concepto' },
    ]);
    expect(r.listo).toBe(false);
    const grupo = reporteDj1847([
      cuenta({ id: 'g', codigo: '1.2.05', tipo: 'activo', debe: 10, codigoSii: '1.02.00.00' }),
      cuenta({ id: 'h', codigo: '2.1.01', tipo: 'pasivo', haber: 10, codigoSii: '2.01.11.00' }),
    ]);
    expect(grupo.faltantes.map((f) => f.motivo)).toEqual([
      '1.02.00.00 agrupa cuentas: falta un código de detalle',
    ]);
  });
});
