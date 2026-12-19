import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { get } from '../api';
import { Aviso, Cargando } from '../componentes';
import { ESTADOS_COTIZACION, fecha, pesos, rut } from '../formato';
import { useCarga, useDiferido, useEmisor, useSesion } from '../hooks';
import type { CotizacionListado, EstadoCotizacion, Pagina } from '../tipos';

type Orden = 'fecha' | 'numero' | 'total' | 'cliente' | 'vigencia';

const GRUPOS: Record<string, { texto: string; estados: string }> = {
  '': { texto: 'Todas (menos anuladas)', estados: '' },
  abiertas: { texto: 'Abiertas', estados: 'borrador,enviada,aceptada' },
  borrador: { texto: 'Borradores', estados: 'borrador' },
  enviada: { texto: 'Enviadas', estados: 'enviada' },
  aceptada: { texto: 'Aceptadas', estados: 'aceptada' },
  facturada: { texto: 'Facturadas', estados: 'facturada' },
  rechazada: { texto: 'Rechazadas o vencidas', estados: 'rechazada,vencida' },
  anulada: { texto: 'Anuladas', estados: 'anulada' },
};

export function EstadoCot({ estado }: { estado: EstadoCotizacion }) {
  const e = ESTADOS_COTIZACION[estado] ?? { texto: estado, clase: 'gris' };
  return <span className={`insignia ${e.clase}`}>{e.texto}</span>;
}

export function Cotizaciones() {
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
  const [mas, setMas] = useState<CotizacionListado[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);

  const estados = GRUPOS[filtro('estado')]?.estados ?? '';
  const ruta =
    `/cotizaciones?emisorId=${emisor.id}&limit=50&orden=${orden}&direccion=${direccion}` +
    (estados ? `&estado=${estados}` : '') +
    (diferido ? `&q=${encodeURIComponent(diferido)}` : '') +
    (filtro('desde') ? `&desde=${filtro('desde')}` : '') +
    (filtro('hasta') ? `&hasta=${filtro('hasta')}` : '');
  const lista = useCarga(async () => {
    const p = await get<Pagina<CotizacionListado>>(ruta);
    setMas([]);
    setCursor(p.next_cursor);
    return p.data;
  }, [ruta]);
  const filas = [...(lista.datos ?? []), ...mas];

  const cargarMas = async () => {
    if (!cursor) return;
    const p = await get<Pagina<CotizacionListado>>(`${ruta}&cursor=${cursor}`);
    setMas((m) => [...m, ...p.data]);
    setCursor(p.next_cursor);
  };

  const ordenarPor = (columna: Orden) => {
    const n = new URLSearchParams(params);
    if (orden === columna) n.set('direccion', direccion === 'asc' ? 'desc' : 'asc');
    else {
      n.set('orden', columna);
      n.set('direccion', columna === 'cliente' ? 'asc' : 'desc');
    }
    setParams(n, { replace: true });
  };
  const flecha = (c: Orden) => (orden === c ? (direccion === 'asc' ? ' ▲' : ' ▼') : '');

  return (
    <div className="pila ancha">
      <div className="titulo">
        <h1>Cotizaciones</h1>
        {emite && (
          <Link to="/cotizaciones/nueva" className="boton primario">
            + Nueva cotización
          </Link>
        )}
      </div>
      <div className="filtros">
        <input
          type="search"
          placeholder="Número, cliente o RUT…"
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
              <th className="ordenable" onClick={() => ordenarPor('cliente')}>
                Cliente{flecha('cliente')}
              </th>
              <th className="num ordenable" onClick={() => ordenarPor('total')}>
                Total{flecha('total')}
              </th>
              <th className="ordenable" onClick={() => ordenarPor('vigencia')}>
                Válida hasta{flecha('vigencia')}
              </th>
              <th>Estado</th>
              <th className="num" title="Documentos facturados desde la cotización">
                Docs.
              </th>
            </tr>
          </thead>
          <tbody>
            {filas.map((c) => (
              <tr key={c.id} className="clicable" onClick={() => navegar(`/cotizaciones/${c.id}`)}>
                <td className="num">{c.numeroExterno ?? c.numero}</td>
                <td>{fecha(c.fechaEmision)}</td>
                <td>
                  {c.receptorSnapshot.razonSocial}
                  <div className="tenue">{rut(c.receptorSnapshot.rut)}</div>
                </td>
                <td className="num">{pesos(c.montoTotal)}</td>
                <td className="tenue">{c.vigenteHasta ? fecha(c.vigenteHasta) : ''}</td>
                <td>
                  <EstadoCot estado={c.estado} />
                  {c.origen === 'externa' && (
                    <span className="insignia gris">{c.origenNombre ?? 'externa'}</span>
                  )}
                </td>
                <td className="num">{c.documentos || ''}</td>
              </tr>
            ))}
            {lista.datos && filas.length === 0 && (
              <tr>
                <td colSpan={7} className="tenue">
                  Sin cotizaciones{q ? ' que coincidan' : ''}.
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
