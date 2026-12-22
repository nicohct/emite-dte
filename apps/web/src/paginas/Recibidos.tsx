import { Check, Download, Eye, FileCode2, Inbox, Undo2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, archivo, entregar, get, mensajeDeError, post } from '../api';
import { Aviso, BuscadorProducto, Campo, Cargando, Modal } from '../componentes';
import { TIPO_CORTO, fecha, fechaHora, numero, pesos, rut } from '../formato';
import { useCarga, useDiferido, useEmisor, useSesion } from '../hooks';
import { BarraTotales } from '../listados';
import type {
  AccionSii,
  OrdenCompraListado,
  Pagina,
  PaginaOrdenesCompra,
  Recibido,
  RecibidoDetalle,
} from '../tipos';
import { Boton } from '../ui/boton';
import { CabeceraPagina } from '../ui/cabecera';
import { Entrada } from '../ui/campo';
import { Insignia } from '../ui/insignia';
import { TablaDatos, type AccionFila, type ColumnaTabla } from '../ui/tabla-datos';
import { EstadoVacio } from '../ui/vacio';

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

function Plazo({ r }: { r: Recibido }) {
  if (r.estado !== 'pendiente') {
    return (
      <Insignia
        tono={r.estado === 'aceptado' ? 'exito' : 'peligro'}
        title={
          r.siiAccion
            ? `Registrado en el SII: ${ACCIONES_SII[r.siiAccion]}`
            : 'Registrado sólo aquí, no en el SII'
        }
      >
        {r.estado === 'aceptado' ? 'Aceptado' : 'Reclamado'}
        {r.siiAccion ? ' en el SII' : ''}
      </Insignia>
    );
  }
  if (r.diasParaReclamar < 0) {
    return (
      <Insignia title="Sin reclamo dentro del plazo: aceptado tácitamente">Plazo vencido</Insignia>
    );
  }
  const tono = r.diasParaReclamar <= 2 ? 'peligro' : r.diasParaReclamar <= 4 ? 'alerta' : 'neutro';
  return (
    <Insignia tono={tono} title={`Hasta el ${fecha(r.plazoReclamo)}`}>
      {r.diasParaReclamar === 0 ? 'Vence hoy' : `${r.diasParaReclamar} día(s)`}
    </Insignia>
  );
}

/**
 * Bandeja de documentos recibidos (ADR-018): lo que llegó a la casilla de intercambio o se trajo del
 * SII, verificado, con los días que quedan para reclamar (8 corridos desde la recepción).
 */
export function Recibidos() {
  const { emisor } = useEmisor();
  const { tiene } = useSesion();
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
  // Aceptar varias facturas en el SII de una vez: las seleccionadas de esta página.
  const [marcados, setMarcados] = useState<Map<string, Recibido>>(new Map());
  const [aceptandoVarios, setAceptandoVarios] = useState(false);
  const aceptaEnLote = tiene('compras:sensible');
  const seleccionable = (r: Recibido) =>
    aceptaEnLote &&
    r.estado === 'pendiente' &&
    TIPOS_SII.includes(r.tipoDte) &&
    r.diasParaReclamar >= 0 &&
    r.ambiente === emisor.ambiente;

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
  const visiblesSeleccionables = (lista.datos?.data ?? []).filter(seleccionable);

  const descargar = async (r: Recibido, acuse: boolean) => {
    const blob = await archivo(`/recibidos/${r.id}/xml${acuse ? '?acuse=1' : ''}`);
    entregar(
      blob,
      `${r.rutEmisor}_T${r.tipoDte}F${r.folio}${acuse ? '_acuse' : ''}.xml`,
      'descargar',
    );
  };

  const claseSelect = 'h-9 rounded-md border border-input bg-background px-2 text-sm';
  const columnas: ColumnaTabla<Recibido>[] = [
    {
      clave: 'proveedor',
      titulo: 'Proveedor',
      orden: 'proveedor',
      principal: true,
      celda: (r) => (
        <div className="grid">
          <span>{r.razonSocialEmisor}</span>
          <span className="text-xs text-muted-foreground">{rut(r.rutEmisor)}</span>
        </div>
      ),
    },
    {
      clave: 'documento',
      titulo: 'Documento',
      orden: 'folio',
      fija: true,
      celda: (r) => (
        <div className="flex flex-wrap items-center gap-1 whitespace-nowrap">
          {TIPO_CORTO[r.tipoDte] ?? r.tipoDte} <span className="font-mono">{r.folio}</span>
          {r.ambiente !== emisor.ambiente && <Insignia tono="alerta">{r.ambiente}</Insignia>}
        </div>
      ),
    },
    { clave: 'emision', titulo: 'Emisión', orden: 'emision', celda: (r) => fecha(r.fechaEmision) },
    {
      clave: 'total',
      titulo: 'Total',
      orden: 'total',
      numero: true,
      fija: true,
      celda: (r) => pesos(r.montoTotal),
    },
    {
      clave: 'recibido',
      titulo: 'Recibido',
      orden: 'recibido',
      celda: (r) => (
        <div className="grid whitespace-nowrap">
          <span>{fechaHora(r.recibidoEn)}</span>
          <span className="text-xs text-muted-foreground">
            {r.origen === 'sii' ? 'del SII' : (r.correoDe ?? 'correo')}
          </span>
        </div>
      ),
    },
    {
      clave: 'plazo',
      titulo: 'Plazo',
      orden: 'plazo',
      fija: true,
      celda: (r) => (
        <div className="grid gap-0.5">
          <Plazo r={r} />
          {r.estadoNota && <span className="text-xs text-muted-foreground">{r.estadoNota}</span>}
        </div>
      ),
    },
    {
      clave: 'verificacion',
      titulo: 'Verificación',
      celda: (r) => (
        <div className="grid gap-0.5">
          {r.errores.length === 0 ? (
            <Insignia tono="exito">Íntegro</Insignia>
          ) : r.origen === 'sii' && r.errores.length === 1 && !r.firmaValida ? (
            <Insignia title={r.errores[0]}>Copia del SII</Insignia>
          ) : (
            <ul className="text-xs text-destructive">
              {r.errores.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
          {r.tieneAcuse && (
            <span className="text-xs text-muted-foreground">
              {r.acuseEnviadoEn
                ? `Acuse enviado a ${r.acuseA ?? ''}`
                : `Acuse no enviado: ${r.acuseError ?? ''}`}
            </span>
          )}
        </div>
      ),
    },
  ];
  const accionesDe = (r: Recibido): AccionFila[] => [
    { texto: 'Ver detalle', icono: Eye, alElegir: () => setDetalle(r) },
    { texto: 'Descargar XML', icono: FileCode2, alElegir: () => void descargar(r, false) },
    ...(r.tieneAcuse
      ? [{ texto: 'Descargar acuse', icono: FileCode2, alElegir: () => void descargar(r, true) }]
      : []),
    ...(tiene('compras:sensible') && r.estado === 'pendiente'
      ? [
          {
            texto: 'Aceptar',
            icono: Check,
            alElegir: () =>
              TIPOS_SII.includes(r.tipoDte)
                ? setTramitando({ r, decision: 'aceptar' })
                : setRegistrando({ r, estado: 'aceptado' }),
          },
          {
            texto: 'Reclamar',
            icono: X,
            peligro: true,
            alElegir: () =>
              TIPOS_SII.includes(r.tipoDte)
                ? setTramitando({ r, decision: 'reclamar' })
                : setRegistrando({ r, estado: 'reclamado' }),
          },
        ]
      : []),
    ...(tiene('compras:sensible') && r.estado !== 'pendiente' && !r.siiAccion
      ? [
          {
            texto: 'Deshacer la decisión',
            icono: Undo2,
            alElegir: () => setRegistrando({ r, estado: 'pendiente' }),
          },
        ]
      : []),
  ];
  const filasPagina = lista.datos?.data ?? [];
  const seleccionablesIds = new Map(visiblesSeleccionables.map((r) => [r.id, r]));

  return (
    <div className="ui mx-auto grid w-full gap-4">
      <CabeceraPagina
        titulo="Documentos recibidos"
        descripcion="DTE de proveedores llegados a la casilla de intercambio (con acuse de recibo automático) o traídos del SII, con su firma y timbre verificados. Una factura se acepta o reclama ante el SII dentro de 8 días corridos desde su recepción; pasado el plazo se entiende aceptada. Aceptar o reclamar queda registrado en el SII y no se deshace."
        acciones={
          <Boton asChild>
            <a href={`/api/v1/recibidos/exportar?${consulta}`} download="recibidos.csv">
              <Download aria-hidden />
              Exportar CSV
            </a>
          </Boton>
        }
      />
      <BarraTotales
        ruta={`/recibidos/resumen?${consulta}`}
        extra={tiene('administracion:modificar') && <CompletarLineas alTerminar={lista.recargar} />}
      />
      <Aviso tipo="ok">{aviso}</Aviso>
      {lista.cargando && !lista.datos && <Cargando />}
      <Aviso>{lista.error}</Aviso>
      <TablaDatos
        clave="recibidos"
        columnas={columnas}
        filas={filasPagina}
        idDe={(r) => r.id}
        etiquetaDe={(r) =>
          `${TIPO_CORTO[r.tipoDte] ?? r.tipoDte} ${r.folio} de ${r.razonSocialEmisor}`
        }
        orden={ordenActivo}
        direccion={direccionActiva as 'asc' | 'desc'}
        alOrdenar={ordenarPor}
        alAbrirFila={(r) => setDetalle(r)}
        {...(aceptaEnLote
          ? {
              // Sólo las facturas que se pueden aceptar en el SII se marcan.
              seleccion: new Set(marcados.keys()),
              alSeleccionar: (n: Set<string>) =>
                setMarcados(
                  new Map(
                    [...n].flatMap((id) => {
                      const r = seleccionablesIds.get(id) ?? marcados.get(id);
                      return r ? [[id, r] as const] : [];
                    }),
                  ),
                ),
              accionesSeleccion: () => (
                <>
                  <span className="text-sm">
                    {pesos([...marcados.values()].reduce((a, r) => a + r.montoTotal, 0))}
                  </span>
                  <Boton
                    variante="primario"
                    tamano="chico"
                    onClick={() => setAceptandoVarios(true)}
                  >
                    Aceptar en el SII…
                  </Boton>
                </>
              ),
            }
          : {})}
        accionesFila={accionesDe}
        cargando={lista.cargando}
        filtros={
          <>
            <select
              aria-label="Mostrar"
              className={claseSelect}
              value={filtro}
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
            <Entrada
              type="search"
              className="max-w-xs"
              aria-label="Buscar"
              value={q}
              placeholder="Proveedor, RUT o folio"
              onChange={(e) => {
                setQ(e.target.value);
                setCursor(null);
              }}
            />
            <select
              aria-label="Tipo"
              className={claseSelect}
              value={tipo}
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
            <label className="flex items-center gap-2 text-sm">
              Mes
              <Entrada
                type="month"
                className="w-auto"
                value={periodo}
                onChange={(e) => {
                  setPeriodo(e.target.value);
                  setCursor(null);
                }}
              />
            </label>
            <Entrada
              className="w-32"
              inputMode="numeric"
              aria-label="Total desde"
              placeholder="Total desde"
              value={montoMin}
              onChange={(e) => {
                setMontoMin(e.target.value.replace(/\D/g, ''));
                setCursor(null);
              }}
            />
            <Entrada
              className="w-32"
              inputMode="numeric"
              aria-label="Total hasta"
              placeholder="Total hasta"
              value={montoMax}
              onChange={(e) => {
                setMontoMax(e.target.value.replace(/\D/g, ''));
                setCursor(null);
              }}
            />
          </>
        }
        vacio={
          lista.datos && (
            <EstadoVacio
              icono={Inbox}
              titulo={
                filtro === 'vigentes' ? 'Nada por revisar' : 'No hay documentos con este filtro'
              }
            />
          )
        }
        pie={
          lista.datos?.next_cursor && (
            <Boton
              className="justify-self-start"
              onClick={() => setCursor(lista.datos!.next_cursor)}
            >
              Página siguiente
            </Boton>
          )
        }
      />
      {detalle && (
        <DetalleRecibido r={detalle} alCerrar={() => setDetalle(null)} alCambiar={lista.recargar} />
      )}
      {aceptandoVarios && (
        <AceptarVarios
          recibidos={[...marcados.values()]}
          alCerrar={(aceptados) => {
            setAceptandoVarios(false);
            if (aceptados > 0) {
              setAviso(
                `${aceptados} ${aceptados === 1 ? 'factura aceptada' : 'facturas aceptadas'} en el SII.`,
              );
              setMarcados(new Map());
            }
            lista.recargar();
          }}
        />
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
          {[33, 34, 56].includes(x.tipoDte) && (
            <PagoAlProveedor
              x={x}
              alCambiar={() => {
                setConsultado(null);
                d.recargar();
              }}
            />
          )}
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
  const sesion = useSesion();
  const emite = sesion.tiene('compras:modificar');
  // Para una factura que llegó sin orden previa (p. ej. una compra al mesón).
  const creaOrden =
    sesion.tiene('compras:crear') &&
    (x.tipoDte === 33 || x.tipoDte === 34) &&
    x.items.length > 0 &&
    x.estado !== 'reclamado';
  const [eligiendo, setEligiendo] = useState(false);
  const [creando, setCreando] = useState(false);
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
      ) : creando ? (
        <OrdenDesdeRecibido x={x} alCancelar={() => setCreando(false)} />
      ) : !eligiendo ? (
        <p className="tenue">
          Sin orden de compra.{' '}
          <button className="enlace" onClick={() => setEligiendo(true)}>
            Vincular con una orden…
          </button>
          {creaOrden && (
            <>
              {' '}
              o{' '}
              <button className="enlace" onClick={() => setCreando(true)}>
                crear la orden desde esta factura…
              </button>
            </>
          )}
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
 * Cuándo vence el pago al proveedor y cómo se clasifica el egreso: con eso la factura
 * aparece por pagar en Finanzas con su fecha. Sin vencimiento, cuenta desde la emisión o los días
 * de crédito del proveedor.
 */
function PagoAlProveedor({ x, alCambiar }: { x: RecibidoDetalle; alCambiar: () => void }) {
  const puede = useSesion().tiene('compras:modificar');
  const [vence, setVence] = useState(x.fechaVencimiento?.slice(0, 10) ?? '');
  const [categoria, setCategoria] = useState(x.categoriaGasto ?? '');
  const [error, setError] = useState<string | null>(null);
  const [guardado, setGuardado] = useState(false);
  const cambiado =
    vence !== (x.fechaVencimiento?.slice(0, 10) ?? '') || categoria !== (x.categoriaGasto ?? '');
  const guardar = async () => {
    setError(null);
    try {
      await api('PATCH', `/recibidos/${x.id}/vencimiento`, {
        fechaVencimiento: vence || null,
        categoriaGasto: categoria.trim() || null,
      });
      setGuardado(true);
      alCambiar();
    } catch (e) {
      setError(mensajeDeError(e));
    }
  };
  if (!puede && !x.fechaVencimiento && !x.categoriaGasto) return null;
  return (
    <section className="pila">
      <h2>Pago al proveedor</h2>
      <div className="fila">
        <Campo
          etiqueta="Vence"
          ancho="corto"
          ayuda="Sin fecha, desde la emisión o el crédito del proveedor"
        >
          <input
            type="date"
            value={vence}
            disabled={!puede}
            onChange={(e) => {
              setVence(e.target.value);
              setGuardado(false);
            }}
          />
        </Campo>
        <Campo etiqueta="Categoría de gasto" ancho="medio">
          <input
            value={categoria}
            maxLength={60}
            disabled={!puede}
            placeholder="Arriendo, insumos, fletes…"
            onChange={(e) => {
              setCategoria(e.target.value);
              setGuardado(false);
            }}
          />
        </Campo>
        {puede && (
          <button disabled={!cambiado} onClick={() => void guardar()}>
            Guardar
          </button>
        )}
      </div>
      {guardado && !cambiado && <span className="tenue">Guardado.</span>}
      <Aviso>{error}</Aviso>
      <p className="tenue">
        El saldo por pagar y los pagos están en{' '}
        <Link to="/cobros-pagos?vista=pago">Cobros y pagos</Link>.
      </p>
    </section>
  );
}

/** La propuesta de `POST /ordenes-compra/desde-recibido` con `simular`. */
interface PropuestaOrden {
  proveedor: { id: string | null; rut: string; razonSocial: string };
  montoTotal: number;
  lineas: Array<{
    nroLinea: number;
    codigo: string | null;
    nombre: string;
    cantidad: number;
    unidad: string | null;
    precioUnitario: number;
    descuentoPorcentaje: number | null;
    productoId: string | null;
    producto: { id: string; codigo: string; nombre: string; controlaStock: boolean } | null;
  }>;
}

type Eleccion = {
  omitir: boolean;
  producto: { id: string; codigo: string; nombre: string; controlaStock: boolean } | null;
};

/**
 * Crea la orden de compra de una factura que llegó sin orden: una línea por línea del documento,
 * con el producto del catálogo que coincide por código o código de barras (se puede cambiar u
 * omitir la línea) y, si se marca, la recepción de todo, que hace entrar al stock lo que lleva
 * inventario al precio de la factura.
 */
function OrdenDesdeRecibido({ x, alCancelar }: { x: RecibidoDetalle; alCancelar: () => void }) {
  const navegar = useNavigate();
  const recibe = useSesion().tiene('compras:modificar');
  const propuesta = useCarga(
    () =>
      post<PropuestaOrden>('/ordenes-compra/desde-recibido', { recibidoId: x.id, simular: true }),
    [x.id],
  );
  const [elecciones, setElecciones] = useState<Record<number, Eleccion>>({});
  const [buscando, setBuscando] = useState<number | null>(null);
  const [recibir, setRecibir] = useState(recibe);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  if (!propuesta.datos) {
    return propuesta.error ? <Aviso>{propuesta.error}</Aviso> : <Cargando />;
  }
  const p = propuesta.datos;
  const de = (l: PropuestaOrden['lineas'][number]): Eleccion =>
    elecciones[l.nroLinea] ?? { omitir: false, producto: l.producto };
  const elegir = (nro: number, cambio: Partial<Eleccion>) =>
    setElecciones((e) => {
      const l = p.lineas.find((x) => x.nroLinea === nro)!;
      return { ...e, [nro]: { ...de(l), ...cambio } };
    });
  const incluidas = p.lineas.filter((l) => !de(l).omitir);
  const entranAlStock = incluidas.filter((l) => de(l).producto?.controlaStock).length;

  const crear = async () => {
    setOcupado(true);
    setError(null);
    try {
      const orden = await post<{ id: string }>('/ordenes-compra/desde-recibido', {
        recibidoId: x.id,
        recibir: recibe && recibir,
        lineas: p.lineas.map((l) => ({
          nroLinea: l.nroLinea,
          productoId: de(l).producto?.id ?? null,
          ...(de(l).omitir ? { omitir: true } : {}),
        })),
      });
      navegar(`/ordenes-compra/${orden.id}`);
    } catch (e) {
      setError(mensajeDeError(e));
      setOcupado(false);
    }
  };

  return (
    <div className="pila">
      <p>
        Orden de compra confirmada a <strong>{p.proveedor.razonSocial}</strong> (
        {rut(p.proveedor.rut)}){p.proveedor.id ? '' : ', que se agrega a proveedores'}, vinculada
        con esta factura.
      </p>
      <div className="tabla-desplazable">
        <table>
          <thead>
            <tr>
              <th>Línea de la factura</th>
              <th className="num">Cantidad</th>
              <th className="num">Precio</th>
              <th>Producto del catálogo</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {p.lineas.map((l) => {
              const e = de(l);
              return (
                <tr key={l.nroLinea} className={e.omitir ? 'tenue' : undefined}>
                  <td>
                    {l.nombre}
                    {l.codigo && <div className="tenue mono">{l.codigo}</div>}
                  </td>
                  <td className="num">
                    {numero(l.cantidad)} {l.unidad ?? ''}
                  </td>
                  <td className="num">
                    {pesos(l.precioUnitario)}
                    {l.descuentoPorcentaje ? ` −${numero(l.descuentoPorcentaje)}%` : ''}
                  </td>
                  <td>
                    {buscando === l.nroLinea ? (
                      <BuscadorProducto
                        alElegir={(prod) => {
                          elegir(l.nroLinea, {
                            producto: {
                              id: prod.id,
                              codigo: prod.codigo,
                              nombre: prod.nombre,
                              controlaStock: prod.controlaStock,
                            },
                          });
                          setBuscando(null);
                        }}
                      />
                    ) : e.producto ? (
                      <>
                        <span className="mono">{e.producto.codigo}</span> {e.producto.nombre}
                        {e.producto.controlaStock && (
                          <span className="tenue"> · inventario</span>
                        )}{' '}
                        <button className="enlace" onClick={() => setBuscando(l.nroLinea)}>
                          Cambiar
                        </button>{' '}
                        <button
                          className="enlace"
                          onClick={() => elegir(l.nroLinea, { producto: null })}
                        >
                          Quitar
                        </button>
                      </>
                    ) : (
                      <button className="enlace" onClick={() => setBuscando(l.nroLinea)}>
                        Elegir producto…
                      </button>
                    )}
                  </td>
                  <td>
                    <label className="interruptor">
                      <input
                        type="checkbox"
                        checked={!e.omitir}
                        onChange={(ev) => elegir(l.nroLinea, { omitir: !ev.target.checked })}
                      />
                      Incluir
                    </label>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {recibe && (
        <label className="interruptor">
          <input type="checkbox" checked={recibir} onChange={(e) => setRecibir(e.target.checked)} />
          Registrar la recepción de todo ahora
          {entranAlStock > 0
            ? ` (${entranAlStock} ${entranAlStock === 1 ? 'línea entra' : 'líneas entran'} al stock al precio de la factura)`
            : ''}
        </label>
      )}
      <Aviso>{error}</Aviso>
      <div className="acciones">
        <button onClick={alCancelar} disabled={ocupado}>
          Cancelar
        </button>
        <button
          className="primario"
          disabled={ocupado || incluidas.length === 0}
          onClick={() => void crear()}
        >
          {ocupado ? 'Creando…' : 'Crear orden de compra'}
        </button>
      </div>
    </div>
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

/**
 * Acepta varias facturas en el SII, una tras otra: ACD y, si se marca, ERM en cada una. Una que
 * falla no detiene las demás; al final se ve cuáles quedaron y por qué. Es definitivo.
 */
function AceptarVarios({
  recibidos,
  alCerrar,
}: {
  recibidos: Recibido[];
  alCerrar: (aceptados: number) => void;
}) {
  const [conRecibo, setConRecibo] = useState(true);
  const [nota, setNota] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<Record<string, 'ok' | string>>({});
  // Lo ya registrado de cada una: un reintento sigue con lo que falta (ERM tras un ACD que quedó).
  const hechas = useRef<Record<string, AccionSii[]>>({});
  const total = recibidos.reduce((a, r) => a + r.montoTotal, 0);
  const aceptados = Object.values(resultado).filter((v) => v === 'ok').length;
  const terminado = recibidos.every((r) => resultado[r.id] === 'ok');

  const aceptar = async () => {
    setEnviando(true);
    for (const r of recibidos) {
      if (resultado[r.id] === 'ok') continue;
      try {
        for (const accion of (conRecibo ? ['ACD', 'ERM'] : ['ACD']) as AccionSii[]) {
          if (hechas.current[r.id]?.includes(accion)) continue;
          await post(`/recibidos/${r.id}/sii`, { accion, nota: nota.trim() || undefined });
          hechas.current[r.id] = [...(hechas.current[r.id] ?? []), accion];
        }
        setResultado((x) => ({ ...x, [r.id]: 'ok' }));
      } catch (e) {
        setResultado((x) => ({ ...x, [r.id]: mensajeDeError(e) }));
      }
    }
    setEnviando(false);
  };

  return (
    <Modal
      titulo={`Aceptar ${recibidos.length} ${recibidos.length === 1 ? 'factura' : 'facturas'} en el SII`}
      alCerrar={() => !enviando && alCerrar(aceptados)}
      ancho={640}
    >
      <div className="pila">
        <div className="tabla-desplazable">
          <table>
            <tbody>
              {recibidos.map((r) => (
                <tr key={r.id}>
                  <td>
                    {r.razonSocialEmisor}
                    <div className="tenue">
                      {TIPO_CORTO[r.tipoDte] ?? r.tipoDte} {r.folio} · plazo {fecha(r.plazoReclamo)}
                    </div>
                  </td>
                  <td className="num">{pesos(r.montoTotal)}</td>
                  <td>
                    {resultado[r.id] === 'ok' ? (
                      <span className="insignia verde">Aceptada</span>
                    ) : resultado[r.id] ? (
                      <span className="error">{resultado[r.id]}</span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          Total: <strong>{pesos(total)}</strong>
        </p>
        <label className="interruptor">
          <input
            type="checkbox"
            checked={conRecibo}
            disabled={enviando || Object.keys(resultado).length > 0}
            onChange={(e) => setConRecibo(e.target.checked)}
          />
          Otorgar también el recibo de mercaderías o servicios (Ley 19.983)
        </label>
        <Campo etiqueta="Nota interna (opcional)">
          <input value={nota} maxLength={500} onChange={(e) => setNota(e.target.value)} />
        </Campo>
        <Aviso tipo="alerta">
          Cada aceptación queda registrada en el SII con el certificado de la empresa y no se puede
          deshacer: después ya no se puede reclamar esas facturas.
        </Aviso>
        <div className="acciones">
          <button onClick={() => alCerrar(aceptados)} disabled={enviando}>
            {Object.keys(resultado).length > 0 ? 'Cerrar' : 'Cancelar'}
          </button>
          {!terminado && (
            <button className="primario" disabled={enviando} onClick={() => void aceptar()}>
              {enviando
                ? `Aceptando… (${aceptados} de ${recibidos.length})`
                : Object.keys(resultado).length > 0
                  ? 'Reintentar las que fallaron'
                  : `Aceptar ${recibidos.length} en el SII`}
            </button>
          )}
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
