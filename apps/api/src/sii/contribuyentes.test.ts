import { describe, expect, it } from 'vitest';
import {
  combinarFuentes,
  conCaracteresPerdidos,
  datosDesdeSimpleApi,
  datosDesdeXmlRecibido,
  incompleto,
  type ParteContribuyente,
} from './contribuyentes';

// Datos sintéticos: nunca contribuyentes reales.
const RUT = '76000000-K';

function parte(
  fuente: ParteContribuyente['fuente'],
  datos: ParteContribuyente['datos'],
): ParteContribuyente {
  return { fuente, referencia: fuente, datos };
}

describe('combinarFuentes', () => {
  it('toma cada dato de la primera fuente que lo tiene y lista sólo las que aportaron', () => {
    const r = combinarFuentes('76.000.000-k', [
      parte('recibido', { razonSocial: 'Empresa de Prueba SpA', giro: '  Venta  de insumos ' }),
      parte('emitido', { razonSocial: 'Otro nombre', giro: 'Otro giro' }),
      parte('sii', { razonSocial: 'EMPRESA DE PRUEBA SPA', correoIntercambio: 'DTE@Prueba.test' }),
    ]);
    expect(r.rut).toBe(RUT);
    expect(r.razonSocial).toBe('Empresa de Prueba SpA');
    expect(r.giro).toBe('Venta de insumos');
    expect(r.correoIntercambio).toBe('dte@prueba.test');
    expect(r.fuentes.map((f) => f.fuente)).toEqual(['recibido', 'sii']);
  });

  it('no mezcla la calle de una fuente con la comuna de otra', () => {
    const r = combinarFuentes(RUT, [
      parte('recibido', { razonSocial: 'Empresa de Prueba SpA', comuna: 'Providencia' }),
      parte('externo', { direccion: 'Calle Falsa 123', comuna: 'Ñuñoa', ciudad: '' }),
    ]);
    expect(r.direccion).toBe('Calle Falsa 123');
    expect(r.comuna).toBe('Ñuñoa');
    // Sin ciudad, la del DTE es la comuna.
    expect(r.ciudad).toBe('Ñuñoa');
  });

  it('recorta a los largos del XSD y descarta correos inválidos', () => {
    const r = combinarFuentes(RUT, [
      parte('externo', {
        razonSocial: 'x'.repeat(120),
        direccion: 'd'.repeat(90),
        comuna: 'c'.repeat(30),
        correoIntercambio: 'sin-arroba',
      }),
    ]);
    expect(r.razonSocial).toHaveLength(100);
    expect(r.direccion).toHaveLength(70);
    expect(r.comuna).toHaveLength(20);
    expect(r.correoIntercambio).toBeNull();
  });

  it('prefiere el texto intacto de otra fuente a uno con letras perdidas', () => {
    const r = combinarFuentes(RUT, [
      parte('recibido', { razonSocial: 'Asesor?a de Prueba SpA', giro: 'Asesor?a' }),
      parte('sii', { razonSocial: 'Asesoría de Prueba SpA' }),
    ]);
    expect(r.razonSocial).toBe('Asesoría de Prueba SpA');
    // Sin otra fuente, el dañado igual sirve: es mejor que nada y el usuario lo corrige.
    expect(r.giro).toBe('Asesor?a');
    expect(r.fuentes.map((f) => f.fuente)).toEqual(['recibido', 'sii']);
    expect(conCaracteresPerdidos({ giro: 'Asesor?a' })).toBe(true);
    expect(conCaracteresPerdidos({ giro: '¿Asesoría?' })).toBe(false);
  });

  it('incompleto mientras falte algo de lo que el DTE lleva del receptor', () => {
    const base = { razonSocial: 'Empresa de Prueba SpA', giro: 'Servicios' };
    expect(incompleto(combinarFuentes(RUT, [parte('sii', base)]))).toBe(true);
    expect(
      incompleto(
        combinarFuentes(RUT, [parte('sii', { ...base, direccion: 'Calle 1', comuna: 'Santiago' })]),
      ),
    ).toBe(false);
  });
});

describe('datosDesdeXmlRecibido', () => {
  it('lee al emisor tal como se declaró en el documento', () => {
    const xml = `<?xml version="1.0" encoding="ISO-8859-1"?>
<DTE version="1.0"><Documento ID="F1T33"><Encabezado>
<IdDoc><TipoDTE>33</TipoDTE><Folio>1</Folio><FchEmis>2026-10-01</FchEmis></IdDoc>
<Emisor><RUTEmisor>${RUT}</RUTEmisor><RznSoc>Empresa de Prueba SpA</RznSoc><GiroEmis>Venta de insumos</GiroEmis><Acteco>469000</Acteco><DirOrigen>Calle Falsa 123</DirOrigen><CmnaOrigen>Santiago</CmnaOrigen><CiudadOrigen>Santiago</CiudadOrigen></Emisor>
<Receptor><RUTRecep>11111111-1</RUTRecep><RznSocRecep>Receptor de Prueba</RznSocRecep></Receptor>
<Totales><MntNeto>100</MntNeto><IVA>19</IVA><MntTotal>119</MntTotal></Totales>
</Encabezado></Documento></DTE>`;
    expect(datosDesdeXmlRecibido(xml)).toEqual({
      razonSocial: 'Empresa de Prueba SpA',
      giro: 'Venta de insumos',
      direccion: 'Calle Falsa 123',
      comuna: 'Santiago',
      ciudad: 'Santiago',
    });
  });

  it('null si el XML no es un DTE', () => {
    expect(datosDesdeXmlRecibido('<Otro/>')).toBeNull();
  });
});

describe('datosDesdeSimpleApi', () => {
  it('usa la primera actividad como giro y el primer domicilio con dirección', () => {
    const d = datosDesdeSimpleApi({
      rut: RUT,
      razonSocial: 'EMPRESA DE PRUEBA SPA',
      actividadesEconomicas: [
        { codigo: '620100', descripcion: 'ACTIVIDADES DE PROGRAMACION INFORMATICA' },
        { codigo: '631100', descripcion: 'PROCESAMIENTO DE DATOS' },
      ],
      correoIntercambio: 'dte@prueba.test',
      domicilios: [
        { direccion: '', comuna: 'SANTIAGO' },
        { direccion: 'CALLE FALSA 123', ciudad: 'SANTIAGO', comuna: 'PROVIDENCIA' },
      ],
    });
    expect(d).toMatchObject({
      giro: 'ACTIVIDADES DE PROGRAMACION INFORMATICA',
      actecos: [620100, 631100],
      direccion: 'CALLE FALSA 123',
      comuna: 'PROVIDENCIA',
    });
  });
});
