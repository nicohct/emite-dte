import { Ban, CheckCheck, HandCoins, Receipt, Wallet } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { get, mensajeDeError, post, api } from '../api';
import { Aviso, Cargando } from '../componentes';
import { Antiguedad } from './Antiguedad';
import { TIPO_CORTO, fecha, hoyChile, pesos, rut } from '../formato';
import { useCarga, useDiferido, useEmisor, useSesion } from '../hooks';
import type {
  CuentaTesoreria,
  DocumentoPorPagar,
  EstadoPago,
  ListadoPorPagar,
  MedioPago,
  Pagina,
  PagoRegistrado,
  SentidoPago,
} from '../tipos';
import { Boton } from '../ui/boton';
import { CabeceraPagina } from '../ui/cabecera';
import { CampoFormulario, Entrada, Selector } from '../ui/campo';
import { cn } from '../ui/cn';
import { Insignia, type TonoInsignia } from '../ui/insignia';
import { TablaDatos, type ColumnaTabla } from '../ui/tabla-datos';
import { EstadoVacio } from '../ui/vacio';
import { Ventana } from '../ui/ventana';

export const MEDIOS: Record<MedioPago, string> = {
  transferencia: 'Transferencia',
  efectivo: 'Efectivo',
  cheque: 'Cheque',
  tarjeta: 'Tarjeta',
  deposito: 'Depósito',
  otro: 'Otro',
};

const ESTADOS: Record<EstadoPago, { texto: string; tono: TonoInsignia }> = {
  pendiente: { texto: 'Pendiente', tono: 'neutro' },
  parcial: { texto: 'Abonada', tono: 'info' },
  vencida: { texto: 'Vencida', tono: 'peligro' },
  pagada: { texto: 'Pagada', tono: 'exito' },
};

const FILTROS: Record<string, string> = {
  abiertos: 'Con saldo',
  vencida: 'Vencidas',
  parcial: 'Abonadas',
  pendiente: 'Pendientes',
  pagada: 'Pagadas',
  todos: 'Todas',
};

type Vista = 'cobro' | 'pago' | 'antiguedad' | 'registrados';

const nombreDoc = (d: { tipoDte: number; folio: number | null }) =>
  `${TIPO_CORTO[d.tipoDte] ?? d.tipoDte} ${d.folio ?? ''}`;

/**
 * Cobros y pagos: lo que falta por cobrar de lo emitido y por pagar de lo
 * recibido, con su vencimiento; registrar un pago, marcar varias como pagadas y el historial.
 */
export function CobrosPagos() {
  const { emisor } = useEmisor();
  const sesion = useSesion();
  const registra = sesion.tiene('finanzas:sensible');
  const configura = sesion.tiene('finanzas:modificar');
  const [params, setParams] = useSearchParams();
  const vista = (params.get('vista') as Vista) || 'cobro';
  const cambiarVista = (v: Vista) => setParams({ vista: v }, { replace: true });
  const config = useCarga(
    () => get<{ pagosDesde: string | null }>(`/pagos/config?emisorId=${emisor.id}`),
    [emisor.id],
  );
  const cuentas = useCarga(
    () => get<CuentaTesoreria[]>(`/tesoreria/cuentas?emisorId=${emisor.id}`),
    [emisor.id],
  );

  return (
    <div className="ui mx-auto grid w-full gap-4">
      <CabeceraPagina
        titulo="Cobros y pagos"
        descripcion="Lo que falta por cobrar de lo emitido y por pagar de lo recibido, con su vencimiento. Las notas de crédito que citan un documento rebajan su saldo."
        acciones={
          <Boton asChild>
            <Link to="/tesoreria">
              <Wallet aria-hidden />
              Cuentas
            </Link>
          </Boton>
        }
      />
      {config.datos && !config.datos.pagosDesde && (
        <PagosDesde puede={configura} alGuardar={config.recargar} />
      )}
      <div role="tablist" className="flex gap-1 border-b">
        {(
          [
            ['cobro', 'Por cobrar'],
            ['pago', 'Por pagar'],
            ['antiguedad', 'Antigüedad'],
            ['registrados', 'Registrados'],
          ] as const
        ).map(([v, texto]) => (
          <button
            key={v}
            role="tab"
            aria-selected={vista === v}
            onClick={() => cambiarVista(v)}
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
      {vista === 'registrados' ? (
        <Registrados puedeAnular={registra} />
      ) : vista === 'antiguedad' ? (
        <Antiguedad />
      ) : (
        <PorPagar
          key={vista}
          sentido={vista}
          registra={registra}
          cuentas={(cuentas.datos ?? []).filter((c) => c.activa)}
        />
      )}
      {config.datos?.pagosDesde && (
        <p className="text-xs text-muted-foreground">
          Lo emitido o recibido antes del {fecha(config.datos.pagosDesde)} se da por pagado.
          {configura && (
            <>
              {' '}
              <PagosDesde
                puede
                compacto
                alGuardar={config.recargar}
                actual={config.datos.pagosDesde}
              />
            </>
          )}
        </p>
      )}
    </div>
  );
}

/** Desde cuándo se registran cobros y pagos: el historial anterior se da por pagado. */
function PagosDesde({
  puede,
  compacto,
  actual,
  alGuardar,
}: {
  puede: boolean;
  compacto?: boolean;
  actual?: string;
  alGuardar: () => void;
}) {
  const { emisor } = useEmisor();
  const [abierta, setAbierta] = useState(false);
  const [valor, setValor] = useState(actual ?? `${hoyChile().slice(0, 7)}-01`);
  const [error, setError] = useState<string | null>(null);
  const guardar = async (pagosDesde: string | null) => {
    try {
      await api('PUT', '/pagos/config', { emisorId: emisor.id, pagosDesde });
      setAbierta(false);
      alGuardar();
    } catch (e) {
      setError(mensajeDeError(e));
    }
  };
  const ventana = (
    <Ventana
      abierta={abierta}
      alCambiar={setAbierta}
      titulo="Desde cuándo registrar cobros y pagos"
      descripcion="Lo emitido o recibido antes de esta fecha se da por pagado: sirve para no ver como deuda el historial que ya se cobró y pagó fuera de la aplicación."
      pie={
        <>
          {actual && <Boton onClick={() => void guardar(null)}>Contar todo el historial</Boton>}
          <Boton variante="primario" onClick={() => void guardar(valor)}>
            Guardar
          </Boton>
        </>
      }
    >
      <CampoFormulario etiqueta="Desde">
        {(p) => (
          <Entrada {...p} type="date" value={valor} onChange={(e) => setValor(e.target.value)} />
        )}
      </CampoFormulario>
      <Aviso>{error}</Aviso>
    </Ventana>
  );
  if (compacto) {
    return (
      <>
        <Boton
          variante="enlace"
          tamano="chico"
          className="h-auto px-0"
          onClick={() => setAbierta(true)}
        >
          Cambiar
        </Boton>
        {ventana}
      </>
    );
  }
  return (
    <Aviso tipo="info">
      Todo el historial cuenta como por cobrar y por pagar. Si se cobró y pagó fuera de la
      aplicación, indique desde qué fecha registrar los cobros y pagos aquí.{' '}
      {puede ? (
        <Boton
          variante="enlace"
          tamano="chico"
          className="h-auto px-0"
          onClick={() => setAbierta(true)}
        >
          Indicar la fecha
        </Boton>
      ) : (
        'Puede indicarla quien administre las finanzas.'
      )}
      {ventana}
    </Aviso>
  );
}

function PorPagar({
  sentido,
  registra,
  cuentas,
}: {
  sentido: SentidoPago;
  registra: boolean;
  cuentas: CuentaTesoreria[];
}) {
  const { emisor } = useEmisor();
  const [estado, setEstado] = useState('abiertos');
  const [q, setQ] = useState('');
  const diferido = useDiferido(q);
  const lista = useCarga(
    () =>
      get<ListadoPorPagar>(
        `/pagos/documentos?emisorId=${emisor.id}&sentido=${sentido}&estado=${estado}` +
          (diferido ? `&q=${encodeURIComponent(diferido)}` : ''),
      ),
    [emisor.id, sentido, estado, diferido],
  );
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set());
  const [pagando, setPagando] = useState<DocumentoPorPagar | null>(null);
  const [marcando, setMarcando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const filas = lista.datos?.data ?? [];
  const elegidos = filas.filter((d) => seleccion.has(d.id) && d.saldo > 0);
  const cobro = sentido === 'cobro';

  const columnas: ColumnaTabla<DocumentoPorPagar>[] = [
    {
      clave: 'documento',
      titulo: 'Documento',
      fija: true,
      celda: (d) => <span className="whitespace-nowrap">{nombreDoc(d)}</span>,
    },
    {
      clave: 'contraparte',
      titulo: cobro ? 'Cliente' : 'Proveedor',
      principal: true,
      celda: (d) => (
        <div className="grid">
          <span>{d.contraparte.razonSocial}</span>
          <span className="text-xs text-muted-foreground">
            {d.contraparte.rut ? rut(d.contraparte.rut) : ''}
          </span>
        </div>
      ),
    },
    { clave: 'emision', titulo: 'Emisión', celda: (d) => fecha(d.fechaEmision) },
    {
      clave: 'vencimiento',
      titulo: 'Vence',
      celda: (d) => (
        <div className="grid whitespace-nowrap">
          <span>{fecha(d.vencimiento)}</span>
          {d.diasVencido > 0 && (
            <span className="text-xs text-destructive">hace {d.diasVencido} días</span>
          )}
        </div>
      ),
    },
    { clave: 'total', titulo: 'Total', numero: true, celda: (d) => pesos(d.total) },
    {
      clave: 'notas',
      titulo: 'Notas de crédito',
      numero: true,
      oculta: true,
      celda: (d) => (d.notasCredito ? pesos(d.notasCredito) : ''),
    },
    {
      clave: 'pagado',
      titulo: cobro ? 'Cobrado' : 'Pagado',
      numero: true,
      celda: (d) => (d.pagado ? pesos(d.pagado) : ''),
    },
    {
      clave: 'saldo',
      titulo: 'Saldo',
      numero: true,
      fija: true,
      celda: (d) => <strong>{pesos(d.saldo)}</strong>,
    },
    {
      clave: 'estado',
      titulo: 'Estado',
      fija: true,
      celda: (d) => <Insignia tono={ESTADOS[d.estado].tono}>{ESTADOS[d.estado].texto}</Insignia>,
    },
    ...(cobro
      ? []
      : [
          {
            clave: 'categoria',
            titulo: 'Categoría',
            oculta: true,
            celda: (d: DocumentoPorPagar) => d.categoriaGasto ?? '',
          },
        ]),
  ];

  return (
    <>
      {lista.datos && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1 rounded-lg border bg-card px-4 py-2 text-sm">
          <span>
            <strong>{lista.datos.totales.documentos}</strong>{' '}
            {lista.datos.totales.documentos === 1 ? 'documento' : 'documentos'} · Saldo{' '}
            <strong>{pesos(lista.datos.totales.saldo)}</strong>
          </span>
          {lista.datos.totales.vencido > 0 && (
            <Insignia tono="peligro">Vencido {pesos(lista.datos.totales.vencido)}</Insignia>
          )}
          {lista.datos.truncado && (
            <span className="text-muted-foreground">Se muestran los primeros 1000.</span>
          )}
        </div>
      )}
      <Aviso tipo="ok">{aviso}</Aviso>
      <Aviso>{lista.error}</Aviso>
      {lista.cargando && !lista.datos && <Cargando />}
      <TablaDatos
        clave={cobro ? 'por-cobrar' : 'por-pagar'}
        columnas={columnas}
        filas={filas}
        idDe={(d) => d.id}
        etiquetaDe={(d) => `${nombreDoc(d)} de ${d.contraparte.razonSocial}`}
        alAbrirFila={registra ? (d) => d.saldo > 0 && setPagando(d) : undefined}
        {...(registra
          ? {
              seleccion,
              alSeleccionar: (n: Set<string>) =>
                setSeleccion(new Set([...n].filter((id) => filas.find((d) => d.id === id)?.saldo))),
              accionesSeleccion: () => (
                <Boton variante="primario" tamano="chico" onClick={() => setMarcando(true)}>
                  <CheckCheck aria-hidden />
                  Marcar {cobro ? 'cobradas' : 'pagadas'}
                </Boton>
              ),
            }
          : {})}
        accionesFila={(d) =>
          registra && d.saldo > 0
            ? [
                {
                  texto: cobro ? 'Registrar cobro' : 'Registrar pago',
                  icono: HandCoins,
                  alElegir: () => setPagando(d),
                },
              ]
            : []
        }
        cargando={lista.cargando}
        filtros={
          <>
            <Entrada
              type="search"
              className="max-w-xs"
              aria-label="Buscar"
              placeholder={cobro ? 'Cliente o RUT…' : 'Proveedor o RUT…'}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <Selector
              aria-label="Estado"
              className="w-auto"
              value={estado}
              onChange={(e) => setEstado(e.target.value)}
            >
              {Object.entries(FILTROS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Selector>
          </>
        }
        vacio={
          lista.datos && (
            <EstadoVacio
              icono={Receipt}
              titulo={
                estado === 'abiertos'
                  ? cobro
                    ? 'Nada por cobrar'
                    : 'Nada por pagar'
                  : 'Sin documentos con este filtro'
              }
            />
          )
        }
      />
      {pagando && (
        <RegistrarPago
          documento={pagando}
          cuentas={cuentas}
          alCerrar={(hecho) => {
            setPagando(null);
            if (hecho) {
              setAviso(hecho);
              lista.recargar();
            }
          }}
        />
      )}
      {marcando && (
        <MarcarPagadas
          sentido={sentido}
          documentos={elegidos}
          cuentas={cuentas}
          alCerrar={(hecho) => {
            setMarcando(false);
            if (hecho) {
              setAviso(hecho);
              setSeleccion(new Set());
              lista.recargar();
            }
          }}
        />
      )}
    </>
  );
}

function CamposPago({
  fechaPago,
  setFecha,
  medio,
  setMedio,
  cuentaId,
  setCuentaId,
  referencia,
  setReferencia,
  cuentas,
}: {
  fechaPago: string;
  setFecha: (v: string) => void;
  medio: MedioPago;
  setMedio: (v: MedioPago) => void;
  cuentaId: string;
  setCuentaId: (v: string) => void;
  referencia: string;
  setReferencia: (v: string) => void;
  cuentas: CuentaTesoreria[];
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <CampoFormulario etiqueta="Fecha">
        {(p) => (
          <Entrada
            {...p}
            type="date"
            value={fechaPago}
            onChange={(e) => setFecha(e.target.value)}
          />
        )}
      </CampoFormulario>
      <CampoFormulario etiqueta="Medio">
        {(p) => (
          <Selector {...p} value={medio} onChange={(e) => setMedio(e.target.value as MedioPago)}>
            {Object.entries(MEDIOS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Selector>
        )}
      </CampoFormulario>
      <CampoFormulario
        etiqueta="Cuenta"
        ayuda={
          cuentas.length === 0 ? 'Cree las cuentas en «Cuentas» para saber su saldo' : undefined
        }
      >
        {(p) => (
          <Selector {...p} value={cuentaId} onChange={(e) => setCuentaId(e.target.value)}>
            <option value="">Sin cuenta</option>
            {cuentas.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </Selector>
        )}
      </CampoFormulario>
      <CampoFormulario etiqueta="Referencia" ayuda="N° de transferencia, cheque o comprobante">
        {(p) => (
          <Entrada
            {...p}
            value={referencia}
            maxLength={100}
            onChange={(e) => setReferencia(e.target.value)}
          />
        )}
      </CampoFormulario>
    </div>
  );
}

function RegistrarPago({
  documento: d,
  cuentas,
  alCerrar,
}: {
  documento: DocumentoPorPagar;
  cuentas: CuentaTesoreria[];
  alCerrar: (hecho?: string) => void;
}) {
  const { emisor } = useEmisor();
  const [monto, setMonto] = useState(String(d.saldo));
  const [fechaPago, setFecha] = useState(hoyChile());
  const [medio, setMedio] = useState<MedioPago>('transferencia');
  const [cuentaId, setCuentaId] = useState(cuentas.length === 1 ? cuentas[0]!.id : '');
  const [referencia, setReferencia] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const valor = Number(monto.replace(/\D/g, ''));
  const cobro = d.sentido === 'cobro';
  const valido = valor > 0 && valor <= d.saldo;

  const guardar = async () => {
    setOcupado(true);
    setError(null);
    try {
      await post('/pagos', {
        emisorId: emisor.id,
        sentido: d.sentido,
        fecha: fechaPago,
        monto: valor,
        medio,
        ...(cuentaId ? { cuentaId } : {}),
        ...(referencia.trim() ? { referencia: referencia.trim() } : {}),
        asignaciones: [cobro ? { dteId: d.id, monto: valor } : { recibidoId: d.id, monto: valor }],
      });
      alCerrar(`${cobro ? 'Cobro' : 'Pago'} de ${pesos(valor)} registrado en ${nombreDoc(d)}.`);
    } catch (e) {
      setError(mensajeDeError(e));
      setOcupado(false);
    }
  };

  return (
    <Ventana
      abierta
      alCambiar={(a) => !a && alCerrar()}
      titulo={`${cobro ? 'Registrar cobro' : 'Registrar pago'} · ${nombreDoc(d)}`}
      descripcion={`${d.contraparte.razonSocial}. Saldo ${pesos(d.saldo)} de un total de ${pesos(d.total)}.`}
      pie={
        <>
          <Boton onClick={() => alCerrar()} disabled={ocupado}>
            Cancelar
          </Boton>
          <Boton variante="primario" disabled={!valido || ocupado} onClick={() => void guardar()}>
            {ocupado ? 'Guardando…' : 'Registrar'}
          </Boton>
        </>
      }
    >
      <CampoFormulario
        etiqueta="Monto"
        ayuda={
          valor < d.saldo && valor > 0 ? 'Queda como abono: el resto sigue pendiente' : undefined
        }
        error={valor > d.saldo ? 'No puede superar el saldo' : undefined}
      >
        {(p) => (
          <Entrada
            {...p}
            inputMode="numeric"
            className="text-right tabular-nums"
            value={monto}
            onChange={(e) => setMonto(e.target.value)}
          />
        )}
      </CampoFormulario>
      <CamposPago
        {...{
          fechaPago,
          setFecha,
          medio,
          setMedio,
          cuentaId,
          setCuentaId,
          referencia,
          setReferencia,
          cuentas,
        }}
      />
      <Aviso>{error}</Aviso>
    </Ventana>
  );
}

function MarcarPagadas({
  sentido,
  documentos,
  cuentas,
  alCerrar,
}: {
  sentido: SentidoPago;
  documentos: DocumentoPorPagar[];
  cuentas: CuentaTesoreria[];
  alCerrar: (hecho?: string) => void;
}) {
  const { emisor } = useEmisor();
  const [fechaPago, setFecha] = useState(hoyChile());
  const [medio, setMedio] = useState<MedioPago>('transferencia');
  const [cuentaId, setCuentaId] = useState(cuentas.length === 1 ? cuentas[0]!.id : '');
  const [referencia, setReferencia] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const total = documentos.reduce((s, d) => s + d.saldo, 0);
  const cobro = sentido === 'cobro';

  const guardar = async () => {
    setOcupado(true);
    setError(null);
    try {
      const r = await post<{ creados: number; monto: number }>('/pagos/marcar-pagadas', {
        emisorId: emisor.id,
        sentido,
        fecha: fechaPago,
        medio,
        ...(cuentaId ? { cuentaId } : {}),
        ...(referencia.trim() ? { referencia: referencia.trim() } : {}),
        documentos: documentos.map((d) => d.id),
      });
      alCerrar(
        `${r.creados} ${r.creados === 1 ? 'documento marcado' : 'documentos marcados'} como ${cobro ? 'cobrados' : 'pagados'} por ${pesos(r.monto)}.`,
      );
    } catch (e) {
      setError(mensajeDeError(e));
      setOcupado(false);
    }
  };

  return (
    <Ventana
      abierta
      alCambiar={(a) => !a && alCerrar()}
      titulo={`Marcar ${documentos.length} como ${cobro ? 'cobrados' : 'pagados'}`}
      descripcion={`Se registra un ${cobro ? 'cobro' : 'pago'} por documento, por su saldo: ${pesos(total)} en total.`}
      ancho="lg"
      pie={
        <>
          <Boton onClick={() => alCerrar()} disabled={ocupado}>
            Cancelar
          </Boton>
          <Boton
            variante="primario"
            disabled={ocupado || documentos.length === 0}
            onClick={() => void guardar()}
          >
            {ocupado ? 'Guardando…' : `Marcar ${cobro ? 'cobrados' : 'pagados'}`}
          </Boton>
        </>
      }
    >
      <ul className="max-h-48 overflow-y-auto text-sm">
        {documentos.map((d) => (
          <li key={d.id} className="flex justify-between gap-3 py-0.5">
            <span>
              {nombreDoc(d)} · {d.contraparte.razonSocial}
            </span>
            <span className="tabular-nums">{pesos(d.saldo)}</span>
          </li>
        ))}
      </ul>
      <CamposPago
        {...{
          fechaPago,
          setFecha,
          medio,
          setMedio,
          cuentaId,
          setCuentaId,
          referencia,
          setReferencia,
          cuentas,
        }}
      />
      <Aviso>{error}</Aviso>
    </Ventana>
  );
}

function Registrados({ puedeAnular }: { puedeAnular: boolean }) {
  const { emisor } = useEmisor();
  const [sentido, setSentido] = useState('');
  const [anulados, setAnulados] = useState(false);
  const [mas, setMas] = useState<PagoRegistrado[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [anulando, setAnulando] = useState<PagoRegistrado | null>(null);
  const consulta =
    `/pagos?emisorId=${emisor.id}&limit=50&anulados=${anulados ? 'si' : 'no'}` +
    (sentido ? `&sentido=${sentido}` : '');
  const lista = useCarga(async () => {
    const p = await get<Pagina<PagoRegistrado>>(consulta);
    setMas([]);
    setCursor(p.next_cursor);
    return p.data;
  }, [consulta]);
  const filas = [...(lista.datos ?? []), ...mas];
  const cargarMas = async () => {
    if (!cursor) return;
    const p = await get<Pagina<PagoRegistrado>>(`${consulta}&cursor=${cursor}`);
    setMas((m) => [...m, ...p.data]);
    setCursor(p.next_cursor);
  };

  const columnas: ColumnaTabla<PagoRegistrado>[] = [
    { clave: 'fecha', titulo: 'Fecha', fija: true, celda: (p) => fecha(p.fecha) },
    {
      clave: 'sentido',
      titulo: 'Tipo',
      celda: (p) => (
        <Insignia tono={p.sentido === 'cobro' ? 'exito' : 'info'}>
          {p.sentido === 'cobro' ? 'Cobro' : 'Pago'}
        </Insignia>
      ),
    },
    {
      clave: 'contraparte',
      titulo: 'Cliente o proveedor',
      principal: true,
      celda: (p) => p.empresa?.razonSocial ?? p.asignaciones[0]?.recibido?.razonSocialEmisor ?? '',
    },
    {
      clave: 'documentos',
      titulo: 'Documentos',
      celda: (p) =>
        p.asignaciones
          .map((a) => (a.dte ? nombreDoc(a.dte) : a.recibido ? nombreDoc(a.recibido) : ''))
          .join(', '),
    },
    { clave: 'medio', titulo: 'Medio', celda: (p) => MEDIOS[p.medio] },
    { clave: 'cuenta', titulo: 'Cuenta', celda: (p) => p.cuenta?.nombre ?? '' },
    { clave: 'referencia', titulo: 'Referencia', oculta: true, celda: (p) => p.referencia ?? '' },
    {
      clave: 'monto',
      titulo: 'Monto',
      numero: true,
      fija: true,
      celda: (p) => (
        <span className={p.anuladoEn ? 'line-through' : undefined}>{pesos(p.monto)}</span>
      ),
    },
  ];

  return (
    <>
      <Aviso>{lista.error}</Aviso>
      {lista.cargando && !lista.datos && <Cargando />}
      <TablaDatos
        clave="pagos-registrados"
        columnas={columnas}
        filas={filas}
        idDe={(p) => p.id}
        etiquetaDe={(p) => `${p.sentido} del ${fecha(p.fecha)} por ${pesos(p.monto)}`}
        claseFila={(p) => (p.anuladoEn ? 'text-muted-foreground' : undefined)}
        accionesFila={(p) =>
          puedeAnular && !p.anuladoEn
            ? [{ texto: 'Anular', icono: Ban, peligro: true, alElegir: () => setAnulando(p) }]
            : []
        }
        cargando={lista.cargando}
        filtros={
          <>
            <Selector
              aria-label="Tipo"
              className="w-auto"
              value={sentido}
              onChange={(e) => setSentido(e.target.value)}
            >
              <option value="">Cobros y pagos</option>
              <option value="cobro">Cobros</option>
              <option value="pago">Pagos</option>
            </Selector>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={anulados}
                onChange={(e) => setAnulados(e.target.checked)}
              />
              Incluir anulados
            </label>
          </>
        }
        vacio={
          lista.datos && (
            <EstadoVacio icono={HandCoins} titulo="Aún no hay cobros ni pagos registrados" />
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
      {anulando && (
        <AnularPago
          pago={anulando}
          alCerrar={(hecho) => {
            setAnulando(null);
            if (hecho) lista.recargar();
          }}
        />
      )}
    </>
  );
}

function AnularPago({
  pago,
  alCerrar,
}: {
  pago: PagoRegistrado;
  alCerrar: (hecho?: boolean) => void;
}) {
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const anular = async () => {
    setOcupado(true);
    try {
      await post(`/pagos/${pago.id}/anular`, { motivo: motivo.trim() });
      alCerrar(true);
    } catch (e) {
      setError(mensajeDeError(e));
      setOcupado(false);
    }
  };
  return (
    <Ventana
      abierta
      alCambiar={(a) => !a && alCerrar()}
      titulo={`¿Anular el ${pago.sentido === 'cobro' ? 'cobro' : 'pago'} de ${pesos(pago.monto)}?`}
      descripcion="Deja de contar en los saldos de los documentos y de la cuenta. Queda en el historial con el motivo."
      pie={
        <>
          <Boton onClick={() => alCerrar()} disabled={ocupado}>
            Cancelar
          </Boton>
          <Boton
            variante="peligro"
            disabled={!motivo.trim() || ocupado}
            onClick={() => void anular()}
          >
            Anular
          </Boton>
        </>
      }
    >
      <CampoFormulario etiqueta="Motivo">
        {(p) => (
          <Entrada
            {...p}
            value={motivo}
            maxLength={500}
            onChange={(e) => setMotivo(e.target.value)}
          />
        )}
      </CampoFormulario>
      <Aviso>{error}</Aviso>
    </Ventana>
  );
}
