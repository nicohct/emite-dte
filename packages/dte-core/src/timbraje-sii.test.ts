import { existsSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { PortalSiiError } from './portal-sii';
import {
  conTimbrajeSii,
  type BibliotecaTimbraje,
  type CafSolicitorLib,
  type FolioServiceLib,
} from './timbraje-sii';

const opciones = {
  pfx: Buffer.from('pfx'),
  clave: 'clave',
  rutEmisor: '76000000-K',
  ambiente: 'certificacion' as const,
};

const caf = (tipo: number, d: number, h: number) =>
  `<AUTORIZACION><CAF version="1.0"><DA><RE>76000000-K</RE><RS>EMPRESA DE PRUEBA</RS><TD>${tipo}</TD><RNG><D>${d}</D><H>${h}</H></RNG></DA></CAF></AUTORIZACION>`;

/** Biblioteca falsa: sólo lo que el contenedor puede usar; cualquier otra cosa no existe. */
function falsa(solicitor: Partial<CafSolicitorLib> = {}, servicio: Partial<FolioServiceLib> = {}) {
  const creada: { baseDir?: string; ambiente?: string } = {};
  const cerrar = vi.fn(async () => undefined);
  const biblioteca: BibliotecaTimbraje = {
    crear(o) {
      creada.baseDir = o.baseDir;
      creada.ambiente = o.ambiente;
      return {
        solicitor: solicitor as CafSolicitorLib,
        servicio: servicio as FolioServiceLib,
      };
    },
    cerrar,
  };
  return { biblioteca, creada, cerrar };
}

describe('conTimbrajeSii', () => {
  it('entrega el CAF y borra el directorio temporal al terminar', async () => {
    let durante = false;
    const f = falsa({
      solicitar: vi.fn(async () => ({ success: true, xml: caf(33, 101, 150) })),
    });
    const r = await conTimbrajeSii(
      opciones,
      async (s) => {
        durante = existsSync(f.creada.baseDir!);
        return s.solicitar(33, 50);
      },
      f.biblioteca,
    );
    expect(r).toMatchObject({ desde: 101, hasta: 150 });
    expect(durante).toBe(true);
    expect(existsSync(f.creada.baseDir!)).toBe(false);
    expect(f.creada.ambiente).toBe('certificacion');
    expect(f.cerrar).toHaveBeenCalledOnce();
  });

  it('un rechazo del SII sale con su código y el texto tal cual, y cierra igual', async () => {
    const f = falsa({
      solicitar: vi.fn(async () => ({
        success: false,
        errorCode: 'TIMBRAJE_BLOQUEADO',
        error: 'SII: NO SE AUTORIZA TIMBRAJE',
      })),
    });
    const error = await conTimbrajeSii(opciones, (s) => s.solicitar(33, 10), f.biblioteca).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(PortalSiiError);
    expect(error).toMatchObject({
      codigo: 'BLOQUEO_TIMBRAJE',
      mensajePortal: 'SII: NO SE AUTORIZA TIMBRAJE',
    });
    expect(f.cerrar).toHaveBeenCalledOnce();
    expect(existsSync(f.creada.baseDir!)).toBe(false);
  });

  it('un error desconocido al pedir es INDETERMINADO: puede que el SII haya autorizado', async () => {
    const f = falsa({ solicitar: vi.fn(async () => ({ success: false, errorCode: 'UNKNOWN' })) });
    await expect(
      conTimbrajeSii(opciones, (s) => s.solicitar(33, 10), f.biblioteca),
    ).rejects.toMatchObject({ codigo: 'INDETERMINADO' });
  });

  it('reintenta una vez si el primer formulario devuelve la página de autenticación', async () => {
    const solicitar = vi
      .fn()
      .mockResolvedValueOnce({
        success: false,
        errorCode: 'SESSION_EXPIRED',
        error: 'El SII devolvió página de autenticación',
      })
      .mockResolvedValueOnce({ success: true, xml: caf(52, 151, 153) });
    const f = falsa({ solicitar });
    const r = await conTimbrajeSii(opciones, (s) => s.solicitar(52, 3), f.biblioteca);
    expect(r).toMatchObject({ desde: 151, hasta: 153 });
    expect(solicitar).toHaveBeenCalledTimes(2);
  });

  it('una sesión vencida a mitad del flujo no se reintenta', async () => {
    const solicitar = vi.fn(async () => ({
      success: false,
      errorCode: 'SESSION_EXPIRED',
      error: 'Sesión SII inválida — registro limpiado, el próximo intento reautenticará.',
    }));
    const f = falsa({ solicitar });
    await expect(
      conTimbrajeSii(opciones, (s) => s.solicitar(52, 3), f.biblioteca),
    ).rejects.toMatchObject({ codigo: 'INDETERMINADO' });
    expect(solicitar).toHaveBeenCalledOnce();
  });

  it('rechaza un CAF de otro tipo que el pedido', async () => {
    const f = falsa({ solicitar: vi.fn(async () => ({ success: true, xml: caf(61, 1, 5) })) });
    await expect(
      conTimbrajeSii(opciones, (s) => s.solicitar(33, 5), f.biblioteca),
    ).rejects.toMatchObject({ codigo: 'RESPUESTA_INESPERADA' });
  });

  it('anula siempre con el tramo exacto y pocos rangos', async () => {
    const anularFolios = vi.fn(async () => ({
      anulados: [{ folioDesde: 10, folioHasta: 12 }],
      rechazados: [{ folioDesde: 14, folioHasta: 14, reason: 'recepcionado' }],
    }));
    const f = falsa({}, { anularFolios });
    const r = await conTimbrajeSii(
      opciones,
      (s) => s.anular(33, 10, 14, 'Folios saltados'),
      f.biblioteca,
    );
    expect(anularFolios).toHaveBeenCalledWith({
      tipoDte: 33,
      folioDesde: 10,
      folioHasta: 14,
      motivo: 'Folios saltados',
      maxRangos: 20,
    });
    expect(r).toEqual({
      anulados: [{ desde: 10, hasta: 12 }],
      rechazados: [{ desde: 14, hasta: 14, motivo: 'recepcionado' }],
    });
  });

  it('un tramo inválido no llega a la biblioteca', async () => {
    const anularFolios = vi.fn();
    const f = falsa({}, { anularFolios });
    await expect(
      conTimbrajeSii(opciones, (s) => s.anular(33, 20, 10, 'x'), f.biblioteca),
    ).rejects.toBeInstanceOf(PortalSiiError);
    expect(anularFolios).not.toHaveBeenCalled();
  });

  it('si la biblioteca informa folios fuera del tramo, es un error', async () => {
    const f = falsa(
      {},
      {
        anularFolios: vi.fn(async () => ({
          anulados: [{ folioDesde: 1, folioHasta: 100 }],
          rechazados: [],
        })),
      },
    );
    await expect(
      conTimbrajeSii(opciones, (s) => s.anular(33, 10, 12, 'x'), f.biblioteca),
    ).rejects.toThrow(/fuera del tramo/);
  });

  it('lee los rangos sin usar con la fecha en ISO', async () => {
    const f = falsa(
      {},
      {
        consultarFolios: vi.fn(async () => ({
          ranges: [{ folioDesde: 1, folioHasta: 50, cantidad: 50, fecha: '22-08-2014' }],
        })),
      },
    );
    const r = await conTimbrajeSii(opciones, (s) => s.rangosSinUsar(33), f.biblioteca);
    expect(r).toEqual([{ desde: 1, hasta: 50, cantidad: 50, fecha: '2014-08-22' }]);
  });

  it('una operación a la vez', async () => {
    const orden: string[] = [];
    const lenta = (nombre: string) =>
      falsa(
        {},
        {
          consultarTope: async () => {
            orden.push(`${nombre}:inicio`);
            await new Promise((r) => setTimeout(r, 20));
            orden.push(`${nombre}:fin`);
            return { maxAutor: 10, foliosDisp: 0, sinTope: false, bloqueado: false };
          },
        },
      ).biblioteca;
    await Promise.all([
      conTimbrajeSii(opciones, (s) => s.consultarTope(33), lenta('a')),
      conTimbrajeSii(opciones, (s) => s.consultarTope(33), lenta('b')),
    ]);
    expect(orden).toEqual(['a:inicio', 'a:fin', 'b:inicio', 'b:fin']);
  });
});
