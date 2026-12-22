import { ClipboardList, Download, Plus } from 'lucide-react';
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
import { Boton } from '../ui/boton';
import { CabeceraPagina } from '../ui/cabecera';
import { Entrada } from '../ui/campo';
import { Insignia, tonoDeClase } from '../ui/insignia';
import { TablaDatos, type ColumnaTabla } from '../ui/tabla-datos';
import { EstadoVacio } from '../ui/vacio';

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
  return <Insignia tono={tonoDeClase(e.clase)}>{e.texto}</Insignia>;
}

/** RUT con puntos o, en un proveedor extranjero, su identificación tributaria. */
export function idProveedor(p: Pick<ProveedorSnapshot, 'rut' | 'idExtranjero'>): string {
  return p.rut ? rut(p.rut) : (p.idExtranjero ?? '');
}

export function OrdenesCompra() {
  const { emisor } = useEmisor();
  const emite = useSesion().tiene('compras:crear');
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

  const ordenarPor = (columna: string) => {
    const n = new URLSearchParams(params);
    if (orden === columna) n.set('direccion', direccion === 'asc' ? 'desc' : 'asc');
    else {
      n.set('orden', columna);
      n.set('direccion', columna === 'proveedor' || columna === 'entrega' ? 'asc' : 'desc');
    }
    setParams(n, { replace: true });
  };

  const columnas: ColumnaTabla<OrdenCompraListado>[] = [
    {
      clave: 'numero',
      titulo: 'N°',
      orden: 'numero',
      numero: true,
      fija: true,
      celda: (o) => o.numero,
    },
    { clave: 'fecha', titulo: 'Fecha', orden: 'fecha', celda: (o) => fecha(o.fechaEmision) },
    {
      clave: 'proveedor',
      titulo: 'Proveedor',
      orden: 'proveedor',
      principal: true,
      celda: (o) => (
        <div className="grid">
          <span>{o.proveedorSnapshot.razonSocial}</span>
          <span className="text-xs text-muted-foreground">{idProveedor(o.proveedorSnapshot)}</span>
        </div>
      ),
    },
    {
      clave: 'total',
      titulo: 'Total',
      orden: 'total',
      numero: true,
      celda: (o) => monto(o.montoTotal, o.moneda),
    },
    {
      clave: 'entrega',
      titulo: 'Entrega',
      orden: 'entrega',
      celda: (o) => (o.fechaEntrega ? fecha(o.fechaEntrega) : ''),
    },
    { clave: 'estado', titulo: 'Estado', fija: true, celda: (o) => <EstadoOc estado={o.estado} /> },
    {
      clave: 'recibido',
      titulo: 'Recibido',
      numero: true,
      celda: (o) => (o.avanceRecepcion > 0 ? `${Math.round(o.avanceRecepcion * 100)} %` : ''),
    },
    { clave: 'facturas', titulo: 'Fact.', numero: true, celda: (o) => o.facturas || '' },
  ];
  const claseSelect = 'h-9 rounded-md border border-input bg-background px-2 text-sm';

  return (
    <div className="ui mx-auto grid w-full gap-4">
      <CabeceraPagina
        titulo="Órdenes de compra"
        descripcion="Pedidos a proveedores, nacionales o del extranjero: se envían en PDF, se registra lo que llega y se vinculan con la factura del proveedor en Recibidos (sola, si la factura cita la orden con la referencia 801)."
        acciones={
          <>
            <Boton asChild>
              <a href={`/api/v1/ordenes-compra/exportar?${consulta}`} download="ordenes-compra.csv">
                <Download aria-hidden />
                Exportar CSV
              </a>
            </Boton>
            {emite && (
              <Boton asChild variante="primario">
                <Link to="/ordenes-compra/nueva">
                  <Plus aria-hidden />
                  Nueva orden
                </Link>
              </Boton>
            )}
          </>
        }
      />
      {lista.datos && lista.datos.totales.length > 0 && (
        <div className="flex flex-wrap gap-x-6 gap-y-1 rounded-lg border bg-card px-4 py-2 text-sm">
          {lista.datos.totales.map((t) => (
            <span key={t.moneda}>
              <strong>{numero(t.cantidad)}</strong> en {t.moneda} · Total{' '}
              <strong>{monto(t.total, t.moneda)}</strong>
              {t.iva > 0 && (
                <span className="text-muted-foreground"> (IVA {monto(t.iva, t.moneda)})</span>
              )}
            </span>
          ))}
        </div>
      )}
      <Aviso>{lista.error}</Aviso>
      {lista.cargando && !lista.datos && <Cargando />}
      <TablaDatos
        clave="ordenes-compra"
        columnas={columnas}
        filas={filas}
        idDe={(o) => o.id}
        etiquetaDe={(o) => `orden de compra ${o.numero}`}
        orden={orden}
        direccion={direccion as 'asc' | 'desc'}
        alOrdenar={ordenarPor}
        alAbrirFila={(o) => navegar(`/ordenes-compra/${o.id}`)}
        cargando={lista.cargando}
        filtros={
          <>
            <Entrada
              type="search"
              className="max-w-xs"
              aria-label="Buscar"
              placeholder="Número, proveedor o RUT…"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                poner('q', e.target.value);
              }}
            />
            <select
              aria-label="Estado"
              className={claseSelect}
              value={filtro('estado')}
              onChange={(e) => poner('estado', e.target.value)}
            >
              {Object.entries(GRUPOS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.texto}
                </option>
              ))}
            </select>
            <select
              aria-label="Moneda"
              className={claseSelect}
              value={filtro('moneda')}
              onChange={(e) => poner('moneda', e.target.value)}
            >
              <option value="">Todas las monedas</option>
              {MONEDAS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-2 text-sm">
              Desde
              <Entrada
                type="date"
                className="w-auto"
                value={filtro('desde')}
                onChange={(e) => poner('desde', e.target.value)}
              />
            </label>
            <label className="flex items-center gap-2 text-sm">
              Hasta
              <Entrada
                type="date"
                className="w-auto"
                value={filtro('hasta')}
                onChange={(e) => poner('hasta', e.target.value)}
              />
            </label>
          </>
        }
        vacio={
          lista.datos && (
            <EstadoVacio
              icono={ClipboardList}
              titulo={q ? 'Sin órdenes que coincidan' : 'Aún no hay órdenes de compra'}
              descripcion={q ? 'Pruebe con otro número, proveedor o RUT.' : undefined}
            />
          )
        }
        pie={
          cursor && (
            <Boton className="justify-self-start" onClick={() => void cargarMas()}>
              Cargar más
            </Boton>
          )
        }
      />
    </div>
  );
}
