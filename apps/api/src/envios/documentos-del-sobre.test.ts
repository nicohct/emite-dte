import { describe, expect, it } from 'vitest';
import { decidirPorEstadisticas, detalleRechazoEnSobre } from './documentos-del-sobre';

const e = (informados: number, aceptados: number, rechazados: number, reparos = 0) => [
  { tipoDte: 33, informados, aceptados, rechazados, reparos },
];

describe('documentos de un sobre procesado', () => {
  it('sin rechazos, todos toman el estado del sobre', () => {
    expect(decidirPorEstadisticas('EPR', e(1, 1, 0), 1)).toBe('todos_aceptados');
    expect(decidirPorEstadisticas('RPR', e(2, 0, 0, 2), 2)).toBe('todos_aceptados');
  });

  it('el caso del 30-10-2026: sobre EPR con su única factura rechazada', () => {
    expect(decidirPorEstadisticas('EPR', e(1, 0, 1), 1)).toBe('todos_rechazados');
  });

  it('mezcla o estadística que no cuadra: se consulta cada documento', () => {
    expect(decidirPorEstadisticas('EPR', e(2, 1, 1), 2)).toBe('consultar_cada_uno');
    expect(decidirPorEstadisticas('EPR', e(1, 1, 0), 2)).toBe('consultar_cada_uno');
    expect(decidirPorEstadisticas('EPR', undefined, 1)).toBe('consultar_cada_uno');
    expect(decidirPorEstadisticas('EPR', [], 1)).toBe('consultar_cada_uno');
  });

  it('un sobre rechazado rechaza todo sin mirar la estadística', () => {
    expect(decidirPorEstadisticas('RCH', undefined, 1)).toBe('todos_rechazados');
    expect(decidirPorEstadisticas('RSC', e(1, 1, 0), 1)).toBe('todos_rechazados');
  });

  it('el detalle explica que el sobre pasó y dónde está el motivo', () => {
    expect(detalleRechazoEnSobre('Envio Procesado')).toMatch(
      /^Sobre envio procesado, pero el SII rechazó/,
    );
    expect(
      detalleRechazoEnSobre('Envio Procesado', { estado: 'FAU', glosa: 'DTE No Recibido' }),
    ).toContain('(FAU: DTE No Recibido)');
  });
});
