import { createHash } from 'node:crypto';
import type { Emisor } from '@emite-dte/database';
import {
  cargarCaf,
  cargarCertificado,
  construirSobre,
  elementoDte,
  emitirDte,
  type CafCargado,
  type CertificadoCargado,
  type DteEmitido,
} from '@emite-dte/dte-core';
import { EMISOR_PRUEBA, facturaPrueba } from '@emite-dte/dte-core/src/pruebas/fixtures';
import { cafSintetico, certificadoSintetico } from '@emite-dte/dte-core/src/pruebas/material';
import { strToU8, zipSync } from 'fflate';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ColaService, ConfigService, PrismaService } from '../comun/comun.module';
import type { EmisoresService } from '../emisores/emisores.service';
import type { EmpresasService } from '../empresas/empresas.service';
import type { ProductosService } from '../productos/productos.service';
import { esquemaImportacionDte } from './importacion.schemas';
import { ImportacionService } from './importacion.service';

// XML sintéticos firmados y timbrados con el material de prueba de dte-core: nada real.
let cert: CertificadoCargado;
let cafCert: CafCargado;
let cafProd: CafCargado;
let factura: DteEmitido;
let sobreSii: string;
let sobreCliente: string;

beforeAll(() => {
  const { pfx, clave } = certificadoSintetico('11111111-1', 'FIRMANTE DE PRUEBA');
  cert = cargarCertificado(pfx, clave);
  cafCert = cargarCaf(cafSintetico(EMISOR_PRUEBA.rut, 33, 1, 100));
  cafProd = cargarCaf(cafSintetico(EMISOR_PRUEBA.rut, 33, 1001, 1100, 300));
  factura = emitirDte(facturaPrueba({ folio: 20 }), cafCert, cert);
  const opciones = {
    rutEmisor: EMISOR_PRUEBA.rut,
    rutEnvia: cert.rut,
    resolucion: { numero: 0, fecha: '2026-01-06' },
  };
  sobreSii = construirSobre([factura], cert, opciones);
  sobreCliente = construirSobre([factura], cert, { ...opciones, rutReceptor: '66666666-6' });
}, 60_000);

const EMISOR = {
  id: '00000000-0000-0000-0000-0000000000e1',
  rut: EMISOR_PRUEBA.rut,
  ambiente: 'certificacion',
} as Emisor;

type Fila = Record<string, unknown> & { id: string };

/** Dobles en memoria: la tabla `dtes` con su clave única y los servicios de catálogo. */
function montar(instalacion: 'dev' | 'certificacion' | 'produccion' = 'certificacion') {
  const dtes = new Map<string, Fila>();
  const eventos: Array<Record<string, unknown>> = [];
  const pdfs: string[] = [];
  const catalogo: Array<{ tabla: string; simular: boolean }> = [];
  let n = 0;
  const clave = (k: { ambiente: unknown; tipoDte: unknown; folio: unknown }) =>
    `${k.ambiente}|${k.tipoDte}|${k.folio}`;
  const tx = {
    dte: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const k = clave(data as never);
        if (dtes.has(k)) throw new Error('duplicada');
        const {
          eventos: ev,
          items,
          referencias,
          ...resto
        } = data as {
          eventos: { create: object };
          items: { create: unknown[] };
          referencias: { create: unknown[] };
        };
        const fila: Fila = {
          id: `dte${++n}`,
          xmlSobreSii: null,
          xmlSobreCliente: null,
          ...resto,
          items: items.create,
          referencias: referencias.create,
        };
        dtes.set(k, fila);
        eventos.push({ dteId: fila.id, ...ev.create });
        return { id: fila.id };
      },
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: object }) => {
        const fila = [...dtes.values()].find((f) => f.id === where.id);
        const columna = Object.keys(data)[0]!;
        if (!fila || fila[columna] !== null) return { count: 0 };
        Object.assign(fila, data);
        return { count: 1 };
      },
    },
    dteEvento: {
      create: async ({ data }: { data: Record<string, unknown> }) => eventos.push(data),
    },
    dteSinXml: { deleteMany: async () => ({ count: 0 }) },
  };
  const prisma = {
    cliente: {
      dte: {
        findUnique: async ({
          where,
        }: {
          where: { emisorId_ambiente_tipoDte_folio: Record<string, unknown> };
        }) => {
          const f = dtes.get(clave(where.emisorId_ambiente_tipoDte_folio as never));
          return f ? { ...f } : null;
        },
      },
      $transaction: async <T>(fn: (t: typeof tx) => Promise<T>) => fn(tx),
    },
  } as unknown as PrismaService;
  const empresas = {
    sincronizarDesdeHistorial: async (
      _tx: unknown,
      _e: string,
      _r: unknown,
      _f: Date,
      simular: boolean,
    ) => {
      catalogo.push({ tabla: 'empresas', simular });
      return { empresa: simular ? null : { id: 'empresa1' }, accion: 'creada' };
    },
  } as unknown as EmpresasService;
  const productos = {
    sincronizarDesdeHistorial: async (
      _tx: unknown,
      _e: string,
      _l: unknown,
      _f: Date,
      simular: boolean,
    ) => {
      catalogo.push({ tabla: 'productos', simular });
      return { productoId: simular ? null : 'producto1', accion: 'creado' };
    },
  } as unknown as ProductosService;
  const servicio = new ImportacionService(
    prisma,
    { encolarPdf: async (id: string) => void pdfs.push(id) } as unknown as ColaService,
    { valores: { AMBIENTE: instalacion } } as unknown as ConfigService,
    { obtener: async () => EMISOR } as unknown as EmisoresService,
    empresas,
    productos,
  );
  const importar = (nombre: string, contenido: string | Buffer, extra: object = {}) =>
    servicio.importar(
      esquemaImportacionDte.parse({
        emisorId: EMISOR.id,
        nombre,
        contenidoBase64: (typeof contenido === 'string'
          ? Buffer.from(contenido, 'latin1')
          : contenido
        ).toString('base64'),
        ...extra,
      }),
    );
  return { importar, servicio, dtes, eventos, pdfs, catalogo };
}

/** Un «firmado» reformateado: el mismo DTE con sangría agregada después de firmar. */
function reformateado(xml: string): string {
  return `<?xml version="1.0" encoding="ISO-8859-1"?>\n${elementoDte(xml)!.replace(/></g, '>\n  <')}`;
}

describe('ImportacionService', () => {
  it('simular valida y cuenta sin escribir nada', async () => {
    const m = montar();
    const r = await m.importar('T33F20.xml', sobreSii, { simular: true, crearProductos: true });
    expect(r.simulado).toBe(true);
    expect(r.documentos).toEqual([
      expect.objectContaining({
        resultado: 'importado',
        tipoDte: 33,
        folio: 20,
        ambiente: 'certificacion',
        sobre: 'sii',
        dteId: null,
        errores: [],
      }),
    ]);
    expect(r.resumen).toMatchObject({
      documentos: 1,
      importados: 1,
      empresasCreadas: 1,
      productosCreados: 1,
    });
    expect(r.documentos[0]!.catalogo).toEqual({
      empresa: 'creada',
      productosCreados: ['SERVICIO-DE-PRUEBA'],
      productosActualizados: [],
    });
    expect(m.dtes.size).toBe(0);
    expect(m.pdfs).toEqual([]);
    expect(m.catalogo.every((c) => c.simular)).toBe(true);
  });

  it('importa un sobre con los bytes exactos, sin folios ni envío, y encola sólo el PDF', async () => {
    const m = montar();
    const r = await m.importar('T33F20.xml', sobreSii);
    expect(r.documentos[0]).toMatchObject({ resultado: 'importado', dteId: 'dte1' });
    const fila = [...m.dtes.values()][0]!;
    const elemento = elementoDte(sobreSii)!;
    expect(sobreSii).toContain(elemento);
    expect(fila).toMatchObject({
      estado: 'importado',
      origen: 'SISTEMA_ANTERIOR',
      ambiente: 'certificacion',
      folio: 20,
      receptorId: 'empresa1',
      xmlDte: `<?xml version="1.0" encoding="ISO-8859-1"?>\n${elemento}`,
      xmlSobreSii: sobreSii,
      xmlSobreCliente: null,
      montoTotal: 1190n,
    });
    expect(fila.xmlSha256).toBe(
      createHash('sha256')
        .update(fila.xmlDte as string, 'latin1')
        .digest('hex'),
    );
    expect(m.eventos[0]).toMatchObject({ dteId: 'dte1', tipo: 'importado' });
    expect(m.pdfs).toEqual(['dte1']);
  });

  it('los tres archivos de un documento en un ZIP dan un documento con sus dos sobres', async () => {
    const m = montar();
    const zip = Buffer.from(
      zipSync({
        'dte_33_folio_20_firmado.xml': new Uint8Array(
          Buffer.from(reformateado(factura.firmado.xml), 'latin1'),
        ),
        'dte_33_folio_20_para_enviar.xml': new Uint8Array(Buffer.from(sobreSii, 'latin1')),
        'dte_33_folio_20_para_enviar2.xml': new Uint8Array(Buffer.from(sobreCliente, 'latin1')),
      }),
    );
    const r = await m.importar('historial.zip', zip);
    expect(r.documentos.map((d) => [d.archivo, d.resultado, d.sobreAgregado])).toEqual([
      ['historial.zip/dte_33_folio_20_para_enviar.xml', 'importado', false],
      ['historial.zip/dte_33_folio_20_para_enviar2.xml', 'ya_importado', true],
      ['historial.zip/dte_33_folio_20_firmado.xml', 'ya_importado', false],
    ]);
    expect(r.documentos[2]!.advertencias.join()).toMatch(/no conserva la firma/);
    expect(m.dtes.size).toBe(1);
    expect([...m.dtes.values()][0]).toMatchObject({
      xmlSobreSii: sobreSii,
      xmlSobreCliente: sobreCliente,
    });
    expect(m.eventos.map((e) => e.tipo)).toEqual(['importado', 'sobre_agregado']);
    expect(m.pdfs).toHaveLength(1);
  });

  it('reimportar no duplica', async () => {
    const m = montar();
    await m.importar('a.xml', sobreSii);
    const r = await m.importar('a.xml', sobreSii);
    expect(r.documentos[0]).toMatchObject({
      resultado: 'ya_importado',
      dteId: 'dte1',
      sobreAgregado: false,
    });
    expect(r.resumen).toMatchObject({ importados: 0, yaImportados: 1 });
    expect(m.dtes.size).toBe(1);
  });

  it('un «firmado» reformateado sin el sobre se rechaza y explica qué importar', async () => {
    const m = montar();
    const r = await m.importar('firmado.xml', reformateado(factura.firmado.xml));
    expect(r.documentos[0]!.resultado).toBe('error');
    expect(r.documentos[0]!.errores.join(' ')).toMatch(/cambió después de firmarse.*sobre/s);
    expect(m.dtes.size).toBe(0);
  });

  it('rechaza un documento de otro emisor', async () => {
    const m = montar();
    const ajeno = emitirDte(
      facturaPrueba({ emisor: { ...EMISOR_PRUEBA, rut: '11111111-1' } }),
      cargarCaf(cafSintetico('11111111-1', 33, 1, 100)),
      cert,
    );
    const r = await m.importar('ajeno.xml', ajeno.firmado.xml);
    expect(r.documentos[0]!.errores[0]).toMatch(/no del emisor 76000000-0/);
    expect(m.dtes.size).toBe(0);
  });

  it('un documento de producción no entra a una instalación de certificación, sí en desarrollo', async () => {
    const prod = emitirDte(facturaPrueba({ folio: 1050 }), cafProd, cert).firmado.xml;
    const cert1 = montar('certificacion');
    const r1 = await cert1.importar('prod.xml', prod);
    expect(r1.documentos[0]!.resultado).toBe('error');
    expect(r1.documentos[0]!.errores.join()).toMatch(/no comparten base/);

    const dev = montar('dev');
    const r2 = await dev.importar('prod.xml', prod);
    expect(r2.documentos[0]).toMatchObject({ resultado: 'importado', ambiente: 'produccion' });
    expect(r2.documentos[0]!.advertencias.join()).toMatch(/desarrollo/);
    expect([...dev.dtes.values()][0]).toMatchObject({ ambiente: 'produccion', folio: 1050 });
  });

  it('no pisa un folio que emitió este sistema', async () => {
    const m = montar();
    m.dtes.set('certificacion|33|20', {
      id: 'propio1',
      origen: 'propio',
      xmlDte: factura.firmado.xml,
    });
    const r = await m.importar('a.xml', sobreSii);
    expect(r.documentos[0]!.resultado).toBe('error');
    expect(r.documentos[0]!.errores[0]).toMatch(/ya lo emitió este sistema/);
  });

  it('con crearProductos vincula las líneas al producto', async () => {
    const m = montar();
    await m.importar('a.xml', sobreSii, { crearProductos: true });
    const fila = [...m.dtes.values()][0]!;
    expect(fila.items).toEqual([expect.objectContaining({ nroLinea: 1, productoId: 'producto1' })]);
  });

  it('importa el respaldo del SII (un SetDTE sin carátula) con origen SII_GRATUITO', async () => {
    const m = montar();
    const respaldo = `<?xml version="1.0" encoding="ISO-8859-1"?>\n<SetDTE>\n${elementoDte(factura.firmado.xml)}\n</SetDTE>\n`;
    const r = await m.servicio.importarArchivo(
      EMISOR,
      'SII emitidos.xml',
      Buffer.from(respaldo, 'latin1'),
      {
        simular: false,
        crearProductos: false,
        origen: 'SII_GRATUITO',
      },
    );
    expect(r.documentos).toEqual([
      expect.objectContaining({
        resultado: 'importado',
        folio: 20,
        sobre: null,
        origen: 'SII_GRATUITO',
      }),
    ]);
    const fila = [...m.dtes.values()][0]!;
    expect(fila).toMatchObject({ origen: 'SII_GRATUITO', xmlSobreSii: null, estado: 'importado' });
    expect(m.eventos[0]).toMatchObject({ payload: expect.objectContaining({ clase: 'respaldo' }) });
  });

  it('un documento del sistema gratuito se reconoce por su ID aunque venga con otro origen', async () => {
    const m = montar();
    // ID «MiPE…» como los del sistema gratuito: cambiar el ID invalida la firma, como la copia
    // reformateada; el error sugiere traerlo desde el SII.
    const id = /<Documento ID="([^"]+)"/.exec(factura.firmado.xml)![1]!;
    const mipe = factura.firmado.xml.split(id).join('MiPE76000000-981');
    const r = await m.importar('T33F20.xml', mipe);
    expect(r.documentos[0]).toMatchObject({ resultado: 'error', origen: 'SII_GRATUITO' });
    expect(r.documentos[0]!.errores.join()).toMatch(/Traer desde el SII/);
  });

  it('informa un archivo que no es DTE sin detener el resto', async () => {
    const m = montar();
    const zip = Buffer.from(
      zipSync({
        'respuesta.xml': strToU8('<?xml version="1.0"?><RespuestaDTE version="1.0"/>'),
        'factura.xml': new Uint8Array(Buffer.from(sobreSii, 'latin1')),
      }),
    );
    const r = await m.importar('lote.zip', zip);
    expect(r.errores).toEqual([
      { archivo: 'lote.zip/respuesta.xml', mensaje: expect.stringMatching(/RespuestaDTE/) },
    ]);
    expect(r.resumen.importados).toBe(1);
  });
});
