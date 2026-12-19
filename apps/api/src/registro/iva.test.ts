import { describe, expect, it } from 'vitest';
import {
  CONFIG_IVA_POR_OMISION,
  calcularIva,
  fechaPagoF29,
  mesAnterior,
  mesSiguiente,
  nombreMes,
  type TotalesTipo,
} from './iva';

function totales(tipoDte: number, iva: number, extra: Partial<TotalesTipo> = {}): TotalesTipo {
  return {
    tipoDte,
    documentos: 1,
    montoExento: 0,
    montoNeto: Math.round(iva / 0.19),
    iva,
    ivaNoRecuperable: 0,
    ivaUsoComun: 0,
    ivaActivoFijo: 0,
    montoTotal: Math.round(iva / 0.19) + iva,
    ...extra,
  };
}

describe('calcularIva', () => {
  it('débito menos crédito menos remanente, notas restadas, no recuperable y uso común aparte', () => {
    const c = calcularIva({
      periodo: '2026-01',
      ventas: {
        fuente: 'detalle',
        porTipo: [totales(33, 100000), totales(61, 10000), totales(34, 0)],
      },
      compras: {
        fuente: 'detalle',
        registro: [
          totales(33, 30000, { ivaNoRecuperable: 5000, ivaUsoComun: 2000 }),
          totales(33, 0, { ivaActivoFijo: 4000 }),
          totales(61, 1000),
        ],
        pendientes: [totales(33, 7000)],
      },
      remanenteAnterior: { monto: 3000, origen: 'declarado' },
      config: { ...CONFIG_IVA_POR_OMISION, diaPago: 20 },
    });
    expect(c.debito.total).toBe(90000);
    expect(c.credito.total).toBe(33000);
    expect(c.credito.ivaNoRecuperable).toBe(5000);
    expect(c.credito.ivaUsoComun).toBe(2000);
    expect(c.ivaDeterminado).toBe(54000);
    expect(c.ivaAPagar).toBe(54000);
    expect(c.remanenteSiguiente).toBe(0);
    expect(c.totalAPagar).toBe(54000);
    expect(c.fechaPago).toBe('2026-02-20');
    expect(c.porDecidir).toMatchObject({ documentos: 1, iva: 7000 });
    expect(c.texto).toBe(
      'Por las ventas y compras de enero de 2026 pagarás $54.000 de IVA el 20 de febrero de 2026.',
    );
    expect(c.avisos[0]).toMatch(/Estimación/);
    expect(c.avisos.join(' ')).toMatch(/uso común/);
  });

  it('deja remanente cuando el crédito supera al débito y calcula el PPM si está configurado', () => {
    const c = calcularIva({
      periodo: '2026-12',
      ventas: { fuente: 'resumen', porTipo: [totales(33, 1900, { montoNeto: 10000 })] },
      compras: { fuente: 'resumen', registro: [totales(33, 5000)], pendientes: [] },
      remanenteAnterior: { monto: 0, origen: 'ninguno' },
      config: { diaPago: 12, ppmTasa: 1, remanenteInicial: null },
    });
    expect(c.ivaDeterminado).toBe(-3100);
    expect(c.ivaAPagar).toBe(0);
    expect(c.remanenteSiguiente).toBe(3100);
    expect(c.ppm).toEqual({ tasa: 1, base: 10000, monto: 100 });
    expect(c.totalAPagar).toBe(100);
    expect(c.fechaPago).toBe('2027-01-12');
    expect(c.texto).toMatch(/no pagarás IVA: queda un remanente de \$3\.100 para enero de 2027/);
  });

  it('cuenta como crédito el IVA de la declaración de ingreso de una importación (914)', () => {
    const c = calcularIva({
      periodo: '2026-09',
      ventas: { fuente: 'detalle', porTipo: [totales(33, 50000)] },
      compras: {
        fuente: 'detalle',
        registro: [totales(33, 10000), totales(914, 9500), totales(34, 0)],
        pendientes: [],
      },
      remanenteAnterior: { monto: 0, origen: 'ninguno' },
      config: CONFIG_IVA_POR_OMISION,
    });
    expect(c.credito.total).toBe(19500);
    expect(c.avisos.join(' ')).not.toMatch(/Tipo de documento 914/);
  });

  it('corre la fecha de pago al lunes si cae en fin de semana', () => {
    // 12 de abril de 2026 es domingo; 20 de junio de 2026 es sábado.
    expect(fechaPagoF29('2026-03', 12)).toEqual({ fecha: '2026-04-13', corrida: true });
    expect(fechaPagoF29('2026-05', 20)).toEqual({ fecha: '2026-06-22', corrida: true });
    expect(fechaPagoF29('2026-01', 12)).toEqual({ fecha: '2026-02-12', corrida: false });
  });

  it('corre la fecha de pago por feriados', () => {
    // 12 de octubre de 2026 es lunes feriado → martes 13.
    expect(fechaPagoF29('2026-09', 12)).toEqual({ fecha: '2026-10-13', corrida: true });
    // 20 de septiembre de 2024 es viernes feriado (Ley 20.215) → lunes 23.
    expect(fechaPagoF29('2024-08', 20)).toEqual({ fecha: '2024-09-23', corrida: true });
    // 12 de abril de 2025 es sábado; 20 de octubre de 2026 es martes hábil.
    expect(fechaPagoF29('2025-03', 12)).toEqual({ fecha: '2025-04-14', corrida: true });
    expect(fechaPagoF29('2026-09', 20)).toEqual({ fecha: '2026-10-20', corrida: false });
  });

  it('meses', () => {
    expect(mesSiguiente('2026-12')).toBe('2027-01');
    expect(mesAnterior('2026-01')).toBe('2025-12');
    expect(nombreMes('2026-09')).toBe('septiembre de 2026');
  });
});
