import { describe, expect, it, vi } from 'vitest';
import type { ConfigService, PrismaService } from '../comun/comun.module';
import type { EmisoresService } from '../emisores/emisores.service';
import { SinXmlService } from './sin-xml.module';

const CABECERA =
  'Nro;Tipo Doc;Tipo Venta;Rut cliente;Razon Social;Folio;Fecha Docto;Monto Exento;Monto Neto;Monto IVA;Monto total';
const fila = (tipo: number, folio: number, total: number) =>
  `1;${tipo};Del Giro;76000000-0;Empresa de Prueba SpA;${folio};15/12/2025;0;${Math.round(total / 1.19)};${total - Math.round(total / 1.19)};${total}`;

function servicio(ambiente: 'dev' | 'certificacion' | 'produccion' = 'produccion') {
  const creados: unknown[] = [];
  const tx = {
    dteSinXml: {
      createMany: vi.fn(async ({ data }: { data: unknown[] }) => {
        creados.push(...data);
        return { count: data.length };
      }),
    },
    auditoria: { create: vi.fn(async () => ({})) },
  };
  const prisma = {
    cliente: {
      // Folio 407 ya tiene XML (con otro total); 408 ya está sin XML.
      dte: { findMany: vi.fn(async () => [{ tipoDte: 33, folio: 407, montoTotal: 100n }]) },
      dteSinXml: { findMany: vi.fn(async () => [{ tipoDte: 33, folio: 408 }]) },
      $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    },
  } as unknown as PrismaService;
  const emisores = {
    obtener: vi.fn(async () => ({ id: 'e1', ambiente: 'produccion' })),
  } as unknown as EmisoresService;
  const config = { valores: { AMBIENTE: ambiente } } as unknown as ConfigService;
  return { s: new SinXmlService(prisma, emisores, config), creados };
}

const archivo = (...filas: string[]) => ({
  nombre: 'RCV.csv',
  contenido: [CABECERA, ...filas].join('\n'),
});

describe('importar documentos sin XML', () => {
  it('separa los que ya tienen XML, los ya cargados y los repetidos; avisa si el total difiere', async () => {
    const { s, creados } = servicio();
    const r = await s.importar({
      emisorId: 'e1',
      etiqueta: 'Sistema anterior',
      simular: false,
      archivos: [
        archivo(fila(33, 407, 119), fila(33, 408, 119), fila(33, 409, 119)),
        archivo(fila(33, 409, 119), fila(61, 80, 238)),
      ],
    });
    expect(r).toMatchObject({ nuevos: 2, yaConXml: 1, yaSinXml: 1, duplicados: 1 });
    expect(r.porTipo).toEqual({
      33: { nuevos: 1, desde: 409, hasta: 409 },
      61: { nuevos: 1, desde: 80, hasta: 80 },
    });
    expect(r.avisos[0]).toMatch(/folio 407/);
    expect(creados).toEqual([
      expect.objectContaining({
        folio: 409,
        ambiente: 'produccion',
        etiqueta: 'Sistema anterior',
        fuente: 'RCV',
      }),
      expect.objectContaining({ tipoDte: 61, folio: 80, montoTotal: 238n }),
    ]);
  });

  it('simular no escribe nada', async () => {
    const { s, creados } = servicio();
    const r = await s.importar({
      emisorId: 'e1',
      etiqueta: 'Sistema anterior',
      simular: true,
      archivos: [archivo(fila(33, 409, 119))],
    });
    expect(r.nuevos).toBe(1);
    expect(creados).toEqual([]);
  });

  it('una instalación de certificación lo rechaza', async () => {
    const { s } = servicio('certificacion');
    await expect(
      s.importar({ emisorId: 'e1', etiqueta: 'x', simular: true, archivos: [archivo()] }),
    ).rejects.toThrow();
  });
});
