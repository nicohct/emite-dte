import { LIMITE_GLOBAL } from './funciones';

/** Límite tal como se guarda (`ia_limites`), ya con números. */
export interface Limite {
  funcion: string;
  activo: boolean;
  presupuestoMensualUsd: number | null;
  limiteDiarioUsd: number | null;
  maxUsosDia: number | null;
  avisoPorcentaje: number;
}

export const LIMITE_SIN_TOPE: Omit<Limite, 'funcion'> = {
  activo: true,
  presupuestoMensualUsd: null,
  limiteDiarioUsd: null,
  maxUsosDia: null,
  avisoPorcentaje: 80,
};

/** Lo gastado hasta ahora, de toda la instalación y de la función que quiere correr. */
export interface GastoActual {
  mesUsd: number;
  diaUsd: number;
  usosDia: number;
}

export type CodigoLimiteIa =
  'IA_APAGADA' | 'IA_PRESUPUESTO_MENSUAL' | 'IA_LIMITE_DIARIO' | 'IA_MAX_USOS_DIA';

export interface Veredicto {
  permitido: boolean;
  codigo?: CodigoLimiteIa;
  motivo?: string;
}

const usd = (n: number) => `US$ ${n.toFixed(2)}`;

/**
 * Si una función puede hacer una llamada más. Se revisa la instalación entera (`*`) y después la
 * función; la primera traba gana. El costo típico de la función se suma a lo gastado para que la
 * última llamada no pase del presupuesto: con US$ 4,98 gastados de 5 y un uso de 3 centavos, no.
 */
export function evaluarLimites(
  limites: { global: Limite; funcion: Limite },
  gasto: { global: GastoActual; funcion: GastoActual },
  costoTipicoUsd: number,
): Veredicto {
  for (const [ambito, limite, g] of [
    ['global', limites.global, gasto.global],
    ['funcion', limites.funcion, gasto.funcion],
  ] as const) {
    const quien = ambito === 'global' ? 'la IA' : 'esta función';
    if (!limite.activo) {
      return {
        permitido: false,
        codigo: 'IA_APAGADA',
        motivo: ambito === 'global' ? 'La IA está apagada' : 'Esta función está apagada',
      };
    }
    if (
      limite.presupuestoMensualUsd !== null &&
      g.mesUsd + costoTipicoUsd > limite.presupuestoMensualUsd
    ) {
      return {
        permitido: false,
        codigo: 'IA_PRESUPUESTO_MENSUAL',
        motivo: `Presupuesto mensual de ${quien} agotado (${usd(g.mesUsd)} de ${usd(limite.presupuestoMensualUsd)})`,
      };
    }
    if (limite.limiteDiarioUsd !== null && g.diaUsd + costoTipicoUsd > limite.limiteDiarioUsd) {
      return {
        permitido: false,
        codigo: 'IA_LIMITE_DIARIO',
        motivo: `Límite diario de ${quien} alcanzado (${usd(g.diaUsd)} de ${usd(limite.limiteDiarioUsd)})`,
      };
    }
    if (limite.maxUsosDia !== null && g.usosDia >= limite.maxUsosDia) {
      return {
        permitido: false,
        codigo: 'IA_MAX_USOS_DIA',
        motivo: `Máximo de ${limite.maxUsosDia} usos al día de ${quien} alcanzado`,
      };
    }
  }
  return { permitido: true };
}

/**
 * Suma al gasto las ejecuciones que están en vuelo (ya pasaron la comprobación pero todavía no
 * registraron su costo), cada una al costo típico de su función. Sin esto, dos llamadas
 * simultáneas pasarían juntas un presupuesto que sólo da para una.
 */
export function conReservas(
  gasto: { global: GastoActual; porFuncion: Record<string, GastoActual> },
  enVuelo: Record<string, number>,
  costoTipicoDe: (funcion: string) => number,
): { global: GastoActual; porFuncion: Record<string, GastoActual> } {
  const global = { ...gasto.global };
  const porFuncion = Object.fromEntries(
    Object.entries(gasto.porFuncion).map(([f, g]) => [f, { ...g }]),
  );
  for (const [funcion, n] of Object.entries(enVuelo)) {
    if (n <= 0) continue;
    const costo = n * costoTipicoDe(funcion);
    const g = (porFuncion[funcion] ??= { mesUsd: 0, diaUsd: 0, usosDia: 0 });
    for (const x of [global, g]) {
      x.mesUsd += costo;
      x.diaUsd += costo;
      x.usosDia += n;
    }
  }
  return { global, porFuncion };
}

/** Avisos para la interfaz: presupuesto por agotarse o ya agotado, por ámbito. */
export function avisosDeGasto(
  limites: Record<string, Limite>,
  gastoMes: Record<string, number>,
): string[] {
  const avisos: string[] = [];
  for (const [funcion, l] of Object.entries(limites)) {
    if (l.presupuestoMensualUsd === null || l.presupuestoMensualUsd <= 0) continue;
    const gastado = gastoMes[funcion] ?? 0;
    const pct = Math.round((gastado / l.presupuestoMensualUsd) * 100);
    const quien = funcion === LIMITE_GLOBAL ? 'La IA' : `«${funcion}»`;
    if (gastado >= l.presupuestoMensualUsd) {
      avisos.push(
        `${quien} agotó su presupuesto del mes (${usd(gastado)} de ${usd(l.presupuestoMensualUsd)}).`,
      );
    } else if (pct >= l.avisoPorcentaje) {
      avisos.push(
        `${quien} lleva el ${pct} % de su presupuesto del mes (${usd(gastado)} de ${usd(l.presupuestoMensualUsd)}).`,
      );
    }
  }
  return avisos;
}

/** Primer instante del mes y del día en la zona horaria del proceso (TZ=America/Santiago). */
export function inicioPeriodos(ahora = new Date()): { mes: Date; dia: Date } {
  return {
    mes: new Date(ahora.getFullYear(), ahora.getMonth(), 1),
    dia: new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate()),
  };
}

/** `AAAA-MM` → primer instante de ese mes y del siguiente, en la zona del proceso. */
export function rangoMes(mes: string): { desde: Date; hasta: Date } {
  const [a, m] = mes.split('-').map(Number) as [number, number];
  return { desde: new Date(a, m - 1, 1), hasta: new Date(a, m, 1) };
}
