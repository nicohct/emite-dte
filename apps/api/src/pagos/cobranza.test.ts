import { describe, expect, it } from 'vitest';
import { armarCobranza } from './cobranza';

const emisor = {
  razonSocial: 'Empresa de Prueba SpA',
  email: 'contacto@example.com',
  telefono: null,
  plantillaRecordatorio: null,
};
const docs = [
  {
    tipoDte: 33,
    folio: 101,
    fechaEmision: '2026-10-01',
    vencimiento: '2026-10-31',
    saldo: 119000,
    diasVencido: 51,
  },
  {
    tipoDte: 33,
    folio: 150,
    fechaEmision: '2026-12-10',
    vencimiento: '2027-01-09',
    saldo: 50000,
    diasVencido: 0,
  },
];

describe('armarCobranza', () => {
  it('el recordatorio usa la plantilla con los documentos, el total y lo vencido', () => {
    const m = armarCobranza('recordatorio', emisor, 'Cliente Uno Ltda', docs, '2026-12-21');
    expect(m.asunto).toBe('Recordatorio de pago - Empresa de Prueba SpA');
    expect(m.texto).toContain('Estimados Cliente Uno Ltda:');
    expect(m.texto).toContain('N° 101, emitida el 01-10-2026, vence el 31-10-2026');
    expect(m.texto).toContain('(vencida hace 51 días)');
    expect(m.texto).toMatch(/Total pendiente: \$\s?169\.000 \(vencido: \$\s?119\.000\)/);
    expect(m.texto).toContain('contacto@example.com');
  });

  it('respeta la plantilla del emisor y escapa el HTML', () => {
    const m = armarCobranza(
      'recordatorio',
      { ...emisor, plantillaRecordatorio: 'Hola {cliente} <b>, saldo {total}' },
      'A & B',
      docs,
      '2026-12-21',
    );
    expect(m.texto).toMatch(/^Hola A & B <b>, saldo \$\s?169\.000$/);
    expect(m.html).toContain('A &amp; B &lt;b&gt;');
  });

  it('el estado de cuenta lleva la fecha de corte', () => {
    const m = armarCobranza('estado_cuenta', emisor, 'Cliente Uno Ltda', [], '2026-12-21');
    expect(m.asunto).toBe('Estado de cuenta al 21-12-2026 - Empresa de Prueba SpA');
    expect(m.texto).toContain('No registramos documentos con saldo pendiente.');
  });
});
