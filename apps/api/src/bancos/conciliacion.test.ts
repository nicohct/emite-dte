import { describe, expect, it } from 'vitest';
import { patronDe, sugerir, type DocumentoAbierto } from './conciliacion';

// Datos sintéticos.
const doc = (
  id: string,
  saldo: number,
  extra: Partial<DocumentoAbierto> = {},
): DocumentoAbierto => ({
  id,
  sentido: 'cobro',
  tipoDte: 33,
  folio: Number(id.replace(/\D/g, '')) || 1,
  fechaEmision: '2026-11-20',
  vencimiento: '2026-12-01',
  saldo,
  contraparte: { id: 'e1', rut: '76111111-1', razonSocial: 'Cliente Uno Ltda' },
  ...extra,
});

const mov = (monto: number, glosa = 'Transferencia', fecha = '2026-12-02') => ({
  id: 'm',
  fecha,
  glosa,
  documento: null,
  monto,
});

describe('sugerir', () => {
  it('prefiere el documento con mismo monto y RUT en la glosa', () => {
    const r = sugerir(
      mov(119000, 'TRANSF DE 76.111.111-1 CLIENTE UNO'),
      [
        doc('f101', 119000),
        doc('f102', 50000),
        doc('f103', 119000, {
          contraparte: { id: 'e2', rut: '77222222-2', razonSocial: 'Otro SpA' },
        }),
      ],
      [],
      [],
      'c',
    );
    expect(r[0]).toMatchObject({ tipo: 'documentos', documentos: [{ id: 'f101', monto: 119000 }] });
    expect(r[0]!.motivos).toEqual(expect.arrayContaining(['mismo monto', 'RUT en la glosa']));
    expect(r[0]!.puntaje).toBeGreaterThan(r[1]!.puntaje);
  });

  it('sugiere un pago ya registrado con el mismo monto y no cruza cargos con cobros', () => {
    const r = sugerir(
      mov(-50000, 'PAGO PROVEEDOR'),
      [doc('f1', 50000)],
      [
        {
          id: 'p1',
          sentido: 'pago',
          fecha: '2026-12-01',
          monto: 50000,
          cuentaId: null,
          contraparte: null,
        },
      ],
      [],
      'c',
    );
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ tipo: 'pago', pagoId: 'p1' });
  });

  it('encuentra varias facturas de un cliente que suman el abono', () => {
    const r = sugerir(
      mov(150000, 'Cliente Uno pago facturas'),
      [doc('f1', 100000), doc('f2', 50000), doc('f3', 30000)],
      [],
      [],
      'c',
    );
    const combo = r.find((s) => s.tipo === 'documentos' && s.documentos.length === 2);
    expect(combo).toBeDefined();
    expect(combo!.motivos).toContain('nombre en la glosa');
  });

  it('aplica una regla aprendida por la glosa y el sentido', () => {
    const regla = {
      id: 'r1',
      patron: patronDe('Comision mantencion cta cte 0012'),
      sentido: 'cargo',
      accion: 'gasto' as const,
      categoria: 'Comisiones bancarias',
      descripcion: null,
      cuentaDestinoId: null,
    };
    expect(regla.patron).toBe('comision mantencion cta cte');
    const r = sugerir(mov(-3490, 'COMISION MANTENCION CTA CTE 0099'), [], [], [regla], 'c');
    expect(r[0]).toMatchObject({ tipo: 'regla', puntaje: 90 });
    expect(sugerir(mov(3490, 'COMISION MANTENCION CTA CTE'), [], [], [regla], 'c')).toEqual([]);
  });
});
