/**
 * Costeo de una importación (ADR-026, etapa 3), separado de la base para probarlo solo: el FOB de
 * cada línea en pesos más su parte de cada gasto, repartida al peso exacto.
 */

export type MetodoProrrateo = 'fob' | 'peso' | 'cantidad' | 'directo';

/** Línea de una OC de la carpeta que trae un producto, con lo que llegó. */
export interface LineaCosteo {
  id: string;
  cantidad: number;
  /** Valor en la moneda de la OC de lo que llegó, con descuentos. */
  valorMoneda: number;
  pesoKg: number | null;
}

export interface GastoCosteo {
  id: string;
  monto: number;
  metodo: MetodoProrrateo;
  lineaId?: string | null;
}

export interface ResultadoLinea {
  id: string;
  cantidad: number;
  /** FOB en pesos, al tipo de cambio de la DIN. */
  fob: number;
  /** Pesos de gastos que absorbe la línea. */
  gastos: number;
  total: number;
  costoUnitario: number;
}

export class ErrorCosteo extends Error {
  constructor(
    readonly codigo: 'SIN_LINEAS' | 'SIN_PESO' | 'LINEA_DIRECTA' | 'SIN_BASE',
    mensaje: string,
  ) {
    super(mensaje);
  }
}

const seis = (n: number): number => Math.round(n * 1e6) / 1e6;
const dos = (n: number): number => Math.round(n * 100) / 100;

/**
 * Reparte `monto` pesos enteros según los pesos relativos, por el método del mayor resto: la suma
 * de las partes es exactamente el monto.
 */
export function repartir(monto: number, pesos: number[]): number[] {
  const total = pesos.reduce((s, p) => s + p, 0);
  if (!(total > 0)) throw new ErrorCosteo('SIN_BASE', 'No hay con qué repartir el gasto');
  const exactas = pesos.map((p) => (monto * p) / total);
  const partes = exactas.map(Math.floor);
  let resto = monto - partes.reduce((s, p) => s + p, 0);
  const orden = exactas
    .map((e, i) => ({ i, fraccion: e - Math.floor(e) }))
    .sort((a, b) => b.fraccion - a.fraccion || a.i - b.i);
  for (const { i } of orden) {
    if (resto <= 0) break;
    partes[i]! += 1;
    resto -= 1;
  }
  return partes;
}

/**
 * Costo final de cada línea: su FOB en pesos (valor en moneda por el tipo de cambio) más su parte
 * de cada gasto. Por FOB reparte según el valor, por peso según los kilos (todas las líneas deben
 * tenerlo), por cantidad según las unidades y el directo va entero a su línea.
 */
export function costear(
  lineas: LineaCosteo[],
  gastos: GastoCosteo[],
  tipoCambio: number,
): ResultadoLinea[] {
  if (lineas.length === 0) {
    throw new ErrorCosteo('SIN_LINEAS', 'La carpeta no tiene productos recibidos que costear');
  }
  const fob = lineas.map((l) => dos(l.valorMoneda * tipoCambio));
  const absorbido = lineas.map(() => 0);
  for (const g of gastos) {
    let base: number[];
    if (g.metodo === 'directo') {
      const i = lineas.findIndex((l) => l.id === g.lineaId);
      if (i < 0) {
        throw new ErrorCosteo(
          'LINEA_DIRECTA',
          'Un gasto directo apunta a una línea que no se costea',
        );
      }
      base = lineas.map((_, j) => (j === i ? 1 : 0));
    } else if (g.metodo === 'peso') {
      if (lineas.some((l) => !(l.pesoKg !== null && l.pesoKg > 0))) {
        throw new ErrorCosteo(
          'SIN_PESO',
          'Para repartir por peso, todas las líneas llevan su peso',
        );
      }
      base = lineas.map((l) => l.pesoKg!);
    } else if (g.metodo === 'cantidad') {
      base = lineas.map((l) => l.cantidad);
    } else {
      base = fob;
    }
    repartir(g.monto, base).forEach((parte, i) => (absorbido[i]! += parte));
  }
  return lineas.map((l, i) => {
    const total = dos(fob[i]! + absorbido[i]!);
    return {
      id: l.id,
      cantidad: l.cantidad,
      fob: fob[i]!,
      gastos: absorbido[i]!,
      total,
      costoUnitario: l.cantidad > 0 ? seis(total / l.cantidad) : 0,
    };
  });
}
