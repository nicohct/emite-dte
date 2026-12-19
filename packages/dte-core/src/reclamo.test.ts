import { describe, expect, it } from 'vitest';
import {
  decisionSegunEventos,
  fechaEventoSii,
  resultadoReclamo,
  type EventoRecibido,
} from './reclamo';

const evento = (accion: string): EventoRecibido => ({
  accion,
  glosa: '',
  rutResponsable: '76000000-K',
  fecha: '2026-10-20T10:00:00',
});

describe('reclamo', () => {
  it('interpreta los códigos de respuesta del SII', () => {
    expect(resultadoReclamo(0)).toBe('registrado');
    expect(resultadoReclamo(7)).toBe('ya_registrado');
    expect(resultadoReclamo(-1)).toBe('reintentar');
    expect(resultadoReclamo(8)).toBe('rechazado');
    expect(resultadoReclamo(11)).toBe('rechazado');
  });

  it('convierte la fecha del evento al formato de hora de Chile', () => {
    expect(fechaEventoSii('29-12-2016 12:05:36')).toBe('2016-12-29T12:05:36');
    expect(fechaEventoSii('29-12-2016')).toBe('2016-12-29T00:00:00');
    expect(fechaEventoSii('otra cosa')).toBe('otra cosa');
  });

  it('deduce la decisión de los eventos: el reclamo manda', () => {
    expect(decisionSegunEventos([])).toBeNull();
    expect(decisionSegunEventos([evento('NCA')])).toBeNull();
    expect(decisionSegunEventos([evento('ERM')])).toBe('aceptado');
    expect(decisionSegunEventos([evento('ACD'), evento('ERM')])).toBe('aceptado');
    expect(decisionSegunEventos([evento('ENC'), evento('RFP')])).toBe('reclamado');
  });
});
