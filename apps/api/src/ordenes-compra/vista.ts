import type { Emisor, OrdenCompra, OrdenCompraItem } from '@emite-dte/database';
import { formatearRut } from '@emite-dte/shared';
import { numeroALetras } from '../documentos/numero-a-letras';
import type { ContextoComercial } from '../documentos/plantillas';
import { cantidad, fechaCorta, fechaLarga, pesos, type VistaDte } from '../documentos/vista-dte';
import type { ProveedorSnapshot } from './ordenes-compra.service';

/** Clave de la plantilla de las órdenes de compra: el código del SII para la OC (ADR-026). */
export const TIPO_ORDEN_COMPRA = 801;

const FORMAS_PAGO: Record<number, string> = { 1: 'Contado', 2: 'Crédito', 3: 'Sin costo' };

function iso(fecha: Date): string {
  return fecha.toISOString().slice(0, 10);
}

/** «$ 13.800» en pesos; «USD 1.234,56» en otra moneda. */
export function monto(valor: number, moneda: string): string {
  if (moneda === 'CLP') return pesos(valor);
  return `${moneda} ${valor.toLocaleString('es-CL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Precio unitario: en otra moneda admite más decimales que el monto (0,0125 por unidad). */
function precio(valor: number, moneda: string): string {
  if (moneda === 'CLP') return pesos(valor);
  return `${moneda} ${valor.toLocaleString('es-CL', { minimumFractionDigits: 2, maximumFractionDigits: 6 })}`;
}

function enLetras(total: number, moneda: string): string {
  if (moneda === 'CLP') return `${numeroALetras(Math.round(total))} pesos`;
  const entero = Math.floor(total);
  const centavos = Math.round((total - entero) * 100);
  return `${numeroALetras(entero)} ${moneda} con ${String(centavos).padStart(2, '0')}/100`;
}

/**
 * Vista para imprimir una orden de compra con la misma plantilla que los DTE: el receptor es el
 * proveedor; sin recuadro del SII, timbre ni acuse; con moneda, incoterm y entrega.
 */
export function vistaDesdeOrdenCompra(
  o: OrdenCompra & { items: OrdenCompraItem[] },
  emisor: Emisor,
): { vista: VistaDte; comercial: ContextoComercial } {
  const p = o.proveedorSnapshot as unknown as ProveedorSnapshot;
  const total = Number(o.montoTotal);
  const entrega = o.fechaEntrega ? fechaCorta(iso(o.fechaEntrega)) : undefined;
  const vista: VistaDte = {
    tipo: TIPO_ORDEN_COMPRA,
    titulo: 'ORDEN DE COMPRA',
    folio: o.numero,
    fechaEmision: fechaCorta(iso(o.fechaEmision)),
    fechaEmisionLarga: fechaLarga(iso(o.fechaEmision)),
    fechaVencimiento: entrega,
    formaPago: o.formaPago ? FORMAS_PAGO[o.formaPago] : undefined,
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
      rut: p.rut ?? p.idExtranjero ?? '',
      rutConPuntos: p.rut ? formatearRut(p.rut, true) : (p.idExtranjero ?? ''),
      razonSocial: p.razonSocial,
      giro: p.giro,
      direccion: p.direccion,
      comuna: p.comuna,
      ciudad: p.ciudad,
      contacto: p.contacto,
      correo: p.correo,
    },
    items: o.items
      .slice()
      .sort((a, b) => a.nroLinea - b.nroLinea)
      .map((i) => ({
        nroLinea: i.nroLinea,
        codigo: i.codigo ?? undefined,
        nombre: i.nombre,
        descripcion: i.descripcion ?? undefined,
        cantidad: cantidad(Number(i.cantidad)),
        unidad: i.unidad ?? undefined,
        precioUnitario: precio(Number(i.precioUnitario), o.moneda),
        descuento:
          i.descuentoMonto !== null && Number(i.descuentoMonto) > 0
            ? monto(Number(i.descuentoMonto), o.moneda)
            : undefined,
        descuentoPct:
          i.descuentoPct !== null
            ? `${new Intl.NumberFormat('es-CL', { maximumFractionDigits: 1 }).format(Number(i.descuentoPct))}%`
            : undefined,
        monto: monto(Number(i.monto), o.moneda),
        exento: i.exento,
      })),
    referencias: [],
    totales: {
      neto: Number(o.montoNeto) > 0 ? monto(Number(o.montoNeto), o.moneda) : undefined,
      exento: Number(o.montoExento) > 0 ? monto(Number(o.montoExento), o.moneda) : undefined,
      tasaIva: Number(o.iva) > 0 ? `${Number(o.tasaIva)}%` : undefined,
      iva: Number(o.iva) > 0 ? monto(Number(o.iva), o.moneda) : undefined,
      total: monto(total, o.moneda),
      totalNumero: total,
      totalEnLetras: enLetras(total, o.moneda),
    },
    descuentoGlobal:
      o.descuentoGlobalPct !== null && Number(o.descuentoGlobalPct) > 0
        ? { glosa: 'Descuento', valor: `${Number(o.descuentoGlobalPct)}%` }
        : undefined,
    ted: '',
  };
  const datos = [
    ...(o.moneda !== 'CLP' ? [{ etiqueta: 'Moneda', valor: o.moneda }] : []),
    ...(o.incoterm ? [{ etiqueta: 'Incoterm', valor: o.incoterm }] : []),
    ...(o.lugarEntrega ? [{ etiqueta: 'Lugar de entrega', valor: o.lugarEntrega }] : []),
  ];
  const moneda = o.moneda === 'CLP' ? 'pesos chilenos' : o.moneda;
  return {
    vista,
    comercial: {
      recuadro: entrega ? `Entrega: ${entrega}` : undefined,
      datos,
      condiciones: o.condiciones ?? undefined,
      leyenda: `Orden de compra: no es un documento tributario. Montos en ${moneda}${o.moneda === 'CLP' ? '' : ', sin IVA'}. Cite este número en su factura (referencia 801).`,
      etiquetas: {
        receptor: 'Proveedor',
        rut: p.rut ? 'R.U.T.' : 'Id. tributario',
        vencimiento: 'Entrega',
      },
    },
  };
}
