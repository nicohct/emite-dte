import { describe, expect, it } from 'vitest';
import { configDeBase, esquemaPlantillaConfig, type PlantillaConfig } from './plantilla-config';
import { esquemaAsignacion } from './plantillas.module';
import { renderizar } from './plantillas';
import type { VistaDte } from './vista-dte';

const item = (nroLinea: number, descuento?: { monto: string; pct: string }) => ({
  nroLinea,
  nombre: `Producto ${nroLinea}`,
  cantidad: '1',
  precioUnitario: '$ 10.000',
  monto: descuento ? '$ 9.000' : '$ 10.000',
  exento: false,
  descuento: descuento?.monto,
  descuentoPct: descuento?.pct,
});

const vista = (items: VistaDte['items'], cambios: Partial<VistaDte> = {}) =>
  ({
    tipo: 33,
    titulo: 'FACTURA ELECTRÓNICA',
    folio: 1,
    emisor: {},
    receptor: {},
    items,
    referencias: [],
    totales: {},
    ...cambios,
  }) as unknown as VistaDte;

const html = (
  items: VistaDte['items'],
  detalle: Partial<PlantillaConfig['detalle']>,
  otros: { config?: Partial<PlantillaConfig>; dte?: Partial<VistaDte> } = {},
) => {
  const base = configDeBase('clasica');
  return renderizar({
    dte: vista(items, otros.dte),
    emisorImpreso: { oficinaSii: '', nroResolucion: 80, anioResolucion: '2014' },
    config: { ...base, ...otros.config, detalle: { ...base.detalle, ...detalle } },
    cedible: false,
    timbre: null,
  });
};

const referencia = (razon?: string) => ({
  tipoDocumento: 'COT',
  tipoDocumentoNombre: 'Cotización',
  folio: '2198',
  fecha: '05-05-2026',
  razon,
});

const conDescuento = [item(1, { monto: '$ 1.000', pct: '10%' }), item(2)];

describe('descuento por línea', () => {
  it('bajo el precio, como monto, por omisión', () => {
    const h = html(conDescuento, {});
    expect(h).toContain('desc. $ 1.000');
    expect(h).not.toContain('>Desc.<');
  });

  it('en una columna propia, como porcentaje o ambos', () => {
    const pct = html(conDescuento, { descuento: 'columna', formatoDescuento: 'porcentaje' });
    expect(pct).toContain('>Desc.<');
    expect(pct).toContain('>10%<');
    expect(pct).not.toContain('desc. ');
    const ambos = html(conDescuento, { descuento: 'columna', formatoDescuento: 'ambos' });
    expect(ambos).toContain('10% ($ 1.000)');
  });

  it('sin descuentos en el documento no agrega la columna', () => {
    expect(html([item(1)], { descuento: 'columna' })).not.toContain('>Desc.<');
  });
});

describe('referencias', () => {
  const base = configDeBase('clasica');
  const conRefs = (
    referencias: Partial<PlantillaConfig['referencias']>,
    dte: Partial<VistaDte> = {},
  ) =>
    html(
      [item(1)],
      {},
      {
        config: { referencias: { ...base.referencias, ...referencias } },
        dte: { referencias: [referencia()], ...dte },
      },
    );

  it('la columna Razón sólo si alguna referencia la trae; los títulos son los de la plantilla', () => {
    expect(conRefs({})).not.toContain('class="col-razon"');
    expect(conRefs({}, { referencias: [referencia(), referencia('Anula')] })).toContain(
      '<th class="col-razon">Razón</th>',
    );
    expect(
      conRefs({ razon: 'siempre', titulos: { ...base.referencias.titulos, folio: 'N°' } }),
    ).toContain('<th>N°</th>');
  });

  it('en una nota de crédito fecha y razón van aunque la plantilla las oculte', () => {
    const nota = conRefs(
      { mostrarFecha: false, razon: 'nunca' },
      { tipo: 61, esNota: true, referencias: [referencia('Anula')] },
    );
    expect(nota).toContain('>05-05-2026<');
    expect(nota).toContain('>Anula<');
    expect(conRefs({ mostrarFecha: false })).not.toContain('>05-05-2026<');
  });

  it('va junto a los totales, bajo el detalle o sobre él, con su título', () => {
    const posicion = (h: string) => ({
      ref: h.indexOf('class="referencias"'),
      detalle: h.indexOf('class="detalle"'),
      totales: h.indexOf('class="bajo-detalle"'),
    });
    const junto = posicion(conRefs({}));
    expect(junto.ref).toBeGreaterThan(junto.totales);
    const bajo = posicion(conRefs({ ubicacion: 'bajo-detalle', titulo: 'Referencias' }));
    expect(bajo.ref).toBeGreaterThan(bajo.detalle);
    expect(bajo.ref).toBeLessThan(bajo.totales);
    const sobre = posicion(conRefs({ ubicacion: 'sobre-detalle' }));
    expect(sobre.ref).toBeLessThan(sobre.detalle);
    expect(conRefs({ titulo: 'Referencias' })).toContain(
      '<p class="titulo-referencias">Referencias</p>',
    );
  });
});

describe('detalle hasta el pie y timbre', () => {
  it('la clásica llena la hoja con una fila vacía; según el contenido no la agrega', () => {
    expect(html([item(1)], {})).toContain('class="relleno"');
    expect(html([item(1)], { alto: 'contenido' })).not.toContain('class="relleno"');
  });

  it('el timbre queda a 21 mm del papel y la leyenda lleva la resolución', () => {
    const base = configDeBase('clasica');
    expect(html([item(1)], {})).toContain('--timbre-izq: 9mm;');
    const margen25 = { pagina: { ...base.pagina, margenMm: 25 } };
    expect(html([item(1)], {}, { config: margen25 })).toContain('--timbre-izq: 0mm;');
    expect(html([item(1)], {})).toContain('Res. N° 80 de 2014 - Verifique documento: www.sii.cl');
  });
});

describe('plantillas de cotización', () => {
  it('un bloque de texto marcado para cotizaciones (tipo 0) aparece sólo en ellas', () => {
    const base = configDeBase('clasica');
    const config = esquemaPlantillaConfig.parse({
      ...base,
      textos: { bloques: [{ contenido: 'Sólo en cotizaciones', tipos: [0] }] },
    });
    expect(html([item(1)], {}, { config })).not.toContain('Sólo en cotizaciones');
    expect(html([item(1)], {}, { config, dte: { tipo: 0 } })).toContain('Sólo en cotizaciones');
  });

  it('la asignación acepta el tipo 0 para cotizaciones', () => {
    const id = '00000000-0000-4000-8000-000000000000';
    expect(esquemaAsignacion.parse({ predeterminadaId: id, porTipo: { 0: id } }).porTipo).toEqual({
      0: id,
    });
    expect(() => esquemaAsignacion.parse({ predeterminadaId: id, porTipo: { 7: id } })).toThrow();
    expect(() =>
      esquemaPlantillaConfig.parse({ textos: { bloques: [{ contenido: 'x', tipos: [5] }] } }),
    ).toThrow();
  });
});

describe('documentos comerciales', () => {
  it('una orden de compra rotula al proveedor y no lleva recuadro del SII ni timbre', () => {
    const base = configDeBase('clasica');
    const h = renderizar({
      dte: vista([item(1)], { tipo: 801, titulo: 'ORDEN DE COMPRA', folio: 12 }),
      emisorImpreso: { oficinaSii: 'SANTIAGO CENTRO', nroResolucion: 80, anioResolucion: '2014' },
      config: base,
      cedible: false,
      timbre: null,
      comercial: {
        recuadro: 'Entrega: 15-11-2026',
        datos: [{ etiqueta: 'Incoterm', valor: 'FOB' }],
        leyenda: 'Orden de compra: no es un documento tributario.',
        etiquetas: { receptor: 'Proveedor', rut: 'Id. tributario', vencimiento: 'Entrega' },
      },
    });
    expect(h).toContain('ORDEN DE COMPRA');
    expect(h).toContain('Proveedor');
    expect(h).toContain('Id. tributario');
    expect(h).toContain('Entrega: 15-11-2026');
    expect(h).toContain('Incoterm</span> FOB');
    expect(h).toContain('no es un documento tributario');
    expect(h).not.toContain('Señor(es)');
    expect(h).not.toContain('Timbre Electrónico SII');
    expect(h).not.toContain('S.I.I. - SANTIAGO CENTRO');
  });
});
