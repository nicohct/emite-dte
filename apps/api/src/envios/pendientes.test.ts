import type { PrismaClient } from '@emite-dte/database';
import type { Transporter } from 'nodemailer';
import { describe, expect, it } from 'vitest';
import {
  accionesBarrido,
  avisarPendientes,
  paraAvisar,
  textoAviso,
  type Pendiente,
} from './pendientes';

const AHORA = new Date('2026-12-02T15:00:00Z');
const hace = (min: number) => new Date(AHORA.getTime() - min * 60_000);

function pendiente(extra: Partial<Pendiente> = {}): Pendiente {
  return {
    dteId: 'd1',
    emisorId: 'e1',
    ambiente: 'certificacion',
    tipoDte: 33,
    folio: 101,
    fechaEmision: new Date('2026-12-02T00:00:00Z'),
    estado: 'emitido',
    receptor: 'Empresa de Prueba',
    montoTotal: 11900,
    emitidoEn: hace(120),
    envioId: 'v1',
    envioEstado: 'error_red',
    trackId: null,
    intentos: 9,
    ultimoError: 'ECONNREFUSED',
    envioActualizadoEn: hace(60),
    envioEnCola: false,
    consultaEnCola: false,
    avisadoEn: null,
    ...extra,
  };
}

describe('accionesBarrido', () => {
  it('reencola el envío que agotó sus reintentos', () => {
    expect(accionesBarrido([pendiente()], AHORA)).toEqual([{ tipo: 'reenviar', dteId: 'd1' }]);
  });

  it('reencola un emitido que nunca tuvo envío (trabajo perdido)', () => {
    const p = pendiente({ envioId: null, envioEstado: null, envioActualizadoEn: null });
    expect(accionesBarrido([p], AHORA)).toEqual([{ tipo: 'reenviar', dteId: 'd1' }]);
  });

  it('no toca lo que la cola todavía reintenta', () => {
    expect(accionesBarrido([pendiente({ envioEnCola: true })], AHORA)).toEqual([]);
  });

  it('espera 30 minutos desde el último movimiento', () => {
    expect(accionesBarrido([pendiente({ envioActualizadoEn: hace(29) })], AHORA)).toEqual([]);
    const recien = pendiente({ envioId: null, envioEstado: null, envioActualizadoEn: null });
    expect(accionesBarrido([{ ...recien, emitidoEn: hace(10) }], AHORA)).toEqual([]);
  });

  it('no reencola solo lo emitido hace más de 7 días', () => {
    const viejo = pendiente({ emitidoEn: hace(8 * 24 * 60), envioActualizadoEn: hace(24 * 60) });
    expect(accionesBarrido([viejo], AHORA)).toEqual([]);
  });

  it('con TrackID y sin estado final consulta en vez de volver a subir', () => {
    const p = pendiente({ estado: 'enviado_sii', envioEstado: 'enviado', trackId: '123' });
    expect(accionesBarrido([p], AHORA)).toEqual([
      { tipo: 'consultar', envioId: 'v1', dteId: 'd1' },
    ]);
    expect(accionesBarrido([{ ...p, consultaEnCola: true }], AHORA)).toEqual([]);
  });
});

describe('paraAvisar', () => {
  it('avisa lo de más de 24 horas y lo repite cada 24 horas', () => {
    const viejo = pendiente({ emitidoEn: hace(25 * 60) });
    expect(paraAvisar([pendiente(), viejo], AHORA)).toEqual([viejo]);
    expect(paraAvisar([{ ...viejo, avisadoEn: hace(60) }], AHORA)).toEqual([]);
    expect(paraAvisar([{ ...viejo, avisadoEn: hace(24 * 60) }], AHORA)).toHaveLength(1);
  });
});

describe('textoAviso', () => {
  it('nombra cada documento, su estado y dónde revisarlo', () => {
    const texto = textoAviso(
      [
        pendiente({ emitidoEn: hace(26 * 60) }),
        pendiente({
          dteId: 'd2',
          tipoDte: 61,
          folio: 7,
          estado: 'enviado_sii',
          envioEstado: 'enviado',
          trackId: '9',
          ultimoError: null,
          emitidoEn: hace(30 * 60),
        }),
      ],
      AHORA,
      'https://facturas.prueba.test/',
    );
    expect(texto).toContain('2 documentos llevan más de 24 horas');
    expect(texto).toContain('Factura 101 (Empresa de Prueba): sin subir al SII hace 26 h');
    expect(texto).toContain('Último error: ECONNREFUSED');
    expect(texto).toContain('Nota de crédito 7 (Empresa de Prueba): enviado, sin respuesta');
    expect(texto).toContain('https://facturas.prueba.test/envios');
  });
});

describe('avisarPendientes', () => {
  function dobles() {
    const correos: Array<Record<string, unknown>> = [];
    const eventos: Array<Record<string, unknown>> = [];
    const transporter = {
      sendMail: async (m: Record<string, unknown>) => correos.push(m),
    } as unknown as Transporter;
    const prisma = {
      dteEvento: {
        createMany: async ({ data }: { data: Array<Record<string, unknown>> }) =>
          eventos.push(...data),
      },
    } as unknown as PrismaClient;
    return { correos, eventos, transporter, prisma };
  }

  it('manda un solo correo y anota el aviso en cada documento', async () => {
    const { correos, eventos, transporter, prisma } = dobles();
    const viejos = [
      pendiente({ emitidoEn: hace(25 * 60) }),
      pendiente({ dteId: 'd2', emitidoEn: hace(30 * 60) }),
    ];
    const r = await avisarPendientes(prisma, [...viejos, pendiente({ dteId: 'd3' })], AHORA, {
      transporter,
      from: 'dte@prueba.test',
      para: ['dueno@prueba.test'],
    });
    expect(r).toEqual({ avisados: 2 });
    expect(correos).toHaveLength(1);
    expect(correos[0]!.to).toBe('dueno@prueba.test');
    expect(eventos.map((e) => [e.dteId, e.tipo])).toEqual([
      ['d1', 'aviso_pendiente'],
      ['d2', 'aviso_pendiente'],
    ]);
  });

  it('sin destinatario va al remitente; sin SMTP no anota nada', async () => {
    const { correos, eventos, transporter, prisma } = dobles();
    const viejo = [pendiente({ emitidoEn: hace(25 * 60) })];
    await avisarPendientes(prisma, viejo, AHORA, {
      transporter,
      from: 'dte@prueba.test',
      para: [],
    });
    expect(correos[0]!.to).toBe('dte@prueba.test');
    const sinSmtp = await avisarPendientes(prisma, viejo, AHORA, { para: [] });
    expect(sinSmtp).toEqual({ avisados: 0, motivo: 'sin SMTP' });
    expect(eventos).toHaveLength(1);
  });
});
