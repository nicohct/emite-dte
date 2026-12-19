import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { get } from '../api';
import { Aviso, Cargando } from '../componentes';
import { ESTADOS_ORDEN_COMPRA, fecha, monto, numero, rut } from '../formato';
import { useCarga, useDiferido, useEmisor, useSesion } from '../hooks';
import type {
  EstadoOrdenCompra,
  OrdenCompraListado,
  PaginaOrdenesCompra,
  ProveedorSnapshot,
} from '../tipos';

type Orden = 'fecha' | 'numero' | 'total' | 'proveedor' | 'entrega';

const GRUPOS: Record<string, { texto: string; estados: string }> = {
  '': { texto: 'Todas (menos anuladas)', estados: '' },
  abiertas: { texto: 'Por recibir', estados: 'borrador,enviada,confirmada,recibida_parcial' },
  borrador: { texto: 'Borradores', estados: 'borrador' },
  enviada: { texto: 'Enviadas o confirmadas', estados: 'enviada,confirmada' },
  recibida_parcial: { texto: 'Recibidas en parte', estados: 'recibida_parcial' },
  recibida: { texto: 'Recibidas o cerradas', estados: 'recibida,cerrada' },
  anulada: { texto: 'Anuladas', estados: 'anulada' },
};

const MONEDAS = ['CLP', 'USD', 'EUR', 'CNY'];

export function EstadoOc({ estado }: { estado: EstadoOrdenCompra }) {
  const e = ESTADOS_ORDEN_COMPRA[estado] ?? { texto: estado, clase: 'gris' };
  return <span className={`insignia ${e.clase}`}>{e.texto}</span>;
}

/** RUT con puntos o, en un proveedor extranjero, su identificación tributaria. */
export function idProveedor(p: Pick<ProveedorSnapshot, 'rut' | 'idExtranjero'>): string {
  return p.rut ? rut(p.rut) : (p.idExtranjero ?? '');
}

export function OrdenesCompra() {
  const { emisor } = useEmisor();
  const emite = useSesion().puede('dte:emitir');
  const navegar = useNavigate();
  const [params, setParams] = useSearchParams();
  const filtro = (k: string) => params.get(k) ?? '';
  const poner = (k: string, v: string) => {
    const n = new URLSearchParams(params);
    if (v) n.set(k, v);
    else n.delete(k);
    setParams(n, { replace: true });
  };
  const [q, setQ] = useState(filtro('q'));
  const diferido = useDiferido(q);
  const orden = (filtro('orden') || 'fecha') as Orden;
  const direccion = filtro('direccion') || 'desc';
  const [mas, setMas] = useState<OrdenCompraListado[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);

  const estados = GRUPOS[filtro('estado')]?.estados ?? '';
  const consulta =
    `emisorId=${emisor.id}&orden=${orden}&direccion=${direccion}` +
    (estados ? `&estado=${estados}` : '') +
    (filtro('moneda') ? `&moneda=${filtro('moneda')}` : '') +
    (diferido ? `&q=${encodeURIComponent(diferido)}` : '') +
    (filtro('desde') ? `&desde=${filtro('desde')}` : '') +
    (filtro('hasta') ? `&hasta=${filtro('hasta')}` : '');
  const ruta = `/ordenes-compra?${consulta}&limit=50`;
  const lista = useCarga(async () => {
    const p = await get<PaginaOrdenesCompra>(ruta);
    setMas([]);
    setCursor(p.next_cursor);
    return p;
  }, [ruta]);
  const filas = [...(lista.datos?.data ?? []), ...mas];

  const cargarMas = async () => {
    if (!cursor) return;
    const p = await get<PaginaOrdenesCompra>(`${ruta}&cursor=${cursor}`);
    setMas((m) => [...m, ...p.data]);
    setCursor(p.next_cursor);
  };

  const ordenarPor = (columna: Orden) => {
    const n = new URLSearchParams(params);
    if (orden === columna) n.set('direccion', direccion === 'asc' ? 'desc' : 'asc');
    else {
      n.set('orden', columna);
      n.set('direccion', columna === 'proveedor' || columna === 'entrega' ? 'asc' : 'desc');
    }
    setParams(n, { replace: true });
  };
  const flecha = (c: Orden) => (orden === c ? (direccion === 'asc' ? ' ▲' : ' ▼') : '');

  return (
    <div className="pila ancha">
      <div className="titulo">
        <h1>Órdenes de compra</h1>
        <div className="acciones">
          <a
            className="boton"
            href={`/api/v1/ordenes-compra/exportar?${consulta}`}
            download="ordenes-compra.csv"
          >
            Exportar CSV
          </a>
          {emite && (
            <Link to="/ordenes-compra/nueva" className="boton primario">
              + Nueva orden
            </Link>
          )}
        </div>
      </div>
      <p className="tenue">
        Pedidos a proveedores, nacionales o del extranjero: se envían en PDF, se registra lo que
        llega y se vinculan con la factura del proveedor en Recibidos (sola, si la factura cita la
        orden con la referencia 801).
      </p>
      <div className="filtros">
        <input
          type="search"
          placeholder="Número, proveedor o RUT…"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            poner('q', e.target.value);
          }}
        />
        <select
          value={filtro('estado')}
          onChange={(e) => poner('estado', e.target.value)}
          aria-label="Estado"
        >
          {Object.entries(GRUPOS).map(([k, v]) => (
            <option key={k} value={k}>
              {v.texto}
            </option>
          ))}
        </select>
        <select
          value={filtro('moneda')}
          onChange={(e) => poner('moneda', e.target.value)}
          aria-label="Moneda"
        >
          <option value="">Todas las monedas</option>
          {MONEDAS.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <label>
          Desde{' '}
          <input
            type="date"
            value={filtro('desde')}
            onChange={(e) => poner('desde', e.target.value)}
          />
        </label>
        <label>
          Hasta{' '}
          <input
            type="date"
            value={filtro('hasta')}
            onChange={(e) => poner('hasta', e.target.value)}
          />
        </label>
      </div>
      {lista.datos && lista.datos.totales.length > 0 && (
        <div className="barra-totales">
          {lista.datos.totales.map((t) => (
            <span key={t.moneda}>
              <strong>{numero(t.cantidad)}</strong> en {t.moneda} · Total{' '}
              <strong>{monto(t.total, t.moneda)}</strong>
              {t.iva > 0 && <span className="tenue"> (IVA {monto(t.iva, t.moneda)})</span>}
            </span>
          ))}
        </div>
      )}
      <Aviso>{lista.error}</Aviso>
      {lista.cargando && !lista.datos && <Cargando />}
      <div className="tabla-desplazable">
        <table>
          <thead>
            <tr>
              <th className="num ordenable" onClick={() => ordenarPor('numero')}>
                N°{flecha('numero')}
              </th>
              <th className="ordenable" onClick={() => ordenarPor('fecha')}>
                Fecha{flecha('fecha')}
              </th>
              <th className="ordenable" onClick={() => ordenarPor('proveedor')}>
                Proveedor{flecha('proveedor')}
              </th>
              <th className="num ordenable" onClick={() => ordenarPor('total')}>
                Total{flecha('total')}
              </th>
              <th className="ordenable" onClick={() => ordenarPor('entrega')}>
                Entrega{flecha('entrega')}
              </th>
              <th>Estado</th>
              <th className="num" title="Lo recibido de lo pedido">
                Recibido
              </th>
              <th className="num" title="Facturas del proveedor vinculadas">
                Fact.
              </th>
            </tr>
          </thead>
          <tbody>
            {filas.map((o) => (
              <tr
                key={o.id}
                className="clicable"
                onClick={() => navegar(`/ordenes-compra/${o.id}`)}
              >
                <td className="num">{o.numero}</td>
                <td>{fecha(o.fechaEmision)}</td>
                <td>
                  {o.proveedorSnapshot.razonSocial}
                  <div className="tenue">{idProveedor(o.proveedorSnapshot)}</div>
                </td>
                <td className="num">{monto(o.montoTotal, o.moneda)}</td>
                <td className="tenue">{o.fechaEntrega ? fecha(o.fechaEntrega) : ''}</td>
                <td>
                  <EstadoOc estado={o.estado} />
                </td>
                <td className="num tenue">
                  {o.avanceRecepcion > 0 ? `${Math.round(o.avanceRecepcion * 100)} %` : ''}
                </td>
                <td className="num">{o.facturas || ''}</td>
              </tr>
            ))}
            {lista.datos && filas.length === 0 && (
              <tr>
                <td colSpan={8} className="tenue">
                  Sin órdenes de compra{q ? ' que coincidan' : ''}.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {cursor && <button onClick={() => void cargarMas()}>Cargar más</button>}
    </div>
  );
}
