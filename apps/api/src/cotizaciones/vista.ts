import type { Cotizacion, CotizacionItem, Emisor } from '@emite-dte/database';
import { formatearRut } from '@emite-dte/shared';
import { numeroALetras } from '../documentos/numero-a-letras';
import { cantidad, fechaCorta, fechaLarga, pesos, type VistaDte } from '../documentos/vista-dte';

/** Lo que la plantilla necesita además de la vista: no es un DTE. */
export interface ContextoCotizacion {
  condiciones?: string;
  /** «Válida hasta 30-11-2026», o nada. */
  vigencia?: string;
}

const FORMAS_PAGO: Record<number, string> = { 1: 'Contado', 2: 'Crédito', 3: 'Sin costo' };

function iso(fecha: Date): string {
  return fecha.toISOString().slice(0, 10);
}

function texto(valor: unknown): string | undefined {
  if (valor === undefined || valor === null || valor === '') return undefined;
  return String(valor);
}

/**
 * Vista para imprimir una cotización con la misma plantilla que los DTE: mismo encabezado, mismo
 * detalle y los mismos totales; sin recuadro del SII, timbre ni acuse (eso lo decide la plantilla
 * con `cotizacion`).
 */
export function vistaDesdeCotizacion(
  c: Cotizacion & { items: CotizacionItem[] },
  emisor: Emisor,
): { vista: VistaDte; cotizacion: ContextoCotizacion } {
  const receptor = c.receptorSnapshot as Record<string, unknown>;
  const total = Number(c.montoTotal);
  const vigente = c.vigenteHasta ? fechaCorta(iso(c.vigenteHasta)) : undefined;
  const vista: VistaDte = {
    tipo: 0,
    titulo: 'COTIZACIÓN',
    folio: c.numeroExterno ?? c.numero,
    fechaEmision: fechaCorta(iso(c.fechaEmision)),
    fechaEmisionLarga: fechaLarga(iso(c.fechaEmision)),
    fechaVencimiento: vigente,
    formaPago: c.formaPago ? FORMAS_PAGO[c.formaPago] : undefined,
    esGuia: false,
    esNota: false,
    emisor: {
      rut: emisor.rut,
      rutConPuntos: formatearRut(emisor.rut, true),
      razonSocial: emisor.razonSocial,
      giro: emisor.giro,
      direccion: emisor.direccion,
      comuna: emisor.comuna,
      ciudad: emisor.ciudad,
      telefono: emisor.telefono ?? undefined,
      correo: emisor.email ?? undefined,
    },
    receptor: {
      rut: String(receptor.rut ?? ''),
      rutConPuntos: formatearRut(String(receptor.rut ?? ''), true),
      razonSocial: String(receptor.razonSocial ?? ''),
      giro: texto(receptor.giro),
      direccion: texto(receptor.direccion),
      comuna: texto(receptor.comuna),
      ciudad: texto(receptor.ciudad),
      contacto: texto(receptor.contacto),
      correo: texto(receptor.correo),
    },
    items: c.items
      .slice()
      .sort((a, b) => a.nroLinea - b.nroLinea)
      .map((i) => {
        const bruto = Number(i.precioUnitario) * Number(i.cantidad);
        const descuento = i.descuentoMonto === null ? 0 : Number(i.descuentoMonto);
        return {
          nroLinea: i.nroLinea,
          codigo: i.codigo ?? undefined,
          nombre: i.nombre,
          descripcion: i.descripcion ?? undefined,
          cantidad: cantidad(Number(i.cantidad)),
          unidad: i.unidad ?? undefined,
          precioUnitario: pesos(Number(i.precioUnitario)),
          descuento: descuento > 0 ? pesos(descuento) : undefined,
          descuentoPct:
            i.descuentoPct !== null
              ? `${new Intl.NumberFormat('es-CL', { maximumFractionDigits: 1 }).format(Number(i.descuentoPct))}%`
              : descuento > 0 && bruto > 0
                ? `${new Intl.NumberFormat('es-CL', { maximumFractionDigits: 1 }).format((descuento * 100) / bruto)}%`
                : undefined,
          monto: pesos(Number(i.monto)),
          exento: i.exento,
        };
      }),
    referencias: [],
    totales: {
      neto: Number(c.montoNeto) > 0 ? pesos(Number(c.montoNeto)) : undefined,
      exento: Number(c.montoExento) > 0 ? pesos(Number(c.montoExento)) : undefined,
      tasaIva: Number(c.montoNeto) > 0 ? `${Number(c.tasaIva)}%` : undefined,
      iva: Number(c.montoNeto) > 0 ? pesos(Number(c.iva)) : undefined,
      total: pesos(total),
      totalNumero: total,
      totalEnLetras: `${numeroALetras(total)} pesos`,
    },
    descuentoGlobal:
      c.descuentoGlobalPct !== null && Number(c.descuentoGlobalPct) > 0
        ? { glosa: 'Descuento', valor: `${Number(c.descuentoGlobalPct)}%` }
        : undefined,
    ted: '',
  };
  return {
    vista,
    cotizacion: {
      condiciones: c.condiciones ?? undefined,
      vigencia: vigente ? `Válida hasta el ${vigente}` : undefined,
    },
  };
}
