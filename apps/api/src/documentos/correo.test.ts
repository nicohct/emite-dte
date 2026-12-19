import type { PrismaClient } from '@emite-dte/database';
import type { Transporter } from 'nodemailer';
import { describe, expect, it } from 'vitest';
import { CorreoService, armarMensaje, destinatariosPorOmision } from './correo';
import type { DocumentosService } from './documentos.service';

// Datos sintéticos: nunca un emisor ni un cliente real.
const EMISOR = {
  rut: '76000000-K',
  razonSocial: 'Empresa de Prueba SpA',
  email: 'contacto@prueba.test',
  telefono: null,
};

function dte(extra: Record<string, unknown> = {}) {
  return {
    id: 'd1',
    tipoDte: 33,
    folio: 24,
    fechaEmision: new Date('2026-10-20T00:00:00Z'),
    montoTotal: 5712n,
    ambiente: 'produccion' as const,
    origen: 'propio' as string,
    receptorSnapshot: {
      rut: '11111111-1',
      razonSocial: 'Cliente de Prueba',
      correo: 'dte@cliente.test',
    },
    xmlSobreCliente: '<EnvioDTE>á</EnvioDTE>',
    enviadoReceptorEn: null as Date | null,
    emisor: EMISOR,
    receptor: null,
    ...extra,
  };
}

function montar(
  fila: ReturnType<typeof dte>,
  smtp = { host: 'smtp.test', port: 587, from: 'dte@prueba.test' },
) {
  const eventos: Array<{ tipo: string; payload: unknown }> = [];
  const enviados: Array<Record<string, unknown>> = [];
  const prisma = {
    dte: { findUniqueOrThrow: async () => fila, update: async () => fila },
    dteEvento: {
      create: async ({ data }: { data: { tipo: string; payload: unknown } }) => eventos.push(data),
    },
  } as unknown as PrismaClient;
  const documentos = { pdf: async () => Buffer.from('%PDF') } as unknown as DocumentosService;
  const transporte = {
    sendMail: async (m: Record<string, unknown>) => {
      enviados.push(m);
      return { messageId: '<id@test>' };
    },
  } as unknown as Transporter;
  return {
    servicio: new CorreoService(prisma, documentos, smtp, () => transporte),
    eventos,
    enviados,
  };
}

describe('armarMensaje', () => {
  it('usa el asunto normalizado y marca los documentos de certificación', () => {
    expect(armarMensaje(dte(), EMISOR).asunto).toBe(
      'Factura electrónica N° 24 - Empresa de Prueba SpA',
    );
    const prueba = armarMensaje(dte({ ambiente: 'certificacion', tipoDte: 61, folio: 2 }), EMISOR);
    expect(prueba.asunto).toBe(
      '[Certificación] Nota de crédito electrónica N° 2 - Empresa de Prueba SpA',
    );
    expect(prueba.texto).toContain('no tiene validez tributaria');
    expect(prueba.nombreXml).toBe('76000000K_T61F2.xml');
  });
});

describe('destinatariosPorOmision', () => {
  it('van todos los correos activos del cliente; sin ninguno, el del documento', () => {
    expect(
      destinatariosPorOmision(['a@cliente.test', 'b@cliente.test'], 'viejo@cliente.test'),
    ).toEqual(['a@cliente.test', 'b@cliente.test']);
    expect(destinatariosPorOmision(['a@cliente.test', 'a@cliente.test'])).toEqual([
      'a@cliente.test',
    ]);
    expect(destinatariosPorOmision([], 'doc@cliente.test')).toEqual(['doc@cliente.test']);
    expect(destinatariosPorOmision([])).toEqual([]);
  });
});

describe('CorreoService', () => {
  it('envía el sobre del cliente en ISO-8859-1 y el PDF al correo del receptor', async () => {
    const { servicio, eventos, enviados } = montar(dte());
    const r = await servicio.enviarDte('d1');
    expect(r).toEqual({ enviado: true, para: ['dte@cliente.test'], messageId: '<id@test>' });
    const adjuntos = enviados[0]?.attachments as Array<{ filename: string; content: Buffer }>;
    expect(adjuntos.map((a) => a.filename)).toEqual([
      '76000000K_T33F24.xml',
      '76000000K_T33F24.pdf',
    ]);
    expect(adjuntos[0]?.content.equals(Buffer.from('<EnvioDTE>\xe1</EnvioDTE>', 'latin1'))).toBe(
      true,
    );
    expect(eventos.map((e) => e.tipo)).toEqual(['correo_enviado']);
  });

  it('envía a todos los correos activos vigentes del cliente, no al que quedó en el documento', async () => {
    const { servicio, enviados } = montar(
      dte({
        receptor: {
          correosDte: [{ email: 'casilla@cliente.test' }, { email: 'respaldo@cliente.test' }],
        },
      }),
    );
    const r = await servicio.enviarDte('d1');
    expect(r).toMatchObject({
      enviado: true,
      para: ['casilla@cliente.test', 'respaldo@cliente.test'],
    });
    expect(enviados[0]?.to).toEqual(['casilla@cliente.test', 'respaldo@cliente.test']);
  });

  it('no repite un envío automático, pero sí el manual', async () => {
    const { servicio, enviados } = montar(dte({ enviadoReceptorEn: new Date() }));
    expect(await servicio.enviarDte('d1')).toEqual({ enviado: false, motivo: 'Ya enviado' });
    await servicio.enviarDte('d1', { forzar: true, para: ['otro@cliente.test'] });
    expect(enviados[0]?.to).toEqual(['otro@cliente.test']);
  });

  it('registra la omisión sin lanzar si falta el correo del receptor o el SMTP', async () => {
    const sinCorreo = montar(dte({ receptorSnapshot: { rut: '1-9', razonSocial: 'X' } }));
    expect(await sinCorreo.servicio.enviarDte('d1')).toMatchObject({ enviado: false });
    expect(sinCorreo.eventos[0]?.tipo).toBe('correo_omitido');
    const sinSmtp = montar(dte(), { host: '', port: 587, from: '' });
    expect(await sinSmtp.servicio.enviarDte('d1')).toMatchObject({
      motivo: expect.stringMatching(/SMTP/),
    });
  });

  it('nunca envía un documento importado de otro sistema, ni a pedido', async () => {
    const { servicio, enviados, eventos } = montar(dte({ origen: 'SISTEMA_ANTERIOR' }));
    expect(await servicio.enviarDte('d1', { forzar: true })).toMatchObject({ enviado: false });
    expect(enviados).toHaveLength(0);
    expect(eventos[0]?.tipo).toBe('correo_omitido');
  });
});
