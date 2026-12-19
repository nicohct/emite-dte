import type { Emisor } from '@emite-dte/database';
import { describe, expect, it } from 'vitest';
import {
  emisorImpreso,
  paginasDe,
  unidadSiiAlEmitir,
  unidadSiiDelDocumento,
  versionImpresa,
  xmlEjemplo,
} from './documentos.service';
import { vistaDesdeXml } from './vista-dte';
import { PLANTILLA_VERSION, configDeBase, plantillaConfigDesde } from './plantilla-config';

const emisor = (cambios: Partial<Emisor> = {}) =>
  ({
    oficinaSii: 'SANTIAGO CENTRO',
    comuna: 'Santiago',
    nroResolucion: 80,
    fechaResolucion: new Date('2014-08-22T00:00:00Z'),
    ...cambios,
  }) as Emisor;

describe('versionImpresa', () => {
  it('es estable y cambia con el logo, el color o la resolución', () => {
    const clasica = configDeBase('clasica');
    const version = (config: typeof clasica, e: Emisor) => versionImpresa(config, emisorImpreso(e));
    const base = version(clasica, emisor());
    expect(base).toMatch(new RegExp(`^${PLANTILLA_VERSION}\\.[0-9a-f]{12}$`));
    expect(version(configDeBase('clasica'), emisor())).toBe(base);
    const conLogo = {
      ...clasica,
      logo: { ...clasica.logo, dataUrl: 'data:image/png;base64,AAAA' },
    };
    expect(version(conLogo, emisor())).not.toBe(base);
    const otroColor = { ...clasica, pagina: { ...clasica.pagina, colorPrimario: '#000000' } };
    expect(version(otroColor, emisor())).not.toBe(base);
    expect(version(clasica, emisor({ nroResolucion: 81 }))).not.toBe(base);
    expect(version(clasica, emisor({ oficinaSii: 'PROVIDENCIA' }))).not.toBe(base);
  });
});

describe('unidad del SII de cada documento', () => {
  const emisor = { oficinaSii: 'PROVIDENCIA', comuna: 'Providencia' };

  it('la guardada al emitir manda, aunque el emisor se haya mudado', () => {
    const mudado = { oficinaSii: 'PROVIDENCIA', comuna: 'Providencia' };
    expect(unidadSiiDelDocumento(mudado, 'Providencia', 'PROVIDENCIA')).toBe('PROVIDENCIA');
  });

  it('en el historial, la del emisor si el XML es de su comuna; si no, la de la comuna del XML', () => {
    expect(unidadSiiDelDocumento(emisor, 'PROVIDENCIA')).toBe('PROVIDENCIA');
    expect(unidadSiiDelDocumento({ ...emisor, oficinaSii: 'OTRA' }, 'providencia')).toBe('OTRA');
    expect(unidadSiiDelDocumento(emisor, 'Maipu')).toBe('MAIPÚ');
    // Sin unidad en los datos del emisor, la de la tabla; comuna desconocida, la del emisor.
    expect(unidadSiiDelDocumento({ oficinaSii: null, comuna: 'Providencia' }, 'Providencia')).toBe(
      'PROVIDENCIA',
    );
    expect(unidadSiiDelDocumento(emisor, 'Comuna Inventada')).toBe('PROVIDENCIA');
    expect(unidadSiiDelDocumento({ oficinaSii: null, comuna: 'x' }, 'Comuna Inventada')).toBe('');
  });

  it('al emitir guarda la del emisor o, si falta, la de su comuna', () => {
    expect(unidadSiiAlEmitir(emisor)).toBe('PROVIDENCIA');
    expect(unidadSiiAlEmitir({ oficinaSii: '  ', comuna: 'Maipú' })).toBe('MAIPÚ');
    expect(unidadSiiAlEmitir({ oficinaSii: null, comuna: 'Comuna Inventada' })).toBeNull();
  });
});

describe('plantillaConfigDesde', () => {
  it('convierte la configuración plana de la versión 1 a sus secciones', () => {
    const c = plantillaConfigDesde({
      papel: 'oficio',
      colorPrimario: '#0b4f8a',
      logoDataUrl: 'data:image/png;base64,AAAA',
      mostrarCodigo: false,
      mostrarTotalEnLetras: false,
      pie: 'Transferencias',
    });
    expect(c.base).toBe('clasica');
    expect(c.pagina).toMatchObject({ papel: 'oficio', colorPrimario: '#0b4f8a', margenMm: 12 });
    expect(c.logo.dataUrl).toBe('data:image/png;base64,AAAA');
    expect(c.detalle.mostrarCodigo).toBe(false);
    expect(c.detalle.mostrarUnidad).toBe(true);
    expect(c.totales.mostrarEnLetras).toBe(false);
    expect(c.textos.bloques).toEqual([
      expect.objectContaining({
        ubicacion: 'pie',
        contenido: 'Transferencias',
        borde: 'redondeado',
      }),
    ]);
  });

  it('convierte los textos fijos y la nota por tipo de la primera sección de textos a bloques', () => {
    const c = plantillaConfigDesde({
      textos: {
        bajoEncabezado: 'Arriba',
        condiciones: 'Pago a 30 días',
        porTipo: { '52': 'Consignación' },
      },
    });
    expect(c.textos.bloques).toEqual([
      expect.objectContaining({ ubicacion: 'bajo-encabezado', contenido: 'Arriba', tipos: [] }),
      expect.objectContaining({ ubicacion: 'junto-totales', contenido: 'Pago a 30 días' }),
      expect.objectContaining({
        ubicacion: 'sobre-detalle',
        contenido: 'Consignación',
        tipos: [52],
      }),
    ]);
  });

  it('nada, o algo inválido, es la clásica; una base parcial se completa', () => {
    expect(plantillaConfigDesde(null)).toEqual(configDeBase('clasica'));
    expect(plantillaConfigDesde({ pagina: { colorPrimario: 'rojo' } })).toEqual(
      configDeBase('clasica'),
    );
    const compacta = configDeBase('compacta');
    expect(compacta.timbre.acuse).toBe('al-lado');
    expect(compacta.detalle.titulos.total).toBe('Total');
  });
});

describe('paginasDe', () => {
  it('cuenta las hojas de un PDF sin confundirlas con el nodo /Pages', () => {
    const pdf = Buffer.from('<< /Type /Pages /Count 2 >> << /Type /Page >> << /Type/Page>>');
    expect(paginasDe(pdf)).toBe(2);
  });
});

describe('xmlEjemplo por tipo', () => {
  const datos = emisor({
    rut: '76000000-K',
    razonSocial: 'Empresa de Prueba',
    giro: 'Comercio',
    direccion: 'Calle 1',
    ciudad: 'Santiago',
    actecos: [],
  } as Partial<Emisor>);

  it('cada tipo tiene su ejemplo: exenta sin IVA, guía con traslado, notas con su factura', () => {
    expect(vistaDesdeXml(xmlEjemplo(datos)).tipo).toBe(33);
    const exenta = vistaDesdeXml(xmlEjemplo(datos, 34));
    expect([exenta.tipo, exenta.totales.iva, exenta.items.every((i) => i.exento)]).toEqual([
      34,
      undefined,
      true,
    ]);
    expect(vistaDesdeXml(xmlEjemplo(datos, 52)).guia?.indTraslado).toBeTruthy();
    // Transporte de la Res. 144/2026: del XML, y las marcas que el XML no lleva, de la base.
    expect(vistaDesdeXml(xmlEjemplo(datos, 52)).transporte).toEqual({
      patente: 'ZZZZ99',
      patenteCarro: undefined,
      rutTransportista: '76.000.000-0',
      rutChofer: '11.111.111-1',
      nombreChofer: 'Chofer de Ejemplo',
      destino: 'AVENIDA EJEMPLO 1234, OF. 56, Providencia',
      fechaSalida: '15-01-2026',
      horaSalida: '08:30',
      fechaLlegada: undefined,
    });
    const sinChofer = xmlEjemplo(datos, 52)
      .replace(/<RUTTrans>.*?<\/RUTTrans><Chofer>.*?<\/Chofer>/, '')
      .replace(/<FchSalida>.*?<\/FchSalida>/, '');
    expect(
      vistaDesdeXml(sinChofer, {
        rutTransportista: 'Sin Dato',
        rutChofer: 'Diferido',
        nombreChofer: 'Diferido',
        fechaSalida: 'Diferido',
      }).transporte,
    ).toMatchObject({
      rutTransportista: 'Sin Dato',
      rutChofer: 'Diferido',
      nombreChofer: 'Diferido',
      fechaSalida: 'Diferido',
    });
    expect(vistaDesdeXml(xmlEjemplo(datos, 33)).transporte).toBeUndefined();
    const nc = vistaDesdeXml(xmlEjemplo(datos, 61));
    expect([nc.esNota, nc.referencias[0]?.tipoDocumento, nc.referencias[0]?.razon]).toEqual([
      true,
      '33',
      'CORRIGE MONTOS',
    ]);
    expect(vistaDesdeXml(xmlEjemplo(datos, 56)).esNota).toBe(true);
  });
});
