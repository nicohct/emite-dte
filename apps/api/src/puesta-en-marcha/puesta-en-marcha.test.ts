import { HttpException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthService } from '../auth/auth.service';
import type { PrismaService } from '../comun/comun.module';
import { CodigoUnSoloUso, normalizarCodigo, nuevoCodigo } from './codigo';
import { PuestaEnMarchaService } from './puesta-en-marcha.module';

describe('código de un solo uso', () => {
  it('tiene cuatro grupos de cinco sin caracteres ambiguos', () => {
    const c = nuevoCodigo();
    expect(c).toMatch(/^[A-HJ-NP-Z2-9]{5}(-[A-HJ-NP-Z2-9]{5}){3}$/);
    expect(nuevoCodigo()).not.toBe(c);
  });

  it('se acepta sin guiones ni mayúsculas, una sola vez', () => {
    const codigo = new CodigoUnSoloUso();
    const c = codigo.emitir();
    expect(codigo.consumir('otro')).toBe(false);
    expect(codigo.vigente).toBe(true);
    expect(codigo.consumir(` ${normalizarCodigo(c).toLowerCase()} `)).toBe(true);
    expect(codigo.vigente).toBe(false);
    expect(codigo.consumir(c)).toBe(false);
  });

  it('emitir otro invalida el anterior', () => {
    const codigo = new CodigoUnSoloUso();
    const viejo = codigo.emitir();
    const nuevo = codigo.emitir();
    expect(codigo.consumir(viejo)).toBe(false);
    expect(codigo.consumir(nuevo)).toBe(true);
  });
});

/** Base falsa: sólo lo que toca el servicio. */
function base(usuariosIniciales = 0) {
  let usuarios = usuariosIniciales;
  const creados: unknown[] = [];
  const tx = {
    $executeRaw: vi.fn(async () => 0),
    usuario: {
      count: vi.fn(async () => usuarios),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        usuarios++;
        const u = { id: 'u1', activo: true, createdAt: new Date(), ...data };
        creados.push(u);
        return u;
      }),
    },
    auditoria: { create: vi.fn(async () => ({})) },
  };
  const prisma = {
    cliente: {
      usuario: { count: vi.fn(async () => usuarios) },
      $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    },
  } as unknown as PrismaService;
  const auth = {
    iniciarSesion: vi.fn(async (email: string) => ({
      token: 't',
      expiraEn: new Date(),
      usuario: { email },
    })),
  } as unknown as AuthService;
  return { prisma, auth, creados, agregarUsuario: () => usuarios++ };
}

const DATOS = {
  email: 'admin@prueba.test',
  nombre: 'Admin de Prueba',
  clave: 'una frase larga y segura',
};

/** Arranca el servicio y devuelve el código que escribió en el log. */
async function arrancar(b: ReturnType<typeof base>) {
  const servicio = new PuestaEnMarchaService(b.prisma, b.auth);
  await servicio.onApplicationBootstrap();
  const lineas = logs.mock.calls.map((c) => JSON.parse(String(c[0])) as { codigo?: string });
  return { servicio, codigo: lineas.reverse().find((l) => l.codigo)?.codigo };
}

let logs: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  logs = vi.spyOn(console, 'log').mockImplementation(() => undefined);
});
afterEach(() => logs.mockRestore());

const codigoError = async (p: Promise<unknown>) => {
  const e = await p.catch((x: unknown) => x);
  expect(e).toBeInstanceOf(HttpException);
  return ((e as HttpException).getResponse() as { error: { code: string } }).error.code;
};

describe('primer administrador', () => {
  it('sin usuarios escribe el código en el log; con usuarios, no', async () => {
    expect((await arrancar(base(0))).codigo).toBeTruthy();
    logs.mockClear();
    expect((await arrancar(base(1))).codigo).toBeUndefined();
  });

  it('crea un admin con la contraseña elegida e inicia sesión', async () => {
    const b = base();
    const { servicio, codigo } = await arrancar(b);
    const sesion = await servicio.crearPrimerAdministrador(
      { ...DATOS, codigo: codigo! },
      '1.1.1.1',
      'ua',
    );
    expect(sesion.token).toBe('t');
    expect(b.creados).toEqual([
      expect.objectContaining({ email: DATOS.email, rol: 'admin', debeCambiarClave: false }),
    ]);
    expect(String((b.creados[0] as { passwordHash: string }).passwordHash)).toMatch(/^scrypt\$/);
    // El código ya no sirve y la instalación ya no acepta otro primer administrador.
    expect(
      await codigoError(
        servicio.crearPrimerAdministrador({ ...DATOS, codigo: codigo! }, 'x', 'ua'),
      ),
    ).toBe('YA_CONFIGURADA');
  });

  it('rechaza un código incorrecto y limita los intentos por IP', async () => {
    const { servicio } = await arrancar(base());
    for (let i = 0; i < 10; i++) {
      expect(
        await codigoError(
          servicio.crearPrimerAdministrador({ ...DATOS, codigo: 'AAAAA' }, 'ip', 'ua'),
        ),
      ).toBe('CODIGO_INVALIDO');
    }
    expect(
      await codigoError(
        servicio.crearPrimerAdministrador({ ...DATOS, codigo: 'AAAAA' }, 'ip', 'ua'),
      ),
    ).toBe('DEMASIADOS_INTENTOS');
  });

  it('una contraseña débil no gasta el código', async () => {
    const b = base();
    const { servicio, codigo } = await arrancar(b);
    expect(
      await codigoError(
        servicio.crearPrimerAdministrador(
          { ...DATOS, clave: 'corta', codigo: codigo! },
          'ip',
          'ua',
        ),
      ),
    ).toBe('CLAVE_DEBIL');
    await servicio.crearPrimerAdministrador({ ...DATOS, codigo: codigo! }, 'ip', 'ua');
    expect(b.creados).toHaveLength(1);
  });

  it('si otro usuario apareció entre medio, no crea nada', async () => {
    const b = base();
    const { servicio, codigo } = await arrancar(b);
    b.agregarUsuario();
    expect(
      await codigoError(
        servicio.crearPrimerAdministrador({ ...DATOS, codigo: codigo! }, 'ip', 'ua'),
      ),
    ).toBe('YA_CONFIGURADA');
    expect(b.creados).toHaveLength(0);
  });
});
