import { describe, expect, it } from 'vitest';
import {
  agruparAntiguedad,
  aplicarPlantilla,
  saldoDocumento,
  tramoAntiguedad,
  vencimientoPorOmision,
} from './calculos';

const hoy = '2026-12-21';

describe('saldo y estado de pago', () => {
  it('pendiente, parcial, vencida y pagada', () => {
    const base = { total: 119000, notasCredito: 0, vencimiento: '2026-12-31', hoy };
    expect(saldoDocumento({ ...base, pagado: 0 })).toMatchObject({
      saldo: 119000,
      estado: 'pendiente',
    });
    expect(saldoDocumento({ ...base, pagado: 50000 })).toMatchObject({
      saldo: 69000,
      estado: 'parcial',
    });
    expect(saldoDocumento({ ...base, pagado: 119000 })).toMatchObject({
      saldo: 0,
      estado: 'pagada',
    });
    expect(saldoDocumento({ ...base, pagado: 50000, vencimiento: '2026-12-01' })).toMatchObject({
      estado: 'vencida',
      diasVencido: 20,
    });
  });

  it('las notas de crédito rebajan el saldo sin pasar del total', () => {
    const r = saldoDocumento({ total: 100, notasCredito: 30, pagado: 0, vencimiento: hoy, hoy });
    expect(r.saldo).toBe(70);
    const anulada = saldoDocumento({
      total: 100,
      notasCredito: 150,
      pagado: 0,
      vencimiento: hoy,
      hoy,
    });
    expect(anulada).toMatchObject({ notasCredito: 100, saldo: 0, estado: 'pagada' });
  });

  it('lo anterior a «pagos desde» se da por pagado', () => {
    expect(
      saldoDocumento({
        total: 100,
        notasCredito: 0,
        pagado: 0,
        vencimiento: '2025-01-01',
        hoy,
        historico: true,
      }),
    ).toMatchObject({ saldo: 0, estado: 'pagada', diasVencido: 0 });
  });

  it('vence el día de emisión salvo crédito, y los tramos de antigüedad', () => {
    expect(vencimientoPorOmision('2026-12-01', null)).toBe('2026-12-01');
    expect(vencimientoPorOmision('2026-12-01', { condicionPago: 'credito', diasCredito: 30 })).toBe(
      '2026-12-31',
    );
    expect([0, 1, 30, 31, 61, 91].map(tramoAntiguedad)).toEqual([
      'al_dia',
      '0_30',
      '0_30',
      '31_60',
      '61_90',
      'mas_90',
    ]);
  });
});

describe('agruparAntiguedad', () => {
  const doc = (
    id: string | null,
    rut: string,
    saldo: number,
    diasVencido: number,
    vencimiento = '2026-12-01',
  ) => ({ saldo, diasVencido, vencimiento, contraparte: { id, rut, razonSocial: rut } });

  it('suma por contraparte en el tramo de cada documento y ordena por lo más vencido', () => {
    const r = agruparAntiguedad([
      doc('a', '1-9', 1000, 0, '2026-12-30'),
      doc('a', '1-9', 500, 45, '2026-11-01'),
      doc(null, '2-7', 300, 120),
      doc(null, '2-7', 200, 10),
      doc('c', '3-5', 0, 200),
    ]);
    expect(r.filas.map((f) => f.contraparte.rut)).toEqual(['2-7', '1-9']);
    expect(r.filas[0]).toMatchObject({ mas_90: 300, '0_30': 200, total: 500, documentos: 2 });
    expect(r.filas[1]).toMatchObject({
      al_dia: 1000,
      '31_60': 500,
      total: 1500,
      venceDesde: '2026-11-01',
    });
    expect(r.totales).toMatchObject({ total: 2000, documentos: 4, mas_90: 300 });
  });
});

describe('aplicarPlantilla', () => {
  it('reemplaza los campos conocidos y deja el resto', () => {
    const texto = aplicarPlantilla('Hola {cliente}, debe {total} ({otro}) a {empresa}', {
      cliente: 'Cliente SpA',
      empresa: 'Mi Empresa',
      total: '$1.000',
      vencido: '$0',
      documentos: '',
    });
    expect(texto).toBe('Hola Cliente SpA, debe $1.000 ({otro}) a Mi Empresa');
  });
});
