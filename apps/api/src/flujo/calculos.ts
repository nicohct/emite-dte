/**
 * Flujo de caja: semanas de proyección, gastos recurrentes y el reparto de cada
 * movimiento esperado en su semana. Funciones puras: fechas «AAAA-MM-DD», montos en pesos.
 */

const DIA = 86_400_000;
const aDias = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DIA);
const aIso = (dias: number) => new Date(dias * DIA).toISOString().slice(0, 10);

export type Categoria = 'cobro' | 'pago' | 'iva' | 'gasto';

export interface Movimiento {
  fecha: string;
  monto: number;
  categoria: Categoria;
  concepto: string;
  /** Monto estimado (IVA del mes en curso, gasto recurrente): no es un documento. */
  estimado?: boolean;
}

export interface Semana {
  desde: string;
  hasta: string;
  entradas: number;
  salidas: { pagos: number; iva: number; gastos: number; total: number };
  neto: number;
  /** Saldo proyectado al cierre de la semana. */
  saldo: number;
  movimientos: Movimiento[];
}

/** Semanas de lunes a domingo, desde la que contiene `hoy`. */
export function semanasDesde(hoy: string, n: number): Array<{ desde: string; hasta: string }> {
  const d = aDias(hoy);
  // 1970-01-01 fue jueves: (d + 3) % 7 es 0 los lunes.
  const lunes = d - ((((d + 3) % 7) + 7) % 7);
  return Array.from({ length: n }, (_, i) => ({
    desde: aIso(lunes + 7 * i),
    hasta: aIso(lunes + 7 * i + 6),
  }));
}

/**
 * Reparte los movimientos en sus semanas. Lo atrasado (antes de la primera semana) cae en la
 * primera, porque se espera cobrarlo o pagarlo ya; lo posterior a la última queda fuera y se cuenta.
 */
export function proyectar(
  hoy: string,
  n: number,
  saldoInicial: number,
  movimientos: Movimiento[],
): { semanas: Semana[]; fuera: { entradas: number; salidas: number } } {
  const base = semanasDesde(hoy, n);
  const semanas: Semana[] = base.map((s) => ({
    ...s,
    entradas: 0,
    salidas: { pagos: 0, iva: 0, gastos: 0, total: 0 },
    neto: 0,
    saldo: 0,
    movimientos: [],
  }));
  const fuera = { entradas: 0, salidas: 0 };
  const inicio = aDias(base[0]!.desde);
  for (const m of movimientos) {
    if (m.monto <= 0) continue;
    const i = Math.max(0, Math.floor((aDias(m.fecha) - inicio) / 7));
    const s = semanas[i];
    if (!s) {
      if (m.categoria === 'cobro') fuera.entradas += m.monto;
      else fuera.salidas += m.monto;
      continue;
    }
    s.movimientos.push(m);
    if (m.categoria === 'cobro') s.entradas += m.monto;
    else {
      s.salidas[m.categoria === 'pago' ? 'pagos' : m.categoria === 'iva' ? 'iva' : 'gastos'] +=
        m.monto;
      s.salidas.total += m.monto;
    }
  }
  let saldo = saldoInicial;
  for (const s of semanas) {
    s.neto = s.entradas - s.salidas.total;
    saldo += s.neto;
    s.saldo = saldo;
    s.movimientos.sort((a, b) => a.fecha.localeCompare(b.fecha) || b.monto - a.monto);
  }
  return { semanas, fuera };
}

/** El mismo día del mes `meses` después, o el último día si ese mes es más corto. */
export function sumarMeses(iso: string, meses: number): string {
  const [a, m, d] = iso.split('-').map(Number) as [number, number, number];
  const total = a * 12 + (m - 1) + meses;
  const anio = Math.floor(total / 12);
  const mes = (total % 12) + 1;
  const ultimo = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  return `${anio}-${String(mes).padStart(2, '0')}-${String(Math.min(d, ultimo)).padStart(2, '0')}`;
}

/**
 * Gastos que se repiten cada mes: de cada uno (misma descripción y categoría) se toma el último
 * registrado y se repite, mes a mes, desde `hoy` hasta `hasta`, por el mismo monto.
 */
export function proyectarRecurrentes(
  gastos: Array<{ descripcion: string; categoria: string | null; fecha: string; monto: number }>,
  hoy: string,
  hasta: string,
): Movimiento[] {
  const ultimo = new Map<string, (typeof gastos)[number]>();
  for (const g of gastos) {
    const clave = `${g.descripcion.trim().toLowerCase()}|${(g.categoria ?? '').toLowerCase()}`;
    const previo = ultimo.get(clave);
    if (!previo || g.fecha > previo.fecha) ultimo.set(clave, g);
  }
  const salida: Movimiento[] = [];
  for (const g of ultimo.values()) {
    for (let i = 1; i <= 24; i++) {
      const fecha = sumarMeses(g.fecha, i);
      if (fecha > hasta) break;
      if (fecha < hoy) continue;
      salida.push({
        fecha,
        monto: g.monto,
        categoria: 'gasto',
        concepto: g.categoria ? `${g.descripcion} (${g.categoria})` : g.descripcion,
        estimado: true,
      });
    }
  }
  return salida;
}

/** Periodo «AAAA-MM» de una fecha y el anterior o siguiente. */
export const periodoDe = (iso: string) => iso.slice(0, 7);
export const periodoMas = (periodo: string, meses: number) =>
  sumarMeses(`${periodo}-01`, meses).slice(0, 7);
