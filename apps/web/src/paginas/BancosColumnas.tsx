import { useState } from 'react';
import type { MapeoCartola, RolColumnaCartola } from '../tipos';
import { Boton } from '../ui/boton';
import { CampoFormulario, Selector } from '../ui/campo';
import { cn } from '../ui/cn';

const ROLES: Array<{ rol: RolColumnaCartola; texto: string; ayuda?: string }> = [
  { rol: 'fecha', texto: 'Fecha' },
  { rol: 'glosa', texto: 'Glosa o descripción' },
  { rol: 'cargo', texto: 'Cargos', ayuda: 'Lo que sale de la cuenta' },
  { rol: 'abono', texto: 'Abonos', ayuda: 'Lo que entra' },
  { rol: 'monto', texto: 'Monto', ayuda: 'Si cargos y abonos vienen en una sola columna' },
  { rol: 'saldo', texto: 'Saldo' },
  { rol: 'documento', texto: 'N° de documento' },
];

/** A, B, …, Z, AA: como las columnas de una planilla. */
export function letraColumna(i: number): string {
  let s = '';
  let n = i + 1;
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Qué le falta a unas columnas para poder leer la cartola, o null si están bien. */
export function faltaEnColumnas(m: MapeoCartola): string | null {
  const c = m.columnas;
  if (c.fecha === undefined) return 'Elija la columna de la fecha.';
  if (c.monto === undefined && c.cargo === undefined && c.abono === undefined) {
    return 'Elija la columna de monto, o la de cargos y la de abonos.';
  }
  const usadas = Object.values(c).filter((x) => x !== undefined);
  if (new Set(usadas).size !== usadas.length) return 'Cada columna puede tener un solo dato.';
  return null;
}

const VACIO: MapeoCartola = {
  filaEncabezado: 0,
  columnas: {},
  fechas: 'dma',
  centavos: false,
  invertirSigno: false,
};

/**
 * Elegir a mano qué columna de la cartola es cada dato, para un banco sin lector propio.
 * Lo elegido se prueba sin guardar y, al importar, queda para las próximas cartolas de la cuenta.
 */
export function ElegirColumnas({
  filas,
  inicial,
  ocupado,
  alProbar,
  alVolver,
}: {
  filas: string[][];
  inicial: MapeoCartola | null;
  ocupado: boolean;
  alProbar: (mapeo: MapeoCartola) => void;
  alVolver: () => void;
}) {
  const [m, setM] = useState<MapeoCartola>(inicial ?? VACIO);
  const ancho = Math.max(0, ...filas.map((f) => f.length));
  const titulos = m.filaEncabezado >= 0 ? (filas[m.filaEncabezado] ?? []) : [];
  const nombre = (i: number) =>
    `${letraColumna(i)}${titulos[i] ? ` · ${titulos[i]}` : filas[m.filaEncabezado + 1]?.[i] ? ` · ${filas[m.filaEncabezado + 1]![i]}` : ''}`;
  const rolDe = (i: number) => ROLES.find((r) => m.columnas[r.rol] === i);
  const falta = faltaEnColumnas(m);
  const resumenFila = (f: string[]) =>
    f
      .filter((c) => c)
      .slice(0, 3)
      .join(' · ') || '(vacía)';
  const datos = filas.slice(m.filaEncabezado + 1, m.filaEncabezado + 9);

  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">
        No reconocí las columnas de esta cartola. Indique qué columna es cada dato: queda guardado
        para esta cuenta y las próximas cartolas del mismo banco se leen solas.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <CampoFormulario etiqueta="Fila con los títulos" className="sm:col-span-2">
          {(p) => (
            <Selector
              {...p}
              value={m.filaEncabezado}
              onChange={(e) => setM({ ...m, filaEncabezado: Number(e.target.value) })}
            >
              <option value={-1}>El archivo no trae títulos</option>
              {filas.slice(0, 40).map((f, i) => (
                <option key={i} value={i}>
                  Fila {i + 1}: {resumenFila(f)}
                </option>
              ))}
            </Selector>
          )}
        </CampoFormulario>
        {ROLES.map(({ rol, texto, ayuda }) => (
          <CampoFormulario
            key={rol}
            etiqueta={rol === 'fecha' ? `${texto} *` : texto}
            ayuda={ayuda}
          >
            {(p) => (
              <Selector
                {...p}
                value={m.columnas[rol] ?? ''}
                onChange={(e) => {
                  const columnas = { ...m.columnas };
                  if (e.target.value === '') delete columnas[rol];
                  else columnas[rol] = Number(e.target.value);
                  setM({ ...m, columnas });
                }}
              >
                <option value="">{rol === 'fecha' ? 'Elegir' : 'No viene'}</option>
                {Array.from({ length: ancho }, (_, i) => (
                  <option key={i} value={i}>
                    {nombre(i)}
                  </option>
                ))}
              </Selector>
            )}
          </CampoFormulario>
        ))}
        <CampoFormulario etiqueta="Las fechas vienen como">
          {(p) => (
            <Selector
              {...p}
              value={m.fechas}
              onChange={(e) => setM({ ...m, fechas: e.target.value as MapeoCartola['fechas'] })}
            >
              <option value="dma">Día/mes/año (31/12/2026)</option>
              <option value="mda">Mes/día/año (12/31/2026)</option>
            </Selector>
          )}
        </CampoFormulario>
      </div>
      <div className="grid gap-2 text-sm">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={m.centavos}
            onChange={(e) => setM({ ...m, centavos: e.target.checked })}
          />
          Los montos vienen en centavos (sin coma decimal)
        </label>
        {m.columnas.monto !== undefined && (
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={m.invertirSigno}
              onChange={(e) => setM({ ...m, invertirSigno: e.target.checked })}
            />
            En la columna de monto, los cargos vienen positivos y los abonos negativos
          </label>
        )}
      </div>
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b bg-muted/40">
              {Array.from({ length: ancho }, (_, i) => {
                const r = rolDe(i);
                return (
                  <th
                    key={i}
                    className={cn(
                      'px-2 py-1 text-left font-medium whitespace-nowrap',
                      r ? 'text-foreground' : 'text-muted-foreground',
                    )}
                  >
                    {letraColumna(i)}
                    {r && ` · ${r.texto}`}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {datos.map((f, i) => (
              <tr key={i} className="border-b last:border-0">
                {Array.from({ length: ancho }, (_, j) => (
                  <td
                    key={j}
                    className={cn(
                      'px-2 py-1 whitespace-nowrap',
                      rolDe(j) ? 'text-foreground' : 'text-muted-foreground',
                    )}
                  >
                    {f[j] ?? ''}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {falta && <span className="mr-auto text-sm text-muted-foreground">{falta}</span>}
        <Boton onClick={alVolver} disabled={ocupado}>
          Volver
        </Boton>
        <Boton variante="primario" disabled={!!falta || ocupado} onClick={() => alProbar(m)}>
          {ocupado ? 'Leyendo…' : 'Probar con estas columnas'}
        </Boton>
      </div>
    </div>
  );
}
