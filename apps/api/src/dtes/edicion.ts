import type { DteItem, DteReferencia } from '@emite-dte/database';
import type { DatosDte, DatosEdicion, DatosTransporteEntrada } from './dtes.schemas';

type Fecha = string;

/** Lo que el borrador tiene hoy, en la forma de entrada de `POST /dtes`. */
export interface BorradorActual {
  tipoDte: number;
  fechaEmision: Date;
  fechaVencimiento: Date | null;
  formaPago: number;
  descuentoGlobalPct: { toString(): string } | null;
  indTraslado: number | null;
  tipoDespacho: number | null;
  transporte: unknown;
  observaciones: string | null;
  items: DteItem[];
  referencias: DteReferencia[];
}

export interface PlanEdicion {
  tipoDte: number;
  fechaEmision: Fecha;
  fechaVencimiento: Fecha | null;
  formaPago: number;
  descuentoGlobalPorcentaje: number | undefined;
  guia: { indTraslado: number; tipoDespacho?: number } | null;
  transporte: DatosTransporteEntrada | null;
  observaciones: string | null;
  items: DatosDte['items'];
  referencias: NonNullable<DatosDte['referencias']>;
  /** Campos que la petición trae, para el evento `editado`. */
  campos: string[];
}

const dia = (d: Date): Fecha => d.toISOString().slice(0, 10);

/**
 * Funde un borrador con un PATCH: lo que viene reemplaza, lo que no viene se conserva y `null`
 * limpia. Las líneas conservadas vuelven a pasar por el cálculo de totales, igual que las nuevas.
 */
export function planEdicion(actual: BorradorActual, datos: DatosEdicion): PlanEdicion {
  const conservar = <T>(nuevo: T | null | undefined, anterior: T | null): T | null =>
    nuevo === undefined ? anterior : nuevo;
  const guiaActual = actual.indTraslado
    ? {
        indTraslado: actual.indTraslado,
        ...(actual.tipoDespacho ? { tipoDespacho: actual.tipoDespacho } : {}),
      }
    : null;
  const descuentoActual =
    actual.descuentoGlobalPct === null ? null : Number(actual.descuentoGlobalPct.toString());
  return {
    tipoDte: datos.tipoDte ?? actual.tipoDte,
    fechaEmision: datos.fechaEmision ?? dia(actual.fechaEmision),
    fechaVencimiento: conservar(
      datos.fechaVencimiento,
      actual.fechaVencimiento ? dia(actual.fechaVencimiento) : null,
    ),
    formaPago: datos.formaPago ?? actual.formaPago,
    descuentoGlobalPorcentaje:
      conservar(datos.descuentoGlobalPorcentaje, descuentoActual) || undefined,
    guia: conservar(datos.guia, guiaActual),
    transporte: conservar(
      datos.transporte,
      (actual.transporte ?? null) as DatosTransporteEntrada | null,
    ),
    observaciones: conservar(datos.observaciones, actual.observaciones),
    items:
      datos.items ??
      actual.items.map((i) => ({
        ...(i.productoId ? { productoId: i.productoId } : {}),
        ...(i.codigo ? { codigo: i.codigo } : {}),
        nombre: i.nombre,
        ...(i.descripcion ? { descripcion: i.descripcion } : {}),
        cantidad: Number(i.cantidad),
        ...(i.unidad ? { unidad: i.unidad } : {}),
        precioUnitario: Number(i.precioUnitario),
        ...(i.descuentoPct !== null ? { descuentoPorcentaje: Number(i.descuentoPct) } : {}),
        ...(i.descuentoPct === null && i.descuentoMonto !== null
          ? { descuentoMonto: Number(i.descuentoMonto) }
          : {}),
        exento: i.exento,
      })),
    referencias:
      datos.referencias ??
      actual.referencias.map((r) => ({
        tipoDocumento: r.tipoDocRef,
        folio: r.folioRef,
        fecha: dia(r.fechaRef),
        ...(r.codigoRef ? { codigo: r.codigoRef as 1 | 2 | 3 } : {}),
        ...(r.razon ? { razon: r.razon } : {}),
      })),
    campos: Object.keys(datos).filter((c) => c !== 'emisorId'),
  };
}
