import type { FilaRcvDetalle } from './rcv-csv';

/**
 * Cuadratura de un documento del RCV con lo propio (ADR-024). Ventas: `dtes` y `dtes_sin_xml` por
 * tipo y folio. Compras: `dtes_recibidos` por RUT del proveedor, tipo y folio, sin mirar el
 * período (el SII asigna la compra al mes en que él la recibió). Lo propio que el SII no tiene se
 * calcula aparte, con una consulta, y no se guarda.
 */

export interface MontosPropios {
  montoNeto: number;
  montoExento: number;
  iva: number;
  montoTotal: number;
}

export interface VentaPropia extends MontosPropios {
  id: string;
  fuente: 'dte' | 'sin_xml';
  tipoDte: number;
  folio: number;
}

export interface CompraPropia extends MontosPropios {
  id: string;
  rutEmisor: string;
  tipoDte: number;
  folio: number;
}

export type Cuadratura = 'coincide' | 'monto_distinto' | 'solo_sii';

export interface Diferencia {
  sii: number;
  propio: number;
}

export interface ResultadoCuadratura {
  cuadratura: Cuadratura;
  dteId: string | null;
  dteSinXmlId: string | null;
  dteRecibidoId: string | null;
  diferencias: Record<string, Diferencia> | null;
}

export const claveVenta = (tipoDte: number, folio: number): string => `${tipoDte}-${folio}`;
export const claveCompra = (rut: string, tipoDte: number, folio: number): string =>
  `${rut.toUpperCase()}|${tipoDte}-${folio}`;

/**
 * Compara los montos. En compras el SII reparte el IVA del XML entre recuperable, no recuperable,
 * uso común y activo fijo (y el neto de activo fijo puede venir aparte): se compara la suma.
 */
export function compararMontos(
  fila: FilaRcvDetalle,
  propio: MontosPropios,
): Record<string, Diferencia> | null {
  const d: Record<string, Diferencia> = {};
  const netoSii = fila.montoNeto;
  if (propio.montoNeto !== netoSii && propio.montoNeto !== netoSii + fila.netoActivoFijo) {
    d.montoNeto = { sii: netoSii, propio: propio.montoNeto };
  }
  if (propio.montoExento !== fila.montoExento) {
    d.montoExento = { sii: fila.montoExento, propio: propio.montoExento };
  }
  const ivaSinActivoFijo = fila.iva + fila.ivaNoRecuperable + fila.ivaUsoComun;
  if (propio.iva !== ivaSinActivoFijo && propio.iva !== ivaSinActivoFijo + fila.ivaActivoFijo) {
    d.iva = { sii: ivaSinActivoFijo + fila.ivaActivoFijo, propio: propio.iva };
  }
  if (propio.montoTotal !== fila.montoTotal) {
    d.montoTotal = { sii: fila.montoTotal, propio: propio.montoTotal };
  }
  return Object.keys(d).length > 0 ? d : null;
}

function resultado(
  propio: MontosPropios | undefined,
  fila: FilaRcvDetalle,
  ids: Pick<ResultadoCuadratura, 'dteId' | 'dteSinXmlId' | 'dteRecibidoId'>,
): ResultadoCuadratura {
  if (!propio) {
    return {
      cuadratura: 'solo_sii',
      dteId: null,
      dteSinXmlId: null,
      dteRecibidoId: null,
      diferencias: null,
    };
  }
  const diferencias = compararMontos(fila, propio);
  return { cuadratura: diferencias ? 'monto_distinto' : 'coincide', ...ids, diferencias };
}

export function cuadrarVentas(
  filas: FilaRcvDetalle[],
  propios: VentaPropia[],
): ResultadoCuadratura[] {
  const porClave = new Map<string, VentaPropia>();
  // Con XML y sin XML del mismo folio no coexisten; si pasara, manda el que tiene XML.
  for (const p of propios) {
    const k = claveVenta(p.tipoDte, p.folio);
    if (!porClave.has(k) || p.fuente === 'dte') porClave.set(k, p);
  }
  return filas.map((f) => {
    const p = porClave.get(claveVenta(f.tipoDte, f.folio));
    return resultado(p, f, {
      dteId: p?.fuente === 'dte' ? p.id : null,
      dteSinXmlId: p?.fuente === 'sin_xml' ? p.id : null,
      dteRecibidoId: null,
    });
  });
}

export function cuadrarCompras(
  filas: FilaRcvDetalle[],
  propios: CompraPropia[],
): ResultadoCuadratura[] {
  const porClave = new Map(propios.map((p) => [claveCompra(p.rutEmisor, p.tipoDte, p.folio), p]));
  return filas.map((f) => {
    const p = porClave.get(claveCompra(f.rutContraparte, f.tipoDte, f.folio));
    return resultado(p, f, { dteId: null, dteSinXmlId: null, dteRecibidoId: p?.id ?? null });
  });
}
