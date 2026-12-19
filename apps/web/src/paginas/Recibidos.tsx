import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, archivo, entregar, get, mensajeDeError, post } from '../api';
import { Aviso, Campo, Cargando, Modal } from '../componentes';
import { TIPO_CORTO, fecha, fechaHora, numero, pesos, rut } from '../formato';
import { useCarga, useDiferido, useEmisor, useSesion } from '../hooks';
import { BarraTotales, Th, type Columna } from '../listados';
import type {
  AccionSii,
  OrdenCompraListado,
  Pagina,
  PaginaOrdenesCompra,
  Recibido,
  RecibidoDetalle,
} from '../tipos';

/** Tipos que el SII deja aceptar o reclamar por su web service. */
const TIPOS_SII = [33, 34, 43];

const ACCIONES_SII: Record<AccionSii, string> = {
  ACD: 'Acepta el contenido',
  ERM: 'Otorga recibo de mercaderías o servicios',
  RCD: 'Reclamo al contenido',
  RFP: 'Reclamo por falta parcial de mercaderías',
  RFT: 'Reclamo por falta total de mercaderías',
};

const FILTROS = {
  vigentes: 'Por revisar (plazo abierto)',
  pendiente: 'Pendientes',
  aceptado: 'Aceptados',
  reclamado: 'Reclamados',
  todos: 'Todos',
} as const;

const COLUMNAS: Columna[] = [
  { clave: 'proveedor', titulo: 'Proveedor', orden: 'proveedor', fija: true },
  { clave: 'documento', titulo: 'Documento', orden: 'folio', fija: true },
  { clave: 'emision', titulo: 'Emisión', orden: 'emision', fija: true },
  { clave: 'total', titulo: 'Total', orden: 'total', num: true, fija: true },
  { clave: 'recibido', titulo: 'Recibido', orden: 'recibido', fija: true },
  { clave: 'plazo', titulo: 'Plazo', orden: 'plazo', fija: true },
  { clave: 'verificacion', titulo: 'Verificación', fija: true },
  { clave: 'acciones', titulo: '', fija: true },
];

function Plazo({ r }: { r: Recibido }) {
  if (r.estado !== 'pendiente') {
    return (
      <span
        className={`insignia ${r.estado === 'aceptado' ? 'verde' : 'rojo'}`}
        title={
          r.siiAccion
            ? `Registrado en el SII: ${ACCIONES_SII[r.siiAccion]}`
            : 'Registrado sólo aquí, no en el SII'
        }
      >
        {r.estado === 'aceptado' ? 'Aceptado' : 'Reclamado'}
        {r.siiAccion ? ' en el SII' : ''}
      </span>
    );
  }
  if (r.diasParaReclamar < 0) {
    return (
      <span className="insignia gris" title="Sin reclamo dentro del plazo: aceptado tácitamente">
        Plazo vencido
      </span>
    );
  }
  const clase = r.diasParaReclamar <= 2 ? 'rojo' : r.diasParaReclamar <= 4 ? 'amarillo' : 'gris';
  return (
    <span className={`insignia ${clase}`} title={`Hasta el ${fecha(r.plazoReclamo)}`}>
      {r.diasParaReclamar === 0 ? 'Vence hoy' : `${r.diasParaReclamar} día(s)`}
    </span>
  );
}

/**
 * Bandeja de documentos recibidos (ADR-018): lo que llegó a la casilla de intercambio o se trajo del
 * SII, verificado, con los días que quedan para reclamar (8 corridos desde la recepción).
 */
export function Recibidos() {
  const { emisor } = useEmisor();
  const { puede } = useSesion();
  // ?q= llega desde el Registro de compras: buscar ese folio entre todos, no sólo los vigentes.
  const [params] = useSearchParams();
  const qInicial = params.get('q') ?? '';
  const [filtro, setFiltro] = useState<keyof typeof FILTROS>(qInicial ? 'todos' : 'vigentes');
  const [q, setQ] = useState(qInicial);
  const [tipo, setTipo] = useState('');
  const [periodo, setPeriodo] = useState('');
  const [montoMin, setMontoMin] = useState('');
  const [montoMax, setMontoMax] = useState('');
  const [orden, setOrden] = useState<string>('');
  const [direccion, setDireccion] = useState<'asc' | 'desc'>('desc');
  const qDiferido = useDiferido(q);
  const [cursor, setCursor] = useState<string | null>(null);
  const [detalle, setDetalle] = useState<Recibido | null>(null);
  // ?id= llega desde una orden de compra: abre ese documento.
  const idInicial = params.get('id');
  useEffect(() => {
    if (!idInicial) return;
    get<Recibido>(`/recibidos/${idInicial}`)
      .then(setDetalle)
      .catch(() => undefined);
  }, [idInicial]);
  const [registrando, setRegistrando] = useState<{
    r: Recibido;
    estado: Recibido['estado'];
  } | null>(null);
  const [tramitando, setTramitando] = useState<{
    r: Recibido;
    decision: 'aceptar' | 'reclamar';
  } | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const base = new URLSearchParams({ emisorId: emisor.id });
  if (filtro !== 'todos') base.set('estado', filtro);
  if (qDiferido.trim()) base.set('q', qDiferido.trim());
  if (tipo) base.set('tipo', tipo);
  if (periodo) base.set('periodo', periodo);
  if (montoMin) base.set('monto_min', montoMin);
  if (montoMax) base.set('monto_max', montoMax);
  if (orden) {
    base.set('orden', orden);
    base.set('direccion', direccion);
  }
  const consulta = base.toString();
  const lista = useCarga(() => {
    const p = new URLSearchParams(base);
    p.set('limit', '50');
    if (cursor) p.set('cursor', cursor);
    return get<Pagina<Recibido>>(`/recibidos?${p.toString()}`);
  }, [consulta, cursor]);
  const ordenActivo = orden || (filtro === 'vigentes' ? 'plazo' : 'recibido');
  const direccionActiva = orden ? direccion : filtro === 'vigentes' ? 'asc' : 'desc';
  const ordenarPor = (columna: string) => {
    if (ordenActivo === columna) setDireccion(direccionActiva === 'asc' ? 'desc' : 'asc');
    else {
      setOrden(columna);
      setDireccion(columna === 'plazo' || columna === 'proveedor' ? 'asc' : 'desc');
    }
    if (!orden) setOrden(columna);
    setCursor(null);
  };

  const descargar = async (r: Recibido, acuse: boolean) => {
    const blob = await archivo(`/recibidos/${r.id}/xml${acuse ? '?acuse=1' : ''}`);
    entregar(
      blob,
      `${r.rutEmisor}_T${r.tipoDte}F${r.folio}${acuse ? '_acuse' : ''}.xml`,
      'descargar',
    );
  };

  return (
    <div className="pila ancha">
      <div className="titulo">
        <h1>Documentos recibidos</h1>
        <a
          className="boton"
          href={`/api/v1/recibidos/exportar?${consulta}`}
          download="recibidos.csv"
        >
          Exportar CSV
        </a>
      </div>
      <p className="tenue">
        DTE de proveedores llegados a la casilla de intercambio (con acuse de recibo automático) o
        traídos del SII. Cada uno se verifica (firma y timbre). Una factura se puede aceptar o
        reclamar ante el SII dentro de 8 días corridos desde su recepción; pasado el plazo se
        entiende aceptada. Aceptar o reclamar queda registrado en el SII y no se puede deshacer.
      </p>
      <div className="filtros">
        <select
          value={filtro}
          aria-label="Mostrar"
          onChange={(e) => {
            setFiltro(e.target.value as keyof typeof FILTROS);
            setCursor(null);
          }}
        >
          {Object.entries(FILTROS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <input
          type="search"
          value={q}
          placeholder="Proveedor, RUT o folio"
          onChange={(e) => {
            setQ(e.target.value);
            setCursor(null);
          }}
        />
        <select
          value={tipo}
          aria-label="Tipo"
          onChange={(e) => {
            setTipo(e.target.value);
            setCursor(null);
          }}
        >
          <option value="">Todos los tipos</option>
          {[33, 34, 52, 56, 61].map((t) => (
            <option key={t} value={t}>
              {TIPO_CORTO[t] ?? t}
            </option>
          ))}
        </select>
        <label>
          Mes{' '}
          <input
            type="month"
            value={periodo}
            onChange={(e) => {
              setPeriodo(e.target.value);
              setCursor(null);
            }}
          />
        </label>
        <input
          className="corto"
          inputMode="numeric"
          placeholder="Total desde"
          value={montoMin}
          onChange={(e) => {
            setMontoMin(e.target.value.replace(/\D/g, ''));
            setCursor(null);
          }}
        />
        <input
          className="corto"
          inputMode="numeric"
          placeholder="Total hasta"
          value={montoMax}
          onChange={(e) => {
            setMontoMax(e.target.value.replace(/\D/g, ''));
            setCursor(null);
          }}
        />
      </div>
      <BarraTotales
        ruta={`/recibidos/resumen?${consulta}`}
        extra={puede('admin') && <CompletarLineas alTerminar={lista.recargar} />}
      />
      <Aviso tipo="ok">{aviso}</Aviso>
      {lista.cargando && !lista.datos && <Cargando />}
      <Aviso>{lista.error}</Aviso>
      {lista.datos && lista.datos.data.length === 0 && (
        <p className="tenue">
          {filtro === 'vigentes' ? 'Nada por revisar.' : 'No hay documentos con este filtro.'}
        </p>
      )}
      {lista.datos && lista.datos.data.length > 0 && (
        <div className="tabla-desplazable">
          <table>
            <thead>
              <tr>
                {COLUMNAS.map((c) => (
                  <Th
                    key={c.clave}
                    columna={c}
                    orden={ordenActivo}
                    direccion={direccionActiva}
                    alOrdenar={ordenarPor}
                  />
                ))}
              </tr>
            </thead>
            <tbody>
              {lista.datos.data.map((r) => (
                <tr key={r.id} className="clicable" onClick={() => setDetalle(r)}>
                  <td>
                    {r.razonSocialEmisor}
                    <div className="tenue">{rut(r.rutEmisor)}</div>
                  </td>
                  <td className="sin-corte">
                    {TIPO_CORTO[r.tipoDte] ?? r.tipoDte} <span className="mono">{r.folio}</span>
                    {r.ambiente !== emisor.ambiente && (
                      <div>
                        <span className="insignia amarillo">{r.ambiente}</span>
                      </div>
                    )}
                  </td>
                  <td className="sin-corte">{fecha(r.fechaEmision)}</td>
                  <td className="num">{pesos(r.montoTotal)}</td>
                  <td className="sin-corte">
                    {fechaHora(r.recibidoEn)}
                    <div className="tenue">
                      {r.origen === 'sii' ? 'del SII' : (r.correoDe ?? 'correo')}
                    </div>
                  </td>
                  <td>
                    <Plazo r={r} />
                    {r.estadoNota && <div className="tenue">{r.estadoNota}</div>}
                  </td>
                  <td>
                    {r.errores.length === 0 ? (
                      <span className="insignia verde">Íntegro</span>
                    ) : r.origen === 'sii' && r.errores.length === 1 && !r.firmaValida ? (
                      <span className="insignia gris" title={r.errores[0]}>
                        Copia del SII
                      </span>
                    ) : (
                      <ul className="error">
                        {r.errores.map((e) => (
                          <li key={e}>{e}</li>
                        ))}
                      </ul>
                    )}
                    {r.tieneAcuse && (
                      <div className="tenue">
                        {r.acuseEnviadoEn
                          ? `Acuse enviado a ${r.acuseA ?? ''}`
                          : `Acuse no enviado: ${r.acuseError ?? ''}`}
                      </div>
                    )}
                  </td>
                  <td className="sin-corte" onClick={(e) => e.stopPropagation()}>
                    <button className="enlace" onClick={() => void descargar(r, false)}>
                      XML
                    </button>
                    {r.tieneAcuse && (
                      <button className="enlace" onClick={() => void descargar(r, true)}>
                        Acuse
                      </button>
                    )}
                    {puede('dte:emitir') && r.estado === 'pendiente' && (
                      <>
                        <button
                          className="enlace"
                          onClick={() =>
                            TIPOS_SII.includes(r.tipoDte)
                              ? setTramitando({ r, decision: 'aceptar' })
                              : setRegistrando({ r, estado: 'aceptado' })
                          }
                        >
                          Aceptar
                        </button>
                        <button
                          className="enlace"
                          onClick={() =>
                            TIPOS_SII.includes(r.tipoDte)
                              ? setTramitando({ r, decision: 'reclamar' })
                              : setRegistrando({ r, estado: 'reclamado' })
                          }
                        >
                          Reclamar
                        </button>
                      </>
                    )}
                    {puede('dte:emitir') && r.estado !== 'pendiente' && !r.siiAccion && (
                      <button
                        className="enlace"
                        onClick={() => setRegistrando({ r, estado: 'pendiente' })}
                      >
                        Deshacer
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {lista.datos?.next_cursor && (
        <div>
          <button onClick={() => setCursor(lista.datos!.next_cursor)}>Más</button>
        </div>
      )}
      {detalle && (
        <DetalleRecibido r={detalle} alCerrar={() => setDetalle(null)} alCambiar={lista.recargar} />
      )}
      {tramitando && (
        <TramitarSii
          {...tramitando}
          alCerrar={() => {
            setTramitando(null);
            lista.recargar();
          }}
        />
      )}
      {registrando && (
        <Registrar
          {...registrando}
          alCerrar={() => setRegistrando(null)}
          alGuardar={() => {
            setRegistrando(null);
            setAviso(null);
            lista.recargar();
          }}
        />
      )}
    </div>
  );
}

/** Líneas, referencias e impuestos del XML recibido. */
function DetalleRecibido({
  r,
  alCerrar,
  alCambiar,
}: {
  r: Recibido;
  alCerrar: () => void;
  alCambiar: () => void;
}) {
  const d = useCarga(() => get<RecibidoDetalle>(`/recibidos/${r.id}`), [r.id]);
  const [consultado, setConsultado] = useState<RecibidoDetalle | null>(null);
  const [consultando, setConsultando] = useState(false);
  const [errorSii, setErrorSii] = useState<string | null>(null);
  const x = consultado ?? d.datos;
  const consultarSii = async () => {
    setConsultando(true);
    setErrorSii(null);
    try {
      setConsultado(await post<RecibidoDetalle>(`/recibidos/${r.id}/sii/consultar`));
      alCambiar();
    } catch (e) {
      setErrorSii(mensajeDeError(e));
    } finally {
      setConsultando(false);
    }
  };
  return (
    <Modal
      titulo={`${TIPO_CORTO[r.tipoDte] ?? r.tipoDte} N° ${r.folio} · ${r.razonSocialEmisor}`}
      alCerrar={alCerrar}
      ancho={860}
    >
      {!x ? (
        d.error ? (
          <Aviso>{d.error}</Aviso>
        ) : (
          <Cargando />
        )
      ) : (
        <div className="pila">
          <p className="tenue">
            {rut(r.rutEmisor)} · emitido el {fecha(r.fechaEmision)} · recibido el{' '}
            {fechaHora(r.recibidoEn)}
          </p>
          {!x.lineasEn && (
            <Aviso tipo="info">
              Las líneas de este documento todavía no se extrajeron del XML. Un administrador puede
              completarlas desde la barra de totales.
            </Aviso>
          )}
          {x.items.length > 0 && (
            <div className="tabla-desplazable">
              <table>
                <thead>
                  <tr>
                    <th>Código</th>
                    <th>Detalle</th>
                    <th className="num">Cant.</th>
                    <th>Unidad</th>
                    <th className="num">Precio</th>
                    <th className="num">Monto</th>
                  </tr>
                </thead>
                <tbody>
                  {x.items.map((i) => (
                    <tr key={i.id}>
                      <td className="mono">{i.codigo}</td>
                      <td>
                        {i.nombre}
                        {i.descripcion && <div className="tenue">{i.descripcion}</div>}
                        {i.exento && <span className="insignia gris">exento</span>}
                      </td>
                      <td className="num">{i.cantidad === null ? '' : numero(i.cantidad)}</td>
                      <td>{i.unidad}</td>
                      <td className="num">
                        {i.precioUnitario === null ? '' : numero(i.precioUnitario)}
                      </td>
                      <td className="num">{pesos(i.monto)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {x.referencias.length > 0 && (
            <p className="tenue">
              Referencias:{' '}
              {x.referencias
                .map(
                  (ref) =>
                    `${ref.tipoDocRef} ${ref.folioRef}${ref.fechaRef ? ` (${fecha(ref.fechaRef)})` : ''}${ref.razon ? ` · ${ref.razon}` : ''}`,
                )
                .join('; ')}
            </p>
          )}
          <dl className="totales">
            {x.montoNeto > 0 && (
              <>
                <dt>Neto</dt>
                <dd>{pesos(x.montoNeto)}</dd>
              </>
            )}
            {x.montoExento > 0 && (
              <>
                <dt>Exento</dt>
                <dd>{pesos(x.montoExento)}</dd>
              </>
            )}
            {x.iva > 0 && (
              <>
                <dt>IVA</dt>
                <dd>{pesos(x.iva)}</dd>
              </>
            )}
            {x.impuestosAdicionales.map((t) => (
              <span key={t.tipo} style={{ display: 'contents' }}>
                <dt>
                  Impuesto {t.tipo}
                  {t.tasa !== undefined ? ` (${numero(t.tasa)} %)` : ''}
                </dt>
                <dd>{pesos(t.monto)}</dd>
              </span>
            ))}
            <dt className="total">Total</dt>
            <dd className="total">{pesos(x.montoTotal)}</dd>
          </dl>
          <OrdenDelRecibido
            x={x}
            alCambiar={() => {
              setConsultado(null);
              d.recargar();
              alCambiar();
            }}
          />
          {TIPOS_SII.includes(r.tipoDte) && (
            <section className="pila">
              <div className="titulo">
                <h2>Registro en el SII</h2>
                <button disabled={consultando} onClick={() => void consultarSii()}>
                  {consultando ? 'Consultando…' : 'Consultar al SII'}
                </button>
              </div>
              <Aviso>{errorSii}</Aviso>
              {x.siiEventos === null ? (
                <p className="tenue">Todavía no se ha consultado al SII.</p>
              ) : x.siiEventos.length === 0 ? (
                <p className="tenue">
                  El SII no tiene eventos de aceptación ni de reclamo
                  {x.siiConsultadoEn ? ` (consultado el ${fechaHora(x.siiConsultadoEn)})` : ''}.
                </p>
              ) : (
                <ul>
                  {x.siiEventos.map((e) => (
                    <li key={`${e.accion}${e.fecha}`}>
                      {fechaHora(e.fecha)} · {e.glosa || e.accion}
                      {e.rutResponsable && (
                        <span className="tenue"> · {rut(e.rutResponsable)}</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {x.tramitesSii.length > 0 && (
                <>
                  <h3>Trámites desde este sistema</h3>
                  <ul>
                    {x.tramitesSii.map((t) => (
                      <li key={t.id}>
                        {fechaHora(t.createdAt)} · {ACCIONES_SII[t.accion] ?? t.accion}:{' '}
                        <span
                          className={`insignia ${t.resultado === 'registrado' || t.resultado === 'ya_registrado' ? 'verde' : t.resultado === 'sin_respuesta' ? 'amarillo' : 'rojo'}`}
                        >
                          {t.codigoSii === null ? 'sin respuesta' : `SII ${t.codigoSii}`}
                        </span>{' '}
                        <span className="tenue">{t.glosa}</span>
                        {t.nota && <div className="tenue">{t.nota}</div>}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          )}
        </div>
      )}
    </Modal>
  );
}

/**
 * La orden de compra nuestra que cubre el documento (ADR-026): vinculada sola por la referencia 801
 * o a mano, entre las del mismo proveedor.
 */
function OrdenDelRecibido({ x, alCambiar }: { x: RecibidoDetalle; alCambiar: () => void }) {
  const { emisor } = useEmisor();
  const emite = useSesion().puede('dte:emitir');
  const [eligiendo, setEligiendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const ordenes = useCarga(
    async (): Promise<OrdenCompraListado[]> =>
      eligiendo
        ? (
            await get<PaginaOrdenesCompra>(
              `/ordenes-compra?emisorId=${emisor.id}&q=${encodeURIComponent(x.rutEmisor)}&estado=enviada,confirmada,recibida_parcial,recibida,cerrada&limit=50`,
            )
          ).data.filter((o) => o.proveedorSnapshot.rut === x.rutEmisor)
        : [],
    [eligiendo, x.rutEmisor],
  );
  const cambiar = async (fn: () => Promise<unknown>) => {
    setOcupado(true);
    setError(null);
    try {
      await fn();
      setEligiendo(false);
      alCambiar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(false);
    }
  };
  if (!x.ordenCompra && !emite) return null;
  return (
    <section className="pila">
      <h2>Orden de compra</h2>
      <Aviso>{error ?? ordenes.error}</Aviso>
      {x.ordenCompra ? (
        <p>
          <Link to={`/ordenes-compra/${x.ordenCompra.id}`}>
            Orden de compra N° {x.ordenCompra.numero}
          </Link>
          {emite && (
            <>
              {' '}
              <button
                className="enlace"
                disabled={ocupado}
                onClick={() =>
                  void cambiar(() =>
                    api('DELETE', `/ordenes-compra/${x.ordenCompra!.id}/recibidos/${x.id}`),
                  )
                }
              >
                Desvincular
              </button>
            </>
          )}
        </p>
      ) : !eligiendo ? (
        <p className="tenue">
          Sin orden de compra.{' '}
          <button className="enlace" onClick={() => setEligiendo(true)}>
            Vincular con una orden…
          </button>
        </p>
      ) : ordenes.cargando ? (
        <Cargando />
      ) : ordenes.datos && ordenes.datos.length === 0 ? (
        <p className="tenue">No hay órdenes de compra de este proveedor por vincular.</p>
      ) : (
        <ul>
          {ordenes.datos?.map((o) => (
            <li key={o.id}>
              <button
                className="enlace"
                disabled={ocupado}
                onClick={() =>
                  void cambiar(() =>
                    post(`/ordenes-compra/${o.id}/recibidos`, { recibidoId: x.id }),
                  )
                }
              >
                N° {o.numero}
              </button>{' '}
              · {fecha(o.fechaEmision)} · {pesos(o.montoTotal)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Acepta o reclama una factura ante el SII. Aceptar registra ACD y, si se marca, ERM (recibo de
 * mercaderías o servicios, Ley 19.983); reclamar registra una de RCD, RFP o RFT. Es definitivo.
 */
function TramitarSii({
  r,
  decision,
  alCerrar,
}: {
  r: Recibido;
  decision: 'aceptar' | 'reclamar';
  alCerrar: () => void;
}) {
  const [reclamo, setReclamo] = useState<AccionSii>('RCD');
  const [conRecibo, setConRecibo] = useState(true);
  const [nota, setNota] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [hechas, setHechas] = useState<AccionSii[]>([]);
  const [error, setError] = useState<string | null>(null);
  const acciones: AccionSii[] =
    decision === 'aceptar' ? (conRecibo ? ['ACD', 'ERM'] : ['ACD']) : [reclamo];
  const tramitar = async () => {
    setEnviando(true);
    setError(null);
    try {
      for (const accion of acciones) {
        if (hechas.includes(accion)) continue;
        await post(`/recibidos/${r.id}/sii`, { accion, nota: nota.trim() || undefined });
        setHechas((h) => [...h, accion]);
      }
      alCerrar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setEnviando(false);
    }
  };
  const titulo = decision === 'aceptar' ? 'Aceptar en el SII' : 'Reclamar en el SII';
  return (
    <Modal
      titulo={`${titulo}: ${TIPO_CORTO[r.tipoDte] ?? r.tipoDte} ${r.folio}`}
      alCerrar={alCerrar}
      ancho={560}
    >
      <div className="pila">
        <p>
          {r.razonSocialEmisor} ({rut(r.rutEmisor)}) · {pesos(r.montoTotal)} · emitida el{' '}
          {fecha(r.fechaEmision)}
        </p>
        {decision === 'aceptar' ? (
          <label className="interruptor">
            <input
              type="checkbox"
              checked={conRecibo}
              disabled={enviando || hechas.length > 0}
              onChange={(e) => setConRecibo(e.target.checked)}
            />
            Otorgar también el recibo de mercaderías o servicios (Ley 19.983)
          </label>
        ) : (
          <Campo etiqueta="Motivo">
            <select
              value={reclamo}
              disabled={enviando}
              onChange={(e) => setReclamo(e.target.value as AccionSii)}
            >
              {(['RCD', 'RFP', 'RFT'] as const).map((a) => (
                <option key={a} value={a}>
                  {ACCIONES_SII[a]}
                </option>
              ))}
            </select>
          </Campo>
        )}
        <Campo etiqueta="Nota interna (opcional)">
          <input value={nota} maxLength={500} onChange={(e) => setNota(e.target.value)} />
        </Campo>
        <Aviso tipo="alerta">
          Queda registrado en el SII con el certificado de la empresa y no se puede deshacer.
          {decision === 'aceptar'
            ? ' Después de aceptar ya no se puede reclamar la factura.'
            : ' Plazo: hasta el ' + fecha(r.plazoReclamo) + '.'}
        </Aviso>
        {hechas.length > 0 && (
          <Aviso tipo="ok">
            Registrado en el SII: {hechas.map((a) => ACCIONES_SII[a]).join(', ')}
          </Aviso>
        )}
        <Aviso>{error}</Aviso>
        <div className="acciones">
          <button onClick={alCerrar} disabled={enviando}>
            {hechas.length > 0 ? 'Cerrar' : 'Cancelar'}
          </button>
          <button className="primario" disabled={enviando} onClick={() => void tramitar()}>
            {enviando ? 'Enviando al SII…' : hechas.length > 0 ? 'Reintentar lo que falta' : titulo}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Extrae las líneas de los recibidos antiguos, de a 200, hasta que no queden pendientes. */
function CompletarLineas({ alTerminar }: { alTerminar: () => void }) {
  const { emisor } = useEmisor();
  const [estado, setEstado] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const completar = async () => {
    setOcupado(true);
    setEstado(null);
    try {
      let pendientes = 1;
      let total = 0;
      let errores = 0;
      while (pendientes > 0) {
        const r = await post<{ procesados: number; conError: number; pendientes: number }>(
          '/recibidos/completar-lineas',
          { emisorId: emisor.id, limite: 200 },
        );
        total += r.procesados;
        errores += r.conError;
        pendientes = r.pendientes;
        setEstado(`${total} completados${pendientes ? `, faltan ${pendientes}…` : '.'}`);
        if (r.procesados === 0) break;
      }
      if (errores > 0) setEstado((s) => `${s ?? ''} ${errores} sin líneas (XML ilegible).`);
      alTerminar();
    } catch (e) {
      setEstado(mensajeDeError(e));
    } finally {
      setOcupado(false);
    }
  };
  return (
    <span>
      <button className="enlace" disabled={ocupado} onClick={() => void completar()}>
        {ocupado ? 'Completando líneas…' : 'Completar líneas de los recibidos antiguos'}
      </button>
      {estado && <span className="tenue"> {estado}</span>}
    </span>
  );
}

function Registrar({
  r,
  estado,
  alCerrar,
  alGuardar,
}: {
  r: Recibido;
  estado: Recibido['estado'];
  alCerrar: () => void;
  alGuardar: () => void;
}) {
  const [nota, setNota] = useState('');
  const [error, setError] = useState<string | null>(null);
  const titulo =
    estado === 'aceptado' ? 'Aceptar' : estado === 'reclamado' ? 'Registrar reclamo' : 'Deshacer';
  const guardar = async () => {
    try {
      await post(`/recibidos/${r.id}/registrar`, { estado, nota: nota.trim() || undefined });
      alGuardar();
    } catch (e) {
      setError(mensajeDeError(e));
    }
  };
  return (
    <Modal
      titulo={`${titulo}: ${TIPO_CORTO[r.tipoDte] ?? r.tipoDte} ${r.folio}`}
      alCerrar={alCerrar}
      ancho={520}
    >
      <div className="pila">
        <p>
          {r.razonSocialEmisor} · {pesos(r.montoTotal)}
        </p>
        {estado !== 'pendiente' && (
          <Aviso tipo="info">
            El SII no registra aceptación ni reclamo de este tipo de documento: la decisión queda
            sólo en este sistema.
          </Aviso>
        )}
        {estado !== 'pendiente' && (
          <Campo etiqueta="Nota (opcional)">
            <input value={nota} maxLength={500} onChange={(e) => setNota(e.target.value)} />
          </Campo>
        )}
        <Aviso>{error}</Aviso>
        <div className="acciones">
          <button onClick={alCerrar}>Cancelar</button>
          <button className="primario" onClick={() => void guardar()}>
            {titulo}
          </button>
        </div>
      </div>
    </Modal>
  );
}
