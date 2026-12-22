import { UMBRALES_AVISO } from '@emite-dte/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ErrorApi, api, base64DesdeArchivo, get, mensajeDeError, post } from '../api';
import { Aviso, Campo, Cargando, Modal } from '../componentes';
import { diasEntre, fecha, hoyChile, nombreTipo, rut } from '../formato';
import { useCarga, useEmisor, useIntervalo, useSesion } from '../hooks';
import type {
  Certificado,
  ContinuidadFolios,
  FoliosSii,
  HuecoFolios,
  ResumenFolios,
  TareaSii,
} from '../tipos';
import { FichaTarea, TIMBRAJE_INCIERTO } from './TraerSii';
import { useConfirmar } from '../ui/confirmacion';

/** Umbrales de alerta (docs/03, observabilidad): los mismos del aviso por correo del worker. */
const POCOS_FOLIOS = UMBRALES_AVISO.pocosFolios;
const DIAS_CERTIFICADO = UMBRALES_AVISO.diasCertificado;
/** Tipos que se pueden pedir desde aquí (boletas, cuando se habiliten). */
const TIPOS_TIMBRAJE = [33, 34, 52, 56, 61];

type Tramo = { tipoDte: number; desde: number; hasta: number };

export function Folios() {
  const { emisor } = useEmisor();
  const admin = useSesion().tiene('configuracion:sensible');
  const folios = useCarga(() => get<ResumenFolios[]>(`/emisores/${emisor.id}/folios`), [emisor.id]);
  const certs = useCarga(
    () => get<Certificado[]>(`/emisores/${emisor.id}/certificados`),
    [emisor.id],
  );
  const [cargarCaf, setCargarCaf] = useState(false);
  const [cargarCert, setCargarCert] = useState(false);
  const [pedir, setPedir] = useState<number | null>(null);
  const [anularSii, setAnularSii] = useState<Tramo | null>(null);
  // Sube cuando termina un trámite con el SII: recarga la continuidad.
  const [version, setVersion] = useState(0);
  const tareas = useCarga(() => get<TareaSii[]>(`/emisores/${emisor.id}/tareas-sii`), [emisor.id]);
  const hoy = hoyChile();
  const lanzado = () => {
    setPedir(null);
    setAnularSii(null);
    tareas.recargar();
  };
  const terminado = useCallback(() => {
    folios.recargar();
    setVersion((v) => v + 1);
  }, [folios.recargar]);

  return (
    <div className="pila ancha">
      <div className="titulo">
        <h1>Folios y certificado</h1>
        <div className="acciones" hidden={!admin}>
          <button onClick={() => setCargarCert(true)}>Cargar certificado</button>
          <button onClick={() => setCargarCaf(true)}>Cargar CAF</button>
          <button className="primario" onClick={() => setPedir(33)}>
            Pedir folios al SII
          </button>
        </div>
      </div>
      <p className="tenue">
        Ambiente {emisor.ambiente === 'produccion' ? 'de producción' : 'de certificación (Maullin)'}
        . Los CAF se piden al SII desde aquí con el certificado, o se bajan de sii.cl y se cargan;
        quedan cifrados en la base.
      </p>

      <section className="tarjeta">
        <h2>Certificado digital</h2>
        <Aviso>{certs.error}</Aviso>
        {certs.cargando && !certs.datos && <Cargando />}
        {certs.datos?.length === 0 && (
          <Aviso tipo="alerta">No hay certificado cargado: no se puede firmar.</Aviso>
        )}
        {certs.datos && certs.datos.length > 0 && (
          <table>
            <thead>
              <tr>
                <th>Titular</th>
                <th>RUT</th>
                <th>Vigencia</th>
                <th>Quedan</th>
                <th>Estado</th>
              </tr>
            </thead>
            <tbody>
              {certs.datos.map((c) => {
                const dias = diasEntre(hoy, c.vigenteHasta.slice(0, 10));
                return (
                  <tr key={c.id} className={c.activo ? '' : 'inactiva'}>
                    <td>{c.nombreTitular}</td>
                    <td className="mono">{rut(c.rutTitular)}</td>
                    <td>
                      {fecha(c.vigenteDesde)} al {fecha(c.vigenteHasta)}
                    </td>
                    <td>
                      {dias < 0 ? (
                        <span className="insignia rojo">Vencido</span>
                      ) : (
                        <span
                          className={`insignia ${dias <= DIAS_CERTIFICADO ? 'amarillo' : 'verde'}`}
                        >
                          {dias} días
                        </span>
                      )}
                    </td>
                    <td>{c.activo ? 'Activo (firma)' : 'Reemplazado'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {certs.datos?.some(
          (c) => c.activo && diasEntre(hoy, c.vigenteHasta.slice(0, 10)) <= DIAS_CERTIFICADO,
        ) && (
          <Aviso tipo="alerta">
            El certificado activo vence en menos de {DIAS_CERTIFICADO} días: renuévelo y cárguelo
            antes del vencimiento.
          </Aviso>
        )}
      </section>

      <Aviso>{folios.error}</Aviso>
      {folios.cargando && !folios.datos && <Cargando />}
      {folios.datos?.length === 0 && <Aviso tipo="alerta">No hay CAF cargados.</Aviso>}
      <div className="rejilla">
        {folios.datos?.map((r) => (
          <section key={r.tipoDte} className="tarjeta">
            <div className="titulo">
              <h2>{nombreTipo(r.tipoDte)}</h2>
              <span
                className={`insignia ${r.disponibles === 0 ? 'rojo' : r.disponibles < POCOS_FOLIOS ? 'amarillo' : 'verde'}`}
              >
                {r.disponibles} disponibles
              </span>
            </div>
            <table>
              <thead>
                <tr>
                  <th>Rango</th>
                  <th className="num">Siguiente</th>
                  <th>Autorizado</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {r.cafs.map((c) => {
                  const meses = diasEntre(c.fechaAutorizacion.slice(0, 10), hoy) / 30.44;
                  return (
                    <tr key={c.id}>
                      <td className="mono">
                        {c.folioDesde}–{c.folioHasta}
                      </td>
                      <td className="num mono">{c.estado === 'activo' ? c.folioSiguiente : '—'}</td>
                      <td>
                        {fecha(c.fechaAutorizacion)}
                        {c.estado === 'activo' && c.vencido && (
                          <span
                            className="insignia rojo"
                            title={`Vencido para el SII el ${fecha(c.venceEl)}: rechaza todo documento firmado más de 6 meses después de la autorización. Pida folios nuevos y anule los que sobran.`}
                          >
                            vencido · {Math.floor(meses)} meses
                          </span>
                        )}
                        {c.estado === 'activo' &&
                          !c.vencido &&
                          diasEntre(hoy, c.venceEl.slice(0, 10)) <= UMBRALES_AVISO.diasCaf && (
                            <span
                              className="insignia amarillo"
                              title={`El SII deja de aceptarlo el ${fecha(c.venceEl)}: use o anule estos folios antes.`}
                            >
                              vence {fecha(c.venceEl)}
                            </span>
                          )}
                      </td>
                      <td>{c.estado}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {r.disponibles < POCOS_FOLIOS && (
              <Aviso tipo="alerta">
                Quedan pocos folios: pida un CAF nuevo al SII.{' '}
                {admin && TIPOS_TIMBRAJE.includes(r.tipoDte) && (
                  <button onClick={() => setPedir(r.tipoDte)}>Pedir folios</button>
                )}
              </Aviso>
            )}
          </section>
        ))}
      </div>

      <TramitesFolios
        emisorId={emisor.id}
        tareas={tareas.datos}
        recargar={tareas.recargar}
        admin={admin}
        alTerminar={terminado}
      />

      <Continuidad
        emisorId={emisor.id}
        admin={admin}
        version={version}
        alAnularSii={setAnularSii}
      />

      {pedir !== null && (
        <Modal titulo="Pedir folios al SII" alCerrar={() => setPedir(null)} ancho={680}>
          <PedirFolios
            emisorId={emisor.id}
            ambiente={emisor.ambiente}
            tipoInicial={pedir}
            alLanzar={lanzado}
            alAnular={(t) => {
              setPedir(null);
              setAnularSii(t);
            }}
          />
        </Modal>
      )}
      {anularSii && (
        <Modal titulo="Anular folios en el SII" alCerrar={() => setAnularSii(null)} ancho={560}>
          <FormAnularSii
            emisorId={emisor.id}
            ambiente={emisor.ambiente}
            tramo={anularSii}
            alLanzar={lanzado}
          />
        </Modal>
      )}

      {cargarCaf && (
        <Modal titulo="Cargar CAF" alCerrar={() => setCargarCaf(false)} ancho={560}>
          <FormCaf
            emisorId={emisor.id}
            alTerminar={() => {
              setCargarCaf(false);
              folios.recargar();
            }}
          />
        </Modal>
      )}
      {cargarCert && (
        <Modal
          titulo="Cargar certificado digital"
          alCerrar={() => setCargarCert(false)}
          ancho={560}
        >
          <FormCertificado
            emisorId={emisor.id}
            alTerminar={() => {
              setCargarCert(false);
              certs.recargar();
            }}
          />
        </Modal>
      )}
    </div>
  );
}

const ESTADO_HUECO: Record<HuecoFolios['estado'], { texto: string; clase: string }> = {
  sin_explicar: { texto: 'Sin explicar', clase: 'amarillo' },
  asignado_sin_documento: { texto: 'Asignado sin documento', clase: 'rojo' },
  anulado: { texto: 'Anulado en el SII', clase: 'verde' },
};

const rango = (desde: number, hasta: number) =>
  desde === hasta ? `${desde}` : `${desde}–${hasta}`;

/** Folios faltantes por tipo (continuidad) y registro de lo anulado en sii.cl. */
function Continuidad({
  emisorId,
  admin,
  version,
  alAnularSii,
}: {
  emisorId: string;
  admin: boolean;
  version: number;
  alAnularSii: (t: Tramo) => void;
}) {
  const confirmar = useConfirmar();
  const datos = useCarga(
    () => get<ContinuidadFolios[]>(`/emisores/${emisorId}/folios/continuidad`),
    [emisorId, version],
  );
  const [anular, setAnular] = useState<{ tipoDte: number; desde: number; hasta: number } | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);

  const quitar = async (h: HuecoFolios) => {
    if (!h.anulacion) return;
    if (
      !(await confirmar({
        titulo: `¿Quitar el registro de anulación de los folios ${rango(h.desde, h.hasta)}?`,
        descripcion: 'En el SII siguen anulados; esto sólo corrige el registro de Emite DTE.',
        confirmar: 'Quitar registro',
      }))
    )
      return;
    setError(null);
    try {
      await api('DELETE', `/emisores/${emisorId}/folios/anulados/${h.anulacion.loteId}`);
      datos.recargar();
    } catch (e) {
      setError(mensajeDeError(e));
    }
  };

  return (
    <section className="tarjeta pila">
      <div className="titulo">
        <h2>Continuidad de folios</h2>
        <div className="acciones" hidden={!admin}>
          <button onClick={() => setAnular({ tipoDte: 33, desde: 0, hasta: 0 })}>
            Registrar folios anulados
          </button>
        </div>
      </div>
      <p className="tenue">
        Folios sin documento de cada tipo, con o sin XML, desde el inicio del primer CAF (o el 1 si
        hay historial anterior) hasta el último usado. Las fechas de los documentos vecinos indican
        el mes del hueco. Un folio que no se usará se anula con «Anular en el SII», o a mano en
        sii.cl (Factura electrónica → Anulación de folios) y se registra aquí: deja de figurar como
        pendiente y la emisión no lo usa.
      </p>
      <Aviso>{datos.error ?? error}</Aviso>
      {datos.cargando && !datos.datos && <Cargando />}
      {datos.datos?.length === 0 && <p className="tenue">Aún no hay documentos con folio.</p>}
      {datos.datos?.map((t) => (
        <div key={t.tipoDte} className="pila">
          <div className="titulo">
            <h3>{nombreTipo(t.tipoDte)}</h3>
            <span>
              <span className="tenue">
                Folios {t.desde}–{t.hasta ?? '—'} · {t.usados} con documento
                {t.anulados > 0 && ` · ${t.anulados} anulados`}{' '}
              </span>
              <span className={`insignia ${t.sinExplicar === 0 ? 'verde' : 'amarillo'}`}>
                {t.sinExplicar === 0 ? 'Sin huecos pendientes' : `${t.sinExplicar} sin explicar`}
              </span>
            </span>
          </div>
          {t.huecos.length > 0 && (
            <table>
              <thead>
                <tr>
                  <th>Folios</th>
                  <th className="num">Cantidad</th>
                  <th>Entre</th>
                  <th>Estado</th>
                  {admin && <th />}
                </tr>
              </thead>
              <tbody>
                {t.huecos.map((h) => (
                  <tr key={h.desde} className={h.estado === 'anulado' ? 'inactiva' : ''}>
                    <td className="mono">{rango(h.desde, h.hasta)}</td>
                    <td className="num">{h.cantidad}</td>
                    <td>
                      {h.anterior ? `${h.anterior.folio} (${fecha(h.anterior.fecha)})` : 'inicio'}
                      {' y '}
                      {h.siguiente
                        ? `${h.siguiente.folio} (${fecha(h.siguiente.fecha)})`
                        : 'el último'}
                    </td>
                    <td>
                      <span className={`insignia ${ESTADO_HUECO[h.estado].clase}`}>
                        {ESTADO_HUECO[h.estado].texto}
                      </span>
                      {h.anulacion && (
                        <small className="tenue">
                          {' '}
                          {h.anulacion.fechaAnulacionSii &&
                            `${fecha(h.anulacion.fechaAnulacionSii)} · `}
                          {h.anulacion.motivo}
                        </small>
                      )}
                    </td>
                    {admin && (
                      <td className="num">
                        {h.estado === 'anulado' ? (
                          <button onClick={() => void quitar(h)}>Quitar</button>
                        ) : (
                          <span className="acciones">
                            {h.estado === 'sin_explicar' && (
                              <button
                                onClick={() =>
                                  alAnularSii({
                                    tipoDte: t.tipoDte,
                                    desde: h.desde,
                                    hasta: h.hasta,
                                  })
                                }
                              >
                                Anular en el SII
                              </button>
                            )}
                            <button
                              onClick={() =>
                                setAnular({ tipoDte: t.tipoDte, desde: h.desde, hasta: h.hasta })
                              }
                            >
                              Registrar anulación
                            </button>
                          </span>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ))}
      {anular && (
        <Modal titulo="Registrar folios anulados" alCerrar={() => setAnular(null)} ancho={520}>
          <FormAnulacion
            emisorId={emisorId}
            inicial={anular}
            alTerminar={() => {
              setAnular(null);
              datos.recargar();
            }}
          />
        </Modal>
      )}
    </section>
  );
}

const NOMBRE_AMBIENTE = {
  certificacion: 'Maullin (certificación)',
  produccion: 'Palena (producción)',
} as const;

/** Trámites de folios con el SII (pedir, recuperar, anular): avance y resultado. */
function TramitesFolios({
  emisorId,
  tareas,
  recargar,
  admin,
  alTerminar,
}: {
  emisorId: string;
  tareas: TareaSii[] | null | undefined;
  recargar: () => void;
  admin: boolean;
  alTerminar: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const propias = (tareas ?? [])
    .filter((t) => t.tipo === 'timbraje' || t.tipo === 'anulacion')
    .slice(0, 5);
  const activa = propias.find((t) => t.estado === 'pendiente' || t.estado === 'en_curso');
  useIntervalo(recargar, 3000, !!activa);
  const alTerminarRef = useRef(alTerminar);
  alTerminarRef.current = alTerminar;
  const antes = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (antes.current && !activa) alTerminarRef.current();
    antes.current = activa?.id;
  }, [activa?.id]);

  if (propias.length === 0) return null;

  // La última solicitud de cada tipo, si falló de un modo que pudo dejar folios autorizados.
  const ultimas = new Map<number, TareaSii>();
  for (const t of propias) {
    const tipo = Number(t.parametros.tipoDte);
    if (t.tipo === 'timbraje' && !ultimas.has(tipo)) ultimas.set(tipo, t);
  }
  const recuperables = [...ultimas.values()].filter(
    (t) =>
      t.estado === 'error' &&
      t.parametros.modo === 'solicitar' &&
      TIMBRAJE_INCIERTO.includes(t.errorCodigo ?? ''),
  );

  const recuperar = async (tipoDte: number) => {
    setError(null);
    try {
      await post<TareaSii>(`/emisores/${emisorId}/tareas-sii/timbraje`, {
        modo: 'recuperar',
        tipoDte,
      });
      recargar();
    } catch (e) {
      setError(mensajeDeError(e));
    }
  };

  return (
    <section className="tarjeta pila">
      <h2>Trámites de folios con el SII</h2>
      <Aviso>{error}</Aviso>
      {admin &&
        !activa &&
        recuperables.map((t) => (
          <Aviso key={t.id} tipo="alerta">
            La solicitud de folios de {nombreTipo(Number(t.parametros.tipoDte))} terminó sin una
            respuesta clara: el SII pudo haberlos autorizado igual. No la repita; recupere el CAF,
            que no gasta cupo.{' '}
            <button onClick={() => void recuperar(Number(t.parametros.tipoDte))}>
              Recuperar del SII
            </button>
          </Aviso>
        ))}
      {propias.map((t) => (
        <FichaTarea key={t.id} tarea={t} />
      ))}
    </section>
  );
}

/** Consulta el tope y los rangos sin usar en el SII y pide un CAF nuevo (ADR-028). */
function PedirFolios({
  emisorId,
  ambiente,
  tipoInicial,
  alLanzar,
  alAnular,
}: {
  emisorId: string;
  ambiente: 'certificacion' | 'produccion';
  tipoInicial: number;
  alLanzar: () => void;
  alAnular: (t: Tramo) => void;
}) {
  const confirmar = useConfirmar();
  const [tipoDte, setTipoDte] = useState(tipoInicial);
  const [consulta, setConsulta] = useState<FoliosSii | null>(null);
  const [cantidad, setCantidad] = useState('');
  const [aceptarMenos, setAceptarMenos] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<'consultando' | 'pidiendo' | null>(null);

  const consultar = async () => {
    setOcupado('consultando');
    setError(null);
    setConsulta(null);
    try {
      const r = await get<FoliosSii>(`/emisores/${emisorId}/folios/sii?tipoDte=${tipoDte}`);
      setConsulta(r);
      if (!cantidad && r.tope.maxAutor) setCantidad(String(r.tope.maxAutor));
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(null);
    }
  };

  const pedir = async () => {
    const n = Number(cantidad);
    if (!n) return;
    if (
      !(await confirmar({
        titulo: `¿Pedir ${n} folios de ${nombreTipo(tipoDte)}?`,
        descripcion: `Se piden en ${NOMBRE_AMBIENTE[ambiente]}. El SII los timbra al instante y no se devuelven: sólo se anulan.`,
        confirmar: 'Pedir folios',
      }))
    )
      return;
    setOcupado('pidiendo');
    setError(null);
    try {
      await post<TareaSii>(`/emisores/${emisorId}/tareas-sii/timbraje`, {
        modo: 'solicitar',
        tipoDte,
        cantidad: n,
        ...(aceptarMenos ? { minCantidad: 1 } : {}),
      });
      alLanzar();
    } catch (e) {
      setError(mensajeDeError(e));
      setOcupado(null);
    }
  };

  const t = consulta?.tope;
  return (
    <div className="pila">
      <p className="tenue">
        Con el certificado activo, en {NOMBRE_AMBIENTE[ambiente]}. El CAF se carga solo al llegar,
        igual que un archivo subido. Consulte primero: el SII limita cuántos folios autoriza por vez
        según los que tiene sin usar.
      </p>
      <div className="fila arriba">
        <Campo etiqueta="Tipo de documento">
          <select
            value={tipoDte}
            onChange={(e) => {
              setTipoDte(Number(e.target.value));
              setConsulta(null);
              setCantidad('');
            }}
          >
            {TIPOS_TIMBRAJE.map((x) => (
              <option key={x} value={x}>
                {nombreTipo(x)}
              </option>
            ))}
          </select>
        </Campo>
        <Campo etiqueta="En el SII">
          <button disabled={ocupado !== null} onClick={() => void consultar()}>
            {ocupado === 'consultando' ? 'Consultando…' : 'Consultar'}
          </button>
        </Campo>
      </div>
      <Aviso>{error}</Aviso>
      {consulta && t && (
        <>
          {t.bloqueado ? (
            <Aviso>
              El SII no autoriza timbraje para {nombreTipo(tipoDte)}. El motivo se ve en sii.cl
              (Factura electrónica → Solicitud de timbraje).
            </Aviso>
          ) : (
            <p>
              {t.sinTope
                ? 'El SII no está limitando este tipo.'
                : `El SII autoriza hasta ${t.maxAutor ?? '—'} folios por solicitud${t.foliosDisp !== null ? ` y registra ${t.foliosDisp} sin usar` : ''}.`}
            </p>
          )}
          {consulta.anuladosSemestre > 0 && (
            <p className="tenue">
              {consulta.anuladosSemestre} folios de este tipo anulados en los últimos 6 meses: el
              SII los cuenta en contra del cupo de timbraje.
            </p>
          )}
          {consulta.sinUsar.length > 0 && (
            <details open={consulta.sinUsar.some((r) => r.anulables.length > 0)}>
              <summary>{consulta.sinUsar.length} rango(s) con folios sin usar según el SII</summary>
              <table>
                <thead>
                  <tr>
                    <th>Rango</th>
                    <th>Autorizado</th>
                    <th>Se pueden anular</th>
                  </tr>
                </thead>
                <tbody>
                  {consulta.sinUsar.map((r) => (
                    <tr key={r.desde}>
                      <td className="mono">{rango(r.desde, r.hasta)}</td>
                      <td>{r.fecha ? fecha(r.fecha) : '—'}</td>
                      <td>
                        {r.anulables.length === 0 ? (
                          <span className="tenue">
                            Ninguno: tienen documento, ya están anulados o son del CAF en uso
                          </span>
                        ) : (
                          <span className="acciones">
                            {r.anulables.map((a) => (
                              <button
                                key={a.desde}
                                onClick={() =>
                                  alAnular({ tipoDte, desde: a.desde, hasta: a.hasta })
                                }
                              >
                                Anular {rango(a.desde, a.hasta)}
                              </button>
                            ))}
                          </span>
                        )}
                        {r.otroSistema && r.anulables.length > 0 && (
                          <Aviso tipo="alerta">
                            Este rango no se timbró desde Emite DTE: aquí sólo se conoce lo
                            importado, y un folio sin documento puede estar usado en el SII. Importe
                            primero todo lo emitido con el otro sistema.
                          </Aviso>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          )}
          {!t.bloqueado && (
            <>
              <div className="fila arriba">
                <Campo etiqueta="Folios a pedir" ancho="corto">
                  <input
                    inputMode="numeric"
                    value={cantidad}
                    onChange={(e) => setCantidad(e.target.value.replace(/\D/g, ''))}
                  />
                </Campo>
              </div>
              <label>
                <input
                  type="checkbox"
                  checked={aceptarMenos}
                  onChange={(e) => setAceptarMenos(e.target.checked)}
                />{' '}
                Aceptar menos si el SII autoriza menos
              </label>
              <div className="acciones">
                <button
                  className="primario"
                  disabled={!Number(cantidad) || ocupado !== null}
                  onClick={() => void pedir()}
                >
                  {ocupado === 'pidiendo' ? 'Enviando…' : `Pedir ${Number(cantidad) || ''} folios`}
                </button>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

/** Anula en el SII un tramo sin documento; lo anulado queda registrado (ADR-028). */
function FormAnularSii({
  emisorId,
  ambiente,
  tramo,
  alLanzar,
}: {
  emisorId: string;
  ambiente: 'certificacion' | 'produccion';
  tramo: Tramo;
  alLanzar: () => void;
}) {
  const confirmar = useConfirmar();
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  // La API rechaza un tramo con folios de otro sistema hasta que se declara que está importado.
  const [otroSistema, setOtroSistema] = useState<string | null>(null);
  const [importado, setImportado] = useState(false);
  const cantidad = tramo.hasta - tramo.desde + 1;

  const anular = async () => {
    if (
      !(await confirmar({
        titulo: `¿Anular ${cantidad} folio(s) de ${nombreTipo(tramo.tipoDte)}?`,
        descripcion: `Se anulan en ${NOMBRE_AMBIENTE[ambiente]} los folios ${rango(tramo.desde, tramo.hasta)}. No se puede deshacer.`,
        confirmar: 'Anular folios',
        peligro: true,
      }))
    )
      return;
    setOcupado(true);
    setError(null);
    try {
      await post<TareaSii>(`/emisores/${emisorId}/tareas-sii/anulacion`, {
        ...tramo,
        motivo: motivo.trim(),
        ...(importado ? { confirmaOtroSistema: true } : {}),
      });
      alLanzar();
    } catch (e) {
      if (e instanceof ErrorApi && e.codigo === 'FOLIOS_DE_OTRO_SISTEMA') {
        setOtroSistema(e.detalles[0] ?? '');
      } else {
        setError(mensajeDeError(e));
      }
      setOcupado(false);
    }
  };

  return (
    <div className="pila">
      <p>
        {nombreTipo(tramo.tipoDte)}, folios{' '}
        <strong className="mono">{rango(tramo.desde, tramo.hasta)}</strong> ({cantidad}) en{' '}
        {NOMBRE_AMBIENTE[ambiente]}.
      </p>
      <p className="tenue">
        Antes de llamar al SII se comprueba otra vez que ningún folio tenga documento. Lo que el SII
        ya recibió no se anula y queda indicado en el resultado. Los folios anulados en los últimos
        6 meses bajan el cupo de timbraje.
      </p>
      <Campo etiqueta="Motivo" ancho="largo">
        <input
          value={motivo}
          maxLength={200}
          placeholder="Folios no utilizados"
          onChange={(e) => setMotivo(e.target.value)}
        />
      </Campo>
      <Aviso>{error}</Aviso>
      {otroSistema !== null && (
        <>
          <Aviso tipo="alerta">
            Este tramo tiene folios que no se timbraron desde Emite DTE
            {otroSistema ? ` (${otroSistema})` : ''}. Aquí sólo se conoce lo importado: si falta
            importar algo, un folio sin documento puede estar usado en el SII. No se envió nada.
          </Aviso>
          <label>
            <input
              type="checkbox"
              checked={importado}
              onChange={(e) => setImportado(e.target.checked)}
            />{' '}
            Ya importé todo lo emitido con el otro sistema en este tramo
          </label>
        </>
      )}
      <div className="acciones">
        <button
          className="primario"
          disabled={!motivo.trim() || ocupado || (otroSistema !== null && !importado)}
          onClick={() => void anular()}
        >
          {ocupado ? 'Enviando…' : 'Anular en el SII'}
        </button>
      </div>
    </div>
  );
}

function FormAnulacion({
  emisorId,
  inicial,
  alTerminar,
}: {
  emisorId: string;
  inicial: { tipoDte: number; desde: number; hasta: number };
  alTerminar: () => void;
}) {
  const texto = (n: number) => (n > 0 ? String(n) : '');
  const [tipoDte, setTipoDte] = useState(inicial.tipoDte);
  const [desde, setDesde] = useState(texto(inicial.desde));
  const [hasta, setHasta] = useState(texto(inicial.hasta));
  const [fechaSii, setFechaSii] = useState('');
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const numero = (v: string) => v.replace(/\D/g, '');

  const guardar = async () => {
    if (!desde || !motivo.trim()) {
      setError('Indique al menos el primer folio y el motivo.');
      return;
    }
    setOcupado(true);
    setError(null);
    try {
      await post(`/emisores/${emisorId}/folios/anulados`, {
        tipoDte,
        desde: Number(desde),
        hasta: Number(hasta || desde),
        motivo: motivo.trim(),
        ...(fechaSii ? { fechaAnulacionSii: fechaSii } : {}),
      });
      alTerminar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div className="pila">
      <p className="tenue">
        Registre aquí sólo lo que ya anuló a mano en sii.cl; para anular en el SII desde Emite DTE
        use «Anular en el SII». Un folio con documento no se puede anular.
      </p>
      <Campo etiqueta="Tipo de documento">
        <select value={tipoDte} onChange={(e) => setTipoDte(Number(e.target.value))}>
          {[33, 34, 52, 56, 61].map((t) => (
            <option key={t} value={t}>
              {nombreTipo(t)}
            </option>
          ))}
        </select>
      </Campo>
      <div className="fila arriba">
        <Campo etiqueta="Desde el folio" ancho="corto">
          <input
            inputMode="numeric"
            value={desde}
            onChange={(e) => setDesde(numero(e.target.value))}
          />
        </Campo>
        <Campo etiqueta="Hasta el folio" ancho="corto" ayuda="Vacío: sólo uno">
          <input
            inputMode="numeric"
            value={hasta}
            onChange={(e) => setHasta(numero(e.target.value))}
          />
        </Campo>
        <Campo etiqueta="Fecha de la anulación en el SII" ancho="corto" ayuda="Opcional">
          <input type="date" value={fechaSii} onChange={(e) => setFechaSii(e.target.value)} />
        </Campo>
      </div>
      <Campo etiqueta="Motivo" ancho="largo">
        <input
          value={motivo}
          maxLength={500}
          placeholder="Folio saltado en el sistema anterior; no figura en el registro de ventas"
          onChange={(e) => setMotivo(e.target.value)}
        />
      </Campo>
      <Aviso>{error}</Aviso>
      <div className="acciones">
        <button className="primario" disabled={ocupado} onClick={() => void guardar()}>
          {ocupado ? 'Guardando…' : 'Registrar'}
        </button>
      </div>
    </div>
  );
}

export function FormCaf({ emisorId, alTerminar }: { emisorId: string; alTerminar: () => void }) {
  const [archivoCaf, setArchivoCaf] = useState<File | null>(null);
  const [folioInicial, setFolioInicial] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const cargar = async () => {
    if (!archivoCaf) return;
    setOcupado(true);
    setError(null);
    try {
      // El CAF viene en ISO-8859-1: leerlo como UTF-8 alteraría la razón social firmada por el SII.
      const xml = new TextDecoder('iso-8859-1').decode(await archivoCaf.arrayBuffer());
      await post(`/emisores/${emisorId}/caf`, {
        xml,
        ...(folioInicial ? { folioInicial: Number(folioInicial) } : {}),
      });
      alTerminar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(false);
    }
  };
  return (
    <div className="pila">
      <Campo etiqueta="Archivo CAF (XML descargado del SII)">
        <input
          type="file"
          accept=".xml,text/xml"
          onChange={(e) => setArchivoCaf(e.target.files?.[0] ?? null)}
        />
      </Campo>
      <Campo
        etiqueta="Primer folio a usar (opcional)"
        ayuda="Sólo si parte del rango ya se usó en otro sistema"
        ancho="corto"
      >
        <input
          inputMode="numeric"
          value={folioInicial}
          onChange={(e) => setFolioInicial(e.target.value.replace(/\D/g, ''))}
        />
      </Campo>
      <Aviso>{error}</Aviso>
      <div className="acciones">
        <button
          className="primario"
          disabled={!archivoCaf || ocupado}
          onClick={() => void cargar()}
        >
          {ocupado ? 'Cargando…' : 'Cargar'}
        </button>
      </div>
    </div>
  );
}

export function FormCertificado({
  emisorId,
  alTerminar,
}: {
  emisorId: string;
  alTerminar: () => void;
}) {
  const [pfx, setPfx] = useState<File | null>(null);
  const [clave, setClave] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const cargar = async () => {
    if (!pfx) return;
    setOcupado(true);
    setError(null);
    try {
      await post(`/emisores/${emisorId}/certificados`, {
        pfxBase64: await base64DesdeArchivo(pfx),
        clave,
      });
      alTerminar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(false);
    }
  };
  return (
    <div className="pila">
      <p className="tenue">
        El archivo y su clave se guardan cifrados. El certificado nuevo reemplaza al activo para
        firmar.
      </p>
      <Campo etiqueta="Archivo .pfx o .p12">
        <input
          type="file"
          accept=".pfx,.p12"
          onChange={(e) => setPfx(e.target.files?.[0] ?? null)}
        />
      </Campo>
      <Campo etiqueta="Clave del certificado">
        <input
          type="password"
          autoComplete="off"
          value={clave}
          onChange={(e) => setClave(e.target.value)}
        />
      </Campo>
      <Aviso>{error}</Aviso>
      <div className="acciones">
        <button
          className="primario"
          disabled={!pfx || !clave || ocupado}
          onClick={() => void cargar()}
        >
          {ocupado ? 'Cargando…' : 'Cargar'}
        </button>
      </div>
    </div>
  );
}
