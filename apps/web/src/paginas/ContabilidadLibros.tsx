import { Download } from 'lucide-react';
import { Fragment, useState } from 'react';
import { get } from '../api';
import { Aviso, Cargando } from '../componentes';
import { fecha, hoyChile, pesos } from '../formato';
import { useCarga, useEmisor } from '../hooks';
import type {
  BalanceOchoColumnas,
  CuentaContable,
  EstadoResultados,
  GrupoResultados,
  LibroDiario,
  LibroMayor,
} from '../tipos';
import { Boton } from '../ui/boton';
import { CampoFormulario, Entrada, Selector } from '../ui/campo';
import { cn } from '../ui/cn';
import { Insignia } from '../ui/insignia';
import { Tarjeta, TarjetaContenido } from '../ui/tarjeta';

type Informe = 'diario' | 'mayor' | 'balance' | 'resultados';

const INFORMES: Record<Informe, string> = {
  diario: 'Libro diario',
  mayor: 'Libro mayor',
  balance: 'Balance de 8 columnas',
  resultados: 'Estado de resultados',
};

/** Montos en cero se muestran vacíos para que el libro se lea como en papel. */
function monto(n: number): string {
  return n === 0 ? '' : pesos(n);
}

const celda = 'px-2 py-1.5 text-right tabular-nums whitespace-nowrap';
const cabeza = 'px-2 py-2 text-xs font-medium text-muted-foreground';

export function Libros({ cuentas }: { cuentas: CuentaContable[] }) {
  const { emisor } = useEmisor();
  const [informe, setInforme] = useState<Informe>('balance');
  const [desde, setDesde] = useState(`${hoyChile().slice(0, 4)}-01-01`);
  const [hasta, setHasta] = useState(hoyChile());
  const [cuentaId, setCuentaId] = useState('');
  const periodo = `emisorId=${emisor.id}&desde=${desde}&hasta=${hasta}`;
  const exportar = `/api/v1/contabilidad/informes/exportar?${periodo}&informe=${informe}`;
  const valido = desde && hasta && desde <= hasta;

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <CampoFormulario etiqueta="Informe">
          {(p) => (
            <Selector
              {...p}
              value={informe}
              onChange={(e) => setInforme(e.target.value as Informe)}
            >
              {Object.entries(INFORMES).map(([v, t]) => (
                <option key={v} value={v}>
                  {t}
                </option>
              ))}
            </Selector>
          )}
        </CampoFormulario>
        <CampoFormulario etiqueta="Desde">
          {(p) => (
            <Entrada {...p} type="date" value={desde} onChange={(e) => setDesde(e.target.value)} />
          )}
        </CampoFormulario>
        <CampoFormulario etiqueta="Hasta">
          {(p) => (
            <Entrada {...p} type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} />
          )}
        </CampoFormulario>
        {informe === 'mayor' && (
          <CampoFormulario etiqueta="Cuenta">
            {(p) => (
              <Selector {...p} value={cuentaId} onChange={(e) => setCuentaId(e.target.value)}>
                <option value="">Todas con movimientos</option>
                {cuentas
                  .filter((c) => c.imputable)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.codigo} {c.nombre}
                    </option>
                  ))}
              </Selector>
            )}
          </CampoFormulario>
        )}
        <Boton variante="contorno" asChild>
          <a href={valido ? exportar : undefined} aria-disabled={!valido}>
            <Download /> Excel
          </a>
        </Boton>
      </div>
      {!valido ? (
        <Aviso tipo="alerta">La fecha desde debe ser anterior o igual a la fecha hasta.</Aviso>
      ) : informe === 'balance' ? (
        <Balance periodo={periodo} />
      ) : informe === 'resultados' ? (
        <Resultados periodo={periodo} />
      ) : informe === 'mayor' ? (
        <Mayor periodo={`${periodo}${cuentaId ? `&cuentaId=${cuentaId}` : ''}`} />
      ) : (
        <Diario periodo={periodo} />
      )}
    </div>
  );
}

function Balance({ periodo }: { periodo: string }) {
  const b = useCarga(() => get<BalanceOchoColumnas>(`/contabilidad/balance?${periodo}`), [periodo]);
  if (b.error) return <Aviso>{b.error}</Aviso>;
  if (!b.datos) return <Cargando />;
  const d = b.datos;
  if (d.filas.length === 0)
    return <Aviso tipo="info">No hay asientos en el periodo. Contabilice primero.</Aviso>;
  const pares = [
    ['Sumas', 'debe', 'haber'],
    ['Saldos', 'deudor', 'acreedor'],
    ['Inventario', 'activo', 'pasivo'],
    ['Resultados', 'perdida', 'ganancia'],
  ] as const;
  const fila = (v: BalanceOchoColumnas['sumas']) =>
    pares.map(([, a, b2]) => (
      <Fragment key={a}>
        <td className={celda}>{monto(v[a])}</td>
        <td className={celda}>{monto(v[b2])}</td>
      </Fragment>
    ));
  return (
    <Tarjeta>
      <TarjetaContenido className="grid gap-3 p-0">
        <div className="flex items-center gap-2 px-4 pt-4">
          <Insignia tono={d.cuadra ? 'exito' : 'peligro'}>
            {d.cuadra ? 'Cuadra' : 'No cuadra'}
          </Insignia>
          <span className="text-sm text-muted-foreground">
            {d.resultado.utilidad > 0
              ? `Utilidad del periodo: ${pesos(d.resultado.utilidad)}`
              : d.resultado.perdida > 0
                ? `Pérdida del periodo: ${pesos(d.resultado.perdida)}`
                : 'Sin resultado en el periodo'}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b">
                <th className={cn(cabeza, 'text-left')} rowSpan={2}>
                  Cuenta
                </th>
                {pares.map(([t]) => (
                  <th key={t} className={cn(cabeza, 'text-center')} colSpan={2}>
                    {t}
                  </th>
                ))}
              </tr>
              <tr className="border-b">
                {[
                  'Debe',
                  'Haber',
                  'Deudor',
                  'Acreedor',
                  'Activo',
                  'Pasivo',
                  'Pérdida',
                  'Ganancia',
                ].map((t) => (
                  <th key={t} className={cn(cabeza, 'text-right')}>
                    {t}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.filas.map((f) => (
                <tr key={f.id} className="border-b last:border-0">
                  <td className="px-2 py-1.5">
                    <span className="text-muted-foreground">{f.codigo}</span> {f.nombre}
                  </td>
                  {fila(f)}
                </tr>
              ))}
            </tbody>
            <tfoot className="font-medium">
              <tr className="border-t">
                <td className="px-2 py-1.5">Sumas</td>
                {fila(d.sumas)}
              </tr>
              <tr>
                <td className="px-2 py-1.5">
                  {d.resultado.utilidad > 0 ? 'Utilidad del ejercicio' : 'Pérdida del ejercicio'}
                </td>
                <td className={celda} colSpan={4} />
                <td className={celda}>{monto(d.resultado.perdida)}</td>
                <td className={celda}>{monto(d.resultado.utilidad)}</td>
                <td className={celda}>{monto(d.resultado.utilidad)}</td>
                <td className={celda}>{monto(d.resultado.perdida)}</td>
              </tr>
              <tr className="border-t">
                <td className="px-2 py-1.5">Totales</td>
                {fila(d.totales)}
              </tr>
            </tfoot>
          </table>
        </div>
      </TarjetaContenido>
    </Tarjeta>
  );
}

function Grupos({
  titulo,
  grupos,
  total,
}: {
  titulo: string;
  grupos: GrupoResultados[];
  total: number;
}) {
  return (
    <div className="grid gap-2">
      <h3 className="text-sm font-semibold">{titulo}</h3>
      {grupos.map((g) => (
        <div key={g.codigo} className="grid gap-1">
          <div className="flex justify-between text-sm font-medium">
            <span>
              <span className="text-muted-foreground">{g.codigo}</span> {g.nombre}
            </span>
            <span className="tabular-nums">{pesos(g.total)}</span>
          </div>
          {g.cuentas.map((c) => (
            <div key={c.id} className="flex justify-between pl-4 text-sm text-muted-foreground">
              <span>
                {c.codigo} {c.nombre}
              </span>
              <span className="tabular-nums">{pesos(c.monto)}</span>
            </div>
          ))}
        </div>
      ))}
      <div className="flex justify-between border-t pt-1 text-sm font-semibold">
        <span>Total {titulo.toLowerCase()}</span>
        <span className="tabular-nums">{pesos(total)}</span>
      </div>
    </div>
  );
}

function Resultados({ periodo }: { periodo: string }) {
  const r = useCarga(
    () => get<EstadoResultados>(`/contabilidad/estado-resultados?${periodo}`),
    [periodo],
  );
  if (r.error) return <Aviso>{r.error}</Aviso>;
  if (!r.datos) return <Cargando />;
  const d = r.datos;
  return (
    <Tarjeta>
      <TarjetaContenido className="grid gap-5 p-4">
        <Grupos titulo="Ingresos" grupos={d.ingresos} total={d.totalIngresos} />
        <Grupos titulo="Costos y gastos" grupos={d.gastos} total={d.totalGastos} />
        <div
          className={cn(
            'flex justify-between rounded-md bg-muted px-3 py-2 font-semibold',
            d.resultado < 0 && 'text-destructive',
          )}
        >
          <span>{d.resultado < 0 ? 'Pérdida del periodo' : 'Utilidad del periodo'}</span>
          <span className="tabular-nums">{pesos(Math.abs(d.resultado))}</span>
        </div>
      </TarjetaContenido>
    </Tarjeta>
  );
}

function Mayor({ periodo }: { periodo: string }) {
  const m = useCarga(() => get<LibroMayor>(`/contabilidad/libro-mayor?${periodo}`), [periodo]);
  if (m.error) return <Aviso>{m.error}</Aviso>;
  if (!m.datos) return <Cargando />;
  if (m.datos.cuentas.length === 0)
    return <Aviso tipo="info">No hay movimientos en el periodo.</Aviso>;
  return (
    <div className="grid gap-4">
      {m.datos.cuentas.map((c) => (
        <Tarjeta key={c.cuenta.id}>
          <TarjetaContenido className="grid gap-2 p-0">
            <div className="flex items-center justify-between px-4 pt-4">
              <h3 className="text-sm font-semibold">
                <span className="text-muted-foreground">{c.cuenta.codigo}</span> {c.cuenta.nombre}
              </h3>
              <span className="text-sm tabular-nums">Saldo final {pesos(c.saldoFinal)}</span>
            </div>
            {c.truncado && (
              <div className="px-4">
                <Aviso tipo="alerta">
                  Se muestran los primeros 2.000 movimientos. Acorte el periodo o exporte a Excel.
                </Aviso>
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b">
                    <th className={cn(cabeza, 'text-left')}>Fecha</th>
                    <th className={cn(cabeza, 'text-right')}>N°</th>
                    <th className={cn(cabeza, 'text-left')}>Glosa</th>
                    <th className={cn(cabeza, 'text-right')}>Debe</th>
                    <th className={cn(cabeza, 'text-right')}>Haber</th>
                    <th className={cn(cabeza, 'text-right')}>Saldo</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b text-muted-foreground">
                    <td className="px-2 py-1.5" colSpan={5}>
                      Saldo anterior
                    </td>
                    <td className={celda}>{pesos(c.saldoInicial)}</td>
                  </tr>
                  {c.movimientos.map((mv, i) => (
                    <tr key={i} className="border-b last:border-0">
                      <td className="whitespace-nowrap px-2 py-1.5">{fecha(mv.fecha)}</td>
                      <td className={celda}>{mv.numero}</td>
                      <td className="px-2 py-1.5">{mv.glosa}</td>
                      <td className={celda}>{monto(mv.debe)}</td>
                      <td className={celda}>{monto(mv.haber)}</td>
                      <td className={celda}>{pesos(mv.saldo)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="font-medium">
                  <tr className="border-t">
                    <td className="px-2 py-1.5" colSpan={3}>
                      Movimientos del periodo
                    </td>
                    <td className={celda}>{pesos(c.debe)}</td>
                    <td className={celda}>{pesos(c.haber)}</td>
                    <td className={celda}>{pesos(c.saldoFinal)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </TarjetaContenido>
        </Tarjeta>
      ))}
    </div>
  );
}

function Diario({ periodo }: { periodo: string }) {
  const l = useCarga(() => get<LibroDiario>(`/contabilidad/libro-diario?${periodo}`), [periodo]);
  if (l.error) return <Aviso>{l.error}</Aviso>;
  if (!l.datos) return <Cargando />;
  const d = l.datos;
  if (d.asientos.length === 0)
    return <Aviso tipo="info">No hay asientos en el periodo. Contabilice primero.</Aviso>;
  return (
    <Tarjeta>
      <TarjetaContenido className="grid gap-2 p-0">
        {d.truncado && (
          <div className="px-4 pt-4">
            <Aviso tipo="alerta">
              Se muestran los primeros 5.000 asientos. Acorte el periodo o exporte a Excel.
            </Aviso>
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b">
                <th className={cn(cabeza, 'text-left')}>Cuenta</th>
                <th className={cn(cabeza, 'text-right')}>Debe</th>
                <th className={cn(cabeza, 'text-right')}>Haber</th>
              </tr>
            </thead>
            <tbody>
              {d.asientos.map((a) => (
                <Fragment key={a.id}>
                  <tr className="border-t bg-muted/40">
                    <td className="px-2 py-1.5 font-medium" colSpan={3}>
                      N° {a.numero} · {fecha(a.fecha)} · {a.glosa}
                    </td>
                  </tr>
                  {a.lineas.map((ln) => (
                    <tr key={ln.id}>
                      <td className={cn('px-2 py-1', ln.haber > 0 && 'pl-8')}>
                        <span className="text-muted-foreground">{ln.cuenta.codigo}</span>{' '}
                        {ln.cuenta.nombre}
                        {ln.glosa && <span className="text-muted-foreground"> · {ln.glosa}</span>}
                      </td>
                      <td className={celda}>{monto(ln.debe)}</td>
                      <td className={celda}>{monto(ln.haber)}</td>
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
            <tfoot className="font-medium">
              <tr className="border-t">
                <td className="px-2 py-1.5">Totales</td>
                <td className={celda}>{pesos(d.debe)}</td>
                <td className={celda}>{pesos(d.haber)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </TarjetaContenido>
    </Tarjeta>
  );
}
