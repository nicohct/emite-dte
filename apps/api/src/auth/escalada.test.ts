import { HttpException } from '@nestjs/common';
import { ROLES_BASE } from '@emite-dte/shared';
import { describe, expect, it } from 'vitest';
import type { PrismaService } from '../comun/comun.module';
import { exigirPermisoEmitir } from '../dtes/dtes.service';
import { IaController } from '../ia/ia.controller';
import { ApiKeysService } from './api-keys';
import { conContexto, type Principal } from './contexto';
import {
  administradorActual,
  cubreConcesion,
  cubreEmpresas,
  exigirPuedeAdministrar,
  exigirPuedeDar,
  exigirPuedeDarEmpresas,
  exigirTodo,
} from './escalada';
import { RolesService } from './roles';
import { UsuariosService } from './usuarios';

const A = '00000000-0000-0000-0000-00000000000a';
const B = '00000000-0000-0000-0000-00000000000b';

/** Usuario con «administracion:*» pero sin «todo»: el caso de la auditoría de seguridad. */
type PrincipalUsuario = Extract<Principal, { tipo: 'usuario' }>;

function gestor(emisores: string[] | null = null, extra: string[] = []): PrincipalUsuario {
  return {
    tipo: 'usuario',
    id: 'u-gestor',
    email: 'gestor@ejemplo.cl',
    nombre: 'Gestor',
    rol: 'consulta',
    sesionId: 's1',
    debeCambiarClave: false,
    concesion: {
      todo: false,
      permisos: [
        'administracion:ver',
        'administracion:crear',
        'administracion:modificar',
        'ventas:ver',
        ...extra,
      ],
    },
    emisores,
  };
}

const ADMIN: Principal = { ...gestor(), id: 'u-admin', concesion: { todo: true, permisos: [] } };

function como<T>(p: Principal, fn: () => T): T {
  return conContexto({ principal: p }, fn);
}

async function rechazo(promesa: Promise<unknown> | (() => unknown)): Promise<string> {
  try {
    await (typeof promesa === 'function' ? promesa() : promesa);
  } catch (e) {
    if (e instanceof HttpException) {
      const r = e.getResponse() as { error?: { code?: string } };
      return `${e.getStatus()} ${r.error?.code ?? ''}`.trim();
    }
    throw e;
  }
  return 'sin error';
}

describe('regla de no escalar', () => {
  it('compara permisos y empresas', () => {
    expect(cubreConcesion({ todo: true, permisos: [] }, { todo: true, permisos: [] })).toBe(true);
    expect(cubreConcesion({ todo: false, permisos: ['a:ver'] }, { todo: true, permisos: [] })).toBe(
      false,
    );
    expect(
      cubreConcesion(
        { todo: false, permisos: ['a:ver', 'b:ver'] },
        { todo: false, permisos: ['b:ver'] },
      ),
    ).toBe(true);
    expect(cubreEmpresas(null, [A])).toBe(true);
    expect(cubreEmpresas([A], null)).toBe(false);
    expect(cubreEmpresas([A], [A, B])).toBe(false);
  });

  it('quien no es Administrador no entrega «todo», permisos ajenos ni empresas que no ve', async () => {
    const yo = como(gestor([A]), administradorActual);
    expect(await rechazo(() => exigirPuedeDar(yo, { todo: true, permisos: [] }))).toBe(
      '403 SIN_PERMISO_PARA_DAR',
    );
    expect(
      await rechazo(() => exigirPuedeDar(yo, { todo: false, permisos: ['finanzas:sensible'] })),
    ).toBe('403 SIN_PERMISO_PARA_DAR');
    expect(await rechazo(() => exigirPuedeDar(yo, { todo: false, permisos: ['ventas:ver'] }))).toBe(
      'sin error',
    );
    expect(await rechazo(() => exigirPuedeDarEmpresas(yo, [B]))).toBe('403 SIN_PERMISO_PARA_DAR');
    expect(await rechazo(() => exigirPuedeDarEmpresas(yo, []))).toBe('403 SIN_PERMISO_PARA_DAR');
    expect(await rechazo(() => exigirPuedeDarEmpresas(yo, [A]))).toBe('sin error');
    expect(
      await rechazo(() =>
        exigirPuedeAdministrar(yo, { concesion: ROLES_BASE.administrador, emisores: [A] }),
      ),
    ).toBe('403 SIN_PERMISO_PARA_DAR');
  });

  it('las acciones de toda la instalación son para un Administrador que ve todas', async () => {
    expect(await rechazo(() => como(gestor(), exigirTodo))).toBe('403 SIN_PERMISO');
    expect(await rechazo(() => como({ ...ADMIN, emisores: [A] }, exigirTodo))).toBe(
      '403 SIN_PERMISO',
    );
    expect(await rechazo(() => como(ADMIN, exigirTodo))).toBe('sin error');
  });

  it('emitir por POST /dtes exige ventas:sensible', async () => {
    const vendedor: Principal = {
      ...gestor(),
      concesion: { todo: false, permisos: [...ROLES_BASE.vendedor.permisos] },
    };
    expect(await rechazo(() => como(vendedor, exigirPermisoEmitir))).toBe('403 SIN_PERMISO');
    const emisor: Principal = {
      ...gestor(),
      concesion: { todo: false, permisos: [...ROLES_BASE.emisor.permisos] },
    };
    expect(await rechazo(() => como(emisor, exigirPermisoEmitir))).toBe('sin error');
  });
});

/** Base mínima en memoria para los servicios de usuarios, roles y API keys. */
function base() {
  const usuarios: Record<string, unknown>[] = [
    {
      id: 'u-admin',
      email: 'admin@ejemplo.cl',
      nombre: 'Admin',
      rol: 'admin',
      rolId: null,
      rolAsignado: null,
      emisoresPermitidos: [],
      activo: true,
    },
    {
      id: 'u-ventas-a',
      email: 'ventas@ejemplo.cl',
      nombre: 'Ventas',
      rol: 'consulta',
      rolId: 'r-ver',
      rolAsignado: { nombre: 'Ver ventas', todo: false, permisos: ['ventas:ver'] },
      emisoresPermitidos: [{ emisorId: A }],
      activo: true,
    },
  ];
  const roles: Record<string, unknown>[] = [
    { id: 'r-admin', clave: 'administrador', nombre: 'Administrador', todo: true, permisos: [] },
    { id: 'r-ver', clave: null, nombre: 'Ver ventas', todo: false, permisos: ['ventas:ver'] },
    {
      id: 'r-finanzas',
      clave: null,
      nombre: 'Finanzas',
      todo: false,
      permisos: ['finanzas:sensible'],
    },
  ];
  const tx = {
    rol: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        roles.find((r) => r.id === where.id) ?? null,
    },
    emisor: { count: async ({ where }: { where: { id: { in: string[] } } }) => where.id.in.length },
    usuario: {
      create: async () => {
        throw new Error('no debió crear');
      },
      update: async () => {
        throw new Error('no debió actualizar');
      },
    },
  };
  const cliente = {
    ...tx,
    usuario: {
      ...tx.usuario,
      findUnique: async ({ where }: { where: { id?: string; email?: string } }) =>
        usuarios.find((u) => (where.id ? u.id === where.id : u.email === where.email)) ?? null,
      findMany: async (args?: { where?: { rolId?: string } }) =>
        args?.where?.rolId ? usuarios.filter((u) => u.rolId === args.where?.rolId) : usuarios,
      findFirst: async ({ where }: { where: { id: string; rolId: string } }) =>
        usuarios.find((u) => u.id === where.id && u.rolId === where.rolId) ?? null,
    },
    rol: {
      ...tx.rol,
      findFirst: async () => null,
      update: async () => {
        throw new Error('no debió actualizar el rol');
      },
      create: async () => {
        throw new Error('no debió crear el rol');
      },
    },
    apiKey: {
      findUnique: async () => ({ id: 'k1', emisorId: B, revocadaEn: null }),
      create: async () => {
        throw new Error('no debió crear la clave');
      },
    },
    $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
  };
  return { prisma: { cliente } as unknown as PrismaService, usuarios };
}

describe('administración sin escalar (servicios)', () => {
  it('un gestor no crea un Administrador ni da permisos o empresas que no tiene', async () => {
    const { prisma } = base();
    const svc = new UsuariosService(prisma);
    const yo = gestor([A]);
    const nuevo = { email: 'x@ejemplo.cl', nombre: 'X' };
    expect(
      await rechazo(como(yo, () => svc.crear({ ...nuevo, rol: 'admin', emisorIds: [A] }))),
    ).toBe('403 SIN_PERMISO_PARA_DAR');
    expect(
      await rechazo(como(yo, () => svc.crear({ ...nuevo, rolId: 'r-admin', emisorIds: [A] }))),
    ).toBe('403 SIN_PERMISO_PARA_DAR');
    expect(
      await rechazo(como(yo, () => svc.crear({ ...nuevo, rolId: 'r-finanzas', emisorIds: [A] }))),
    ).toBe('403 SIN_PERMISO_PARA_DAR');
    expect(
      await rechazo(como(yo, () => svc.crear({ ...nuevo, rol: 'consulta', emisorIds: [B] }))),
    ).toBe('403 SIN_PERMISO_PARA_DAR');
    expect(await rechazo(como(yo, () => svc.crear({ ...nuevo, rol: 'consulta' })))).toBe(
      '403 SIN_PERMISO_PARA_DAR',
    );
  });

  it('un gestor no restablece la contraseña de un Administrador ni le cambia el rol', async () => {
    const { prisma } = base();
    const svc = new UsuariosService(prisma);
    expect(await rechazo(como(gestor(), () => svc.restablecerClave('u-admin')))).toBe(
      '403 SIN_PERMISO_PARA_DAR',
    );
    expect(await rechazo(como(gestor(), () => svc.actualizar('u-admin', { activo: false })))).toBe(
      '403 SIN_PERMISO_PARA_DAR',
    );
    expect(
      await rechazo(como(gestor(), () => svc.actualizar('u-ventas-a', { rolId: 'r-admin' }))),
    ).toBe('403 SIN_PERMISO_PARA_DAR');
    expect(
      await rechazo(como(gestor([A]), () => svc.actualizar('u-ventas-a', { emisorIds: [A, B] }))),
    ).toBe('403 SIN_PERMISO_PARA_DAR');
  });

  it('un gestor limitado no ve usuarios de otras empresas', async () => {
    const { prisma } = base();
    const lista = await como(gestor([A]), () => new UsuariosService(prisma).listar());
    expect(lista.map((u) => u.id)).toEqual(['u-ventas-a']);
  });

  it('roles: no crea ni edita roles con permisos que no tiene, ni el suyo', async () => {
    const { prisma, usuarios } = base();
    const svc = new RolesService(prisma);
    expect(
      await rechazo(
        como(gestor(), () =>
          svc.crear({ nombre: 'Todo finanzas', descripcion: '', permisos: ['finanzas:sensible'] }),
        ),
      ),
    ).toBe('403 SIN_PERMISO_PARA_DAR');
    expect(
      await rechazo(como(gestor(), () => svc.actualizar('r-finanzas', { nombre: 'Otro' }))),
    ).toBe('403 SIN_PERMISO_PARA_DAR');
    usuarios.push({ id: 'u-gestor', rolId: 'r-ver' });
    expect(
      await rechazo(
        como(gestor(), () =>
          svc.actualizar('r-ver', { permisos: ['ventas:ver', 'administracion:ver'] }),
        ),
      ),
    ).toBe('400 NO_SOBRE_SI_MISMO');
  });

  it('roles: un gestor limitado no edita un rol que tienen usuarios de otras empresas', async () => {
    const { prisma, usuarios } = base();
    const svc = new RolesService(prisma);
    // «Ver ventas» lo tiene un usuario de la empresa A: desde B no se toca.
    expect(await rechazo(como(gestor([B]), () => svc.actualizar('r-ver', { permisos: [] })))).toBe(
      '403 SIN_PERMISO_PARA_DAR',
    );
    // Tampoco si alguno de sus usuarios ve todas las empresas.
    usuarios.push({ id: 'u-todas', rolId: 'r-ver', emisoresPermitidos: [] });
    expect(await rechazo(como(gestor([A]), () => svc.actualizar('r-ver', { permisos: [] })))).toBe(
      '403 SIN_PERMISO_PARA_DAR',
    );
  });

  it('IA: claves y límites de la instalación sólo los cambia un Administrador que ve todas', async () => {
    const hecho: string[] = [];
    const ia = new IaController({
      guardarLimites: async () => hecho.push('limites'),
      guardarClave: async () => hecho.push('clave'),
      quitarClave: async () => hecho.push('quitar'),
      verificarClave: async () => hecho.push('verificar'),
    } as never);
    const limites = { mensualUsd: 10, diarioUsd: 1 };
    for (const quien of [gestor(), gestor([A]), { ...ADMIN, emisores: [A] } as Principal]) {
      expect(await rechazo(() => como(quien, () => ia.guardarLimites(limites)))).toBe(
        '403 SIN_PERMISO',
      );
      expect(
        await rechazo(() => como(quien, () => ia.guardarClave('anthropic', { clave: 'x' }))),
      ).toBe('403 SIN_PERMISO');
      expect(await rechazo(() => como(quien, () => ia.quitarClave('anthropic')))).toBe(
        '403 SIN_PERMISO',
      );
      expect(await rechazo(() => como(quien, () => ia.verificarClave('anthropic')))).toBe(
        '403 SIN_PERMISO',
      );
    }
    expect(hecho).toEqual([]);
    await como(ADMIN, () => ia.quitarClave('anthropic'));
    expect(hecho).toEqual(['quitar']);
  });

  it('API keys: sin permisos ajenos, sin alcances antiguos y sin revocar claves de otra empresa', async () => {
    const { prisma } = base();
    const emisores = { obtener: async () => ({}) } as never;
    const svc = new ApiKeysService(prisma, emisores);
    expect(
      await rechazo(
        como(gestor([A]), () => svc.crear(A, { nombre: 'CRM', alcances: ['finanzas:sensible'] })),
      ),
    ).toBe('403 SIN_PERMISO_PARA_DAR');
    expect(
      await rechazo(
        como(gestor([A]), () => svc.crear(A, { nombre: 'CRM', alcances: ['dte:leer'] })),
      ),
    ).toBe('403 SIN_PERMISO_PARA_DAR');
    expect(await rechazo(como(gestor([A]), () => svc.revocar('k1')))).toBe('404 NO_ENCONTRADO');
  });
});
