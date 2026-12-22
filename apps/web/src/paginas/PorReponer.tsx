import { ArrowLeft, ShoppingCart } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { get, mensajeDeError, post } from '../api';
import { Aviso, Cargando } from '../componentes';
import { fecha, monto, numero } from '../formato';
import { useCarga, useEmisor, useSesion } from '../hooks';
import type { ProductoPorReponer } from '../tipos';
import { Boton } from '../ui/boton';
import { CabeceraPagina } from '../ui/cabecera';
import {
  Tarjeta,
  TarjetaCabecera,
  TarjetaContenido,
  TarjetaDescripcion,
  TarjetaTitulo,
} from '../ui/tarjeta';

/**
 * Productos con stock igual o bajo su mínimo, agrupados por proveedor preferido, con la compra
 * sugerida (hasta el doble del mínimo, descontando lo que viene en órdenes abiertas). Un clic crea
 * la orden de compra en borrador para revisarla antes de enviarla.
 */
export function PorReponer() {
  const { emisor } = useEmisor();
  const crea = useSesion().tiene('compras:crear');
  const navegar = useNavigate();
  const lista = useCarga(
    () => get<ProductoPorReponer[]>(`/inventario/por-reponer?emisorId=${emisor.id}`),
    [emisor.id],
  );
  const [error, setError] = useState<string | null>(null);
  const [creando, setCreando] = useState<string | null>(null);

  const grupos = new Map<
    string,
    { proveedor: ProductoPorReponer['proveedor']; filas: ProductoPorReponer[] }
  >();
  for (const p of lista.datos ?? []) {
    const clave = p.proveedor?.id ?? '';
    const g = grupos.get(clave) ?? { proveedor: p.proveedor, filas: [] };
    g.filas.push(p);
    grupos.set(clave, g);
  }

  const crearOrden = async (proveedorId: string, filas: ProductoPorReponer[]) => {
    setCreando(proveedorId);
    setError(null);
    try {
      const conPrecio = filas.filter((f) => f.ultimoPrecio?.proveedorId === proveedorId);
      // La moneda de los últimos precios a este proveedor, si todos coinciden; si no, pesos.
      const monedas = [...new Set(conPrecio.map((f) => f.ultimoPrecio!.moneda))];
      const moneda = monedas.length === 1 ? monedas[0]! : 'CLP';
      const oc = await post<{ id: string }>('/ordenes-compra', {
        emisorId: emisor.id,
        proveedorId,
        moneda,
        items: filas
          .filter((f) => f.sugerido > 0)
          .map((f) => ({
            productoId: f.id,
            cantidad: f.sugerido,
            precioUnitario:
              f.ultimoPrecio?.proveedorId === proveedorId && f.ultimoPrecio.moneda === moneda
                ? f.ultimoPrecio.precioUnitario
                : 0,
          })),
        observaciones: 'Creada desde «Por reponer»',
      });
      navegar(`/ordenes-compra/${oc.id}/editar`);
    } catch (e) {
      setError(mensajeDeError(e));
      setCreando(null);
    }
  };

  return (
    <div className="ui mx-auto grid w-full gap-4">
      <CabeceraPagina
        titulo="Por reponer"
        descripcion="Productos que llevan inventario con stock igual o bajo el mínimo de su ficha. La cantidad sugerida lleva el stock al doble del mínimo, descontando lo que falta recibir de órdenes de compra abiertas. La orden se crea en borrador con el último precio pagado a ese proveedor: revísela antes de enviarla."
        acciones={
          <Boton asChild variante="fantasma">
            <Link to="/inventario">
              <ArrowLeft aria-hidden />
              Inventario
            </Link>
          </Boton>
        }
      />
      <Aviso>{error ?? lista.error}</Aviso>
      {lista.cargando && !lista.datos && <Cargando />}
      {lista.datos && lista.datos.length === 0 && (
        <Aviso tipo="ok">
          Nada por reponer. Para que un producto aparezca aquí, indique su stock mínimo en la ficha.
        </Aviso>
      )}
      {[...grupos.entries()].map(([clave, g]) => (
        <Tarjeta key={clave || 'sin'}>
          <TarjetaCabecera className="flex flex-row flex-wrap items-start justify-between gap-3">
            <div className="grid gap-1">
              <TarjetaTitulo>
                {g.proveedor ? g.proveedor.razonSocial : 'Sin proveedor preferido'}
              </TarjetaTitulo>
              {!g.proveedor && (
                <TarjetaDescripcion>
                  Indique el proveedor preferido en la ficha de cada producto para armar la orden
                  con un clic.
                </TarjetaDescripcion>
              )}
            </div>
            {crea && g.proveedor && g.filas.some((f) => f.sugerido > 0) && (
              <Boton
                variante="primario"
                disabled={creando !== null}
                onClick={() => void crearOrden(g.proveedor!.id, g.filas)}
              >
                <ShoppingCart aria-hidden />
                {creando === g.proveedor.id ? 'Creando…' : 'Crear orden de compra'}
              </Boton>
            )}
          </TarjetaCabecera>
          <TarjetaContenido>
            <div className="tabla-desplazable">
              <table>
                <thead>
                  <tr>
                    <th>Producto</th>
                    <th className="num">Stock</th>
                    <th className="num">Mínimo</th>
                    <th className="num">Viene</th>
                    <th className="num">Sugerido</th>
                    <th>Último precio</th>
                  </tr>
                </thead>
                <tbody>
                  {g.filas.map((f) => (
                    <tr key={f.id}>
                      <td>
                        <Link to={`/inventario/${f.id}`}>{f.nombre}</Link>
                        <div className="tenue mono">{f.codigo}</div>
                      </td>
                      <td className={`num ${f.stock < 0 ? 'error' : ''}`}>
                        {numero(f.stock)} {f.unidad}
                      </td>
                      <td className="num">{numero(f.stockMinimo)}</td>
                      <td className="num tenue">{f.enCamino > 0 ? numero(f.enCamino) : ''}</td>
                      <td className="num">
                        <strong>{numero(f.sugerido)}</strong>
                      </td>
                      <td className="tenue">
                        {f.ultimoPrecio
                          ? `${monto(f.ultimoPrecio.precioUnitario, f.ultimoPrecio.moneda)} · ${f.ultimoPrecio.proveedor} · ${fecha(f.ultimoPrecio.fecha)}`
                          : 'Sin compras registradas'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </TarjetaContenido>
        </Tarjeta>
      ))}
    </div>
  );
}
