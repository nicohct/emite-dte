import type { CorreoSalida, PrismaClient } from '@emite-dte/database';
import type { Transporter } from 'nodemailer';
import { describe, expect, it } from 'vitest';
import { Cifrador } from '../comun/cifrado';
import { FuenteCorreo, salidaFija, smtpDeFila, transporteSmtp, type ConfigSmtp } from './salida';

const cifrador = new Cifrador(Buffer.alloc(32, 7));
const ENV: ConfigSmtp = { host: 'smtp.env.test', port: 587, from: 'dte@env.test' };

function fila(extra: Partial<CorreoSalida> = {}): CorreoSalida {
  return {
    id: 1,
    activo: true,
    host: 'smtp.app.test',
    puerto: 465,
    seguridad: 'auto',
    usuario: 'dte@app.test',
    claveCifrada: cifrador.cifrarTexto('secreto-de-prueba'),
    remitente: 'dte@app.test',
    nombreRemitente: 'Empresa de Prueba',
    avisosPara: ['avisos@app.test'],
    verificadoEn: null,
    ultimoError: null,
    actualizadoPor: null,
    createdAt: new Date('2026-12-22T00:00:00Z'),
    updatedAt: new Date('2026-12-22T00:00:00Z'),
    ...extra,
  };
}

function montar(inicial: CorreoSalida | null, env: ConfigSmtp = ENV) {
  let actual = inicial;
  const creados: ConfigSmtp[] = [];
  const prisma = {
    correoSalida: { findUnique: async () => actual },
  } as unknown as Pick<PrismaClient, 'correoSalida'>;
  const fuente = new FuenteCorreo(
    prisma,
    () => cifrador,
    env,
    (smtp) => {
      creados.push(smtp);
      return { smtp } as unknown as Transporter;
    },
  );
  return { fuente, creados, cambiar: (f: CorreoSalida | null) => (actual = f) };
}

describe('FuenteCorreo', () => {
  it('sin configuración en la app usa el .env', async () => {
    const { fuente, creados } = montar(null);
    const s = await fuente.actual();
    expect(s.origen).toBe('env');
    expect(s.from).toBe('dte@env.test');
    expect(creados).toEqual([ENV]);
  });

  it('sin app ni .env no hay correo', async () => {
    const { fuente } = montar(null, { port: 587 });
    expect(await fuente.actual()).toEqual({ origen: 'ninguno', avisosPara: [] });
  });

  it('la configuración de la app manda y descifra la contraseña', async () => {
    const { fuente, creados } = montar(fila());
    const s = await fuente.actual();
    expect(s.origen).toBe('app');
    expect(s.from).toBe('dte@app.test');
    expect(s.nombre).toBe('Empresa de Prueba');
    expect(s.avisosPara).toEqual(['avisos@app.test']);
    expect(creados.at(-1)).toMatchObject({
      host: 'smtp.app.test',
      port: 465,
      user: 'dte@app.test',
      pass: 'secreto-de-prueba',
    });
  });

  it('apagada en la app vuelve al .env', async () => {
    const { fuente } = montar(fila({ activo: false }));
    expect((await fuente.actual()).origen).toBe('env');
  });

  it('rehace el transporte sólo cuando la fila cambia', async () => {
    const { fuente, creados, cambiar } = montar(fila());
    const antes = creados.length;
    await fuente.actual();
    await fuente.actual();
    expect(creados.length).toBe(antes + 1);
    cambiar(fila({ host: 'otro.app.test', updatedAt: new Date('2026-12-22T01:00:00Z') }));
    const s = await fuente.actual();
    expect(creados.length).toBe(antes + 2);
    expect(creados.at(-1)?.host).toBe('otro.app.test');
    expect(s.origen).toBe('app');
  });

  it('sin MASTER_KEY no puede descifrar una contraseña guardada', () => {
    expect(() => smtpDeFila(fila(), null)).toThrow(/MASTER_KEY/);
    expect(smtpDeFila(fila({ claveCifrada: null }), null).pass).toBeUndefined();
  });
});

describe('transporteSmtp', () => {
  const opciones = (smtp: ConfigSmtp) =>
    (transporteSmtp(smtp) as unknown as { options: Record<string, unknown> }).options;

  it('auto: TLS directo en el 465, STARTTLS oportunista en otro puerto', () => {
    expect(opciones({ host: 'h', port: 465 }).secure).toBe(true);
    expect(opciones({ host: 'h', port: 587 }).secure).toBe(false);
    expect(opciones({ host: 'h', port: 587 }).requireTLS).toBeUndefined();
  });

  it('ssl y starttls se respetan en cualquier puerto', () => {
    expect(opciones({ host: 'h', port: 2465, seguridad: 'ssl' }).secure).toBe(true);
    const st = opciones({ host: 'h', port: 2525, seguridad: 'starttls' });
    expect(st.secure).toBe(false);
    expect(st.requireTLS).toBe(true);
  });
});

describe('salidaFija', () => {
  it('sin host no arma transporte', async () => {
    expect((await salidaFija({ port: 587, from: 'a@b.test' }).actual()).origen).toBe('ninguno');
  });
});
