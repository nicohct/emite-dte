import { beforeAll, describe, expect, it } from 'vitest';
import { cargarCertificado, type CertificadoCargado } from './certificado';
import {
  AcuseInvalidoError,
  ESTADO_RECEPCION_DTE,
  ESTADO_RECEPCION_ENVIO,
  generarAcuseRecepcion,
} from './intercambio';
import { raizXml, verificarFirmaXml } from './importacion';
import { certificadoSintetico } from './pruebas/material';

let cert: CertificadoCargado;

beforeAll(() => {
  const { pfx, clave } = certificadoSintetico('11111111-1', 'FIRMANTE DE PRUEBA');
  cert = cargarCertificado(pfx, clave);
}, 60_000);

describe('generarAcuseRecepcion', () => {
  it('firma un RespuestaDTE con la recepción del envío y de cada documento', () => {
    const xml = generarAcuseRecepcion(
      {
        rutResponde: '76000000-K',
        rutRecibe: '66666666-6',
        nombreEnvio: 'EnvioDTE_33_1042.xml',
        idEnvio: 'SetDoc',
        idRespuesta: 7,
        estadoEnvio: ESTADO_RECEPCION_ENVIO.CONFORME,
        contacto: { nombre: 'Recepción Ñuñoa', correo: 'dte@example.cl' },
        fechaRecepcion: new Date('2026-10-21T12:00:00-03:00'),
        documentos: [
          {
            tipo: 33,
            folio: 1042,
            fechaEmision: '2026-10-20',
            rutEmisor: '66666666-6',
            rutReceptor: '76000000-K',
            montoTotal: 119000,
            estado: ESTADO_RECEPCION_DTE.OK,
          },
          {
            tipo: 61,
            folio: 5,
            fechaEmision: '2026-10-20',
            rutEmisor: '66666666-6',
            rutReceptor: '76000000-K',
            montoTotal: 1000,
            estado: ESTADO_RECEPCION_DTE.ERROR_FIRMA,
          },
        ],
      },
      cert,
    );
    const bytes = Buffer.from(xml, 'latin1');
    expect(raizXml(bytes)).toBe('RespuestaDTE');
    expect(xml).toMatch(/^<\?xml version="1.0" encoding="ISO-8859-1"\?>/);
    expect(/[^\x00-\x7f]/.test(xml)).toBe(false);
    expect(xml).toContain('<NmbContacto>Recepcion Nunoa</NmbContacto>');
    expect(xml).toContain('<TmstFirmaResp>2026-10-21T12:00:00</TmstFirmaResp>');
    expect(xml).toContain('<EstadoRecepEnv>0</EstadoRecepEnv>');
    expect(xml).toContain('<NroDTE>2</NroDTE>');
    expect(xml).toContain(
      '<EstadoRecepDTE>1</EstadoRecepDTE><RecepDTEGlosa>DTE No Recibido - Error de Firma',
    );
    expect(xml).toMatch(/<Reference URI="#R7">/);
    expect(verificarFirmaXml(bytes)).toMatchObject({
      valida: true,
      firmante: 'FIRMANTE DE PRUEBA',
    });
    expect(verificarFirmaXml(Buffer.from(xml.replace('119000', '119001'), 'latin1')).valida).toBe(
      false,
    );
  });
});

describe('valores del sobre en el acuse', () => {
  it('rechaza un RUT, una fecha o un número que no son lo que dicen ser', () => {
    const base = {
      rutResponde: '76000000-K',
      rutRecibe: '66666666-6',
      nombreEnvio: 'x.xml',
      idEnvio: 'SetDoc',
      idRespuesta: 1,
      estadoEnvio: ESTADO_RECEPCION_ENVIO.CONFORME,
      documentos: [],
    };
    const doc = {
      tipo: 33,
      folio: 1,
      fechaEmision: '2026-10-20',
      rutEmisor: '66666666-6',
      rutReceptor: '76000000-K',
      montoTotal: 1,
      estado: 0,
    };
    expect(() =>
      generarAcuseRecepcion({ ...base, rutRecibe: '1-9</RutRecibe><Inyectado>1' }, cert),
    ).toThrow(AcuseInvalidoError);
    expect(() =>
      generarAcuseRecepcion(
        { ...base, documentos: [{ ...doc, fechaEmision: '2026</FchEmis>' }] },
        cert,
      ),
    ).toThrow(AcuseInvalidoError);
    expect(() =>
      generarAcuseRecepcion({ ...base, documentos: [{ ...doc, folio: Number.NaN }] }, cert),
    ).toThrow(AcuseInvalidoError);
  });
});
