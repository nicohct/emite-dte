import { describe, expect, it } from 'vitest';
import {
  correspondeAcuse,
  diasParaReclamar,
  direccionRespuesta,
  estadoPorAccion,
  motivoSinTramite,
  plazoReclamo,
} from './recepcion.core';

describe('plazo de reclamo', () => {
  it('son 8 días corridos desde la recepción, en hora de Chile', () => {
    expect(plazoReclamo(new Date('2026-10-21T15:00:00-03:00'))).toBe('2026-10-29');
    // 23:30 del 31 en Chile es 1 de noviembre en UTC: cuenta el día chileno.
    expect(plazoReclamo(new Date('2026-10-31T23:30:00-03:00'))).toBe('2026-11-08');
  });

  it('cuenta los días que quedan', () => {
    const ahora = new Date('2026-10-21T10:00:00-03:00');
    expect(diasParaReclamar('2026-10-29', ahora)).toBe(8);
    expect(diasParaReclamar('2026-10-21', ahora)).toBe(0);
    expect(diasParaReclamar(new Date('2026-10-20T00:00:00Z'), ahora)).toBe(-1);
  });

  it('no envía acuse de un mensaje con más días que el plazo', () => {
    const ahora = new Date('2026-10-21T10:00:00-03:00');
    expect(correspondeAcuse(new Date('2026-10-20T10:00:00-03:00'), ahora)).toBe(true);
    expect(correspondeAcuse(new Date('2026-10-01T10:00:00-03:00'), ahora)).toBe(false);
  });
});

describe('direccionRespuesta con remitentes enormes', () => {
  it('responde rápido aunque el remitente traiga decenas de KB (sin retroceso cuadrático)', () => {
    const inicio = Date.now();
    expect(direccionRespuesta(undefined, `${'a@'.repeat(40_000)} <dte@ejemplo.cl>`)).toBe(
      'dte@ejemplo.cl',
    );
    expect(direccionRespuesta(undefined, 'a'.repeat(80_000) + '@')).toBeNull();
    expect(Date.now() - inicio).toBeLessThan(200);
  });
});

describe('direccionRespuesta', () => {
  it('prefiere Reply-To y acepta sólo una dirección simple', () => {
    expect(direccionRespuesta('Dte <DTE@Proveedor.example>', 'otro@x.example')).toBe(
      'dte@proveedor.example',
    );
    expect(direccionRespuesta(undefined, 'facturas@proveedor.example')).toBe(
      'facturas@proveedor.example',
    );
    expect(direccionRespuesta('no es correo', undefined)).toBeNull();
  });
});

describe('trámite en el SII', () => {
  it('aceptar y otorgar recibo dejan aceptado; los tres reclamos, reclamado', () => {
    expect(estadoPorAccion('ACD')).toBe('aceptado');
    expect(estadoPorAccion('ERM')).toBe('aceptado');
    expect(estadoPorAccion('RCD')).toBe('reclamado');
    expect(estadoPorAccion('RFP')).toBe('reclamado');
    expect(estadoPorAccion('RFT')).toBe('reclamado');
  });

  it('desarrollo sólo tramita en certificación; cada instalación, en su ambiente', () => {
    expect(motivoSinTramite('certificacion', 'dev')).toBeNull();
    expect(motivoSinTramite('produccion', 'dev')).toMatch(/Desarrollo/);
    expect(motivoSinTramite('produccion', 'produccion')).toBeNull();
    expect(motivoSinTramite('certificacion', 'produccion')).toMatch(/instalación es de produccion/);
    expect(motivoSinTramite('produccion', 'certificacion')).not.toBeNull();
  });
});
