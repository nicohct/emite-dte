import { BellRing, FileText, Mail, Scale } from 'lucide-react';
import { useState } from 'react';
import { api, get, mensajeDeError, post } from '../api';
import { Aviso, Cargando } from '../componentes';
import { TIPO_CORTO, fecha, pesos, rut } from '../formato';
import { useCarga, useEmisor, useSesion } from '../hooks';
import type {
  Antiguedad as DatosAntiguedad,
  ConfigPagos,
  EstadoCuenta,
  MedioPago,
  ResultadoRecordatorios,
  SentidoPago,
  TramosAntiguedad,
} from '../tipos';
import { Boton } from '../ui/boton';
import { AreaTexto, CampoFormulario, Entrada } from '../ui/campo';
import { Insignia } from '../ui/insignia';
import { TablaDatos, type ColumnaTabla } from '../ui/tabla-datos';
import { EstadoVacio } from '../ui/vacio';
import { Ventana } from '../ui/ventana';

const MEDIOS: Record<MedioPago, string> = {
  transferencia: 'Transferencia',
  efectivo: 'Efectivo',
  cheque: 'Cheque',
  tarjeta: 'Tarjeta',
  deposito: 'Depósito',
  otro: 'Otro',
};

export const TRAMOS: Array<[keyof TramosAntiguedad, string]> = [
  ['al_dia', 'Por vencer'],
  ['0_30', '1 a 30 días'],
  ['31_60', '31 a 60'],
  ['61_90', '61 a 90'],
  ['mas_90', 'Más de 90'],
];

type Fila = DatosAntiguedad['filas'][number];

/**
 * Antigüedad de saldos: lo abierto por cliente o proveedor en tramos de días
 * vencidos, con el estado de cuenta de cada uno y los recordatorios de cobro en lote.
 */
export function Antiguedad() {
  const { emisor } = useEmisor();
  const sesion = useSesion();
  const envia = sesion.tiene('finanzas:modificar');
  const [sentido, setSentido] = useState<SentidoPago>('cobro');
  const [viendo, setViendo] = useState<string | null>(null);
  const [recordando, setRecordando] = useState(false);
  const datos = useCarga(
    () => get<DatosAntiguedad>(`/pagos/antiguedad?emisorId=${emisor.id}&sentido=${sentido}`),
    [emisor.id, sentido],
  );
  const t = datos.datos?.totales;

  const columnas: ColumnaTabla<Fila>[] = [
    {
      clave: 'contraparte',
      titulo: sentido === 'cobro' ? 'Cliente' : 'Proveedor',
      principal: true,
      celda: (f) => (
        <div className="grid">
          <span>{f.contraparte.razonSocial}</span>
          <span className="text-xs text-muted-foreground">
            {[f.contraparte.rut ? rut(f.contraparte.rut) : null, `${f.documentos} doc.`]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </div>
      ),
    },
    ...TRAMOS.map(([k, titulo]): ColumnaTabla<Fila> => ({
      clave: k,
      titulo,
      numero: true,
      celda: (f) =>
        f[k] ? (
          <span className={k === 'mas_90' || k === '61_90' ? 'text-destructive' : undefined}>
            {pesos(f[k])}
          </span>
        ) : (
          <span className="text-muted-foreground">-</span>
        ),
    })),
    {
      clave: 'total',
      titulo: 'Total',
      numero: true,
      fija: true,
      celda: (f) => <strong>{pesos(f.total)}</strong>,
    },
  ];

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label="Qué ver" className="flex gap-1">
          {(
            [
              ['cobro', 'Por cobrar'],
              ['pago', 'Por pagar'],
            ] as const
          ).map(([v, texto]) => (
            <Boton
              key={v}
              role="radio"
              aria-checked={sentido === v}
              variante={sentido === v ? 'secundario' : 'fantasma'}
              onClick={() => setSentido(v)}
            >
              {texto}
            </Boton>
          ))}
        </div>
        {sentido === 'cobro' && envia && (
          <Boton className="ml-auto" onClick={() => setRecordando(true)}>
            <BellRing aria-hidden />
            Recordatorios de cobro
          </Boton>
        )}
      </div>
      {t && t.total > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
          {TRAMOS.map(([k, titulo]) => (
            <div key={k} className="rounded-lg border bg-card px-3 py-2">
              <div className="text-xs text-muted-foreground">{titulo}</div>
              <div className="font-medium tabular-nums">{pesos(t[k])}</div>
            </div>
          ))}
          <div className="rounded-lg border bg-card px-3 py-2">
            <div className="text-xs text-muted-foreground">
              Total al {fecha(datos.datos!.corte)}
            </div>
            <div className="font-semibold tabular-nums">{pesos(t.total)}</div>
          </div>
        </div>
      )}
      <Aviso>{datos.error}</Aviso>
      {datos.cargando && !datos.datos && <Cargando />}
      <TablaDatos
        clave={`antiguedad-${sentido}`}
        columnas={columnas}
        filas={datos.datos?.filas ?? []}
        idDe={(f) => f.contraparte.id ?? f.contraparte.rut ?? f.contraparte.razonSocial}
        etiquetaDe={(f) => f.contraparte.razonSocial}
        alAbrirFila={(f) => f.contraparte.id && setViendo(f.contraparte.id)}
        accionesFila={(f) =>
          f.contraparte.id
            ? [
                {
                  texto: 'Estado de cuenta',
                  icono: FileText,
                  alElegir: () => setViendo(f.contraparte.id),
                },
              ]
            : []
        }
        cargando={datos.cargando}
        vacio={
          datos.datos && (
            <EstadoVacio
              icono={Scale}
              titulo={sentido === 'cobro' ? 'Nada por cobrar' : 'Nada por pagar'}
              descripcion="No hay documentos con saldo pendiente."
            />
          )
        }
      />
      {viendo && (
        <VentanaEstadoCuenta
          empresaId={viendo}
          sentido={sentido}
          alCerrar={() => setViendo(null)}
        />
      )}
      {recordando && (
        <VentanaRecordatorios
          alCerrar={(enviados) => {
            setRecordando(false);
            if (enviados) datos.recargar();
          }}
        />
      )}
    </div>
  );
}

/** Estado de cuenta de un cliente o proveedor; a un cliente se le puede enviar por correo. */
export function VentanaEstadoCuenta({
  empresaId,
  sentido,
  alCerrar,
}: {
  empresaId: string;
  sentido: SentidoPago;
  alCerrar: () => void;
}) {
  const { emisor } = useEmisor();
  const sesion = useSesion();
  const puedeEnviar = sentido === 'cobro' && sesion.tiene('finanzas:modificar');
  const estado = useCarga(
    () =>
      get<EstadoCuenta>(
        `/pagos/estado-cuenta?emisorId=${emisor.id}&empresaId=${empresaId}&sentido=${sentido}`,
      ),
    [emisor.id, empresaId, sentido],
  );
  const [enviando, setEnviando] = useState(false);
  const [para, setPara] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [listo, setListo] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const e = estado.datos;
  const destinos = (para ?? e?.correos.join(', ') ?? '')
    .split(/[,;\s]+/)
    .map((x) => x.trim())
    .filter(Boolean);

  const enviar = async () => {
    setOcupado(true);
    setError(null);
    try {
      const r = await post<{ para: string[] }>('/pagos/estado-cuenta/enviar', {
        emisorId: emisor.id,
        empresaId,
        para: destinos,
      });
      setListo(`Quedó en cola para ${r.para.join(', ')}.`);
      setEnviando(false);
    } catch (err) {
      setError(mensajeDeError(err));
    } finally {
      setOcupado(false);
    }
  };

  return (
    <Ventana
      abierta
      alCambiar={(a) => !a && alCerrar()}
      titulo={e ? `Estado de cuenta · ${e.empresa.razonSocial}` : 'Estado de cuenta'}
      descripcion={e ? `${rut(e.empresa.rut)} · al ${fecha(e.corte)}` : undefined}
      ancho="xl"
      pie={
        <>
          <Boton onClick={alCerrar}>Cerrar</Boton>
          {puedeEnviar && e && !enviando && (
            <Boton variante="primario" onClick={() => setEnviando(true)}>
              <Mail aria-hidden />
              Enviar por correo
            </Boton>
          )}
          {enviando && (
            <Boton
              variante="primario"
              disabled={destinos.length === 0 || ocupado}
              onClick={() => void enviar()}
            >
              {ocupado ? 'Enviando…' : `Enviar a ${destinos.length || 'nadie'}`}
            </Boton>
          )}
        </>
      }
    >
      <Aviso>{estado.error}</Aviso>
      {estado.cargando && !e && <Cargando />}
      {e && (
        <div className="grid gap-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
            {TRAMOS.map(([k, titulo]) => (
              <div key={k} className="rounded-md border px-2 py-1">
                <div className="text-xs text-muted-foreground">{titulo}</div>
                <div className="text-sm tabular-nums">{pesos(e.totales[k])}</div>
              </div>
            ))}
            <div className="rounded-md border px-2 py-1">
              <div className="text-xs text-muted-foreground">Total</div>
              <div className="text-sm font-semibold tabular-nums">{pesos(e.totales.total)}</div>
            </div>
          </div>
          {e.documentos.length === 0 ? (
            <p className="text-sm text-muted-foreground">No hay documentos con saldo pendiente.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="py-1 font-medium">Documento</th>
                  <th className="font-medium">Emisión</th>
                  <th className="font-medium">Vence</th>
                  <th className="text-right font-medium">Total</th>
                  <th className="text-right font-medium">Saldo</th>
                </tr>
              </thead>
              <tbody>
                {e.documentos.map((d) => (
                  <tr key={d.id} className="border-t">
                    <td className="py-1">
                      {TIPO_CORTO[d.tipoDte] ?? d.tipoDte} {d.folio}
                    </td>
                    <td>{fecha(d.fechaEmision)}</td>
                    <td>
                      {fecha(d.vencimiento)}{' '}
                      {d.diasVencido > 0 && (
                        <Insignia tono="peligro">{d.diasVencido} días</Insignia>
                      )}
                    </td>
                    <td className="text-right tabular-nums">{pesos(d.total)}</td>
                    <td className="text-right font-medium tabular-nums">{pesos(d.saldo)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {e.pagos.length > 0 && (
            <div className="grid gap-1">
              <h3 className="text-sm font-medium">
                Últimos {sentido === 'cobro' ? 'cobros' : 'pagos'}
              </h3>
              <ul className="grid gap-0.5 text-sm text-muted-foreground">
                {e.pagos.map((p) => (
                  <li key={p.id}>
                    {fecha(p.fecha)} · {pesos(p.monto)} · {MEDIOS[p.medio]}
                    {p.referencia ? ` · ${p.referencia}` : ''}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {enviando && (
            <CampoFormulario
              etiqueta="Para"
              ayuda={
                e.correos.length
                  ? 'Los correos DTE del cliente; puede cambiarlos (separados por coma)'
                  : 'El cliente no tiene correo DTE ni contacto con correo: escriba uno'
              }
            >
              {(p) => (
                <Entrada
                  {...p}
                  value={para ?? e.correos.join(', ')}
                  onChange={(ev) => setPara(ev.target.value)}
                />
              )}
            </CampoFormulario>
          )}
          <Aviso tipo="ok">{listo}</Aviso>
          <Aviso>{error}</Aviso>
        </div>
      )}
    </Ventana>
  );
}

/**
 * Recordatorios de cobro en lote: primero se arman (simulación) para revisar a quién va cada uno y
 * qué dice; recién al confirmar se encolan.
 */
function VentanaRecordatorios({ alCerrar }: { alCerrar: (enviados?: boolean) => void }) {
  const { emisor } = useEmisor();
  const config = useCarga(
    () => get<ConfigPagos>(`/pagos/config?emisorId=${emisor.id}`),
    [emisor.id],
  );
  const vista = useCarga(
    () =>
      post<ResultadoRecordatorios>('/pagos/recordatorios', {
        emisorId: emisor.id,
        simular: true,
      }),
    [emisor.id, config.datos?.plantillaRecordatorio],
  );
  const [elegidos, setElegidos] = useState<Set<string> | null>(null);
  const [editando, setEditando] = useState(false);
  const [plantilla, setPlantilla] = useState('');
  const [resultado, setResultado] = useState<ResultadoRecordatorios | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const filas = vista.datos?.data ?? [];
  const conCorreo = filas.filter((f) => f.para.length > 0);
  const marcados = elegidos ?? new Set(conCorreo.map((f) => f.empresaId));
  const alternar = (id: string) => {
    const s = new Set(marcados);
    if (s.has(id)) s.delete(id);
    else s.add(id);
    setElegidos(s);
  };

  const guardarPlantilla = async () => {
    setOcupado(true);
    setError(null);
    try {
      const texto = plantilla.trim();
      await api('PUT', '/pagos/config', {
        emisorId: emisor.id,
        plantillaRecordatorio:
          !texto || texto === config.datos?.plantillaPorOmision.trim() ? null : texto,
      });
      setEditando(false);
      config.recargar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(false);
    }
  };

  const enviar = async () => {
    setOcupado(true);
    setError(null);
    try {
      const r = await post<ResultadoRecordatorios>('/pagos/recordatorios', {
        emisorId: emisor.id,
        empresaIds: [...marcados],
        simular: false,
      });
      setResultado(r);
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(false);
    }
  };

  return (
    <Ventana
      abierta
      alCambiar={(a) => !a && alCerrar(!!resultado)}
      titulo="Recordatorios de cobro"
      descripcion="Un correo por cliente con algo vencido, con todo lo que tiene abierto. Revise a quién va y qué dice antes de enviar."
      ancho="xl"
      pie={
        resultado ? (
          <Boton variante="primario" onClick={() => alCerrar(true)}>
            Listo
          </Boton>
        ) : editando ? (
          <>
            <Boton onClick={() => setEditando(false)} disabled={ocupado}>
              Cancelar
            </Boton>
            <Boton variante="primario" disabled={ocupado} onClick={() => void guardarPlantilla()}>
              Guardar plantilla
            </Boton>
          </>
        ) : (
          <>
            <Boton onClick={() => alCerrar()}>Cancelar</Boton>
            <Boton
              disabled={!config.datos}
              onClick={() => {
                setPlantilla(
                  config.datos?.plantillaRecordatorio ?? config.datos?.plantillaPorOmision ?? '',
                );
                setEditando(true);
              }}
            >
              Editar plantilla
            </Boton>
            <Boton
              variante="primario"
              disabled={marcados.size === 0 || ocupado}
              onClick={() => void enviar()}
            >
              {ocupado
                ? 'Enviando…'
                : `Enviar ${marcados.size} ${marcados.size === 1 ? 'recordatorio' : 'recordatorios'}`}
            </Boton>
          </>
        )
      }
    >
      {resultado ? (
        <Aviso tipo="ok">
          {resultado.encolados === 1
            ? 'Quedó 1 recordatorio en cola.'
            : `Quedaron ${resultado.encolados} recordatorios en cola.`}{' '}
          Cada envío queda en el registro de cambios del cliente.
        </Aviso>
      ) : editando ? (
        <CampoFormulario
          etiqueta="Plantilla"
          ayuda="Use {cliente}, {documentos}, {total}, {vencido} y {empresa}; se reemplazan en cada correo."
        >
          {(p) => (
            <AreaTexto
              {...p}
              rows={14}
              value={plantilla}
              maxLength={4000}
              onChange={(e) => setPlantilla(e.target.value)}
            />
          )}
        </CampoFormulario>
      ) : (
        <>
          <Aviso>{vista.error}</Aviso>
          {vista.cargando && !vista.datos && <Cargando />}
          {vista.datos && filas.length === 0 && (
            <p className="text-sm text-muted-foreground">
              No hay clientes con documentos vencidos.
            </p>
          )}
          <ul className="grid gap-2">
            {filas.map((f) => (
              <li key={f.empresaId} className="rounded-md border p-2">
                <label className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    className="mt-1 size-4 accent-primary"
                    disabled={f.para.length === 0}
                    checked={marcados.has(f.empresaId)}
                    onChange={() => alternar(f.empresaId)}
                  />
                  <span className="grid flex-1 gap-0.5 text-sm">
                    <span className="flex flex-wrap items-center gap-2">
                      <strong>{f.razonSocial}</strong>
                      <span className="tabular-nums">
                        vencido {pesos(f.vencido)} de {pesos(f.total)}
                      </span>
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {f.motivo ?? `Para ${f.para.join(', ')}`}
                    </span>
                  </span>
                </label>
                <details className="mt-1 text-sm">
                  <summary className="cursor-pointer text-xs text-muted-foreground">
                    Ver el correo
                  </summary>
                  <p className="mt-1 text-xs font-medium">{f.asunto}</p>
                  <pre className="mt-1 whitespace-pre-wrap font-sans text-xs">{f.texto}</pre>
                </details>
              </li>
            ))}
          </ul>
          {vista.datos && vista.datos.sinFicha.length > 0 && (
            <p className="text-xs text-muted-foreground">
              Sin ficha en clientes, no se les puede enviar: {vista.datos.sinFicha.join(', ')}.
            </p>
          )}
        </>
      )}
      <Aviso>{error}</Aviso>
    </Ventana>
  );
}
