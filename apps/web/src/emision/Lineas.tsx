import { netoDesdeBruto } from '@emite-dte/shared';
import type { ReactNode } from 'react';
import { BuscadorProducto } from '../componentes';
import { pesos } from '../formato';
import type { Producto } from '../tipos';
import { leerNumero, lineaVacia, type LineaForm } from './modelo';

const redondear2 = (n: number) => Math.round(n * 100) / 100;

/** Línea del formulario desde un producto del catálogo, con el precio como se está escribiendo. */
export function lineaDesdeProducto(p: Producto, preciosConIva: boolean): LineaForm {
  const precio = preciosConIva && !p.exento ? redondear2(p.precioNeto * 1.19) : p.precioNeto;
  return {
    ...lineaVacia(),
    productoId: p.id,
    codigo: p.codigo,
    nombre: p.nombre,
    descripcion: p.descripcion ?? '',
    unidad: p.unidad,
    precio: String(precio).replace('.', ','),
    exento: p.exento,
  };
}

/** Cambia los precios escritos entre neto y con IVA (las líneas exentas no cambian). */
export function lineasConIva(lineas: LineaForm[], conIva: boolean): LineaForm[] {
  return lineas.map((l) => {
    const n = leerNumero(l.precio);
    if (l.exento || !Number.isFinite(n)) return l;
    const nuevo = conIva ? redondear2(n * 1.19) : netoDesdeBruto(n);
    return { ...l, precio: String(nuevo).replace('.', ',') };
  });
}

/**
 * Tabla de líneas de un documento (DTE o cotización): buscador del catálogo, una fila por línea
 * y «+ Línea libre». Los montos vienen calculados desde afuera con las reglas del SII.
 */
export function TablaLineas({
  lineas,
  montos,
  preciosConIva,
  exentoForzado = false,
  cambiarLinea,
  quitar,
  agregar,
  agregarProducto,
  extra,
  tituloPrecio,
  formatoMonto = pesos,
}: {
  lineas: LineaForm[];
  montos: Array<number | undefined>;
  preciosConIva: boolean;
  exentoForzado?: boolean;
  cambiarLinea: (clave: string, parcial: Partial<LineaForm>) => void;
  quitar: (clave: string) => void;
  agregar: () => void;
  agregarProducto: (p: Producto) => void;
  /** Lo que va a la derecha de «+ Línea libre» (el descuento global). */
  extra?: ReactNode;
  /** Encabezado de la columna de precio (una orden de compra: «Precio USD»). */
  tituloPrecio?: string;
  formatoMonto?: (n: number | undefined) => string;
}) {
  return (
    <>
      <BuscadorProducto alElegir={agregarProducto} />
      <div className="tabla-desplazable">
        <table className="lineas">
          <thead>
            <tr>
              <th>Código</th>
              <th>Nombre y descripción</th>
              <th className="num">Cant.</th>
              <th>Unidad</th>
              <th className="num">
                {tituloPrecio ?? (preciosConIva ? 'Precio c/IVA' : 'Precio neto')}
              </th>
              <th className="num">Desc. %</th>
              <th>Exento</th>
              <th className="num">Monto</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {lineas.map((l, i) => (
              <tr key={l.clave}>
                <td>
                  <input
                    className="corto"
                    value={l.codigo}
                    maxLength={35}
                    onChange={(e) =>
                      cambiarLinea(l.clave, { codigo: e.target.value, productoId: undefined })
                    }
                  />
                </td>
                <td>
                  <input
                    value={l.nombre}
                    maxLength={80}
                    placeholder="Nombre del producto o servicio"
                    onChange={(e) => cambiarLinea(l.clave, { nombre: e.target.value })}
                  />
                  <textarea
                    rows={1}
                    value={l.descripcion}
                    maxLength={1000}
                    placeholder="Descripción (opcional)"
                    onChange={(e) => cambiarLinea(l.clave, { descripcion: e.target.value })}
                  />
                </td>
                <td>
                  <input
                    className="num corto"
                    inputMode="decimal"
                    value={l.cantidad}
                    onChange={(e) => cambiarLinea(l.clave, { cantidad: e.target.value })}
                  />
                </td>
                <td>
                  <input
                    className="mini"
                    value={l.unidad}
                    maxLength={4}
                    onChange={(e) => cambiarLinea(l.clave, { unidad: e.target.value })}
                  />
                </td>
                <td>
                  <input
                    className="num"
                    inputMode="decimal"
                    value={l.precio}
                    onChange={(e) => cambiarLinea(l.clave, { precio: e.target.value })}
                  />
                </td>
                <td>
                  <input
                    className="num mini"
                    inputMode="decimal"
                    value={l.descuentoPct}
                    onChange={(e) => cambiarLinea(l.clave, { descuentoPct: e.target.value })}
                  />
                </td>
                <td className="centro">
                  <input
                    type="checkbox"
                    checked={l.exento || exentoForzado}
                    disabled={exentoForzado}
                    onChange={(e) => cambiarLinea(l.clave, { exento: e.target.checked })}
                  />
                </td>
                <td className="num">{formatoMonto(montos[i])}</td>
                <td>
                  <button
                    className="boton-icono"
                    aria-label={`Quitar línea ${i + 1}`}
                    onClick={() => quitar(l.clave)}
                  >
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="fila">
        <button onClick={agregar}>+ Línea libre</button>
        <span className="crece" />
        {extra}
      </div>
    </>
  );
}
