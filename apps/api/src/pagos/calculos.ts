/**
 * Estado de pago de un documento: lo que falta por cobrar o pagar sale del
 * total, menos las notas de crédito que lo rebajan y lo ya asignado en pagos vigentes.
 */

export type EstadoPago = 'pendiente' | 'parcial' | 'vencida' | 'pagada';

export interface SaldoDocumento {
  total: number;
  notasCredito: number;
  pagado: number;
  saldo: number;
  estado: EstadoPago;
  /** Días desde el vencimiento con saldo pendiente; 0 si no está vencido. */
  diasVencido: number;
}

const DIA = 86_400_000;

/** «AAAA-MM-DD» a días desde 1970, para restar fechas sin horas ni zonas. */
const dias = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DIA);

export function saldoDocumento(d: {
  total: number;
  notasCredito: number;
  pagado: number;
  /** AAAA-MM-DD. */
  vencimiento: string;
  /** AAAA-MM-DD. */
  hoy: string;
  /** Anterior a «pagos desde»: se da por pagado. */
  historico?: boolean;
}): SaldoDocumento {
  const notasCredito = Math.min(Math.max(d.notasCredito, 0), d.total);
  if (d.historico) {
    return {
      total: d.total,
      notasCredito,
      pagado: d.pagado,
      saldo: 0,
      estado: 'pagada',
      diasVencido: 0,
    };
  }
  const saldo = Math.max(d.total - notasCredito - d.pagado, 0);
  const atraso = dias(d.hoy) - dias(d.vencimiento);
  const estado: EstadoPago =
    saldo === 0 ? 'pagada' : atraso > 0 ? 'vencida' : d.pagado > 0 ? 'parcial' : 'pendiente';
  return {
    total: d.total,
    notasCredito,
    pagado: d.pagado,
    saldo,
    estado,
    diasVencido: saldo > 0 && atraso > 0 ? atraso : 0,
  };
}

/** Vencimiento por omisión: la emisión más los días de crédito de la contraparte, si compra a crédito. */
export function vencimientoPorOmision(
  fechaEmision: string,
  contraparte: { condicionPago: string; diasCredito: number } | null,
): string {
  if (!contraparte || contraparte.condicionPago !== 'credito' || contraparte.diasCredito <= 0) {
    return fechaEmision;
  }
  return new Date((dias(fechaEmision) + contraparte.diasCredito) * DIA).toISOString().slice(0, 10);
}

/** Tramo de antigüedad de una deuda vencida, para el informe por cobrar y por pagar. */
export function tramoAntiguedad(
  diasVencido: number,
): 'al_dia' | '0_30' | '31_60' | '61_90' | 'mas_90' {
  if (diasVencido <= 0) return 'al_dia';
  if (diasVencido <= 30) return '0_30';
  if (diasVencido <= 60) return '31_60';
  if (diasVencido <= 90) return '61_90';
  return 'mas_90';
}

export type Tramo = ReturnType<typeof tramoAntiguedad>;

export interface TramosAntiguedad {
  al_dia: number;
  '0_30': number;
  '31_60': number;
  '61_90': number;
  mas_90: number;
  total: number;
}

export interface FilaAntiguedad extends TramosAntiguedad {
  contraparte: { id: string | null; rut: string | null; razonSocial: string };
  documentos: number;
  /** El vencimiento más antiguo con saldo, AAAA-MM-DD. */
  venceDesde: string;
}

const tramosVacios = (): TramosAntiguedad => ({
  al_dia: 0,
  '0_30': 0,
  '31_60': 0,
  '61_90': 0,
  mas_90: 0,
  total: 0,
});

/**
 * Antigüedad de saldos: suma el saldo de cada documento abierto en el tramo de
 * sus días vencidos, por contraparte. Agrupa por id del catálogo o, sin él, por RUT. Ordena por lo
 * más vencido primero y, a igualdad, por el total.
 */
export function agruparAntiguedad(
  documentos: Array<{
    saldo: number;
    diasVencido: number;
    vencimiento: string;
    contraparte: { id: string | null; rut: string | null; razonSocial: string };
  }>,
): { filas: FilaAntiguedad[]; totales: TramosAntiguedad & { documentos: number } } {
  const porClave = new Map<string, FilaAntiguedad>();
  const totales = { ...tramosVacios(), documentos: 0 };
  for (const d of documentos) {
    if (d.saldo <= 0) continue;
    const clave = d.contraparte.id ?? d.contraparte.rut ?? d.contraparte.razonSocial;
    let fila = porClave.get(clave);
    if (!fila) {
      fila = {
        contraparte: d.contraparte,
        documentos: 0,
        venceDesde: d.vencimiento,
        ...tramosVacios(),
      };
      porClave.set(clave, fila);
    }
    const tramo = tramoAntiguedad(d.diasVencido);
    fila[tramo] += d.saldo;
    fila.total += d.saldo;
    fila.documentos += 1;
    if (d.vencimiento < fila.venceDesde) fila.venceDesde = d.vencimiento;
    totales[tramo] += d.saldo;
    totales.total += d.saldo;
    totales.documentos += 1;
  }
  const vencido = (f: TramosAntiguedad) => f.total - f.al_dia;
  const filas = [...porClave.values()].sort(
    (a, b) => b.mas_90 - a.mas_90 || vencido(b) - vencido(a) || b.total - a.total,
  );
  return { filas, totales };
}

/** Datos para reemplazar en la plantilla de un recordatorio o estado de cuenta. */
export interface DatosPlantilla {
  cliente: string;
  empresa: string;
  total: string;
  vencido: string;
  documentos: string;
}

export const PLANTILLA_RECORDATORIO = [
  'Estimados {cliente}:',
  '',
  'Les escribimos para recordarles que registramos los siguientes documentos con saldo pendiente:',
  '',
  '{documentos}',
  '',
  'Total pendiente: {total} (vencido: {vencido}).',
  '',
  'Si ya realizaron el pago, les agradeceremos enviarnos el comprobante para registrarlo. Ante cualquier duda, quedamos atentos.',
  '',
  'Saludos cordiales,',
  '{empresa}',
].join('\n');

/** Reemplaza `{cliente}`, `{empresa}`, `{total}`, `{vencido}` y `{documentos}`; deja lo demás como está. */
export function aplicarPlantilla(plantilla: string, datos: DatosPlantilla): string {
  return plantilla.replace(
    /\{(cliente|empresa|total|vencido|documentos)\}/g,
    (_, k: keyof DatosPlantilla) => datos[k],
  );
}
