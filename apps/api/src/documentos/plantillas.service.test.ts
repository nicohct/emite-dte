import { HttpException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../comun/comun.module';
import type { EmisoresService } from '../emisores/emisores.service';
import type { DocumentosProvider } from './documentos.provider';
import { PLANTILLA_VERSION, configDeBase } from './plantilla-config';
import { PlantillasService } from './plantillas.module';

const EMISOR = {
  id: 'e1',
  plantillaPredeterminadaId: 'p1',
  plantillasPorTipo: { '52': 'p2' },
  plantillaConfig: null,
};

function servicio(capacidad: unknown = { carta: 10, oficio: 16, version: PLANTILLA_VERSION }) {
  const filas: Record<string, unknown> = {
    p1: { id: 'p1', emisorId: 'e1', nombre: 'Clásica', config: configDeBase('clasica'), capacidad },
    p2: {
      id: 'p2',
      emisorId: 'e1',
      nombre: 'Compacta',
      config: configDeBase('compacta'),
      capacidad: { carta: 21, oficio: 30, version: PLANTILLA_VERSION },
    },
  };
  const prisma = {
    cliente: {
      plantilla: {
        findFirst: vi.fn(async ({ where }: { where: { id: string } }) => filas[where.id] ?? null),
      },
    },
  } as unknown as PrismaService;
  const documentos = {
    servicio: {
      configPara: vi.fn(async (_e: unknown, tipo: number) =>
        tipo === 52 ? configDeBase('compacta') : configDeBase('clasica'),
      ),
    },
  } as unknown as DocumentosProvider;
  return new PlantillasService(prisma, {} as EmisoresService, documentos);
}

const lineas = (n: number) => ({
  items: Array.from({ length: n }, () => ({ nombre: 'Producto' })),
  referencias: 0,
  descuentoGlobal: false,
});

const codigo = async (p: Promise<unknown>) => {
  const e = await p.catch((x: unknown) => x);
  if (!(e instanceof HttpException)) return null;
  return (e.getResponse() as { error: { code: string; message: string } }).error;
};

describe('verificarQueCabe', () => {
  const emisor = EMISOR as never;

  it('deja pasar lo que cabe y rechaza lo que no, con la capacidad del otro papel', async () => {
    const s = servicio();
    await expect(s.verificarQueCabe(emisor, 33, lineas(10))).resolves.toBeUndefined();
    const error = await codigo(s.verificarQueCabe(emisor, 33, lineas(11)));
    expect(error?.code).toBe('NO_CABE_EN_HOJA');
    expect(error?.message).toMatch(/admite 10 en carta \(16 en oficio\)/);
  });

  it('usa la plantilla asignada al tipo de documento', async () => {
    const s = servicio();
    await expect(s.verificarQueCabe(emisor, 52, lineas(21))).resolves.toBeUndefined();
    expect((await codigo(s.verificarQueCabe(emisor, 52, lineas(22))))?.code).toBe(
      'NO_CABE_EN_HOJA',
    );
  });

  it('sin una medición vigente no limita', async () => {
    await expect(servicio(null).verificarQueCabe(emisor, 33, lineas(60))).resolves.toBeUndefined();
    await expect(
      servicio({ carta: 1, oficio: 1, version: 'vieja' }).verificarQueCabe(emisor, 33, lineas(60)),
    ).resolves.toBeUndefined();
  });
});

describe('estimar', () => {
  const emisor = { obtener: vi.fn(async () => EMISOR) } as unknown as EmisoresService;
  const conEmisores = (capacidad?: unknown) => {
    const s = servicio(capacidad);
    (s as unknown as { emisores: EmisoresService }).emisores = emisor;
    return s;
  };

  it('dice cuánto ocupa, cuánto cabe y con qué plantilla', async () => {
    const e = await conEmisores().estimar('e1', { tipoDte: 33, ...lineas(11) });
    expect(e).toEqual({
      plantilla: { id: 'p1', nombre: 'Clásica' },
      papel: 'carta',
      ocupa: 11,
      capacidad: { carta: 10, oficio: 16 },
      cabe: false,
    });
    expect((await conEmisores().estimar('e1', { tipoDte: 33, ...lineas(10) })).cabe).toBe(true);
  });

  it('sin medición vigente entrega la cuenta sin capacidad', async () => {
    const e = await conEmisores(null).estimar('e1', { tipoDte: 33, ...lineas(3) });
    expect(e.ocupa).toBe(3);
    expect(e.capacidad).toBeNull();
    expect(e.cabe).toBeNull();
  });
});
