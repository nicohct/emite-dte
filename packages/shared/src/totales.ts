import { TASA_IVA } from './dte';

/**
 * Reglas de totales del SII. Viven en `shared` (sin dependencias de Node) para que la interfaz web
 * calcule en vivo exactamente lo mismo que firmará el servidor.
 */

/** Lo mínimo de una línea que interviene en los montos. */
export interface LineaMonto {
  cantidad: number;
  /** Precio unitario; puede tener decimales, el monto de la línea se redondea a pesos. */
  precioUnitario: number;
  descuentoPorcentaje?: number;
  descuentoMonto?: number;
  exento?: boolean;
}

export interface Totales {
  neto: number;
  exento: number;
  iva: number;
  total: number;
}

export interface LineaCalculada {
  nroLinea: number;
  montoBruto: number;
  descuentoMonto: number;
  monto: number;
  exento: boolean;
}

export interface ResultadoTotales {
  lineas: LineaCalculada[];
  totales: Totales;
  descuentoGlobalMonto: number;
}

/** Redondeo a pesos enteros, mitad hacia arriba (el SII no acepta decimales en CLP). */
export function redondearPesos(valor: number): number {
  return Math.round(valor + Number.EPSILON);
}

/**
 * Calcula las líneas y los totales de un documento con precios netos.
 * Reglas del SII: MontoItem por línea redondeado a pesos; el IVA se calcula sobre el neto total
 * (no por línea); el descuento global se aplica sólo a la parte afecta.
 */
export function calcularTotales(
  items: LineaMonto[],
  opciones: { descuentoGlobalPorcentaje?: number; tasaIva?: number } = {},
): ResultadoTotales {
  return calcular(
    items,
    opciones.descuentoGlobalPorcentaje,
    opciones.tasaIva ?? TASA_IVA,
    redondearPesos,
  );
}

/** Redondeo a centavos, para montos en moneda extranjera. */
export function redondearCentavos(valor: number): number {
  return Math.round(valor * 100 + Number.EPSILON) / 100;
}

/**
 * Totales de una orden de compra (ADR-026): en CLP, las mismas reglas que una factura; en moneda
 * extranjera, montos a dos decimales y sin IVA (el de una importación se paga en la aduana).
 */
export function calcularTotalesCompra(
  items: LineaMonto[],
  opciones: { moneda: string; descuentoGlobalPorcentaje?: number; tasaIva?: number },
): ResultadoTotales {
  if (opciones.moneda === 'CLP') return calcularTotales(items, opciones);
  return calcular(items, opciones.descuentoGlobalPorcentaje, 0, redondearCentavos);
}

function calcular(
  items: LineaMonto[],
  descuentoGlobalPorcentaje: number | undefined,
  tasaIva: number,
  redondear: (valor: number) => number,
): ResultadoTotales {
  const lineas: LineaCalculada[] = items.map((item, indice) => {
    const montoBruto = redondear(item.cantidad * item.precioUnitario);
    let descuentoMonto = 0;
    if (item.descuentoMonto !== undefined) {
      descuentoMonto = redondear(item.descuentoMonto);
    } else if (item.descuentoPorcentaje !== undefined) {
      descuentoMonto = redondear((montoBruto * item.descuentoPorcentaje) / 100);
    }
    return {
      nroLinea: indice + 1,
      montoBruto,
      descuentoMonto,
      monto: redondear(montoBruto - descuentoMonto),
      exento: item.exento === true,
    };
  });

  const sumaAfecta = redondear(
    lineas.filter((l) => !l.exento).reduce((acc, l) => acc + l.monto, 0),
  );
  const exento = redondear(lineas.filter((l) => l.exento).reduce((acc, l) => acc + l.monto, 0));

  const descuentoGlobalMonto = descuentoGlobalPorcentaje
    ? redondear((sumaAfecta * descuentoGlobalPorcentaje) / 100)
    : 0;

  const neto = redondear(sumaAfecta - descuentoGlobalMonto);
  const iva = redondear((neto * tasaIva) / 100);
  const total = redondear(neto + iva + exento);

  return { lineas, totales: { neto, exento, iva, total }, descuentoGlobalMonto };
}

/**
 * Precio neto unitario a partir de un precio con IVA incluido, a dos decimales (como lo hace la
 * práctica comercial: 5.000 con IVA → 4.201,68 neto, que vuelve a dar 5.000 al facturar 1 unidad).
 */
export function netoDesdeBruto(bruto: number, tasaIva: number = TASA_IVA): number {
  return Math.round((bruto * 100) / (1 + tasaIva / 100) + Number.EPSILON) / 100;
}
