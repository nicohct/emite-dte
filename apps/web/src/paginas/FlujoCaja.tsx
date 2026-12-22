import { ChartLine, Download } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { get } from '../api';
import { Aviso, Cargando } from '../componentes';
import { fecha, pesos } from '../formato';
import { nombreMes } from '../graficos';
import { useCarga, useEmisor } from '../hooks';
import type { FlujoReal, MovimientoFlujo, ProyeccionCaja, SemanaFlujo } from '../tipos';
import { Boton } from '../ui/boton';
import { CabeceraPagina } from '../ui/cabecera';
import { cn } from '../ui/cn';
import { Insignia } from '../ui/insignia';
import { TablaDatos, type ColumnaTabla } from '../ui/tabla-datos';
import { EstadoVacio } from '../ui/vacio';
import { Ventana } from '../ui/ventana';

type Vista = 'proyeccion' | 'real';

const CATEGORIAS: Record<MovimientoFlujo['categoria'], string> = {
  cobro: 'Por cobrar',
  pago: 'Por pagar',
  iva: 'IVA',
  gasto: 'Gasto',
};

const claseSelect = 'h-9 rounded-md border border-input bg-background px-2 text-sm';

/** El mes anterior, que es el que normalmente pide el contador. */
function mesAnterior(): string {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** Botón que descarga el Excel del mes para el contador. */
export function ExportarContador() {
  const { emisor } = useEmisor();
  const [periodo, setPeriodo] = useState(mesAnterior());
  return (
    <span className="flex items-center gap-2">
      <Entrada mes={periodo} alCambiar={setPeriodo} />
      <Boton asChild>
        <a
          href={`/api/v1/flujo/exportar-contador?emisorId=${emisor.id}&periodo=${periodo}`}
          download={`finanzas-${periodo}.xlsx`}
        >
          <Download aria-hidden />
          Para el contador
        </a>
      </Boton>
    </span>
  );
}

function Entrada({ mes, alCambiar }: { mes: string; alCambiar: (m: string) => void }) {
  return (
    <input
      type="month"
      aria-label="Mes para el contador"
      className={claseSelect}
      value={mes}
      onChange={(e) => e.target.value && alCambiar(e.target.value)}
    />
  );
}

/**
 * Flujo de caja: la proyección semana a semana con lo que vence, el IVA y los
 * gastos recurrentes, y lo que realmente entró y salió cada mes.
 */
export function FlujoCaja() {
  const [params, setParams] = useSearchParams();
  const vista = (params.get('vista') as Vista) || 'proyeccion';
  return (
    <div className="ui mx-auto grid w-full max-w-6xl gap-4">
      <CabeceraPagina
        titulo="Flujo de caja"
        descripcion="Cuánta plata tendrás en las próximas semanas según lo que vence por cobrar y por pagar, el IVA del F29 y los gastos que se repiten, y lo que realmente entró y salió cada mes. Sale de lo registrado: cuadrarlo con el banco viene con la conciliación."
        acciones={
          <>
            <Boton asChild>
              <Link to="/esto-tienes">Esto tienes</Link>
            </Boton>
            <ExportarContador />
          </>
        }
      />
      <div role="tablist" className="flex gap-1 border-b">
        {(
          [
            ['proyeccion', 'Próximas semanas'],
            ['real', 'Por mes'],
          ] as const
        ).map(([v, texto]) => (
          <button
            key={v}
            role="tab"
            aria-selected={vista === v}
            onClick={() => setParams({ vista: v }, { replace: true })}
            className={cn(
              '-mb-px border-0 border-b-2 bg-transparent px-3 py-2 text-sm font-medium',
              vista === v
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {texto}
          </button>
        ))}
      </div>
      {vista === 'real' ? <Real /> : <Proyeccion />}
    </div>
  );
}

function Proyeccion() {
  const { emisor } = useEmisor();
  const [semanas, setSemanas] = useState(12);
  const [viendo, setViendo] = useState<SemanaFlujo | null>(null);
  const datos = useCarga(
    () => get<ProyeccionCaja>(`/flujo/proyeccion?emisorId=${emisor.id}&semanas=${semanas}`),
    [emisor.id, semanas],
  );
  const p = datos.datos;
  const minimo = p?.semanas.reduce<SemanaFlujo | null>(
    (m, s) => (!m || s.saldo < m.saldo ? s : m),
    null,
  );

  const columnas: ColumnaTabla<SemanaFlujo>[] = [
    {
      clave: 'semana',
      titulo: 'Semana',
      fija: true,
      principal: true,
      celda: (s) => (
        <span className="whitespace-nowrap">
          {fecha(s.desde)} al {fecha(s.hasta)}
        </span>
      ),
    },
    { clave: 'entradas', titulo: 'Entra', numero: true, celda: (s) => pesos(s.entradas) },
    { clave: 'pagos', titulo: 'Proveedores', numero: true, celda: (s) => pesos(s.salidas.pagos) },
    { clave: 'iva', titulo: 'IVA', numero: true, celda: (s) => pesos(s.salidas.iva) },
    { clave: 'gastos', titulo: 'Gastos', numero: true, celda: (s) => pesos(s.salidas.gastos) },
    {
      clave: 'neto',
      titulo: 'Neto',
      numero: true,
      celda: (s) => (
        <span className={s.neto < 0 ? 'text-destructive' : undefined}>{pesos(s.neto)}</span>
      ),
    },
    {
      clave: 'saldo',
      titulo: 'Saldo',
      numero: true,
      celda: (s) => (
        <strong className={s.saldo < 0 ? 'text-destructive' : undefined}>{pesos(s.saldo)}</strong>
      ),
    },
  ];

  return (
    <div className="grid gap-4">
      {p && (
        <div className="grid gap-2 sm:grid-cols-3">
          <Cifra titulo="Saldo hoy en cuentas" valor={pesos(p.saldoInicial)} />
          <Cifra
            titulo={`Saldo en ${semanas} semanas`}
            valor={pesos(p.semanas[p.semanas.length - 1]?.saldo ?? p.saldoInicial)}
          />
          {minimo && (
            <Cifra
              titulo="Punto más bajo"
              valor={pesos(minimo.saldo)}
              detalle={`semana del ${fecha(minimo.desde)}`}
              alerta={minimo.saldo < 0}
            />
          )}
        </div>
      )}
      {p?.avisos.map((a) => (
        <Aviso key={a} tipo="alerta">
          {a}
        </Aviso>
      ))}
      <Aviso>{datos.error}</Aviso>
      {datos.cargando && !p && <Cargando />}
      <TablaDatos
        clave="flujo-proyeccion"
        columnas={columnas}
        filas={p?.semanas ?? []}
        idDe={(s) => s.desde}
        etiquetaDe={(s) => `Semana del ${fecha(s.desde)}`}
        alAbrirFila={(s) => setViendo(s)}
        claseFila={(s) => (s.saldo < 0 ? 'bg-destructive/5' : undefined)}
        cargando={datos.cargando}
        filtros={
          <select
            aria-label="Semanas"
            className={claseSelect}
            value={semanas}
            onChange={(e) => setSemanas(Number(e.target.value))}
          >
            {[8, 12, 16, 26].map((n) => (
              <option key={n} value={n}>
                {n} semanas
              </option>
            ))}
          </select>
        }
        vacio={p && <EstadoVacio icono={ChartLine} titulo="Sin movimientos esperados" />}
        pie={
          p && (p.fuera.entradas > 0 || p.fuera.salidas > 0) ? (
            <p className="text-xs text-muted-foreground">
              Después de la última semana vencen {pesos(p.fuera.entradas)} por cobrar y{' '}
              {pesos(p.fuera.salidas)} por pagar.
            </p>
          ) : undefined
        }
      />
      {viendo && (
        <Ventana
          abierta
          alCambiar={(a) => !a && setViendo(null)}
          titulo={`Semana del ${fecha(viendo.desde)} al ${fecha(viendo.hasta)}`}
          descripcion={`Entra ${pesos(viendo.entradas)} · sale ${pesos(viendo.salidas.total)} · saldo ${pesos(viendo.saldo)}`}
          ancho="lg"
          pie={<Boton onClick={() => setViendo(null)}>Cerrar</Boton>}
        >
          {viendo.movimientos.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nada vence esta semana.</p>
          ) : (
            <ul className="grid gap-1 text-sm">
              {viendo.movimientos.map((m, i) => (
                <li key={i} className="flex items-baseline gap-2 border-b py-1 last:border-0">
                  <span className="w-20 shrink-0 text-muted-foreground">{fecha(m.fecha)}</span>
                  <Insignia tono={m.categoria === 'cobro' ? 'exito' : 'neutro'}>
                    {CATEGORIAS[m.categoria]}
                  </Insignia>
                  <span className="flex-1">
                    {m.concepto}
                    {m.estimado && <span className="text-muted-foreground"> · estimado</span>}
                  </span>
                  <span
                    className={cn(
                      'tabular-nums',
                      m.categoria === 'cobro' ? 'text-success' : undefined,
                    )}
                  >
                    {m.categoria === 'cobro' ? '' : '−'}
                    {pesos(m.monto)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Ventana>
      )}
    </div>
  );
}

function Real() {
  const { emisor } = useEmisor();
  const [meses, setMeses] = useState(12);
  const datos = useCarga(
    () => get<FlujoReal>(`/flujo/real?emisorId=${emisor.id}&meses=${meses}`),
    [emisor.id, meses],
  );
  type Fila = FlujoReal['meses'][number];
  const columnas: ColumnaTabla<Fila>[] = [
    {
      clave: 'periodo',
      titulo: 'Mes',
      fija: true,
      principal: true,
      celda: (f) => <span className="capitalize">{nombreMes(f.periodo)}</span>,
    },
    { clave: 'cobrado', titulo: 'Cobrado', numero: true, celda: (f) => pesos(f.cobrado) },
    {
      clave: 'pagado',
      titulo: 'Pagado a proveedores',
      numero: true,
      celda: (f) => pesos(f.pagado),
    },
    { clave: 'gastos', titulo: 'Gastos sin DTE', numero: true, celda: (f) => pesos(f.gastos) },
    {
      clave: 'neto',
      titulo: 'Neto',
      numero: true,
      celda: (f) => (
        <strong className={f.neto < 0 ? 'text-destructive' : undefined}>{pesos(f.neto)}</strong>
      ),
    },
  ];
  const t = datos.datos?.totales;
  return (
    <div className="grid gap-4">
      <Aviso>{datos.error}</Aviso>
      {datos.cargando && !datos.datos && <Cargando />}
      <TablaDatos
        clave="flujo-real"
        columnas={columnas}
        filas={[...(datos.datos?.meses ?? [])].reverse()}
        idDe={(f) => f.periodo}
        etiquetaDe={(f) => nombreMes(f.periodo)}
        cargando={datos.cargando}
        filtros={
          <select
            aria-label="Meses"
            className={claseSelect}
            value={meses}
            onChange={(e) => setMeses(Number(e.target.value))}
          >
            {[6, 12, 24].map((n) => (
              <option key={n} value={n}>
                Últimos {n} meses
              </option>
            ))}
          </select>
        }
        pie={
          t && (
            <p className="text-sm">
              En el periodo: cobrado {pesos(t.cobrado)}, pagado {pesos(t.pagado)}, gastos{' '}
              {pesos(t.gastos)}, neto <strong>{pesos(t.neto)}</strong>.
            </p>
          )
        }
      />
      <p className="text-xs text-muted-foreground">
        Cuenta los cobros y pagos registrados en Cobros y pagos (sin los anulados) y los gastos sin
        DTE, por su fecha.
      </p>
    </div>
  );
}

export function Cifra({
  titulo,
  valor,
  detalle,
  alerta,
  a,
}: {
  titulo: string;
  valor: string;
  detalle?: string;
  alerta?: boolean;
  a?: string;
}) {
  const cuerpo = (
    <>
      <div className="text-xs text-muted-foreground">{titulo}</div>
      <div className={cn('text-xl font-semibold tabular-nums', alerta && 'text-destructive')}>
        {valor}
      </div>
      {detalle && <div className="text-xs text-muted-foreground">{detalle}</div>}
    </>
  );
  return a ? (
    <Link to={a} className="rounded-lg border bg-card px-4 py-3 no-underline hover:bg-accent">
      {cuerpo}
    </Link>
  ) : (
    <div className="rounded-lg border bg-card px-4 py-3">{cuerpo}</div>
  );
}
