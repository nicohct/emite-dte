import { describe, expect, it } from 'vitest';
import type { CertificadoCargado } from './certificado';
import type { EnviadorSiiLib } from './devlas';
import {
  SiiGatewayDevlas,
  documentoRecibido,
  interpretarQueryEstDte,
  interpretarQueryEstUp,
} from './sii-gateway-devlas';

const cert = { lib: {} } as unknown as CertificadoCargado;

/** Respuesta real de Maullin del 30-10-2026 (TrackID 0263630520): sobre EPR, factura rechazada. */
const QUERY_EST_UP_RECHAZO =
  '<?xml version="1.0" encoding="UTF-8"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"><soapenv:Body><getEstUpResponse><getEstUpReturn xsi:type="xsd:string">' +
  '&lt;?xml version=&quot;1.0&quot; encoding=&quot;UTF-8&quot;?&gt;&#xd; &lt;SII:RESPUESTA xmlns:SII=&quot;http://www.sii.cl/XMLSchema&quot;&gt;&#xd; ' +
  '&lt;SII:RESP_BODY&gt;&#xd; &lt;TIPO_DOCTO&gt;33&lt;/TIPO_DOCTO&gt;&#xd; &lt;INFORMADOS&gt;1&lt;/INFORMADOS&gt;&#xd; &lt;ACEPTADOS&gt;0&lt;/ACEPTADOS&gt;&#xd; &lt;RECHAZADOS&gt;1&lt;/RECHAZADOS&gt;&#xd; &lt;REPAROS&gt;0&lt;/REPAROS&gt;&#xd; &lt;/SII:RESP_BODY&gt;&#xd; ' +
  '&lt;SII:RESP_HDR&gt;&#xd; &lt;TRACKID&gt;0263630520&lt;/TRACKID&gt;&#xd; &lt;ESTADO&gt;EPR&lt;/ESTADO&gt;&#xd; &lt;GLOSA&gt;Envio Procesado&lt;/GLOSA&gt;&#xd; &lt;NUM_ATENCION&gt;737415 ( 2026/10/30 15:17:22)&lt;/NUM_ATENCION&gt;&#xd; &lt;/SII:RESP_HDR&gt;&#xd; &lt;/SII:RESPUESTA&gt;' +
  '</getEstUpReturn></getEstUpResponse></soapenv:Body></soapenv:Envelope>';

const QUERY_EST_UP_EN_PROCESO =
  '<getEstUpReturn>&lt;SII:RESPUESTA&gt;&lt;SII:RESP_HDR&gt;&lt;TRACKID&gt;1&lt;/TRACKID&gt;&lt;ESTADO&gt;SOK&lt;/ESTADO&gt;&lt;GLOSA&gt;Esquema Validado&lt;/GLOSA&gt;&lt;/SII:RESP_HDR&gt;&lt;/SII:RESPUESTA&gt;</getEstUpReturn>';

const QUERY_EST_UP_ERROR =
  '<getEstUpReturn>&lt;SII:RESPUESTA&gt;&lt;SII:RESP_HDR&gt;&lt;ERR_CODE&gt;-11&lt;/ERR_CODE&gt;&lt;GLOSA&gt;Token invalido&lt;/GLOSA&gt;&lt;/SII:RESP_HDR&gt;&lt;/SII:RESPUESTA&gt;</getEstUpReturn>';

const QUERY_EST_DTE = (estado: string, glosa: string) =>
  `<getEstDteReturn>&lt;SII:RESPUESTA&gt;&lt;SII:RESP_HDR&gt;&lt;ESTADO&gt;${estado}&lt;/ESTADO&gt;&lt;GLOSA_ESTADO&gt;${glosa}&lt;/GLOSA_ESTADO&gt;&lt;/SII:RESP_HDR&gt;&lt;/SII:RESPUESTA&gt;</getEstDteReturn>`;

describe('interpretarQueryEstUp', () => {
  it('lee el estado del sobre y la estadística por tipo', () => {
    const r = interpretarQueryEstUp(QUERY_EST_UP_RECHAZO);
    expect(r.estado).toBe('EPR');
    expect(r.glosa).toBe('Envio Procesado');
    expect(r.estadisticas).toEqual([
      { tipoDte: 33, informados: 1, aceptados: 0, rechazados: 1, reparos: 0 },
    ]);
  });

  it('un estado intermedio viene sin estadística', () => {
    const r = interpretarQueryEstUp(QUERY_EST_UP_EN_PROCESO);
    expect(r.estado).toBe('SOK');
    expect(r.estadisticas).toBeUndefined();
  });

  it('sin ESTADO devuelve el código de error del SII', () => {
    const r = interpretarQueryEstUp(QUERY_EST_UP_ERROR);
    expect(r.estado).toBeNull();
    expect(r.error).toBe('Error -11: Token invalido');
  });
});

describe('interpretarQueryEstDte y documentoRecibido', () => {
  it('FAU es «no recibido»; DOK y DNK son «recibido»', () => {
    expect(interpretarQueryEstDte(QUERY_EST_DTE('FAU', 'DTE No Recibido'))).toEqual({
      estado: 'FAU',
      glosa: 'DTE No Recibido',
    });
    expect(documentoRecibido('FAU')).toBe(false);
    expect(documentoRecibido('FNA')).toBe(false);
    expect(documentoRecibido('DOK')).toBe(true);
    expect(documentoRecibido('DNK')).toBe(true);
    expect(documentoRecibido('ANC')).toBe(true);
    expect(documentoRecibido('XYZ')).toBeNull();
  });

  it('un código numérico en ESTADO es un error del servicio, no un estado', () => {
    const r = interpretarQueryEstDte(QUERY_EST_DTE('-11', 'Token invalido'));
    expect(r.estado).toBeNull();
    expect(r.error).toMatch(/-11/);
  });
});

describe('SiiGatewayDevlas: consultas al SII', () => {
  function enviadorFalso(
    respuestas: Record<string, { ok: boolean; status: number; text: string }>,
  ) {
    const llamadas: Array<{ url: string; body: string }> = [];
    const enviador = {
      tokenSoap: null as string | null,
      async getTokenSoap() {
        this.tokenSoap = 'TOKEN123';
      },
      async _siiPost(url: string, opciones: { body?: string }) {
        llamadas.push({ url, body: opciones.body ?? '' });
        const servicio = url.split('/').pop()!.replace('.jws', '');
        return respuestas[servicio]!;
      },
    } as unknown as EnviadorSiiLib;
    return { enviador, llamadas };
  }

  it('consultarEnvio entrega el estado del sobre con su estadística y pide el token una vez', async () => {
    const { enviador, llamadas } = enviadorFalso({
      QueryEstUp: { ok: true, status: 200, text: QUERY_EST_UP_RECHAZO },
    });
    const g = new SiiGatewayDevlas(cert, 'certificacion', { enviador });
    const r = await g.consultarEnvio('0263630520', '76.000.000-K');
    expect(r.estado).toBe('EPR');
    expect(r.estadisticas?.[0]?.rechazados).toBe(1);
    expect(llamadas[0]!.url).toBe('https://maullin.sii.cl/DTEWS/QueryEstUp.jws');
    expect(llamadas[0]!.body).toContain(
      '<RutEmpresa>76000000</RutEmpresa><DvEmpresa>K</DvEmpresa>',
    );
    expect(llamadas[0]!.body).toContain('<Token>TOKEN123</Token>');
  });

  it('un 503 de Maullin es un error transitorio (SiiError), no un estado', async () => {
    const { enviador } = enviadorFalso({
      QueryEstUp: { ok: false, status: 503, text: '<html>Service Unavailable</html>' },
    });
    const g = new SiiGatewayDevlas(cert, 'certificacion', { enviador });
    await expect(g.consultarEnvio('1', '76000000-K')).rejects.toThrow(/HTTP 503/);
  });

  it('consultarDocumento arma QueryEstDte con los datos reales y dice si el SII lo tiene', async () => {
    const { enviador, llamadas } = enviadorFalso({
      QueryEstDte: { ok: true, status: 200, text: QUERY_EST_DTE('FAU', 'DTE No Recibido') },
    });
    const g = new SiiGatewayDevlas(cert, 'produccion', { enviador });
    const r = await g.consultarDocumento({
      rutEmisor: '76000000-K',
      rutReceptor: '76000000-0',
      tipoDte: 33,
      folio: 50,
      fechaEmision: '2026-10-30',
      montoTotal: 1190,
    });
    expect(r).toMatchObject({ estado: 'FAU', glosa: 'DTE No Recibido', recibido: false });
    expect(llamadas[0]!.url).toBe('https://palena.sii.cl/DTEWS/QueryEstDte.jws');
    expect(llamadas[0]!.body).toContain(
      '<RutReceptor>76000000</RutReceptor><DvReceptor>0</DvReceptor>',
    );
    expect(llamadas[0]!.body).toContain('<TipoDte>33</TipoDte><FolioDte>50</FolioDte>');
    expect(llamadas[0]!.body).toContain(
      '<FechaEmisionDte>30102026</FechaEmisionDte><MontoDte>1190</MontoDte>',
    );
  });
});
