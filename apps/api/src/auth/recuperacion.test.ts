import { describe, expect, it } from 'vitest';
import type { ConfigService, PrismaService } from '../comun/comun.module';
import type { CorreoSalidaService } from '../correo/correo-salida.service';
import { hashToken, verificarClave } from './claves';
import { MAX_RECUPERACIONES_HORA, RecuperacionService, mensajeRecuperacion } from './recuperacion';

// Datos sintéticos.
interface Fila {
  id: string;
  usuarioId: string;
  tokenHash: string;
  creadaEn: Date;
  expiraEn: Date;
  usadaEn: Date | null;
  ip?: string;
}

type Donde = Record<string, unknown>;

function cumple(f: Record<string, unknown>, where: Donde): boolean {
  return Object.entries(where).every(([k, v]) => {
    const actual = f[k];
    if (v && typeof v === 'object' && !(v instanceof Date)) {
      const c = v as { gt?: Date; lt?: Date };
      if (c.gt) return actual instanceof Date && actual > c.gt;
      if (c.lt) return actual instanceof Date && actual < c.lt;
      return true;
    }
    return actual === v;
  });
}

function montar(opciones: { disponible?: boolean; falla?: boolean; publicUrl?: string } = {}) {
  const usuarios = [
    {
      id: 'u1',
      email: 'persona@prueba.test',
      nombre: 'Persona de Prueba',
      activo: true,
      passwordHash: 'x',
      debeCambiarClave: true,
      intentosFallidos: 3,
      bloqueadoHasta: new Date('2030-01-01'),
    },
    {
      id: 'u2',
      email: 'inactiva@prueba.test',
      nombre: 'Inactiva',
      activo: false,
      passwordHash: 'x',
      debeCambiarClave: false,
      intentosFallidos: 0,
      bloqueadoHasta: null,
    },
  ];
  const filas: Fila[] = [];
  let sesiones = [{ id: 's1', usuarioId: 'u1' }];
  const auditoria: unknown[] = [];
  const correos: Array<{ para: string; asunto: string; texto: string }> = [];
  let n = 0;
  const db = {
    usuario: {
      findUnique: async ({ where }: { where: { email: string } }) =>
        usuarios.find((u) => u.email === where.email) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: object }) =>
        Object.assign(
          usuarios.find((u) => u.id === where.id)!,
          data,
        ),
    },
    recuperacionClave: {
      count: async ({ where }: { where: Donde }) =>
        filas.filter((f) => cumple(f as unknown as Record<string, unknown>, where)).length,
      updateMany: async ({ where, data }: { where: Donde; data: object }) => {
        const m = filas.filter((f) => cumple(f as unknown as Record<string, unknown>, where));
        m.forEach((f) => Object.assign(f, data));
        return { count: m.length };
      },
      deleteMany: async () => ({ count: 0 }),
      create: async ({ data }: { data: Omit<Fila, 'id' | 'usadaEn'> }) => {
        const f = { id: `r${++n}`, usadaEn: null, ...data };
        filas.push(f);
        return f;
      },
      update: async ({ where, data }: { where: { id: string }; data: object }) =>
        Object.assign(
          filas.find((f) => f.id === where.id)!,
          data,
        ),
      findUnique: async ({ where }: { where: { tokenHash: string } }) => {
        const f = filas.find((x) => x.tokenHash === where.tokenHash);
        return f ? { ...f, usuario: usuarios.find((u) => u.id === f.usuarioId)! } : null;
      },
    },
    sesion: {
      deleteMany: async ({ where }: { where: { usuarioId: string } }) => {
        sesiones = sesiones.filter((s) => s.usuarioId !== where.usuarioId);
      },
    },
    auditoria: { create: async ({ data }: { data: unknown }) => auditoria.push(data) },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(db),
  };
  const correo = {
    recuperacion: async () => ({ disponible: opciones.disponible ?? true, motivo: null }),
    enviarSistema: async (m: { para: string; asunto: string; texto: string }) => {
      if (opciones.falla) throw new Error('SMTP caído');
      correos.push(m);
      return true;
    },
  } as unknown as CorreoSalidaService;
  const config = {
    valores: {
      PUBLIC_URL: 'publicUrl' in opciones ? opciones.publicUrl : 'https://f.prueba.test/',
    },
  } as unknown as ConfigService;
  const servicio = new RecuperacionService(
    { cliente: db } as unknown as PrismaService,
    config,
    correo,
  );
  const tokenDe = (texto: string) => /#token=([A-Za-z0-9_-]+)/.exec(texto)![1]!;
  return { servicio, usuarios, filas, sesiones: () => sesiones, auditoria, correos, tokenDe };
}

const AHORA = new Date('2026-12-22T12:00:00Z');

describe('solicitud de recuperación', () => {
  it('envía un enlace con el token en el fragmento y guarda sólo su hash', async () => {
    const m = montar();
    expect(await m.servicio.procesar('Persona@Prueba.test ', '10.0.0.1', AHORA)).toBe('enviado');
    expect(m.correos).toHaveLength(1);
    expect(m.correos[0]!.texto).toContain('https://f.prueba.test/recuperar-clave#token=');
    const token = m.tokenDe(m.correos[0]!.texto);
    expect(m.filas[0]!.tokenHash).toBe(hashToken(token));
    expect(JSON.stringify(m.filas)).not.toContain(token);
    expect(m.filas[0]!.expiraEn.getTime() - AHORA.getTime()).toBe(30 * 60 * 1000);
  });

  it('no envía nada a una cuenta inexistente o inactiva', async () => {
    const m = montar();
    expect(await m.servicio.procesar('nadie@prueba.test', undefined, AHORA)).toBe('sin_usuario');
    expect(await m.servicio.procesar('inactiva@prueba.test', undefined, AHORA)).toBe('inactivo');
    expect(m.correos).toHaveLength(0);
  });

  it('sin correo de salida o sin PUBLIC_URL no hace nada', async () => {
    expect(
      await montar({ disponible: false }).servicio.procesar(
        'persona@prueba.test',
        undefined,
        AHORA,
      ),
    ).toBe('sin_correo');
    expect(
      await montar({ publicUrl: undefined }).servicio.procesar(
        'persona@prueba.test',
        undefined,
        AHORA,
      ),
    ).toBe('sin_correo');
  });

  it('un enlace nuevo invalida el anterior y hay un tope por hora', async () => {
    const m = montar();
    for (let i = 0; i < MAX_RECUPERACIONES_HORA; i++) {
      expect(await m.servicio.procesar('persona@prueba.test', undefined, AHORA)).toBe('enviado');
    }
    expect(await m.servicio.procesar('persona@prueba.test', undefined, AHORA)).toBe('limite');
    const vigentes = m.filas.filter((f) => f.expiraEn > AHORA);
    expect(vigentes).toHaveLength(1);
  });

  it('si el correo falla, el enlace queda vencido', async () => {
    const m = montar({ falla: true });
    expect(await m.servicio.procesar('persona@prueba.test', undefined, AHORA)).toBe('error_envio');
    expect(m.filas[0]!.expiraEn.getTime()).toBe(AHORA.getTime());
  });

  it('el correo dice cuánto vale el enlace y qué hacer si no lo pidió', () => {
    const c = mensajeRecuperacion(
      'Ana <b>',
      'a@prueba.test',
      'https://x.test/recuperar-clave#token=abc',
    );
    expect(c.texto).toContain('30 minutos');
    expect(c.texto).toContain('ignore este correo');
    expect(c.html).not.toContain('<b>');
  });

  it('limita las solicitudes por IP', () => {
    const m = montar({ disponible: false });
    for (let i = 0; i < 5; i++) m.servicio.solicitar('persona@prueba.test', '10.0.0.9');
    expect(() => m.servicio.solicitar('persona@prueba.test', '10.0.0.9')).toThrow(
      expect.objectContaining({
        response: { error: expect.objectContaining({ code: 'DEMASIADOS_INTENTOS' }) },
      }),
    );
  });
});

describe('restablecer con el enlace', () => {
  const invalido = { response: { error: { code: 'ENLACE_INVALIDO' } } };
  const CLAVE = 'una frase larga y segura';

  it('cambia la contraseña, desbloquea, cierra sesiones y vale una sola vez', async () => {
    const m = montar();
    await m.servicio.procesar('persona@prueba.test', undefined, AHORA);
    const token = m.tokenDe(m.correos[0]!.texto);
    const despues = new Date(AHORA.getTime() + 60_000);
    await m.servicio.restablecer(token, CLAVE, '10.0.0.1', despues);
    const u = m.usuarios[0]!;
    expect(await verificarClave(CLAVE, u.passwordHash)).toBe(true);
    expect(u).toMatchObject({ debeCambiarClave: false, intentosFallidos: 0, bloqueadoHasta: null });
    expect(m.sesiones()).toHaveLength(0);
    expect(m.auditoria).toHaveLength(1);
    await expect(m.servicio.restablecer(token, CLAVE, '10.0.0.1', despues)).rejects.toMatchObject(
      invalido,
    );
  });

  it('rechaza un enlace vencido, uno desconocido y una contraseña débil', async () => {
    const m = montar();
    await m.servicio.procesar('persona@prueba.test', undefined, AHORA);
    const token = m.tokenDe(m.correos[0]!.texto);
    const tarde = new Date(AHORA.getTime() + 31 * 60_000);
    await expect(m.servicio.restablecer(token, CLAVE, undefined, tarde)).rejects.toMatchObject(
      invalido,
    );
    await expect(
      m.servicio.restablecer('x'.repeat(43), CLAVE, undefined, AHORA),
    ).rejects.toMatchObject(invalido);
    await expect(m.servicio.restablecer(token, 'corta', undefined, AHORA)).rejects.toMatchObject({
      response: { error: { code: 'CLAVE_DEBIL' } },
    });
    expect(m.filas[0]!.usadaEn).toBeNull();
  });

  it('un enlace anterior deja de valer cuando se pide otro', async () => {
    const m = montar();
    await m.servicio.procesar('persona@prueba.test', undefined, AHORA);
    const viejo = m.tokenDe(m.correos[0]!.texto);
    await m.servicio.procesar('persona@prueba.test', undefined, new Date(AHORA.getTime() + 1000));
    await expect(
      m.servicio.restablecer(viejo, CLAVE, undefined, new Date(AHORA.getTime() + 2000)),
    ).rejects.toMatchObject(invalido);
  });
});
