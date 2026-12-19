import { useEffect, useState, type ReactNode } from 'react';
import { get } from './api';
import { numero, pesos } from './formato';
import { useCarga } from './hooks';

/** Columna de un listado: clave estable, título y, si se puede ordenar por ella, el `orden` de la API. */
export interface Columna {
  clave: string;
  titulo: string;
  orden?: string;
  num?: boolean;
  /** Siempre visible (no sale en el selector). */
  fija?: boolean;
}

/** Encabezado clicable: ▲ o ▼ en la columna activa. */
export function Th({
  columna,
  orden,
  direccion,
  alOrdenar,
}: {
  columna: Columna;
  orden: string;
  direccion: 'asc' | 'desc';
  alOrdenar: (orden: string) => void;
}) {
  const activa = columna.orden !== undefined && columna.orden === orden;
  const clases = [columna.num ? 'num' : '', columna.orden ? 'ordenable' : ''].join(' ').trim();
  return (
    <th
      className={clases || undefined}
      onClick={columna.orden ? () => alOrdenar(columna.orden!) : undefined}
      aria-sort={activa ? (direccion === 'asc' ? 'ascending' : 'descending') : undefined}
    >
      {columna.titulo}
      {activa ? (direccion === 'asc' ? ' ▲' : ' ▼') : ''}
    </th>
  );
}

/** Columnas visibles de un listado, recordadas en el navegador por `clave`. */
export function useColumnas(clave: string, todas: Columna[], porOmision: string[]) {
  const almacen = `columnas.${clave}`;
  const [visibles, setVisibles] = useState<Set<string>>(() => {
    try {
      const guardado = localStorage.getItem(almacen);
      if (guardado) return new Set(JSON.parse(guardado) as string[]);
    } catch {
      // Sin almacenamiento (ventana privada): se usan las columnas por omisión.
    }
    return new Set(porOmision);
  });
  useEffect(() => {
    try {
      localStorage.setItem(almacen, JSON.stringify([...visibles]));
    } catch {
      // Igual: la elección dura lo que dure la página.
    }
  }, [almacen, visibles]);
  const alternar = (c: string) =>
    setVisibles((v) => {
      const n = new Set(v);
      if (n.has(c)) n.delete(c);
      else n.add(c);
      return n;
    });
  const columnas = todas.filter((c) => c.fija || visibles.has(c.clave));
  return { columnas, visibles, alternar, restablecer: () => setVisibles(new Set(porOmision)) };
}

/** Botón «Columnas» con la lista de casillas. */
export function SelectorColumnas({
  todas,
  visibles,
  alternar,
  restablecer,
}: {
  todas: Columna[];
  visibles: Set<string>;
  alternar: (c: string) => void;
  restablecer: () => void;
}) {
  const [abierto, setAbierto] = useState(false);
  return (
    <div className="selector-columnas">
      <button onClick={() => setAbierto((a) => !a)} aria-expanded={abierto}>
        Columnas
      </button>
      {abierto && (
        <div className="selector-columnas-lista">
          {todas
            .filter((c) => !c.fija)
            .map((c) => (
              <label key={c.clave}>
                <input
                  type="checkbox"
                  checked={visibles.has(c.clave)}
                  onChange={() => alternar(c.clave)}
                />{' '}
                {c.titulo}
              </label>
            ))}
          <button className="enlace" onClick={restablecer}>
            Volver a las de siempre
          </button>
        </div>
      )}
    </div>
  );
}

export interface Resumen {
  documentos: number;
  porTipo: Record<string, number>;
  montoNeto: number;
  montoExento: number;
  iva: number;
  montoTotal: number;
}

/** Totales de lo filtrado, desde `/…/resumen` con los mismos parámetros que el listado. */
export function BarraTotales({ ruta, extra }: { ruta: string; extra?: ReactNode }) {
  const r = useCarga(() => get<Resumen>(ruta), [ruta]);
  const d = r.datos;
  if (!d) return null;
  const tipos = Object.entries(d.porTipo)
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([t, n]) => `${n} × ${t}`)
    .join(', ');
  return (
    <div className="barra-totales" title={tipos}>
      <span>
        <strong>{numero(d.documentos)}</strong> {d.documentos === 1 ? 'documento' : 'documentos'}
      </span>
      <span>
        Neto <strong>{pesos(d.montoNeto)}</strong>
      </span>
      {d.montoExento !== 0 && (
        <span>
          Exento <strong>{pesos(d.montoExento)}</strong>
        </span>
      )}
      <span>
        IVA <strong>{pesos(d.iva)}</strong>
      </span>
      <span>
        Total <strong>{pesos(d.montoTotal)}</strong>
      </span>
      <span className="tenue">notas de crédito restadas</span>
      {extra}
    </div>
  );
}

/** Primer día del mes en curso (AAAA-MM), en hora de Chile. */
export function mesActual(): string {
  const p = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Santiago',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());
  const v = (t: string) => p.find((x) => x.type === t)?.value ?? '';
  return `${v('year')}-${v('month')}`;
}
