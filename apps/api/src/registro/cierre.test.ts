import { describe, expect, it } from 'vitest';
import { pasosCierre, type DatosCierre } from './cierre';
import type { CalculoIva } from './iva';

const iva = (cambios: Partial<CalculoIva> = {}) =>
  ({
    fuentes: { ventas: 'detalle', compras: 'detalle' },
    totalAPagar: 150000,
    remanenteSiguiente: 0,
    fechaPago: '2026-12-21',
    avisos: [],
    porDecidir: { documentos: 0, iva: 0, enBandeja: 0, ivaBandeja: 0 },
    ...cambios,
  }) as unknown as CalculoIva;

const base = (): DatosCierre => ({
  periodo: '2026-11',
  ventas: {
    cargado: true,
    descuadres: 0,
    soloPropios: 0,
    enProceso: 0,
    rechazados: 0,
    borradores: 0,
  },
  compras: { cargado: true, pendientes: 0, ivaPendiente: 0 },
  recibidos: { porDecidir: 0, vencidos: 0 },
  iva: iva(),
  declarado: { total: 150000, fecha: '2026-12-18' },
});

const estado = (r: ReturnType<typeof pasosCierre>, clave: string) =>
  r.pasos.find((p) => p.clave === clave)!.estado;

describe('asistente «Cerrar mes»', () => {
  it('con todo resuelto, el mes queda listo', () => {
    const r = pasosCierre(base());
    expect(r.pasos.map((p) => p.estado)).toEqual(['listo', 'listo', 'listo', 'listo', 'listo']);
    expect(r.listo).toBe(true);
    expect(r.totalAPagar).toBe(150000);
  });

  it('los avisos fijos del cálculo no dejan el IVA en revisión', () => {
    const d = base();
    d.iva = iva({ avisos: ['Es una estimación'] });
    const r = pasosCierre(d);
    expect(estado(r, 'iva')).toBe('listo');
    expect(r.pasos[3]!.detalle).toEqual([]);
  });

  it('cada pendiente queda en su paso con lo que falta y dónde resolverlo', () => {
    const d = base();
    d.ventas = { ...d.ventas, borradores: 1, rechazados: 2, descuadres: 3 };
    d.compras = { cargado: true, pendientes: 4, ivaPendiente: 19000 };
    d.recibidos = { porDecidir: 2, vencidos: 1 };
    d.declarado = null;
    const r = pasosCierre(d);
    expect(r.listo).toBe(false);
    const ventas = r.pasos[0]!;
    expect(ventas.estado).toBe('pendiente');
    expect(ventas.detalle).toHaveLength(3);
    expect(ventas.enlace).toBe('/documentos?periodo=2026-11&estado=borradores');
    expect(estado(r, 'compras')).toBe('pendiente');
    expect(r.pasos[1]!.resumen).toContain('4 compras pendientes');
    expect(estado(r, 'recibidos')).toBe('pendiente');
    expect(estado(r, 'declarado')).toBe('pendiente');
    expect(r.pasos[4]!.resumen).toContain('2026-12-21');
  });

  it('sin registros cargados, los pasos dicen qué falta cargar', () => {
    const d = base();
    d.ventas.cargado = false;
    d.compras.cargado = false;
    d.iva = iva({ fuentes: { ventas: 'ninguna', compras: 'ninguna' } as CalculoIva['fuentes'] });
    const r = pasosCierre(d);
    expect(estado(r, 'ventas')).toBe('sin_datos');
    expect(estado(r, 'compras')).toBe('sin_datos');
    expect(estado(r, 'iva')).toBe('sin_datos');
    expect(r.totalAPagar).toBeNull();
    expect(r.listo).toBe(false);
  });

  it('un aviso no impide cerrar: recibidos vencidos o ventas sin el registro del SII', () => {
    const d = base();
    d.recibidos = { porDecidir: 0, vencidos: 3 };
    d.iva = iva({
      fuentes: { ventas: 'propio', compras: 'detalle' } as CalculoIva['fuentes'],
      avisos: ['Ventas tomadas de lo emitido'],
    });
    const r = pasosCierre(d);
    expect(estado(r, 'recibidos')).toBe('aviso');
    expect(estado(r, 'iva')).toBe('aviso');
    expect(r.listo).toBe(true);
  });
});
