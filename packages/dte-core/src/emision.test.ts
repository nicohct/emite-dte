import { createVerify } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { cargarCaf, type CafCargado } from './caf';
import { cargarCertificado, type CertificadoCargado } from './certificado';
import { EMISOR_PRUEBA, facturaPrueba } from './pruebas/fixtures';
import { cafSintetico, certificadoSintetico } from './pruebas/material';
import { EmisionError, construirSobre, emitirDte } from './emision';

let cert: CertificadoCargado;
let caf: CafCargado;
let cafXml: string;

beforeAll(() => {
  const { pfx, clave } = certificadoSintetico('11111111-1', 'FIRMANTE DE PRUEBA');
  cert = cargarCertificado(pfx, clave);
  cafXml = cafSintetico(EMISOR_PRUEBA.rut, 33, 1, 100);
  caf = cargarCaf(cafXml);
}, 60_000);

describe('cargarCertificado y cargarCaf', () => {
  it('leen RUT, vigencia y rango', () => {
    expect(cert.rut).toBe('11111111-1');
    expect(cert.vigenteHasta.getUTCFullYear()).toBe(2028);
    expect(caf).toMatchObject({
      rutEmisor: '76000000-0',
      tipo: 33,
      folioDesde: 1,
      folioHasta: 100,
      esCertificacion: true,
    });
    expect(caf.fechaAutorizacion).toBe('2026-01-15');
  });
});

describe('emitirDte', () => {
  it('produce un DTE con TED firmado por la llave del CAF y firma XMLDSig del emisor', () => {
    const ahora = new Date('2026-10-20T15:40:16-03:00');
    const { firmado } = emitirDte(facturaPrueba(), caf, cert, { ahora });

    expect(firmado.folio).toBe(15);
    expect(firmado.firmadoEn).toBe('2026-10-20T15:40:16');
    expect(firmado.totales).toEqual({ neto: 1000, exento: 0, iva: 190, total: 1190 });
    expect(firmado.xml).toContain('encoding="ISO-8859-1"');
    expect(firmado.xml).toContain('<Documento ID="DTE_T33F15">');
    expect(firmado.xml).toContain('<MntTotal>1190</MntTotal>');
    expect(firmado.xml).toContain('<TSTED>2026-10-20T15:40:16</TSTED>');
    expect(firmado.xml).toContain('Algorithm="http://www.w3.org/2000/09/xmldsig#rsa-sha1"');
    expect(firmado.xml).toContain('<X509Certificate>');

    // Orden del XSD en <Emisor>: Telefono y CorreoEmisor van ANTES de Acteco (Maullin lo exige).
    expect(firmado.xml).toMatch(
      /<Emisor><RUTEmisor>[^<]+<\/RUTEmisor><RznSoc>[^<]+<\/RznSoc><GiroEmis>[^<]+<\/GiroEmis><Telefono>[^<]+<\/Telefono><CorreoEmisor>[^<]+<\/CorreoEmisor><Acteco>469000<\/Acteco><DirOrigen>/,
    );

    // El TED (lo que va al PDF417) debe estar firmado con la llave privada del CAF.
    const dd = /<DD>.*<\/DD>/s.exec(firmado.ted)?.[0];
    const frmt = /<FRMT algoritmo="SHA1withRSA">([^<]+)<\/FRMT>/.exec(firmado.ted)?.[1];
    expect(dd).toBeDefined();
    expect(frmt).toBeDefined();
    const publica = /<RSAPUBK>([\s\S]*?)<\/RSAPUBK>/.exec(cafXml)![1]!.trim();
    const verificador = createVerify('RSA-SHA1');
    verificador.update(Buffer.from(dd!, 'latin1'));
    expect(verificador.verify(publica, frmt!, 'base64')).toBe(true);
  });

  it('rechaza folio fuera de rango, tipo distinto y emisor distinto al del CAF', () => {
    expect(() => emitirDte(facturaPrueba({ folio: 101 }), caf, cert)).toThrow(EmisionError);
    expect(() => emitirDte(facturaPrueba({ tipo: 34 }), caf, cert)).toThrow(EmisionError);
    expect(() =>
      emitirDte(facturaPrueba({ emisor: { ...EMISOR_PRUEBA, rut: '11111111-1' } }), caf, cert),
    ).toThrow(EmisionError);
  });
});

describe('construirSobre', () => {
  it('arma un EnvioDTE firmado con carátula al SII y otro al cliente', () => {
    const emitido = emitirDte(facturaPrueba(), caf, cert);
    const opciones = {
      rutEmisor: EMISOR_PRUEBA.rut,
      rutEnvia: cert.rut,
      resolucion: { numero: 0, fecha: '2026-01-06' },
      ahora: new Date('2026-10-20T15:41:00-03:00'),
    };
    const sobreSii = construirSobre([emitido], cert, opciones);
    expect(sobreSii).toContain('<EnvioDTE xmlns="http://www.sii.cl/SiiDte"');
    expect(sobreSii).toContain(
      '<RutEmisor>76000000-0</RutEmisor><RutEnvia>11111111-1</RutEnvia><RutReceptor>60803000-K</RutReceptor>',
    );
    expect(sobreSii).toContain(
      '<FchResol>2026-01-06</FchResol><NroResol>0</NroResol><TmstFirmaEnv>2026-10-20T15:41:00</TmstFirmaEnv>',
    );
    expect(sobreSii).toContain('<SubTotDTE><TpoDTE>33</TpoDTE><NroDTE>1</NroDTE></SubTotDTE>');
    expect(sobreSii.match(/<Signature /g)).toHaveLength(2);

    const sobreCliente = construirSobre([emitido], cert, {
      ...opciones,
      rutReceptor: '60803000-K',
    });
    expect(sobreCliente).toContain('<RutReceptor>60803000-K</RutReceptor>');
  });
});
