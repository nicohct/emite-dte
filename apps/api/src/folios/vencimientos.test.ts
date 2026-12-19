import type { PrismaClient } from '@emite-dte/database';
import type { Transporter } from 'nodemailer';
import { describe, expect, it } from 'vitest';
import {
  asuntoAviso,
  avisarVencimientos,
  evaluar,
  hayQueAvisar,
  textoAviso,
  type EmisorRevisado,
} from './vencimientos';

const HOY = '2026-12-10';
const AHORA = new Date('2026-12-10T15:00:00Z');
const hace = (dias: number) => new Date(AHORA.getTime() - dias * 86_400_000);

type Caf = EmisorRevisado['cafs'][number];

function caf(extra: Partial<Caf> = {}): Caf {
  return {
    id: 'c1',
    tipoDte: 33,
    folioDesde: 1,
    folioHasta: 150,
    folioSiguiente: 1,
    fechaAutorizacion: new Date('2026-12-01T00:00:00Z'),
    estado: 'activo',
    ...extra,
  };
}

function emisor(extra: Partial<EmisorRevisado> = {}): EmisorRevisado {
  return { id: 'e1', razonSocial: 'Empresa de Prueba', cafs: [], certificados: [], ...extra };
}

const certificado = (vigenteHasta: string) => ({
  id: 'k1',
  nombreTitular: 'Persona de Prueba',
  vigenteHasta: new Date(vigenteHasta),
});

describe('evaluar', () => {
  it('no avisa nada con folios de sobra, CAF reciente y certificado lejano', () => {
    const e = emisor({ cafs: [caf()], certificados: [certificado('2028-01-16T15:00:00Z')] });
    expect(evaluar([e], HOY)).toEqual([]);
  });

  it('avisa el certificado desde 60 días antes, cada semana', () => {
    const [a] = evaluar([emisor({ certificados: [certificado('2027-01-20T15:00:00Z')] })], HOY);
    expect(a).toMatchObject({ clave: 'certificado:k1', nivel: 1, repetirDias: 7 });
    expect(a!.titulo).toBe('el certificado digital vence en 41 días');
    expect(a!.texto).toContain('vence el 20-01-2027');
    expect(evaluar([emisor({ certificados: [certificado('2027-02-09T15:00:00Z')] })], HOY)).toEqual(
      [],
    );
  });

  it('a 15 días o menos el certificado se avisa cada día; vencido, también', () => {
    const [pronto] = evaluar(
      [emisor({ certificados: [certificado('2026-12-25T15:00:00Z')] })],
      HOY,
    );
    expect(pronto).toMatchObject({ nivel: 2, repetirDias: 1 });
    const [vencido] = evaluar(
      [emisor({ certificados: [certificado('2026-12-09T15:00:00Z')] })],
      HOY,
    );
    expect(vencido).toMatchObject({ nivel: 3, repetirDias: 1 });
    expect(vencido!.titulo).toBe('el certificado digital venció el 09-12-2026');
  });

  it('cuenta el día de vencimiento del certificado en hora de Chile', () => {
    // 02:00 UTC del 11 es todavía el 10 en Chile.
    const [a] = evaluar([emisor({ certificados: [certificado('2026-12-11T02:00:00Z')] })], HOY);
    expect(a!.titulo).toBe('el certificado digital vence hoy');
  });

  it('avisa pocos folios por tipo y distingue cuando no queda ninguno', () => {
    const e = emisor({
      cafs: [
        caf({ folioSiguiente: 139 }),
        caf({ id: 'c2', tipoDte: 61, folioHasta: 10, folioSiguiente: 11, estado: 'agotado' }),
      ],
    });
    const avisos = evaluar([e], HOY);
    expect(avisos.map((a) => [a.clave, a.nivel, a.titulo])).toEqual([
      ['folios:e1:61', 2, 'no quedan folios de nota de crédito electrónica'],
      ['folios:e1:33', 1, 'quedan 12 folios de factura electrónica'],
    ]);
  });

  it('suma los folios de varios CAF vigentes del mismo tipo', () => {
    const e = emisor({
      cafs: [
        caf({ folioSiguiente: 141 }),
        caf({ id: 'c2', folioDesde: 151, folioHasta: 300, folioSiguiente: 151 }),
      ],
    });
    expect(evaluar([e], HOY)).toEqual([]);
  });

  it('avisa el CAF con folios sin usar a 30 días, a 7 y ya vencido', () => {
    const con = (fechaAutorizacion: string) =>
      evaluar(
        [
          emisor({
            cafs: [
              caf({ fechaAutorizacion: new Date(fechaAutorizacion), folioSiguiente: 101 }),
              // Otro CAF con folios de sobra: no hay aviso de pocos folios que confunda.
              caf({ id: 'c2', folioDesde: 151, folioHasta: 300, folioSiguiente: 151 }),
            ],
          }),
        ],
        HOY,
      );
    const [a30] = con('2026-07-05T00:00:00Z');
    expect(a30).toMatchObject({ clave: 'caf:c1', nivel: 1, repetirDias: 7 });
    expect(a30!.titulo).toBe('el CAF de factura electrónica 1–150 vence en 26 días');
    expect(a30!.texto).toContain('50 folios sin usar (101–150)');
    expect(con('2026-06-15T00:00:00Z')[0]).toMatchObject({ nivel: 2 });
    const [vencido] = con('2026-06-01T00:00:00Z');
    expect(vencido).toMatchObject({ nivel: 3 });
    expect(vencido!.titulo).toBe(
      'el CAF de factura electrónica 1–150 venció con 50 folios sin usar',
    );
    expect(con('2026-08-01T00:00:00Z')).toEqual([]);
  });

  it('un CAF vencido no cuenta como folios disponibles; agotado, no avisa vencimiento', () => {
    const e = emisor({
      cafs: [
        caf({ fechaAutorizacion: new Date('2026-06-01T00:00:00Z'), folioSiguiente: 101 }),
        caf({
          id: 'c2',
          tipoDte: 52,
          fechaAutorizacion: new Date('2026-06-01T00:00:00Z'),
          folioSiguiente: 151,
          estado: 'agotado',
        }),
      ],
    });
    expect(evaluar([e], HOY).map((a) => a.clave)).toEqual([
      'caf:c1',
      'folios:e1:33',
      'folios:e1:52',
    ]);
  });
});

describe('hayQueAvisar', () => {
  const vigente = (extra = {}) => ({
    clave: 'certificado:k1',
    nivel: 1,
    repetirDias: 7,
    emisor: 'Empresa de Prueba',
    titulo: 't',
    texto: 'x',
    ...extra,
  });

  it('avisa lo nuevo y lo que empeoró', () => {
    expect(hayQueAvisar([vigente()], [], AHORA)).toBe(true);
    const previo = [{ clave: 'certificado:k1', nivel: 1, enviadoEn: hace(1) }];
    expect(hayQueAvisar([vigente({ nivel: 2 })], previo, AHORA)).toBe(true);
  });

  it('no repite antes del plazo y repite al cumplirlo', () => {
    const previo = (dias: number) => [{ clave: 'certificado:k1', nivel: 1, enviadoEn: hace(dias) }];
    expect(hayQueAvisar([vigente()], previo(6), AHORA)).toBe(false);
    expect(hayQueAvisar([vigente()], previo(7), AHORA)).toBe(true);
    expect(hayQueAvisar([vigente({ repetirDias: 1 })], previo(1), AHORA)).toBe(true);
    // Una mejora (de nivel 2 a 1) no es motivo para escribir.
    const mejor = [{ clave: 'certificado:k1', nivel: 2, enviadoEn: hace(2) }];
    expect(hayQueAvisar([vigente()], mejor, AHORA)).toBe(false);
  });

  it('sin nada vigente no hay aviso', () => {
    expect(hayQueAvisar([], [], AHORA)).toBe(false);
  });
});

describe('correo', () => {
  it('con un aviso el asunto lo dice; con varios, cuántos son', () => {
    const uno = evaluar([emisor({ certificados: [certificado('2027-01-20T15:00:00Z')] })], HOY);
    expect(asuntoAviso(uno)).toBe('Emite DTE: el certificado digital vence en 41 días');
    const varios = evaluar(
      [
        emisor({
          cafs: [caf({ folioSiguiente: 139 })],
          certificados: [certificado('2027-01-20T15:00:00Z')],
        }),
      ],
      HOY,
    );
    expect(asuntoAviso(varios)).toBe('Emite DTE: 2 avisos de folios y certificado');
    const texto = textoAviso(varios, 'https://facturas.prueba.test/');
    expect(texto).toContain('de Empresa de Prueba:');
    expect(texto).toContain('- Quedan 12 folios de factura electrónica.');
    expect(texto).toContain('https://facturas.prueba.test/folios');
  });

  it('con varios emisores cada línea dice de quién es', () => {
    const avisos = evaluar(
      [
        emisor({ certificados: [certificado('2027-01-20T15:00:00Z')] }),
        emisor({
          id: 'e2',
          razonSocial: 'Otra Empresa de Prueba',
          cafs: [caf({ folioSiguiente: 139 })],
        }),
      ],
      HOY,
    );
    const texto = textoAviso(avisos);
    expect(texto).toContain('- Empresa de Prueba: El certificado digital');
    expect(texto).toContain('- Otra Empresa de Prueba: Quedan 12 folios');
  });
});

describe('avisarVencimientos', () => {
  function dobles(emisores: unknown[], enviados: Array<Record<string, unknown>> = []) {
    const correos: Array<Record<string, unknown>> = [];
    const filas = new Map(enviados.map((e) => [e.clave as string, e]));
    const consultas: unknown[] = [];
    const transporter = {
      sendMail: async (m: Record<string, unknown>) => correos.push(m),
    } as unknown as Transporter;
    const prisma = {
      emisor: {
        findMany: async (args: unknown) => {
          consultas.push(args);
          return emisores;
        },
      },
      avisoVencimiento: {
        findMany: async () => [...filas.values()],
        deleteMany: async ({ where }: { where: { clave: { in: string[] } } }) => {
          for (const clave of where.clave.in) filas.delete(clave);
        },
        upsert: ({ create }: { create: Record<string, unknown> }) => create,
      },
      $transaction: async (ops: Array<Record<string, unknown>>) => {
        for (const fila of ops) filas.set(fila.clave as string, fila);
      },
    } as unknown as PrismaClient;
    return { correos, filas, consultas, transporter, prisma };
  }

  const conCertificado = {
    id: 'e1',
    razonSocial: 'Empresa de Prueba',
    ambiente: 'produccion',
    cafs: [
      // De otro ambiente: no se mira.
      { ...caf({ folioSiguiente: 150 }), ambiente: 'certificacion' },
    ],
    certificados: [certificado('2027-01-20T15:00:00Z')],
  };
  const correo = (transporter: Transporter) => ({
    transporter,
    from: 'dte@prueba.test',
    para: ['dueno@prueba.test'],
    url: 'https://facturas.prueba.test',
  });

  it('manda un correo, anota lo avisado y no repite al día siguiente', async () => {
    const d = dobles([conCertificado]);
    const r = await avisarVencimientos(d.prisma, AHORA, correo(d.transporter));
    expect(r).toEqual({ avisados: 1 });
    expect(d.correos).toHaveLength(1);
    expect(d.correos[0]).toMatchObject({
      to: 'dueno@prueba.test',
      subject: 'Emite DTE: el certificado digital vence en 41 días',
    });
    expect(d.consultas[0]).toMatchObject({ where: { ambiente: { in: ['produccion'] } } });
    expect([...d.filas.keys()]).toEqual(['certificado:k1']);

    const manana = new Date(AHORA.getTime() + 86_400_000);
    expect(await avisarVencimientos(d.prisma, manana, correo(d.transporter))).toEqual({
      avisados: 0,
    });
    expect(d.correos).toHaveLength(1);
  });

  it('olvida lo resuelto para volver a avisar si se repite', async () => {
    const d = dobles(
      [{ ...conCertificado, certificados: [certificado('2028-01-16T15:00:00Z')] }],
      [{ clave: 'certificado:k0', nivel: 2, enviadoEn: hace(1) }],
    );
    expect(await avisarVencimientos(d.prisma, AHORA, correo(d.transporter))).toEqual({
      avisados: 0,
    });
    expect(d.filas.size).toBe(0);
    expect(d.correos).toHaveLength(0);
  });

  it('sin SMTP no anota nada; sin destinatario va al remitente', async () => {
    const d = dobles([conCertificado]);
    const sinSmtp = await avisarVencimientos(d.prisma, AHORA, { para: [] });
    expect(sinSmtp).toEqual({ avisados: 0, motivo: 'sin SMTP' });
    expect(d.filas.size).toBe(0);
    await avisarVencimientos(d.prisma, AHORA, {
      transporter: d.transporter,
      from: 'dte@prueba.test',
      para: [],
    });
    expect(d.correos[0]!.to).toBe('dte@prueba.test');
  });

  it('repara el titular de un certificado guardado con los acentos rotos', async () => {
    const roto = Buffer.from('María Núñez de Prueba', 'utf8').toString('latin1');
    const d = dobles([
      {
        ...conCertificado,
        certificados: [{ ...certificado('2027-01-20T15:00:00Z'), nombreTitular: roto }],
      },
    ]);
    await avisarVencimientos(d.prisma, AHORA, correo(d.transporter));
    expect(d.correos[0]!.text).toContain('El certificado digital de María Núñez de Prueba vence');
  });
});
