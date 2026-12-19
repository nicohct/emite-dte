import {
  SiiError,
  type AccionRecibido,
  type EventosRecibido,
  type ReclamoSii,
  type RespuestaReclamo,
} from '@emite-dte/dte-core';
import { describe, expect, it } from 'vitest';
import type { ConfigService, PrismaService } from '../comun/comun.module';
import type { EmisoresService } from '../emisores/emisores.service';
import { RecepcionService } from './recepcion.service';

// Aceptación y reclamo ante el SII con un WSRECLAMO falso. Datos sintéticos.
const EVENTO_ACD = {
  accion: 'ACD',
  glosa: 'Acepta Contenido del Documento',
  rutResponsable: '77777777-7',
  fecha: '2026-10-22T10:00:00',
};

function montar(opciones: {
  tipoDte?: number;
  ambiente?: 'certificacion' | 'produccion';
  instalacion?: 'dev' | 'certificacion' | 'produccion';
  registrar?: (accion: AccionRecibido) => Promise<RespuestaReclamo>;
  eventos?: () => Promise<EventosRecibido>;
}) {
  const fila: Record<string, unknown> = {
    id: 'rec1',
    emisorId: 'em1',
    ambiente: opciones.ambiente ?? 'certificacion',
    rutEmisor: '76000000-K',
    tipoDte: opciones.tipoDte ?? 33,
    folio: 30,
    plazoReclamo: new Date('2026-10-29T00:00:00Z'),
    estado: 'pendiente',
    estadoNota: null,
    acuseEnviadoEn: null,
    acuseError: null,
    siiAccion: null,
    siiEventos: null,
    items: [],
    referencias: [],
  };
  const tramites: Array<Record<string, unknown>> = [];
  const llamadas: string[] = [];
  const prisma = {
    cliente: {
      dteRecibido: {
        findUnique: async () => ({ ...fila, tramitesSii: [...tramites].reverse() }),
        update: async ({ data }: { data: Record<string, unknown> }) => Object.assign(fila, data),
      },
      tramiteRecibidoSii: {
        create: async ({ data }: { data: Record<string, unknown> }) => tramites.push(data),
      },
    },
  } as unknown as PrismaService;
  const servicio = new RecepcionService(
    prisma,
    { valores: { AMBIENTE: opciones.instalacion ?? 'certificacion' } } as unknown as ConfigService,
    { certificadoActivo: async () => ({}) } as unknown as EmisoresService,
  );
  const sii: ReclamoSii = {
    ambiente: 'certificacion',
    registrar: async (_doc, accion) => {
      llamadas.push(accion);
      return (opciones.registrar ?? (async () => ({ codigo: 0, glosa: 'Acción Completada OK' })))(
        accion,
      );
    },
    eventos: opciones.eventos ?? (async () => ({ codigo: 15, glosa: '', eventos: [EVENTO_ACD] })),
  };
  servicio.crearReclamoSii = () => sii;
  return { servicio, fila, tramites, llamadas };
}

describe('aceptación y reclamo ante el SII', () => {
  it('registra la acción, deja la decisión y guarda los eventos', async () => {
    const m = montar({});
    const r = await m.servicio.tramitarEnSii('rec1', { accion: 'ACD', nota: 'Conforme' });
    expect(m.llamadas).toEqual(['ACD']);
    expect(r.estado).toBe('aceptado');
    expect(r.estadoNota).toBe('Conforme');
    expect(r.siiAccion).toBe('ACD');
    expect(r.siiEventos).toEqual([EVENTO_ACD]);
    expect(m.tramites).toMatchObject([{ accion: 'ACD', codigoSii: 0, resultado: 'registrado' }]);
  });

  it('un rechazo del SII responde 422 con su texto y no cambia la bandeja', async () => {
    const m = montar({
      registrar: async () => ({
        codigo: 8,
        glosa: 'Pasados 8 días después de la recepción no es posible registrar reclamos o eventos',
      }),
    });
    await expect(m.servicio.tramitarEnSii('rec1', { accion: 'RCD' })).rejects.toMatchObject({
      status: 422,
      response: { error: { code: 'SII_RECHAZA', message: expect.stringMatching(/^SII \[8\]/) } },
    });
    expect(m.fila.estado).toBe('pendiente');
    expect(m.tramites).toMatchObject([{ accion: 'RCD', codigoSii: 8, resultado: 'rechazado' }]);
  });

  it('sin respuesta, los eventos dicen si quedó registrada', async () => {
    const caida = async () => {
      throw new SiiError('WSRECLAMO no respondió: ECONNRESET');
    };
    const quedo = montar({ registrar: caida });
    const r = await quedo.servicio.tramitarEnSii('rec1', { accion: 'ACD' });
    expect(r.estado).toBe('aceptado');
    expect(quedo.tramites).toMatchObject([{ codigoSii: null, resultado: 'sin_respuesta' }]);

    const noQuedo = montar({
      registrar: caida,
      eventos: async () => ({ codigo: 16, glosa: 'Sin eventos', eventos: [] }),
    });
    await expect(noQuedo.servicio.tramitarEnSii('rec1', { accion: 'ACD' })).rejects.toMatchObject({
      status: 502,
    });
    expect(noQuedo.fila.estado).toBe('pendiente');
  });

  it('guías y notas no se tramitan; desarrollo no toca producción', async () => {
    const guia = montar({ tipoDte: 52 });
    await expect(guia.servicio.tramitarEnSii('rec1', { accion: 'ACD' })).rejects.toMatchObject({
      status: 400,
    });
    const prod = montar({ ambiente: 'produccion', instalacion: 'dev' });
    await expect(prod.servicio.tramitarEnSii('rec1', { accion: 'ACD' })).rejects.toMatchObject({
      status: 400,
      response: { error: { code: 'AMBIENTE_INSTALACION' } },
    });
    expect(guia.llamadas).toEqual([]);
    expect(prod.llamadas).toEqual([]);
  });

  it('la consulta pone al día la bandeja y lo tramitado no se deshace', async () => {
    const m = montar({
      eventos: async () => ({
        codigo: 15,
        glosa: '',
        eventos: [{ ...EVENTO_ACD, accion: 'RCD', glosa: 'Reclamo al Contenido' }],
      }),
    });
    const r = await m.servicio.consultarSii('rec1');
    expect(r.estado).toBe('reclamado');
    expect(r.estadoNota).toBe('Según el registro del SII');
    expect(r.siiAccion).toBe('RCD');
    await expect(m.servicio.registrar('rec1', { estado: 'pendiente' })).rejects.toMatchObject({
      status: 409,
      response: { error: { code: 'TRAMITADO_EN_SII' } },
    });
  });
});
