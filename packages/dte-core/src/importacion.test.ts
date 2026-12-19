import { beforeAll, describe, expect, it } from 'vitest';
import { SignedXml } from 'xml-crypto';
import { cargarCaf, type CafCargado } from './caf';
import { cargarCertificado, type CertificadoCargado } from './certificado';
import { construirSobre, emitirDte, type DteEmitido } from './emision';
import {
  ArchivoDteError,
  elementoDte,
  huellaContenidoDte,
  leerArchivoDte,
  leerDte,
  origenSegunId,
  raizXml,
  verificarDte,
  verificarFirmaXml,
} from './importacion';
import { EMISOR_PRUEBA, RECEPTOR_PRUEBA, facturaPrueba } from './pruebas/fixtures';
import { cafSintetico, certificadoSintetico } from './pruebas/material';

// Todo sintético: certificado autofirmado, CAF con llave propia y datos de prueba.
let cert: CertificadoCargado;
let cafCert: CafCargado;
let cafProd: CafCargado;
let emitido: DteEmitido;
let sobreSii: string;
let sobreCliente: string;

const latin1 = (s: string) => Buffer.from(s, 'latin1');

beforeAll(() => {
  const { pfx, clave } = certificadoSintetico('11111111-1', 'FIRMANTE DE PRUEBA');
  cert = cargarCertificado(pfx, clave);
  cafCert = cargarCaf(cafSintetico(EMISOR_PRUEBA.rut, 33, 1, 100));
  cafProd = cargarCaf(cafSintetico(EMISOR_PRUEBA.rut, 33, 1001, 1100, 300));
  emitido = emitirDte(
    facturaPrueba({
      receptor: { ...RECEPTOR_PRUEBA, rut: '66666666-6', razonSocial: 'COMERCIAL ÑANDÚ LTDA' },
      items: [
        { nombre: 'Cañería de cobre', cantidad: 2, unidad: 'UN', precioUnitario: 4201.68 },
        { nombre: 'Flete', cantidad: 1, precioUnitario: 5000, exento: true },
      ],
      referencias: [{ tipoDocumento: '801', folio: 'OC-77', fecha: '2026-10-15' }],
    }),
    cafCert,
    cert,
    { ahora: new Date('2026-10-20T15:40:16-03:00') },
  );
  const opciones = {
    rutEmisor: EMISOR_PRUEBA.rut,
    rutEnvia: cert.rut,
    resolucion: { numero: 0, fecha: '2026-01-06' },
  };
  sobreSii = construirSobre([emitido], cert, opciones);
  sobreCliente = construirSobre([emitido], cert, { ...opciones, rutReceptor: '66666666-6' });
}, 60_000);

describe('leerArchivoDte', () => {
  it('lee un DTE suelto y conserva el archivo completo', () => {
    const archivo = leerArchivoDte(latin1(emitido.firmado.xml));
    expect(archivo.clase).toBe('dte');
    expect(archivo.sobre).toBeUndefined();
    expect(archivo.documentos).toHaveLength(1);
    expect(archivo.documentos[0]!.xml).toBe(emitido.firmado.xml);
    expect(emitido.firmado.xml).toContain(archivo.documentos[0]!.elemento);
  });

  it('lee un sobre al SII y otro al cliente, con su firma y carátula', () => {
    const sii = leerArchivoDte(latin1(sobreSii));
    expect(sii.clase).toBe('envio');
    expect(sii.sobre).toMatchObject({
      paraSii: true,
      rutEmisor: EMISOR_PRUEBA.rut,
      rutEnvia: '11111111-1',
      nroResolucion: 0,
      fechaResolucion: '2026-01-06',
      documentos: 1,
      firma: { valida: true },
    });
    expect(sii.sobre!.xml).toBe(sobreSii);
    const doc = sii.documentos[0]!;
    // El elemento sale tal cual del sobre; el XML suelto sólo le antepone la declaración.
    expect(sobreSii).toContain(doc.elemento);
    expect(doc.xml).toBe(`<?xml version="1.0" encoding="ISO-8859-1"?>\n${doc.elemento}`);

    const cliente = leerArchivoDte(latin1(sobreCliente));
    expect(cliente.sobre).toMatchObject({ paraSii: false, rutReceptor: '66666666-6' });
  });

  it('rechaza lo que no es un DTE ni un sobre, un DOCTYPE y otra codificación', () => {
    expect(() => leerArchivoDte(latin1('no es xml'))).toThrow(ArchivoDteError);
    expect(() =>
      leerArchivoDte(latin1('<?xml version="1.0"?><RespuestaDTE version="1.0"/>')),
    ).toThrow(/RespuestaDTE/);
    expect(() =>
      leerArchivoDte(latin1('<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "b">]><DTE/>')),
    ).toThrow(/DOCTYPE/);
    expect(() =>
      leerArchivoDte(Buffer.from('<?xml version="1.0" encoding="UTF-8"?><DTE>Ñ</DTE>', 'utf8')),
    ).toThrow(/ISO-8859-1/);
  });

  it('rechaza contenido que un navegador ejecutaría (XHTML, SVG, hojas de estilo)', () => {
    const conScript = sobreSii.replace(
      '</EnvioDTE>',
      '<h:script xmlns:h="http://www.w3.org/1999/xhtml">alert(1)</h:script></EnvioDTE>',
    );
    expect(() => leerArchivoDte(latin1(conScript))).toThrow(/XHTML/);
    expect(() =>
      leerArchivoDte(latin1(`<?xml-stylesheet href="x.xsl"?>${emitido.firmado.xml}`)),
    ).toThrow(/hojas de estilo/);
  });
});

describe('verificarDte', () => {
  it('valida firma y timbre de un documento con tildes y eñes, y lee sus datos', () => {
    const { elemento } = leerArchivoDte(latin1(sobreSii)).documentos[0]!;
    const v = verificarDte(elemento);
    expect(v.errores).toEqual([]);
    expect(v.firma).toMatchObject({ valida: true, firmante: 'FIRMANTE DE PRUEBA' });
    expect(v.timbre).toMatchObject({
      valido: true,
      caf: { rutEmisor: EMISOR_PRUEBA.rut, tipo: 33, folioDesde: 1, folioHasta: 100, idk: 100 },
    });
    expect(v.ambiente).toBe('certificacion');
    expect(v.datos).toMatchObject({
      tipo: 33,
      folio: 15,
      fechaEmision: '2026-10-20',
      formaPago: 1,
      emisor: { rut: EMISOR_PRUEBA.rut, razonSocial: EMISOR_PRUEBA.razonSocial },
      receptor: { rut: '66666666-6', razonSocial: 'COMERCIAL ÑANDÚ LTDA', comuna: 'Santiago' },
      totales: { neto: 8403, exento: 5000, iva: 1597, total: 15000 },
      referencias: [{ nroLinea: 1, tipoDocumento: '801', folio: 'OC-77', fecha: '2026-10-15' }],
    });
    expect(v.datos.items).toEqual([
      expect.objectContaining({
        nroLinea: 1,
        nombre: 'Cañería de cobre',
        cantidad: 2,
        precioUnitario: 4201.68,
        monto: 8403,
        exento: false,
      }),
      expect.objectContaining({ nroLinea: 2, nombre: 'Flete', monto: 5000, exento: true }),
    ]);
    expect(v.datos.ted).toMatch(/^<TED[\s>][\s\S]*<\/TED>$/);
  });

  it('el ambiente sale del CAF del timbre: IDK distinto de 100 es producción', () => {
    const prod = emitirDte(facturaPrueba({ folio: 1050 }), cafProd, cert);
    const v = verificarDte(elementoDte(prod.firmado.xml)!);
    expect(v.errores).toEqual([]);
    expect(v.ambiente).toBe('produccion');
  });

  it('una copia reformateada pierde la firma pero conserva el timbre y la huella de contenido', () => {
    const original = elementoDte(emitido.firmado.xml)!;
    // Un «firmado» reformateado: mismo contenido con sangría agregada después de firmar.
    const sangrado = original.replace(/></g, '>\n  <');
    const v = verificarDte(sangrado);
    expect(v.firma.valida).toBe(false);
    expect(v.firma.motivo).toMatch(/cambió/);
    expect(v.timbre.valido).toBe(true);
    expect(huellaContenidoDte(sangrado)).toBe(huellaContenidoDte(original));
  });

  it('detecta un monto alterado en la firma y en el timbre', () => {
    const original = elementoDte(emitido.firmado.xml)!;
    const alterado = original.replace('<MntTotal>15000</MntTotal>', '<MntTotal>16000</MntTotal>');
    expect(alterado).not.toBe(original);
    const v = verificarDte(alterado);
    expect(v.firma.valida).toBe(false);
    expect(v.timbre.valido).toBe(false);
    expect(v.timbre.motivo).toMatch(/MNT/);
    expect(v.errores).toHaveLength(2);
    expect(huellaContenidoDte(alterado)).not.toBe(huellaContenidoDte(original));
  });

  it('detecta un timbre de otro CAF', () => {
    const otroCaf = cargarCaf(cafSintetico(EMISOR_PRUEBA.rut, 33, 1, 100));
    const otro = emitirDte(facturaPrueba(), otroCaf, cert);
    const tedAjeno = /<TED[\s\S]*<\/TED>/.exec(otro.firmado.xml)![0];
    const cambiado = elementoDte(emitido.firmado.xml)!.replace(/<TED[\s\S]*<\/TED>/, tedAjeno);
    const v = verificarDte(cambiado);
    expect(v.firma.valida).toBe(false);
    expect(v.timbre.valido).toBe(false);
  });

  it('leerDte exige timbre', () => {
    const original = elementoDte(emitido.firmado.xml)!;
    expect(() => leerDte(original.replace(/<TED[\s\S]*<\/TED>/, ''))).toThrow(/TED/);
  });
});

describe('respaldo del sistema gratuito del SII', () => {
  it('lee un <SetDTE> sin carátula con varios DTE y conserva cada uno', () => {
    const elemento = elementoDte(emitido.firmado.xml)!;
    const otro = elementoDte(emitirDte(facturaPrueba({ folio: 16 }), cafCert, cert).firmado.xml)!;
    const respaldo = `<?xml version="1.0" encoding="ISO-8859-1"?>\n<SetDTE>\n${elemento}\n${otro}\n</SetDTE>\n`;
    const archivo = leerArchivoDte(latin1(respaldo));
    expect(archivo.clase).toBe('respaldo');
    expect(archivo.sobre).toBeUndefined();
    expect(archivo.documentos.map((d) => d.elemento)).toEqual([elemento, otro]);
    expect(archivo.documentos[0]!.xml).toBe(
      `<?xml version="1.0" encoding="ISO-8859-1"?>\n${elemento}`,
    );
    expect(verificarDte(archivo.documentos[0]!.elemento).errores).toEqual([]);
  });

  it('un <SetDTE> vacío no es un respaldo', () => {
    expect(() => leerArchivoDte(latin1('<SetDTE></SetDTE>'))).toThrow(/respaldo/);
  });

  it('reconoce el origen por el ID del documento', () => {
    expect(origenSegunId('MiPE76000000-23017')).toBe('SII_GRATUITO');
    expect(origenSegunId('F216T33')).toBeNull();
    expect(origenSegunId('MiPEx')).toBeNull();
  });

  it('raizXml clasifica sin parsear el archivo entero', () => {
    expect(raizXml(latin1(sobreSii))).toBe('EnvioDTE');
    expect(raizXml(latin1('<?xml version="1.0"?>\n<!-- x --><RespuestaDTE version="1.0"/>'))).toBe(
      'RespuestaDTE',
    );
    expect(raizXml(latin1('hola'))).toBeNull();
  });

  it('el sobre informa el ID de su SetDTE', () => {
    expect(leerArchivoDte(latin1(sobreSii)).sobre!.idSet).toMatch(/\S/);
  });
});

describe('firmas con C14N exclusiva', () => {
  it('valida una firma con transformación y canonicalización exclusivas', () => {
    const xml =
      '<Respuesta xmlns="http://www.sii.cl/SiiDte"><Resultado ID="R1"><Glosa>Recepción</Glosa></Resultado></Respuesta>';
    const exc = 'http://www.w3.org/2001/10/xml-exc-c14n#';
    const firma = new SignedXml({
      privateKey: cert.lib.getPrivateKeyPem(),
      publicCert: cert.lib.getCertificatePem(),
      canonicalizationAlgorithm: exc,
      signatureAlgorithm: 'http://www.w3.org/2000/09/xmldsig#rsa-sha1',
    });
    firma.addReference({
      xpath: "//*[local-name(.)='Resultado']",
      transforms: [exc],
      digestAlgorithm: 'http://www.w3.org/2000/09/xmldsig#sha1',
    });
    firma.computeSignature(xml, {
      location: { reference: "//*[local-name(.)='Resultado']", action: 'after' },
    });
    const firmado = Buffer.from(firma.getSignedXml(), 'utf8');
    expect(firma.getSignedXml()).toContain(exc);
    expect(verificarFirmaXml(firmado)).toMatchObject({ valida: true });
    const alterado = Buffer.from(firma.getSignedXml().replace('Recepción', 'Recepcion'), 'utf8');
    expect(verificarFirmaXml(alterado).valida).toBe(false);
  });
});
