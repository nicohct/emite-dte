import { describe, expect, it } from 'vitest';
import { ClienteFintoc, ErrorFintoc, deFintoc } from './fintoc';

// Respuestas sintéticas con la forma de la API de Fintoc.
describe('deFintoc', () => {
  it('pone el signo según el tipo y arma la glosa con la contraparte', () => {
    const r = deFintoc([
      {
        id: 'mov_2',
        amount: 50000,
        currency: 'CLP',
        description: 'Transferencia a terceros',
        post_date: '2026-12-03T00:00:00Z',
        type: 'outbound',
        recipient_account: { holder_id: '77222222-2', holder_name: 'Proveedor Dos SpA' },
      },
      {
        id: 'mov_1',
        amount: 119000,
        currency: 'CLP',
        description: 'Transferencia recibida',
        post_date: '2026-12-01T00:00:00Z',
        type: 'inbound',
        reference_id: '123',
        sender_account: { holder_id: '76111111-1', holder_name: 'Cliente Uno Ltda' },
      },
      { id: 'mov_3', amount: 10, currency: 'USD', post_date: '2026-12-02T00:00:00Z' },
    ]);
    expect(r).toEqual([
      {
        fecha: '2026-12-01',
        glosa: 'Transferencia recibida Cliente Uno Ltda 76111111-1',
        documento: '123',
        monto: 119000,
        saldo: null,
      },
      {
        fecha: '2026-12-03',
        glosa: 'Transferencia a terceros Proveedor Dos SpA 77222222-2',
        documento: null,
        monto: -50000,
        saldo: null,
      },
    ]);
  });
});

describe('ClienteFintoc', () => {
  it('pide los movimientos con la clave y el link token, y pagina', async () => {
    const urls: string[] = [];
    const lote = Array.from({ length: 300 }, (_, i) => ({
      id: `m${i}`,
      amount: 1,
      post_date: '2026-12-01',
    }));
    const falso = (async (url: URL, init: RequestInit) => {
      urls.push(String(url));
      expect((init.headers as Record<string, string>).Authorization).toBe('sk_test_x');
      return new Response(JSON.stringify(urls.length === 1 ? lote : [lote[0]]), { status: 200 });
    }) as unknown as typeof fetch;
    const r = await new ClienteFintoc('sk_test_x', falso).movimientos(
      'acc_1',
      'link_1',
      '2026-12-01',
      '2026-12-31',
    );
    expect(r).toHaveLength(301);
    expect(urls[0]).toContain(
      '/accounts/acc_1/movements?link_token=link_1&since=2026-12-01&until=2026-12-31',
    );
    expect(urls[1]).toContain('page=2');
  });

  it('informa el error de Fintoc', async () => {
    const falso = (async () =>
      new Response(JSON.stringify({ error: { message: 'Invalid link token' } }), {
        status: 401,
      })) as unknown as typeof fetch;
    await expect(
      new ClienteFintoc('sk', falso).movimientos('a', 'l', '2026-12-01', '2026-12-31'),
    ).rejects.toThrow(ErrorFintoc);
  });
});
