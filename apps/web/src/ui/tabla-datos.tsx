import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Columns3,
  MoreHorizontal,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Boton } from './boton';
import { cn } from './cn';
import {
  MenuDesplegable,
  MenuDesplegableContenido,
  MenuDesplegableDisparador,
  MenuDesplegableItem,
  MenuDesplegableMarca,
  MenuDesplegableSeparador,
  MenuDesplegableTitulo,
} from './menu-desplegable';

export interface ColumnaTabla<T> {
  /** Clave estable: se recuerda la elección de columnas con ella. */
  clave: string;
  titulo: string;
  celda: (fila: T) => ReactNode;
  /** Clave de orden de la API, si se puede ordenar por esta columna. */
  orden?: string;
  /** Siempre visible y título de la tarjeta en el teléfono. */
  principal?: boolean;
  /** Visible aunque no sea principal; no sale en el selector. */
  fija?: boolean;
  /** Oculta hasta que el usuario la elija. */
  oculta?: boolean;
  numero?: boolean;
  className?: string;
}

export interface AccionFila {
  texto: string;
  icono?: LucideIcon;
  alElegir: () => void;
  peligro?: boolean;
}

export type Direccion = 'asc' | 'desc';

/** Siguiente orden al hacer clic en un encabezado: otra columna parte ascendente; la misma alterna. */
export function siguienteOrden(
  actual: { orden: string; direccion: Direccion },
  pedido: string,
): { orden: string; direccion: Direccion } {
  if (actual.orden !== pedido) return { orden: pedido, direccion: 'asc' };
  return { orden: pedido, direccion: actual.direccion === 'asc' ? 'desc' : 'asc' };
}

/** Columnas visibles, recordadas en el navegador como «columnas.<clave>» (igual que los listados antiguos). */
export function useColumnasVisibles<T>(clave: string, columnas: ColumnaTabla<T>[]) {
  const almacen = `columnas.${clave}`;
  const porOmision = columnas.filter((c) => !c.oculta).map((c) => c.clave);
  const [visibles, setVisibles] = useState<Set<string>>(() => {
    try {
      const guardado = localStorage.getItem(almacen);
      if (guardado) return new Set(JSON.parse(guardado) as string[]);
    } catch {
      // ventana privada: las de siempre
    }
    return new Set(porOmision);
  });
  useEffect(() => {
    try {
      localStorage.setItem(almacen, JSON.stringify([...visibles]));
    } catch {
      // dura lo que dure la página
    }
  }, [almacen, visibles]);
  return {
    mostradas: columnas.filter((c) => c.principal || c.fija || visibles.has(c.clave)),
    visibles,
    alternar: (c: string) =>
      setVisibles((v) => {
        const n = new Set(v);
        if (n.has(c)) n.delete(c);
        else n.add(c);
        return n;
      }),
    restablecer: () => setVisibles(new Set(porOmision)),
  };
}

function Casilla({
  marcada,
  indeterminada = false,
  alCambiar,
  etiqueta,
}: {
  marcada: boolean;
  indeterminada?: boolean;
  alCambiar: (marcada: boolean) => void;
  etiqueta: string;
}) {
  return (
    <input
      type="checkbox"
      aria-label={etiqueta}
      checked={marcada}
      ref={(el) => {
        if (el) el.indeterminate = indeterminada;
      }}
      onChange={(e) => alCambiar(e.target.checked)}
      onClick={(e) => e.stopPropagation()}
      className="size-4 cursor-pointer accent-primary"
    />
  );
}

function MenuFila({ acciones, etiqueta }: { acciones: AccionFila[]; etiqueta: string }) {
  if (acciones.length === 0) return null;
  return (
    <MenuDesplegable>
      <MenuDesplegableDisparador asChild>
        <Boton
          variante="fantasma"
          tamano="icono"
          aria-label={`Acciones de ${etiqueta}`}
          onClick={(e) => e.stopPropagation()}
          className="size-8"
        >
          <MoreHorizontal />
        </Boton>
      </MenuDesplegableDisparador>
      <MenuDesplegableContenido align="end" onClick={(e) => e.stopPropagation()}>
        {acciones.map((a, i) => {
          const Icono = a.icono;
          return (
            <MenuDesplegableItem key={i} peligro={a.peligro} onSelect={a.alElegir}>
              {Icono && <Icono />}
              {a.texto}
            </MenuDesplegableItem>
          );
        })}
      </MenuDesplegableContenido>
    </MenuDesplegable>
  );
}

/**
 * Tabla de datos: filtros arriba, orden por columna (lo hace la
 * API), columnas a elección, selección con acciones en lote, menú por fila y, en el teléfono,
 * una tarjeta por fila. Los datos y la paginación los maneja la página.
 */
export function TablaDatos<T>({
  clave,
  columnas,
  filas,
  idDe,
  etiquetaDe,
  orden,
  direccion,
  alOrdenar,
  seleccion,
  alSeleccionar,
  accionesSeleccion,
  accionesFila,
  alAbrirFila,
  claseFila,
  filtros,
  cargando = false,
  vacio,
  pie,
}: {
  clave: string;
  columnas: ColumnaTabla<T>[];
  filas: T[];
  idDe: (fila: T) => string;
  /** Nombre de la fila para lectores de pantalla («Acciones de …»). */
  etiquetaDe: (fila: T) => string;
  orden?: string;
  direccion?: Direccion;
  alOrdenar?: (orden: string) => void;
  seleccion?: Set<string>;
  alSeleccionar?: (seleccion: Set<string>) => void;
  /** Barra que aparece con filas elegidas. */
  accionesSeleccion?: (ids: string[]) => ReactNode;
  accionesFila?: (fila: T) => AccionFila[];
  alAbrirFila?: (fila: T) => void;
  claseFila?: (fila: T) => string | undefined;
  filtros?: ReactNode;
  cargando?: boolean;
  vacio?: ReactNode;
  pie?: ReactNode;
}) {
  const { mostradas, visibles, alternar, restablecer } = useColumnasVisibles(clave, columnas);
  const elegibles = columnas.filter((c) => !c.principal && !c.fija);
  const seleccionable = !!seleccion && !!alSeleccionar;
  const ids = filas.map(idDe);
  const elegidas = seleccionable ? ids.filter((id) => seleccion.has(id)) : [];
  const todas = elegidas.length > 0 && elegidas.length === ids.length;
  const principal = mostradas.find((c) => c.principal) ?? mostradas[0];
  const elegir = (id: string, si: boolean) => {
    if (!seleccion || !alSeleccionar) return;
    const n = new Set(seleccion);
    if (si) n.add(id);
    else n.delete(id);
    alSeleccionar(n);
  };

  return (
    <div className="ui grid gap-3">
      {(filtros || elegibles.length > 0) && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{filtros}</div>
          {elegibles.length > 0 && (
            <MenuDesplegable>
              <MenuDesplegableDisparador asChild>
                <Boton variante="contorno" tamano="chico">
                  <Columns3 />
                  Columnas
                </Boton>
              </MenuDesplegableDisparador>
              <MenuDesplegableContenido align="end" className="min-w-52">
                <MenuDesplegableTitulo>Columnas visibles</MenuDesplegableTitulo>
                {elegibles.map((c) => (
                  <MenuDesplegableMarca
                    key={c.clave}
                    checked={visibles.has(c.clave)}
                    onCheckedChange={() => alternar(c.clave)}
                    onSelect={(e) => e.preventDefault()}
                  >
                    {c.titulo}
                  </MenuDesplegableMarca>
                ))}
                <MenuDesplegableSeparador />
                <MenuDesplegableItem onSelect={restablecer}>
                  Volver a las de siempre
                </MenuDesplegableItem>
              </MenuDesplegableContenido>
            </MenuDesplegable>
          )}
        </div>
      )}

      {elegidas.length > 0 && (
        <div
          role="region"
          aria-label="Filas elegidas"
          className="flex flex-wrap items-center gap-2 rounded-md border bg-muted px-3 py-2 text-sm"
        >
          <span className="font-medium">
            {elegidas.length} {elegidas.length === 1 ? 'elegida' : 'elegidas'}
          </span>
          {accionesSeleccion?.(elegidas)}
          <Boton
            variante="fantasma"
            tamano="chico"
            className="ml-auto"
            onClick={() => alSeleccionar?.(new Set())}
          >
            Quitar selección
          </Boton>
        </div>
      )}

      {/* Escritorio */}
      <div className="hidden overflow-x-auto rounded-lg border md:block">
        <table className="w-full caption-bottom border-collapse text-sm">
          <thead className="bg-muted/60">
            <tr className="border-b">
              {seleccionable && (
                <th className="w-10 px-3 py-2">
                  <Casilla
                    etiqueta="Elegir todas"
                    marcada={todas}
                    indeterminada={elegidas.length > 0 && !todas}
                    alCambiar={(si) => {
                      const n = new Set(seleccion);
                      for (const id of ids) {
                        if (si) n.add(id);
                        else n.delete(id);
                      }
                      alSeleccionar(n);
                    }}
                  />
                </th>
              )}
              {mostradas.map((c) => {
                const activa = !!c.orden && c.orden === orden;
                const Flecha = activa ? (direccion === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown;
                return (
                  <th
                    key={c.clave}
                    aria-sort={
                      activa ? (direccion === 'asc' ? 'ascending' : 'descending') : undefined
                    }
                    className={cn(
                      'h-10 px-3 text-left align-middle font-medium whitespace-nowrap text-muted-foreground',
                      c.numero && 'text-right',
                    )}
                  >
                    {c.orden && alOrdenar ? (
                      <button
                        type="button"
                        onClick={() => alOrdenar(c.orden!)}
                        className={cn(
                          'inline-flex items-center gap-1 rounded hover:text-foreground',
                          activa && 'text-foreground',
                        )}
                      >
                        {c.titulo}
                        <Flecha className={cn('size-3.5', !activa && 'opacity-40')} aria-hidden />
                      </button>
                    ) : (
                      c.titulo
                    )}
                  </th>
                );
              })}
              {accionesFila && (
                <th className="w-12 px-3">
                  <span className="sr-only">Acciones</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => {
              const id = idDe(f);
              return (
                <tr
                  key={id}
                  data-state={seleccion?.has(id) ? 'selected' : undefined}
                  onClick={alAbrirFila ? () => alAbrirFila(f) : undefined}
                  className={cn(
                    'border-b transition-colors last:border-0 hover:bg-muted/50 data-[state=selected]:bg-accent',
                    alAbrirFila && 'cursor-pointer',
                    claseFila?.(f),
                  )}
                >
                  {seleccionable && (
                    <td className="px-3 py-2">
                      <Casilla
                        etiqueta={`Elegir ${etiquetaDe(f)}`}
                        marcada={seleccion.has(id)}
                        alCambiar={(si) => elegir(id, si)}
                      />
                    </td>
                  )}
                  {mostradas.map((c) => (
                    <td
                      key={c.clave}
                      className={cn(
                        'px-3 py-2 align-middle',
                        c.numero && 'text-right tabular-nums',
                        c.className,
                      )}
                    >
                      {c.celda(f)}
                    </td>
                  ))}
                  {accionesFila && (
                    <td className="px-2 py-1 text-right">
                      <MenuFila acciones={accionesFila(f)} etiqueta={etiquetaDe(f)} />
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Teléfono: una tarjeta por fila */}
      <ul className="grid gap-2 md:hidden">
        {filas.map((f) => {
          const id = idDe(f);
          return (
            <li
              key={id}
              onClick={alAbrirFila ? () => alAbrirFila(f) : undefined}
              className={cn(
                'grid gap-2 rounded-lg border bg-card p-3',
                seleccion?.has(id) && 'border-primary bg-accent',
                alAbrirFila && 'cursor-pointer',
                claseFila?.(f),
              )}
            >
              <div className="flex items-start gap-2">
                {seleccionable && (
                  <Casilla
                    etiqueta={`Elegir ${etiquetaDe(f)}`}
                    marcada={seleccion.has(id)}
                    alCambiar={(si) => elegir(id, si)}
                  />
                )}
                <div className="min-w-0 flex-1 font-medium">{principal?.celda(f)}</div>
                {accionesFila && <MenuFila acciones={accionesFila(f)} etiqueta={etiquetaDe(f)} />}
              </div>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                {mostradas
                  .filter((c) => c !== principal)
                  .map((c) => (
                    <div key={c.clave} className="contents">
                      <dt className="text-muted-foreground">{c.titulo}</dt>
                      <dd className={cn('min-w-0 break-words', c.numero && 'tabular-nums')}>
                        {c.celda(f)}
                      </dd>
                    </div>
                  ))}
              </dl>
            </li>
          );
        })}
      </ul>

      {filas.length === 0 && !cargando && vacio}
      {pie}
    </div>
  );
}
