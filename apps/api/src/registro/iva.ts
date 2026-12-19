/**
 * IVA del F29 estimado a partir del RCV (ADR-024). Cálculo puro: débito fiscal de las ventas del
 * mes menos crédito fiscal de las compras en registro, menos el remanente del mes anterior; PPM
 * opcional. Es una estimación hasta que coincide con la propuesta de F29 del SII.
 */

import { esInhabil } from './feriados';

export interface TotalesTipo {
  tipoDte: number;
  nombre?: string;
  documentos: number;
  montoExento: number;
  montoNeto: number;
  /** IVA; en compras, el recuperable. */
  iva: number;
  ivaNoRecuperable: number;
  ivaUsoComun: number;
  ivaActivoFijo: number;
  montoTotal: number;
}

export type FuenteIva = 'detalle' | 'resumen' | 'propio' | 'ninguna';
export type OrigenRemanente = 'declarado' | 'estimado' | 'configuracion' | 'ninguno';

export interface ConfigIva {
  diaPago: 12 | 20;
  ppmTasa: number | null;
  remanenteInicial: { periodo: string; monto: number } | null;
}

export const CONFIG_IVA_POR_OMISION: ConfigIva = {
  diaPago: 12,
  ppmTasa: null,
  remanenteInicial: null,
};

export interface EntradaIva {
  periodo: string;
  ventas: { fuente: FuenteIva; porTipo: TotalesTipo[] };
  compras: { fuente: FuenteIva; registro: TotalesTipo[]; pendientes: TotalesTipo[] };
  remanenteAnterior: { monto: number; origen: OrigenRemanente };
  config: ConfigIva;
  /** Recibidos en la bandeja, sin decidir y con plazo abierto, que el registro del mes no lista. */
  porDecidirBandeja?: { documentos: number; iva: number };
}

export interface LineaIva {
  tipoDte: number;
  documentos: number;
  /** +1 suma, -1 resta (notas de crédito), 0 no aporta IVA (exentas, guías). */
  signo: 1 | -1 | 0;
  /** IVA de la línea ya con su signo. */
  monto: number;
}

export interface CalculoIva {
  periodo: string;
  fuentes: { ventas: FuenteIva; compras: FuenteIva };
  debito: { lineas: LineaIva[]; total: number };
  credito: {
    lineas: LineaIva[];
    total: number;
    ivaNoRecuperable: number;
    ivaUsoComun: number;
    ivaActivoFijo: number;
  };
  remanenteAnterior: { monto: number; origen: OrigenRemanente };
  /** Débito − crédito − remanente anterior; negativo: queda remanente. */
  ivaDeterminado: number;
  ivaAPagar: number;
  remanenteSiguiente: number;
  ppm: { tasa: number; base: number; monto: number } | null;
  totalAPagar: number;
  diaPago: 12 | 20;
  /** AAAA-MM-DD; corrido al lunes si cae en fin de semana. */
  fechaPago: string;
  porDecidir: { documentos: number; iva: number; enBandeja: number; ivaBandeja: number };
  texto: string;
  avisos: string[];
}

/** Signo con que cada tipo de documento entra al débito fiscal (ventas). */
const SIGNO_DEBITO: Record<number, 1 | -1 | 0> = {
  33: 1,
  34: 0,
  39: 1,
  41: 0,
  43: 1,
  46: 0,
  52: 0,
  56: 1,
  61: -1,
  110: 0,
  111: 0,
  112: 0,
};

/** Signo con que cada tipo entra al crédito fiscal (compras). */
const SIGNO_CREDITO: Record<number, 1 | -1 | 0> = {
  33: 1,
  34: 0,
  43: 1,
  46: 1,
  52: 0,
  56: 1,
  61: -1,
  // Declaración de ingreso (DIN) de una importación: el IVA pagado en Aduana es crédito fiscal.
  914: 1,
};

const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

export function mesSiguiente(periodo: string): string {
  const [a, m] = periodo.split('-').map(Number) as [number, number];
  return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, '0')}`;
}

export function mesAnterior(periodo: string): string {
  const [a, m] = periodo.split('-').map(Number) as [number, number];
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`;
}

/** «2026-01» → «enero de 2026». */
export function nombreMes(periodo: string): string {
  const [a, m] = periodo.split('-').map(Number) as [number, number];
  return `${MESES[m - 1] ?? periodo} de ${a}`;
}

/**
 * Fecha de pago del F29 del período: el día elegido del mes siguiente; si es sábado, domingo o
 * feriado, el plazo se prorroga al primer día hábil siguiente (art. 10 del Código Tributario).
 */
export function fechaPagoF29(
  periodo: string,
  diaPago: 12 | 20,
): { fecha: string; corrida: boolean } {
  const [a, m] = mesSiguiente(periodo).split('-').map(Number) as [number, number];
  const fecha = new Date(Date.UTC(a, m - 1, diaPago));
  let corrida = false;
  while (esInhabil(fecha.toISOString().slice(0, 10))) {
    fecha.setUTCDate(fecha.getUTCDate() + 1);
    corrida = true;
  }
  return { fecha: fecha.toISOString().slice(0, 10), corrida };
}

const PESOS = new Intl.NumberFormat('es-CL', {
  style: 'currency',
  currency: 'CLP',
  maximumFractionDigits: 0,
});
export const pesos = (n: number): string => PESOS.format(Math.round(n));

function lineas(
  porTipo: TotalesTipo[],
  signos: Record<number, 1 | -1 | 0>,
  conActivoFijo: boolean,
  avisos: string[],
  que: string,
): LineaIva[] {
  return porTipo
    .filter((t) => t.documentos > 0 || t.iva !== 0)
    .map((t) => {
      const signo = signos[t.tipoDte];
      if (signo === undefined) {
        avisos.push(
          `Tipo de documento ${t.tipoDte} en ${que}: no se sabe cómo entra al IVA y no se cuenta.`,
        );
      }
      const iva = t.iva + (conActivoFijo ? t.ivaActivoFijo : 0);
      return {
        tipoDte: t.tipoDte,
        documentos: t.documentos,
        signo: signo ?? 0,
        monto: (signo ?? 0) * iva,
      };
    })
    .sort((a, b) => a.tipoDte - b.tipoDte);
}

const suma = (xs: number[]): number => xs.reduce((a, b) => a + b, 0);

export function calcularIva(e: EntradaIva): CalculoIva {
  const avisos: string[] = [
    'Estimación a partir del Registro de Compras y Ventas: la declaración se hace en sii.cl y puede diferir de la propuesta del SII.',
  ];
  const debitoLineas = lineas(e.ventas.porTipo, SIGNO_DEBITO, false, avisos, 'ventas');
  const creditoLineas = lineas(e.compras.registro, SIGNO_CREDITO, true, avisos, 'compras');
  const debito = suma(debitoLineas.map((l) => l.monto));
  const credito = suma(creditoLineas.map((l) => l.monto));
  const ivaNoRecuperable = suma(e.compras.registro.map((t) => t.ivaNoRecuperable));
  const ivaUsoComun = suma(e.compras.registro.map((t) => t.ivaUsoComun));
  const ivaActivoFijo = suma(e.compras.registro.map((t) => t.ivaActivoFijo));
  const remanente = Math.max(0, e.remanenteAnterior.monto);
  const ivaDeterminado = debito - credito - remanente;
  const ivaAPagar = Math.max(0, ivaDeterminado);
  const remanenteSiguiente = Math.max(0, -ivaDeterminado);

  let ppm: CalculoIva['ppm'] = null;
  if (e.config.ppmTasa !== null && e.config.ppmTasa > 0) {
    const base = suma(
      e.ventas.porTipo.map(
        (t) =>
          (SIGNO_DEBITO[t.tipoDte] === -1 ? -1 : SIGNO_DEBITO[t.tipoDte] === undefined ? 0 : 1) *
          (t.montoNeto + t.montoExento),
      ),
    );
    // Las guías (52) no son ingresos: su signo es 0 y arriba cuentan como 1; se descuentan aquí.
    const guias = suma(
      e.ventas.porTipo.filter((t) => t.tipoDte === 52).map((t) => t.montoNeto + t.montoExento),
    );
    const baseReal = Math.max(0, base - guias);
    ppm = {
      tasa: e.config.ppmTasa,
      base: baseReal,
      monto: Math.round((baseReal * e.config.ppmTasa) / 100),
    };
  }
  const totalAPagar = ivaAPagar + (ppm?.monto ?? 0);
  const { fecha: fechaPago, corrida } = fechaPagoF29(e.periodo, e.config.diaPago);

  const pendientes = e.compras.pendientes;
  const porDecidir = {
    documentos: suma(pendientes.map((t) => t.documentos)),
    iva: suma(pendientes.map((t) => (SIGNO_CREDITO[t.tipoDte] ?? 0) * (t.iva + t.ivaActivoFijo))),
    enBandeja: e.porDecidirBandeja?.documentos ?? 0,
    ivaBandeja: e.porDecidirBandeja?.iva ?? 0,
  };

  if (e.ventas.fuente === 'ninguna') avisos.push('Sin ventas del período: el débito fiscal es 0.');
  if (e.ventas.fuente === 'propio') {
    avisos.push(
      'Débito calculado con los documentos propios: el registro de ventas del SII no está cargado.',
    );
  }
  if (e.compras.fuente === 'ninguna') {
    avisos.push(
      'Sin registro de compras del SII para el período: el crédito fiscal es 0 hasta cargarlo.',
    );
  }
  if (e.compras.fuente === 'resumen') {
    avisos.push('Crédito tomado de los totales oficiales del SII, sin el detalle por documento.');
  }
  if (ivaUsoComun > 0) {
    avisos.push(
      `Hay ${pesos(ivaUsoComun)} de IVA de uso común que no se suma al crédito: la proporcionalidad se calcula en sii.cl.`,
    );
  }
  if (ivaNoRecuperable > 0)
    avisos.push(`IVA no recuperable excluido del crédito: ${pesos(ivaNoRecuperable)}.`);
  if (porDecidir.documentos > 0) {
    avisos.push(
      `${porDecidir.documentos} compra(s) pendientes de acuse en el SII por ${pesos(porDecidir.iva)} de IVA: entran al crédito sólo si quedan en registro.`,
    );
  }
  if (porDecidir.enBandeja > 0) {
    avisos.push(
      `${porDecidir.enBandeja} recibido(s) en la bandeja sin decidir y con plazo abierto, por ${pesos(porDecidir.ivaBandeja)} de IVA.`,
    );
  }
  if (e.remanenteAnterior.origen === 'estimado') {
    avisos.push('El remanente del mes anterior es el estimado por el sistema, no el declarado.');
  }
  if (e.remanenteAnterior.origen === 'ninguno') {
    avisos.push('Sin remanente del mes anterior (no hay declaración ni estimación previa).');
  }
  if (remanente > 0) avisos.push('El SII arrastra el remanente en UTM; aquí va en pesos.');
  if (corrida)
    avisos.push(
      'El día de pago cae en fin de semana o feriado: el plazo pasa al hábil siguiente. Los feriados regionales y los de elecciones no se consideran.',
    );
  avisos.push('Fuera del cálculo: retenciones, impuestos adicionales y las demás líneas del F29.');

  const dia = Number(fechaPago.slice(8, 10));
  const cuando = `el ${dia} de ${nombreMes(fechaPago.slice(0, 7))}`;
  const mes = nombreMes(e.periodo);
  let texto: string;
  if (ivaAPagar > 0) {
    texto = `Por las ventas y compras de ${mes} pagarás ${pesos(ivaAPagar)} de IVA${ppm ? ` más ${pesos(ppm.monto)} de PPM (${pesos(totalAPagar)} en total)` : ''} ${cuando}.`;
  } else {
    texto = `Por las ventas y compras de ${mes} no pagarás IVA: queda un remanente de ${pesos(remanenteSiguiente)} para ${nombreMes(mesSiguiente(e.periodo))}${ppm ? `; el PPM sería ${pesos(ppm.monto)} ${cuando}` : ''}.`;
  }

  return {
    periodo: e.periodo,
    fuentes: { ventas: e.ventas.fuente, compras: e.compras.fuente },
    debito: { lineas: debitoLineas, total: debito },
    credito: {
      lineas: creditoLineas,
      total: credito,
      ivaNoRecuperable,
      ivaUsoComun,
      ivaActivoFijo,
    },
    remanenteAnterior: e.remanenteAnterior,
    ivaDeterminado,
    ivaAPagar,
    remanenteSiguiente,
    ppm,
    totalAPagar,
    diaPago: e.config.diaPago,
    fechaPago,
    porDecidir,
    texto,
    avisos,
  };
}
