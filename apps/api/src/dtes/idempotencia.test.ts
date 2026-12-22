import { HttpException } from '@nestjs/common';
import { Prisma } from '@emite-dte/database';
import { describe, expect, it } from 'vitest';
import { conContexto, type Principal } from '../auth/contexto';
import type { PrismaService } from '../comun/comun.module';
import { IdempotenciaService, canonico, huellaDe, leerClave } from './idempotencia';

const EMISOR = '00000000-0000-0000-0000-0000000000e1';

type Fila = Record<string, unknown> & { id: string };

/** Doble en memoria de `prisma.idempotencia` con la restricción única de la tabla. */
function tablaFalsa() {
  const filas = new Map<string, Fila>();
  let n = 0;
  const unica = (f: Record<string, unknown>) => `${f.emisorId}|${f.credencial}|${f.clave}`;
  const delegado = {
    create: async ({ data }: { data: Record<string, unknown> }) => {
      if ([...filas.values()].some((f) => unica(f) === unica(data))) {
        throw new Prisma.PrismaClientKnownRequestError('duplicada', {
          code: 'P2002',
          clientVersion: '5.22.0',
        });
      }
      const fila: Fila = { id: `f${++n}`, estado: 'en_curso', dteId: null, ...data };
      filas.set(fila.id, fila);
      return { ...fila };
    },
    findUnique: async ({
      where,
    }: {
      where: { emisorId_credencial_clave: Record<string, unknown> };
    }) => {
      const f = [...filas.values()].find(
        (x) => unica(x) === unica(where.emisorId_credencial_clave),
      );
      return f ? { ...f } : null;
    },
    update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const f = filas.get(where.id);
      if (!f) throw new Error('no existe');
      Object.assign(f, data);
      return { ...f };
    },
    updateMany: async ({
      where,
      data,
    }: {
      where: { id: string; estado: string; bloqueadaHasta: { lt: Date } };
      data: Record<string, unknown>;
    }) => {
      const f = filas.get(where.id);
      if (
        !f ||
        f.estado !== where.estado ||
        !((f.bloqueadaHasta as Date) < where.bloqueadaHasta.lt)
      ) {
        return { count: 0 };
      }
      Object.assign(f, data);
      return { count: 1 };
    },
    delete: async ({ where }: { where: { id: string } }) => {
      filas.delete(where.id);
      return {};
    },
  };
  const prisma = { cliente: { idempotencia: delegado } } as unknown as PrismaService;
  return { filas, servicio: new IdempotenciaService(prisma) };
}

const clave = (id: string): Principal => ({
  tipo: 'api_key',
  id,
  emisorId: EMISOR,
  alcances: ['dte:emitir'],
  permisos: [],
  nombre: 'Tienda de prueba',
});

function como<T>(principal: Principal, fn: () => Promise<T>): Promise<T> {
  return conContexto({ principal }, fn);
}

async function codigo(promesa: Promise<unknown>): Promise<string> {
  try {
    await promesa;
  } catch (e) {
    if (e instanceof HttpException) {
      return (e.getResponse() as { error: { code: string } }).error.code;
    }
    throw e;
  }
  throw new Error('No falló');
}

const cuerpo = { emisorId: EMISOR, tipoDte: 33, items: [{ nombre: 'Servicio', cantidad: 1 }] };

describe('leerClave', () => {
  it('exige el header y valida su forma', () => {
    expect(() => leerClave(undefined)).toThrow(HttpException);
    expect(() => leerClave('  ')).toThrow(HttpException);
    expect(() => leerClave('con espacio')).toThrow(HttpException);
    expect(() => leerClave('x'.repeat(256))).toThrow(HttpException);
    expect(leerClave(' pedido-00123 ')).toBe('pedido-00123');
    // Forma de Structured Fields del borrador IETF.
    expect(leerClave('"8e03978e-40d5-43e8-bc93-6894a57f9324"')).toBe(
      '8e03978e-40d5-43e8-bc93-6894a57f9324',
    );
  });
});

describe('huella', () => {
  it('no depende del orden de los campos, sí del contenido, la operación y el recurso', () => {
    const a = huellaDe('crear_dte', undefined, { b: 1, a: { d: [1, 2], c: 'x' } });
    expect(huellaDe('crear_dte', undefined, { a: { c: 'x', d: [1, 2] }, b: 1 })).toBe(a);
    expect(huellaDe('crear_dte', undefined, { a: { c: 'x', d: [2, 1] }, b: 1 })).not.toBe(a);
    expect(huellaDe('emitir_dte', 'id-1', undefined)).not.toBe(
      huellaDe('emitir_dte', 'id-2', undefined),
    );
    expect(canonico({ z: undefined, a: 1 })).toBe('{"a":1}');
  });
});

describe('IdempotenciaService', () => {
  it('ejecuta una vez y repite la misma respuesta (montos BigInt como número)', async () => {
    const { servicio } = tablaFalsa();
    let llamadas = 0;
    const fn = async () => {
      llamadas++;
      return { id: 'dte-1', folio: 42, montoTotal: 119000n };
    };
    const peticion = { clave: 'k-1', operacion: 'crear_dte' as const, emisorId: EMISOR, cuerpo };
    const primera = await como(clave('a'), () => servicio.ejecutar(peticion, fn));
    const segunda = await como(clave('a'), () =>
      servicio.ejecutar({ ...peticion, cuerpo: { ...cuerpo } }, fn),
    );
    expect(llamadas).toBe(1);
    expect(primera).toEqual({
      status: 201,
      cuerpo: '{"id":"dte-1","folio":42,"montoTotal":119000}',
      repetida: false,
    });
    expect(segunda).toEqual({ ...primera, repetida: true });
  });

  it('rechaza la misma clave con otro cuerpo (422)', async () => {
    const { servicio } = tablaFalsa();
    const peticion = { clave: 'k-1', operacion: 'crear_dte' as const, emisorId: EMISOR, cuerpo };
    await como(clave('a'), () => servicio.ejecutar(peticion, async () => ({ id: 'dte-1' })));
    expect(
      await codigo(
        como(clave('a'), () =>
          servicio.ejecutar({ ...peticion, cuerpo: { ...cuerpo, tipoDte: 34 } }, async () => ({
            id: 'otro',
          })),
        ),
      ),
    ).toBe('IDEMPOTENCY_KEY_REUTILIZADA');
  });

  it('acota la clave a la credencial: otra API key con el mismo valor es otra petición', async () => {
    const { servicio } = tablaFalsa();
    const peticion = { clave: 'k-1', operacion: 'crear_dte' as const, emisorId: EMISOR, cuerpo };
    const a = await como(clave('a'), () =>
      servicio.ejecutar(peticion, async () => ({ id: 'dte-a' })),
    );
    const b = await como(clave('b'), () =>
      servicio.ejecutar(peticion, async () => ({ id: 'dte-b' })),
    );
    expect(a.cuerpo).toBe('{"id":"dte-a"}');
    expect(b).toEqual({ status: 201, cuerpo: '{"id":"dte-b"}', repetida: false });
  });

  it('una petición en curso bloquea la misma clave (409)', async () => {
    const { servicio } = tablaFalsa();
    const peticion = { clave: 'k-1', operacion: 'crear_dte' as const, emisorId: EMISOR, cuerpo };
    let soltar!: () => void;
    const lenta = como(clave('a'), () =>
      servicio.ejecutar(
        peticion,
        () => new Promise<{ id: string }>((r) => (soltar = () => r({ id: 'dte-1' }))),
      ),
    );
    await new Promise((r) => setTimeout(r, 0));
    expect(
      await codigo(como(clave('a'), () => servicio.ejecutar(peticion, async () => ({ id: 'x' })))),
    ).toBe('IDEMPOTENCIA_EN_CURSO');
    soltar();
    expect((await lenta).cuerpo).toBe('{"id":"dte-1"}');
  });

  it('una falla sin documento libera la clave: el reintento vuelve a ejecutar', async () => {
    const { servicio, filas } = tablaFalsa();
    const peticion = { clave: 'k-1', operacion: 'crear_dte' as const, emisorId: EMISOR, cuerpo };
    await expect(
      como(clave('a'), () =>
        servicio.ejecutar(peticion, async () => {
          throw new Error('SII caído');
        }),
      ),
    ).rejects.toThrow('SII caído');
    expect(filas.size).toBe(0);
    const r = await como(clave('a'), () =>
      servicio.ejecutar(peticion, async () => ({ id: 'dte-1' })),
    );
    expect(r.repetida).toBe(false);
  });

  it('una falla tras crear el documento lo conserva: el reintento lo retoma', async () => {
    const { servicio } = tablaFalsa();
    const peticion = { clave: 'k-1', operacion: 'crear_dte' as const, emisorId: EMISOR, cuerpo };
    await expect(
      como(clave('a'), () =>
        servicio.ejecutar(peticion, async (e) => {
          await e.vincular('dte-borrador');
          throw new Error('Sin folios');
        }),
      ),
    ).rejects.toThrow('Sin folios');
    let previo: string | null = null;
    const r = await como(clave('a'), () =>
      servicio.ejecutar(peticion, async (e) => {
        previo = e.dteIdPrevio;
        return { id: e.dteIdPrevio!, estado: 'emitido' };
      }),
    );
    expect(previo).toBe('dte-borrador');
    expect(JSON.parse(r.cuerpo)).toEqual({ id: 'dte-borrador', estado: 'emitido' });
  });
});
