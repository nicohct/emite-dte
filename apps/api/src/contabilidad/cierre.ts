import type { SumaCuenta } from './informes';

/**
 * Cierre anual. Puro: recibe las sumas por cuenta y devuelve las líneas.
 *
 * - El asiento de cierre, al 31 de diciembre, deja en cero cada cuenta de ingreso y de gasto y
 *   lleva la diferencia a «Resultado del ejercicio» (utilidad al haber, pérdida al debe).
 * - El asiento de apertura, al 1 de enero, repone el saldo de cada cuenta de activo, pasivo y
 *   patrimonio tal como quedó después del cierre, para que los informes del año nuevo partan con
 *   los saldos sin sumar los movimientos del año anterior.
 */

export interface LineaCierre {
  cuentaId: string;
  debe: number;
  haber: number;
}

const saldoDeudor = (s: SumaCuenta) => s.debe - s.haber;

/** Lleva al lado contrario un saldo deudor (positivo) o acreedor (negativo). */
function revertir(cuentaId: string, deudor: number): LineaCierre {
  return deudor > 0 ? { cuentaId, debe: 0, haber: deudor } : { cuentaId, debe: -deudor, haber: 0 };
}

export function lineasCierreAnual(
  sumas: SumaCuenta[],
  cuentaResultado: string,
): { lineas: LineaCierre[]; resultado: number } {
  const lineas: LineaCierre[] = [];
  let deudorTotal = 0;
  for (const s of sumas) {
    if (s.tipo !== 'ingreso' && s.tipo !== 'gasto') continue;
    const deudor = saldoDeudor(s);
    if (deudor === 0) continue;
    lineas.push(revertir(s.id, deudor));
    deudorTotal += deudor;
  }
  // Gastos mayores que ingresos dejan un saldo deudor: pérdida, que va al debe del resultado.
  const resultado = -deudorTotal;
  if (resultado > 0) lineas.push({ cuentaId: cuentaResultado, debe: 0, haber: resultado });
  else if (resultado < 0) lineas.push({ cuentaId: cuentaResultado, debe: -resultado, haber: 0 });
  return { lineas, resultado };
}

export function lineasApertura(sumas: SumaCuenta[]): LineaCierre[] {
  return sumas
    .filter((s) => s.tipo === 'activo' || s.tipo === 'pasivo' || s.tipo === 'patrimonio')
    .map((s) => ({ s, deudor: saldoDeudor(s) }))
    .filter(({ deudor }) => deudor !== 0)
    .map(({ s, deudor }) =>
      deudor > 0
        ? { cuentaId: s.id, debe: deudor, haber: 0 }
        : { cuentaId: s.id, debe: 0, haber: -deudor },
    );
}
