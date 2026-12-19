import { describe, expect, it } from 'vitest';
import { anchoArial, letraParaAncho, TIMBRE, timbrePdf417 } from './pdf417';

/** Un TED del largo de uno real: el CAF con su llave y dos firmas de 128 bytes en base64. */
const ted = (relleno: number) =>
  `<TED version="1.0"><DD><RE>76000000-K</RE><TD>33</TD><F>1</F><FE>2026-01-15</FE>` +
  `<RR>76000000-0</RR><RSR>EMPRESA DE PRUEBA</RSR><MNT>427080</MNT><IT1>Producto</IT1>` +
  `<CAF version="1.0"><DA><RE>76000000-K</RE><RS>EMPRESA DE PRUEBA</RS><TD>33</TD>` +
  `<RNG><D>1</D><H>100</H></RNG><FA>2026-01-01</FA><RSAPK><M>${'A'.repeat(relleno)}</M>` +
  `<E>Aw==</E></RSAPK><IDK>100</IDK></DA><FRMA algoritmo="SHA1withRSA">${'B'.repeat(relleno)}` +
  `</FRMA></CAF><TSTED>2026-01-15T10:00:00</TSTED></DD>` +
  `<FRMT algoritmo="SHA1withRSA">${'C'.repeat(relleno)}</FRMT></TED>`;

describe('timbrePdf417', () => {
  it.each([
    ['corto', 10],
    ['real', 88],
    ['largo', 172],
  ])('un TED %s queda entre 5 y 9 cm de ancho y 2 y 3 cm de alto', (_, relleno) => {
    const t = timbrePdf417(ted(relleno));
    expect(t.anchoMm).toBeGreaterThanOrEqual(TIMBRE.anchoMinMm);
    expect(t.anchoMm).toBeLessThanOrEqual(TIMBRE.anchoMaxMm);
    expect(t.altoMm).toBeGreaterThanOrEqual(TIMBRE.altoMinMm - 0.01);
    expect(t.altoMm).toBeLessThanOrEqual(TIMBRE.altoMaxMm + 0.01);
    // Conserva la proporción del código (filas de 3 módulos): el SVG lleva su ancho y alto.
    const [, , w, h] = /viewBox="([^"]+)"/.exec(t.svg)![1]!.split(' ').map(Number);
    expect(t.altoMm / t.anchoMm).toBeCloseTo(h! / w!, 5);
    // Módulo de 0,17 mm o más (6,7 mils).
    expect(t.anchoMm / w!).toBeGreaterThanOrEqual(TIMBRE.moduloMinMm);
    expect(t.svg).toContain(`width="${t.anchoMm.toFixed(2)}mm"`);
  });

  it('con un TED real queda al ancho objetivo', () => {
    expect(timbrePdf417(ted(88)).anchoMm).toBe(TIMBRE.anchoObjetivoMm);
  });
});

describe('leyendas del timbre', () => {
  it('mide el texto como Arial; las tildes y el «°» no rompen la cuenta', () => {
    expect(anchoArial('ii')).toBeCloseTo(0.444, 3);
    expect(anchoArial('Electrónico')).toBe(anchoArial('Electronico'));
    expect(anchoArial('N°')).toBeCloseTo(1.122, 3);
  });

  it('la letra hace que la línea mida el ancho del código, sin bajar de 6 pt', () => {
    const linea = 'Res. N° 80 de 2014 - Verifique documento: www.sii.cl';
    const pt = letraParaAncho(linea, 72);
    const anchoMm = anchoArial(linea) * pt * (25.4 / 72);
    expect(anchoMm).toBeLessThanOrEqual(72);
    expect(anchoMm).toBeGreaterThan(68);
    expect(letraParaAncho(linea, 20)).toBe(6);
    expect(letraParaAncho('Corta', 72)).toBe(9);
  });
});
