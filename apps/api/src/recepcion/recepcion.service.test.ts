import type { Emisor } from '@emite-dte/database';
import {
  cargarCaf,
  cargarCertificado,
  construirSobre,
  emitirDte,
  raizXml,
  verificarFirmaXml,
  type CafCargado,
  type CertificadoCargado,
} from '@emite-dte/dte-core';
import {
  EMISOR_PRUEBA,
  RECEPTOR_PRUEBA,
  facturaPrueba,
} from '@emite-dte/dte-core/src/pruebas/fixtures';
import { cafSintetico, certificadoSintetico } from '@emite-dte/dte-core/src/pruebas/material';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ConfigService, PrismaService } from '../comun/comun.module';
import type { EmisoresService } from '../emisores/emisores.service';
import { NOTA_COPIA_SII, RecepcionService } from './recepcion.service';

// Un proveedor sintético (EMISOR_PRUEBA) le factura a nuestro emisor sintético. Nada real.
const NUESTRO_RUT = '77777777-7';
let cert: CertificadoCargado;
let caf: CafCargado;
let cafProd: CafCargado;
let sobre: string;

beforeAll(() => {
  const { pfx, clave } = certificadoSintetico('11111111-1', 'FIRMANTE DE PRUEBA');
  cert = cargarCertificado(pfx, clave);
  caf = cargarCaf(cafSintetico(EMISOR_PRUEBA.rut, 33, 1, 100));
  cafProd = cargarCaf(cafSintetico(EMISOR_PRUEBA.rut, 33, 1001, 1100, 300));
  const receptor = { ...RECEPTOR_PRUEBA, rut: NUESTRO_RUT, razonSocial: 'NUESTRA EMPRESA SPA' };
  const dtes = [
    emitirDte(facturaPrueba({ folio: 30, receptor }), caf, cert),
    emitirDte(facturaPrueba({ folio: 31, receptor }), caf, cert),
  ];
  sobre = construirSobre(dtes, cert, {
    rutEmisor: EMISOR_PRUEBA.rut,
    rutEnvia: cert.rut,
    rutReceptor: NUESTRO_RUT,
    resolucion: { numero: 0, fecha: '2026-01-06' },
  });
}, 60_000);

const EMISOR = {
  id: '00000000-0000-0000-0000-0000000000e2',
  rut: NUESTRO_RUT,
  razonSocial: 'NUESTRA EMPRESA SPA',
  ambiente: 'certificacion',
  telefono: null,
  casillaIntercambio: 'dte@nuestra.example',
} as unknown as Emisor;

type Fila = Record<string, unknown> & { id: string };

function montar(instalacion: 'dev' | 'certificacion' | 'produccion' = 'certificacion') {
  const filas = new Map<string, Fila>();
  let n = 0;
  const clave = (k: Record<string, unknown>) =>
    `${k.emisorId}|${k.ambiente}|${k.rutEmisor}|${k.tipoDte}|${k.folio}`;
  const prisma = {
    cliente: {
      emisor: {
        findMany: async () => [EMISOR],
        findUniqueOrThrow: async () => EMISOR,
      },
      empresa: { findUnique: async () => ({ id: 'proveedor1' }) },
      empresaCorreo: { findFirst: async () => null },
      dteRecibido: {
        findUnique: async ({ where }: { where: Record<string, Record<string, unknown>> }) =>
          filas.get(clave(where.emisorId_ambiente_rutEmisor_tipoDte_folio!)) ?? null,
        findMany: async ({ where }: { where: { id: { in: string[] } } }) =>
          [...filas.values()].filter((f) => where.id.in.includes(f.id)),
        update: async ({ where, data }: { where: { id: string }; data: object }) => {
          const fila = [...filas.values()].find((x) => x.id === where.id)!;
          Object.assign(fila, data);
          return fila;
        },
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const k = clave(data);
          if (filas.has(k)) throw new Error('duplicada');
          const fila = { id: `rec${++n}`, ...data };
          filas.set(k, fila);
          return { id: fila.id };
        },
      },
    },
  } as unknown as PrismaService;
  const servicio = new RecepcionService(
    prisma,
    {
      valores: { AMBIENTE: instalacion, SMTP_FROM: 'dte@nuestra.example' },
    } as unknown as ConfigService,
    { certificadoActivo: async () => cert } as unknown as EmisoresService,
  );
  return { servicio, filas };
}

const recibido = new Date('2026-10-21T10:00:00-03:00');
const latin1 = (s: string) => Buffer.from(s, 'latin1');

describe('RecepcionService', () => {
  it('guarda cada DTE verificado con su plazo y arma un acuse firmado', async () => {
    const m = montar();
    const r = await m.servicio.recibirArchivo(latin1(sobre), {
      origen: 'correo',
      recibidoEn: recibido,
      mensajeId: '<abc@proveedor.example>',
      de: 'Proveedor <dte@proveedor.example>',
    });
    expect(r.clase).toBe('envio');
    expect(r.documentos.map((d) => [d.folio, d.resultado, d.estadoAcuse])).toEqual([
      [30, 'nuevo', 0],
      [31, 'nuevo', 0],
    ]);
    const fila = [...m.filas.values()][0]!;
    expect(fila).toMatchObject({
      emisorId: EMISOR.id,
      ambiente: 'certificacion',
      origen: 'correo',
      rutEmisor: EMISOR_PRUEBA.rut,
      firmaValida: true,
      timbreValido: true,
      errores: [],
      proveedorId: 'proveedor1',
      plazoReclamo: new Date('2026-10-29T00:00:00Z'),
    });
    expect(String(fila.xmlDte)).toMatch(/^<\?xml version="1.0" encoding="ISO-8859-1"\?>\n<DTE/);

    const acuse = await m.servicio.acuseDe(r, 'EnvioDTE_30.xml');
    expect(acuse).not.toBeNull();
    expect(acuse!.dteRecibidoIds).toHaveLength(2);
    expect(raizXml(latin1(acuse!.xml))).toBe('RespuestaDTE');
    expect(acuse!.xml).toContain(`<RutResponde>${NUESTRO_RUT}</RutResponde>`);
    expect(acuse!.xml).toContain(`<RutRecibe>${EMISOR_PRUEBA.rut}</RutRecibe>`);
    expect(acuse!.xml).toContain('<EstadoRecepEnv>0</EstadoRecepEnv>');
    expect(acuse!.xml).toContain('<NroDTE>2</NroDTE>');
    expect(verificarFirmaXml(latin1(acuse!.xml)).valida).toBe(true);
  });

  it('un reenvío del mismo sobre no duplica ni genera otro acuse', async () => {
    const m = montar();
    await m.servicio.recibirArchivo(latin1(sobre), { origen: 'correo', recibidoEn: recibido });
    const r = await m.servicio.recibirArchivo(latin1(sobre), {
      origen: 'correo',
      recibidoEn: recibido,
    });
    expect(r.documentos.map((d) => d.resultado)).toEqual(['repetido', 'repetido']);
    expect(m.filas.size).toBe(2);
    expect(await m.servicio.acuseDe(r, 'x.xml')).toBeNull();
  });

  it('un documento alterado se guarda con su error y no recibe acuse', async () => {
    const m = montar();
    const alterado = sobre.replace('<MntTotal>1190</MntTotal>', '<MntTotal>1191</MntTotal>');
    expect(alterado).not.toBe(sobre);
    const r = await m.servicio.recibirArchivo(latin1(alterado), {
      origen: 'correo',
      recibidoEn: recibido,
    });
    const malo = r.documentos.find((d) => d.errores.length > 0)!;
    expect(malo).toMatchObject({ resultado: 'nuevo', estadoAcuse: 1 });
    expect([...m.filas.values()].some((f) => f.firmaValida === false)).toBe(true);
    // Un envío que no valida no recibe acuse: nadie puede hacernos firmar una respuesta a un
    // sobre armado a su gusto.
    expect(await m.servicio.acuseDe(r, 'x.xml')).toBeNull();
  });

  it('un documento sin verificar no se queda con la clave: el original válido lo reemplaza', async () => {
    const m = montar();
    const alterado = sobre.replace('<MntTotal>1190</MntTotal>', '<MntTotal>1191</MntTotal>');
    await m.servicio.recibirArchivo(latin1(alterado), { origen: 'correo', recibidoEn: recibido });
    const falso = [...m.filas.values()].find((f) => f.firmaValida === false)!;
    const r = await m.servicio.recibirArchivo(latin1(sobre), {
      origen: 'correo',
      recibidoEn: recibido,
    });
    const reemplazado = r.documentos.find((d) => d.dteRecibidoId === falso.id)!;
    expect(reemplazado.resultado).toBe('nuevo');
    expect(m.filas.size).toBe(2);
    expect(
      [...m.filas.values()].every((f) => f.firmaValida === true && f.timbreValido === true),
    ).toBe(true);
  });

  it('lo dirigido a otro RUT no se guarda', async () => {
    const m = montar();
    const ajeno = emitirDte(facturaPrueba({ folio: 40 }), caf, cert);
    const r = await m.servicio.recibirArchivo(latin1(ajeno.firmado.xml), {
      origen: 'correo',
      recibidoEn: recibido,
    });
    expect(r.documentos[0]).toMatchObject({ resultado: 'ajeno', estadoAcuse: 3 });
    expect(m.filas.size).toBe(0);
  });

  it('certificación no guarda documentos de producción; desarrollo sí, sin acuse', async () => {
    const receptor = { ...RECEPTOR_PRUEBA, rut: NUESTRO_RUT, razonSocial: 'NUESTRA EMPRESA SPA' };
    const prod = construirSobre(
      [emitirDte(facturaPrueba({ folio: 1050, receptor }), cafProd, cert)],
      cert,
      {
        rutEmisor: EMISOR_PRUEBA.rut,
        rutEnvia: cert.rut,
        rutReceptor: NUESTRO_RUT,
        resolucion: { numero: 80, fecha: '2014-08-22' },
      },
    );
    const cert1 = montar('certificacion');
    const r1 = await cert1.servicio.recibirArchivo(latin1(prod), {
      origen: 'correo',
      recibidoEn: recibido,
    });
    expect(r1.documentos[0]!.resultado).toBe('otro_ambiente');
    expect(cert1.filas.size).toBe(0);
    expect(await cert1.servicio.acuseDe(r1, 'x.xml')).toBeNull();

    const dev = montar('dev');
    const r2 = await dev.servicio.recibirArchivo(latin1(prod), {
      origen: 'correo',
      recibidoEn: recibido,
    });
    expect(r2.documentos[0]!.resultado).toBe('nuevo');
    expect([...dev.filas.values()][0]).toMatchObject({ ambiente: 'produccion' });
    expect(await dev.servicio.acuseDe(r2, 'x.xml')).toBeNull();
  });

  it('la copia del SII sin firma válida queda anotada y el original por correo la reemplaza', async () => {
    const m = montar();
    const elementos = sobre.match(/<DTE[\s>][\s\S]*?<\/DTE>/g)!;
    // Como el respaldo del SII: el mismo documento reescrito (aquí, sin la sangría de la firma).
    const reescrito = elementos[0]!.replace('<FchEmis>', ' <FchEmis>');
    const respaldo = `<?xml version="1.0" encoding="ISO-8859-1"?>\n<SetDTE>\n${reescrito}\n</SetDTE>`;
    const r1 = await m.servicio.recibirArchivo(latin1(respaldo), {
      origen: 'sii',
      recibidoEn: new Date(),
      emisorId: EMISOR.id,
    });
    expect(r1.documentos[0]).toMatchObject({ resultado: 'nuevo', errores: [NOTA_COPIA_SII] });
    const copia = [...m.filas.values()][0]!;
    expect(copia).toMatchObject({ origen: 'sii', firmaValida: false });
    // La recepción del SII se aproxima con la fecha de emisión: el plazo ya venció.
    expect(copia.recibidoEn).toEqual(new Date('2026-10-20T12:00:00-03:00'));

    const r2 = await m.servicio.recibirArchivo(latin1(sobre), {
      origen: 'correo',
      recibidoEn: recibido,
      de: 'dte@proveedor.example',
    });
    expect(r2.documentos.map((d) => d.resultado)).toEqual(['nuevo', 'nuevo']);
    expect(m.filas.size).toBe(2);
    expect(m.filas.get([...m.filas.keys()][0]!)).toMatchObject({
      id: copia.id,
      origen: 'correo',
      firmaValida: true,
      errores: [],
      correoDe: 'dte@proveedor.example',
      recibidoEn: new Date('2026-10-20T12:00:00-03:00'),
    });
  });

  it('el respaldo de recibidos del SII entra sin sobre y sin acuse', async () => {
    const m = montar();
    const elementos = sobre.match(/<DTE[\s>][\s\S]*?<\/DTE>/g)!;
    const respaldo = `<?xml version="1.0" encoding="ISO-8859-1"?>\n<SetDTE>\n${elementos.join('\n')}\n</SetDTE>`;
    const r = await m.servicio.recibirArchivo(latin1(respaldo), {
      origen: 'sii',
      recibidoEn: recibido,
      emisorId: EMISOR.id,
    });
    expect(r.clase).toBe('respaldo');
    expect(r.documentos.map((d) => d.resultado)).toEqual(['nuevo', 'nuevo']);
    expect(await m.servicio.acuseDe(r, 'x.xml')).toBeNull();
  });
});
