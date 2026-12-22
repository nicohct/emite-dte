/**
 * Reglas de los reportes de ventas (ADR-022, fase 6), separadas del SQL para probarlas solas.
 *
 * Una venta es un documento tributario de venta (no guías ni facturas de compra) que vale: ni
 * borrador, ni descartado, ni rechazado, ni anulado. Las notas de crédito restan y las de débito
 * suman, como en el registro de ventas del SII.
 */

/** Factura, factura exenta, boletas, nota de débito, nota de crédito y los de exportación. */
export const TIPOS_VENTA = [33, 34, 39, 41, 56, 61, 110, 111, 112];

/** Notas de crédito (nacional y de exportación): restan. */
export const TIPOS_RESTAN = [61, 112];

/** Boletas: el monto de sus líneas afectas incluye el IVA. */
export const TIPOS_BRUTOS = [39, 41];

/** Estados que no son una venta: lo mismo que deja fuera el uso de un producto. */
export const ESTADOS_SIN_VENTA = [
  'borrador',
  'descartado',
  'rechazado',
  'folio_anulado',
  'anulado',
];

/** Las ventas son de producción: lo de certificación (Maullin) es de prueba. */
export const AMBIENTE_VENTAS = 'produccion' as const;

export const signo = (tipoDte: number): 1 | -1 => (TIPOS_RESTAN.includes(tipoDte) ? -1 : 1);

export interface Montos {
  documentos: number;
  montoNeto: number;
  montoExento: number;
  iva: number;
  montoTotal: number;
}

export const MONTOS_CERO: Montos = {
  documentos: 0,
  montoNeto: 0,
  montoExento: 0,
  iva: 0,
  montoTotal: 0,
};

export interface Rango {
  desde: string;
  hasta: string;
}

/**
 * El año pedido y el mismo tramo del año anterior. En el año en curso el tramo termina hoy, para
 * comparar enero a hoy con enero al mismo día del año pasado (el 29 de febrero cae en el 28).
 */
export function rangosDelAnio(anio: number, hoy: string): { actual: Rango; anterior: Rango } {
  const enCurso = hoy.startsWith(`${anio}-`);
  const hasta = enCurso ? hoy : `${anio}-12-31`;
  let mesDia = hasta.slice(5);
  if (mesDia === '02-29') mesDia = '02-28';
  return {
    actual: { desde: `${anio}-01-01`, hasta },
    anterior: { desde: `${anio - 1}-01-01`, hasta: `${anio - 1}-${mesDia}` },
  };
}

/**
 * Rango de un mes (`AAAA-MM`) o trimestre (`AAAA-T1` a `AAAA-T4`) y el mismo tramo del año
 * anterior. Si el período está en curso, termina hoy y el anterior en la misma fecha del año
 * pasado. Devuelve null si el texto no es un período válido.
 */
export function rangosDelPeriodo(
  periodo: string,
  hoy: string,
): { anio: number; actual: Rango; anterior: Rango } | null {
  const mes = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(periodo);
  const trimestre = /^(\d{4})-T([1-4])$/.exec(periodo);
  if (!mes && !trimestre) return null;
  const anio = Number((mes ?? trimestre)![1]);
  const [m1, m2] = mes
    ? [Number(mes[2]), Number(mes[2])]
    : [Number(trimestre![2]) * 3 - 2, Number(trimestre![2]) * 3];
  const dd = (n: number) => String(n).padStart(2, '0');
  const ultimo = (a: number, m: number) => new Date(Date.UTC(a, m, 0)).getUTCDate();
  const desde = `${anio}-${dd(m1)}-01`;
  let hasta = `${anio}-${dd(m2)}-${dd(ultimo(anio, m2))}`;
  if (hoy >= desde && hoy < hasta) hasta = hoy;
  let mesDia = hasta.slice(5);
  if (mesDia === '02-29') mesDia = '02-28';
  return {
    anio,
    actual: { desde, hasta },
    anterior: { desde: `${anio - 1}-${dd(m1)}-01`, hasta: `${anio - 1}-${mesDia}` },
  };
}

export interface FilaMes extends Montos {
  /** AAAA-MM. */
  mes: string;
}

export interface MesComparado extends FilaMes {
  /** El mismo mes del año anterior. */
  anterior: Montos;
}

/** Los doce meses del año, con ceros donde no hubo ventas y el mismo mes del año anterior al lado. */
export function mesesDelAnio(anio: number, filas: FilaMes[]): MesComparado[] {
  const por = new Map(filas.map((f) => [f.mes, f]));
  const montos = (mes: string): Montos => {
    const f = por.get(mes);
    return f
      ? {
          documentos: f.documentos,
          montoNeto: f.montoNeto,
          montoExento: f.montoExento,
          iva: f.iva,
          montoTotal: f.montoTotal,
        }
      : MONTOS_CERO;
  };
  return Array.from({ length: 12 }, (_, i) => {
    const mm = String(i + 1).padStart(2, '0');
    return {
      mes: `${anio}-${mm}`,
      ...montos(`${anio}-${mm}`),
      anterior: montos(`${anio - 1}-${mm}`),
    };
  });
}
