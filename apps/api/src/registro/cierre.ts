import type { CalculoIva } from './iva';

/**
 * Asistente «Cerrar mes»: el estado de cada paso del cierre de un período, a
 * partir de lo que ya está en el sistema. No guarda nada: se recalcula cada vez, así el paso
 * queda listo apenas se resuelve lo que faltaba.
 */

export type EstadoPaso = 'listo' | 'pendiente' | 'sin_datos' | 'aviso';

export interface PasoCierre {
  clave: 'ventas' | 'compras' | 'recibidos' | 'iva' | 'declarado';
  titulo: string;
  estado: EstadoPaso;
  /** Una línea con lo esencial. */
  resumen: string;
  /** Lo que falta, una cosa por línea. */
  detalle: string[];
  /** Pantalla de la web donde se resuelve. */
  enlace: string;
}

export interface CierreMes {
  periodo: string;
  pasos: PasoCierre[];
  /** Todos los pasos listos (un aviso no impide cerrar). */
  listo: boolean;
  totalAPagar: number | null;
  fechaPago: string | null;
}

export interface DatosCierre {
  periodo: string;
  ventas: {
    /** El Registro de Ventas del SII está cargado (detalle o totales). */
    cargado: boolean;
    /** Ventas del SII que no cuadran con lo propio: monto distinto o sólo en el SII. */
    descuadres: number;
    /** Documentos propios que el SII no tiene en su registro. */
    soloPropios: number;
    enProceso: number;
    rechazados: number;
    borradores: number;
  };
  compras: {
    cargado: boolean;
    /** Documentos pendientes de decidir en el Registro de Compras del SII. */
    pendientes: number;
    ivaPendiente: number;
  };
  recibidos: {
    /** Pendientes con plazo para reclamar todavía abierto. */
    porDecidir: number;
    /** Pendientes con el plazo ya vencido (el SII los da por aceptados). */
    vencidos: number;
  };
  iva: CalculoIva;
  declarado: { total: number | null; fecha: string | null } | null;
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const pesos = (n: number) => `$${Math.round(n).toLocaleString('es-CL')}`;

export function pasosCierre(d: DatosCierre): CierreMes {
  const mes = `periodo=${d.periodo}`;
  const pasos: PasoCierre[] = [];

  // 1. Ventas cuadradas.
  const v = d.ventas;
  const faltanVentas = [
    v.borradores && `${plural(v.borradores, 'borrador', 'borradores')} sin emitir o descartar`,
    v.enProceso && `${plural(v.enProceso, 'documento', 'documentos')} sin respuesta del SII`,
    v.rechazados &&
      `${plural(v.rechazados, 'documento rechazado', 'documentos rechazados')} por el SII`,
    v.descuadres &&
      `${plural(v.descuadres, 'venta', 'ventas')} del registro del SII con monto distinto o que no están aquí`,
    v.soloPropios &&
      `${plural(v.soloPropios, 'documento', 'documentos')} que el SII no tiene registrados`,
  ].filter((x): x is string => !!x);
  pasos.push({
    clave: 'ventas',
    titulo: 'Ventas cuadradas',
    estado: !v.cargado ? 'sin_datos' : faltanVentas.length ? 'pendiente' : 'listo',
    resumen: !v.cargado
      ? 'Falta cargar el Registro de Ventas del SII de este mes'
      : faltanVentas.length
        ? `${plural(faltanVentas.length, 'cosa', 'cosas')} por revisar`
        : 'Lo emitido coincide con el registro del SII',
    detalle: faltanVentas,
    enlace:
      v.cargado && (v.borradores || v.enProceso || v.rechazados)
        ? `/documentos?${mes}&estado=${v.borradores ? 'borradores' : v.enProceso ? 'proceso' : 'rechazados'}`
        : `/registro?${mes}`,
  });

  // 2. Compras por decidir en el registro del SII.
  const c = d.compras;
  pasos.push({
    clave: 'compras',
    titulo: 'Compras decididas en el SII',
    estado: !c.cargado ? 'sin_datos' : c.pendientes ? 'pendiente' : 'listo',
    resumen: !c.cargado
      ? 'Falta cargar el Registro de Compras del SII de este mes'
      : c.pendientes
        ? `${plural(c.pendientes, 'compra pendiente', 'compras pendientes')} por ${pesos(c.ivaPendiente)} de IVA`
        : 'No quedan compras pendientes en el registro del SII',
    detalle: c.pendientes
      ? [
          'Una compra pendiente no entra al crédito fiscal hasta que se acepta, o el SII la da por aceptada a los 8 días',
        ]
      : [],
    enlace: `/registro?${mes}`,
  });

  // 3. Recibidos sin decidir en la bandeja.
  const r = d.recibidos;
  pasos.push({
    clave: 'recibidos',
    titulo: 'Recibidos decididos',
    estado: r.porDecidir ? 'pendiente' : r.vencidos ? 'aviso' : 'listo',
    resumen: r.porDecidir
      ? `${plural(r.porDecidir, 'documento', 'documentos')} con plazo abierto para aceptar o reclamar`
      : r.vencidos
        ? `${plural(r.vencidos, 'documento quedó', 'documentos quedaron')} sin decidir y con el plazo vencido`
        : 'Ningún documento recibido del mes espera decisión',
    detalle: r.vencidos
      ? [
          'Con el plazo vencido el SII los da por aceptados; queda marcarlos aquí para ordenar la bandeja',
        ]
      : [],
    enlace: '/recibidos',
  });

  // 4. IVA calculado. Los avisos del cálculo son en parte fijos (es una estimación): sólo cuentan
  // como aviso cuando las ventas salen de lo propio porque falta el registro del SII.
  const i = d.iva;
  const sinFuente = i.fuentes.ventas === 'ninguna' || i.fuentes.compras === 'ninguna';
  const estimado = !sinFuente && i.fuentes.ventas === 'propio';
  pasos.push({
    clave: 'iva',
    titulo: 'IVA calculado',
    estado: sinFuente ? 'sin_datos' : estimado ? 'aviso' : 'listo',
    resumen: sinFuente
      ? 'Faltan las ventas o las compras del mes para calcularlo'
      : i.totalAPagar > 0
        ? `A pagar ${pesos(i.totalAPagar)} hasta el ${i.fechaPago}`
        : `Sin pago; queda remanente de ${pesos(i.remanenteSiguiente)}`,
    detalle: sinFuente || estimado ? i.avisos : [],
    enlace: `/registro?${mes}`,
  });

  // 5. Declarado en sii.cl.
  pasos.push({
    clave: 'declarado',
    titulo: 'F29 declarado',
    estado: d.declarado ? 'listo' : 'pendiente',
    resumen: d.declarado
      ? `Declarado${d.declarado.total !== null ? ` por ${pesos(d.declarado.total)}` : ''}${d.declarado.fecha ? ` el ${d.declarado.fecha}` : ''}`
      : `Falta anotar lo declarado en sii.cl (plazo: ${i.fechaPago})`,
    detalle: d.declarado
      ? []
      : [
          'Se declara en sii.cl; después se anota aquí para encadenar el remanente del mes siguiente',
        ],
    enlace: `/registro?${mes}`,
  });

  return {
    periodo: d.periodo,
    pasos,
    listo: pasos.every((p) => p.estado === 'listo' || p.estado === 'aviso'),
    totalAPagar: sinFuente ? null : i.totalAPagar,
    fechaPago: i.fechaPago,
  };
}
