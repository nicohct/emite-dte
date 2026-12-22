import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  abrirEnPestana,
  archivo,
  claveIdempotencia,
  entregar,
  get,
  imprimir,
  mensajeDeError,
  post,
} from '../api';
import { Aviso, Cargando, Estado, Modal } from '../componentes';
import { avisoReferencia } from '../emision/modelo';
import {
  EN_PROCESO,
  INDICADORES_TRASLADO,
  TIPOS_EVENTO,
  TIPOS_REFERENCIA,
  fecha,
  fechaHora,
  nombreArchivoDte,
  nombreTipo,
  numero,
  pesos,
  rut,
} from '../formato';
import { useCarga, useIntervalo, useSesion } from '../hooks';
import type { DteDetalle, EventoDte } from '../tipos';
import { EnviarCorreo } from './EnviarCorreo';

const CEDIBLES = [33, 34, 52];

export function Documento() {
  const sesion = useSesion();
  const emite = sesion.tiene('ventas:modificar');
  // Emitir y reenviar al SII son «ventas:sensible» (la API los rechaza sin él).
  const emiteSii = sesion.tiene('ventas:sensible');
  const navegar = useNavigate();
  const { id = '' } = useParams();
  const dte = useCarga(() => get<DteDetalle>(`/dtes/${id}`), [id]);
  const eventos = useCarga(() => get<EventoDte[]>(`/dtes/${id}/eventos`), [id]);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [nota, setNota] = useState(false);
  const [correo, setCorreo] = useState(false);
  // Una clave por visita: un doble clic o un reintento tras un corte no emite dos veces.
  const claveEmitir = useRef(claveIdempotencia());

  const d = dte.datos;
  const recargar = () => {
    dte.recargar();
    eventos.recargar();
  };
  useIntervalo(recargar, 4000, !!d && EN_PROCESO.includes(d.estado));

  const accion = async (nombre: string, fn: () => Promise<unknown>) => {
    setOcupado(nombre);
    setError(null);
    try {
      await fn();
      recargar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(null);
    }
  };

  if (!d) return dte.error ? <Aviso>{dte.error}</Aviso> : <Cargando />;

  const nombreArchivo = `${d.tipoDte}-${d.folio ?? 'borrador'}`;
  const nombreLegible = nombreArchivoDte(d.tipoDte, d.folio, d.receptorSnapshot?.razonSocial);
  const conCedible = CEDIBLES.includes(d.tipoDte);
  const descargar = (ruta: string, nombre: string, modo: 'descargar' | 'abrir') =>
    accion(nombre, async () => entregar(await archivo(ruta), nombre, modo));

  return (
    <div className="pila ancha">
      <div className="titulo">
        <div>
          <Link to="/documentos" className="tenue">
            ← Documentos
          </Link>
          <h1>
            {nombreTipo(d.tipoDte)}{' '}
            {d.folio
              ? `N° ${d.folio}`
              : d.estado === 'descartado'
                ? '(borrador descartado)'
                : '(borrador)'}
          </h1>
        </div>
        <Estado estado={d.estado} detalle={d.estadoSiiDetalle} />
      </div>
      {d.estadoSiiDetalle && (
        <Aviso
          tipo={
            d.estado === 'rechazado' ? 'error' : d.estado === 'aceptado_reparos' ? 'alerta' : 'info'
          }
        >
          SII: {d.estadoSii} · {d.estadoSiiDetalle}
          {d.trackId && <> · TrackID {d.trackId}</>}
        </Aviso>
      )}
      {d.origen !== 'propio' && (
        <Aviso tipo="info">
          Importado desde {d.origen === 'SII_GRATUITO' ? 'el sistema gratuito del SII' : d.origen}:
          lo emitió y envió al SII ese sistema
          {d.ambiente === 'produccion' ? ' en producción' : ' en certificación'}. Aquí se conserva
          tal cual (XML firmado y su huella SHA-256) y se puede referenciar en una nota de crédito,
          pero no se envía al SII ni por correo.
        </Aviso>
      )}
      <Aviso>{error}</Aviso>
      {d.cotizacion && (
        <p className="tenue">
          Facturado desde la{' '}
          <Link to={`/cotizaciones/${d.cotizacion.id}`}>cotización N° {d.cotizacion.numero}</Link>.
        </p>
      )}

      <div className="acciones">
        {emiteSii && d.estado === 'borrador' && (
          <button
            className="primario"
            disabled={!!ocupado}
            onClick={() =>
              void accion('emitir', () =>
                post(`/dtes/${d.id}/emitir`, {}, { 'idempotency-key': claveEmitir.current }),
              )
            }
          >
            {ocupado === 'emitir' ? 'Emitiendo…' : 'Emitir'}
          </button>
        )}
        {emite && d.estado === 'borrador' && (
          <>
            <button disabled={!!ocupado} onClick={() => navegar(`/emitir?editar=${d.id}`)}>
              Editar
            </button>
            <button
              disabled={!!ocupado}
              onClick={() => {
                const motivo = window.prompt(
                  'El borrador queda descartado (no se borra: se conserva su historial). Motivo, opcional:',
                );
                if (motivo === null) return;
                void accion('descartar', () =>
                  post(`/dtes/${d.id}/descartar`, motivo.trim() ? { motivo: motivo.trim() } : {}),
                );
              }}
            >
              Descartar
            </button>
          </>
        )}
        {d.emitido && (
          <>
            <button
              disabled={!!ocupado}
              title={conCedible ? 'Imprime el original y la copia cedible' : undefined}
              onClick={() =>
                void accion('imprimir', async () =>
                  imprimir(await archivo(`/dtes/${d.id}/pdf${conCedible ? '?copia=ambas' : ''}`)),
                )
              }
            >
              {ocupado === 'imprimir' ? 'Preparando…' : 'Imprimir'}
            </button>
            <button
              disabled={!!ocupado}
              title={conCedible ? 'Original y copia cedible en un solo PDF' : undefined}
              onClick={() =>
                abrirEnPestana(
                  `/dtes/${d.id}/pdf/${encodeURIComponent(`${nombreLegible}.pdf`)}${conCedible ? '?copia=ambas' : ''}`,
                )
              }
            >
              Ver PDF
            </button>
            <button
              disabled={!!ocupado}
              onClick={() =>
                void descargar(`/dtes/${d.id}/xml`, `${nombreArchivo}.xml`, 'descargar')
              }
            >
              XML del DTE
            </button>
            {d.tieneSobreCliente && (
              <button
                disabled={!!ocupado}
                onClick={() =>
                  void descargar(
                    `/dtes/${d.id}/xml?sobre=cliente`,
                    `${nombreArchivo}-envio-cliente.xml`,
                    'descargar',
                  )
                }
              >
                XML para el cliente
              </button>
            )}
            {d.tieneSobreSii && (
              <button
                disabled={!!ocupado}
                onClick={() =>
                  void descargar(
                    `/dtes/${d.id}/xml?sobre=sii`,
                    `${nombreArchivo}-envio-sii.xml`,
                    'descargar',
                  )
                }
              >
                Sobre enviado al SII
              </button>
            )}
          </>
        )}
        {emite && d.tipoDte === 52 && d.emitido && (
          <button
            disabled={!!ocupado}
            title="Factura con las líneas de esta guía; ahí se pueden sumar otras guías del cliente"
            onClick={() => navegar(`/emitir?tipo=33&guias=${d.id}`)}
          >
            Facturar guía
          </button>
        )}
        {emite && d.items.length > 0 && (
          <button
            disabled={!!ocupado}
            title="Nuevo documento con las mismas líneas y cliente, con fecha de hoy"
            onClick={() => navegar(`/emitir?duplicar=${d.id}`)}
          >
            Duplicar
          </button>
        )}
        {emite && d.tieneSobreCliente && d.origen === 'propio' && (
          <button disabled={!!ocupado} onClick={() => setCorreo(true)}>
            {d.enviadoReceptorEn ? 'Reenviar por correo' : 'Enviar por correo'}
          </button>
        )}
        {emiteSii && (d.estado === 'rechazado' || d.estado === 'emitido') && (
          <button
            disabled={!!ocupado}
            onClick={() => void accion('reenviar', () => post(`/dtes/${d.id}/reenviar-sii`))}
          >
            Reenviar al SII
          </button>
        )}
        {emite &&
          (d.estado === 'aceptado' ||
            d.estado === 'aceptado_reparos' ||
            d.estado === 'importado') &&
          [33, 34, 56].includes(d.tipoDte) && (
            <button onClick={() => setNota(true)}>Nota de crédito o débito…</button>
          )}
      </div>

      <div className="columnas">
        <section className="tarjeta">
          <h2>Receptor</h2>
          <p>
            <strong>{d.receptorSnapshot.razonSocial}</strong>
            <br />
            {rut(d.receptorSnapshot.rut)} · {d.receptorSnapshot.giro}
            <br />
            {[d.receptorSnapshot.direccion, d.receptorSnapshot.comuna, d.receptorSnapshot.ciudad]
              .filter(Boolean)
              .join(', ')}
            {d.receptorSnapshot.correo && (
              <>
                <br />
                {d.receptorSnapshot.correo}
              </>
            )}
            {d.receptorSnapshot.contacto && (
              <>
                <br />
                Contacto: {d.receptorSnapshot.contacto}
              </>
            )}
          </p>
        </section>
        <section className="tarjeta">
          <h2>Documento</h2>
          <dl className="datos">
            <dt>Emisión</dt>
            <dd>{fecha(d.fechaEmision)}</dd>
            {d.tipoDte !== 52 && (
              <>
                <dt>Forma de pago</dt>
                <dd>
                  {
                    ({ 1: 'Contado', 2: 'Crédito', 3: 'Sin costo' } as Record<number, string>)[
                      d.formaPago
                    ]
                  }
                </dd>
              </>
            )}
            {d.fechaVencimiento && (
              <>
                <dt>Vencimiento</dt>
                <dd>{fecha(d.fechaVencimiento)}</dd>
              </>
            )}
            {d.indTraslado && (
              <>
                <dt>Traslado</dt>
                <dd>{INDICADORES_TRASLADO[d.indTraslado]}</dd>
              </>
            )}
            <dt>Ambiente</dt>
            <dd>{d.ambiente === 'produccion' ? 'Producción' : 'Certificación'}</dd>
            {d.enviadoReceptorEn && (
              <>
                <dt>Correo al cliente</dt>
                <dd>{fechaHora(d.enviadoReceptorEn)}</dd>
              </>
            )}
            {d.observaciones && (
              <>
                <dt>Observaciones</dt>
                <dd>{d.observaciones}</dd>
              </>
            )}
          </dl>
        </section>
      </div>

      <section className="tarjeta">
        <h2>Detalle</h2>
        <div className="tabla-desplazable">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Código</th>
                <th>Descripción</th>
                <th className="num">Cantidad</th>
                <th className="num">Precio</th>
                <th className="num">Desc.</th>
                <th className="num">Monto</th>
              </tr>
            </thead>
            <tbody>
              {d.items.map((i) => (
                <tr key={i.nroLinea}>
                  <td>{i.nroLinea}</td>
                  <td className="mono">{i.codigo}</td>
                  <td>
                    {i.nombre}
                    {i.exento && <span className="insignia gris">exento</span>}
                    {i.descripcion && <div className="tenue">{i.descripcion}</div>}
                  </td>
                  <td className="num">
                    {numero(i.cantidad)} {i.unidad}
                  </td>
                  <td className="num">{numero(i.precioUnitario)}</td>
                  <td className="num">{i.descuentoMonto ? pesos(i.descuentoMonto) : ''}</td>
                  <td className="num">{pesos(i.monto)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="totales">
          {d.montoNeto > 0 && (
            <>
              <dt>Neto</dt>
              <dd>{pesos(d.montoNeto)}</dd>
            </>
          )}
          {d.descuentoGlobalMonto ? (
            <>
              <dt>Descuento global ({d.descuentoGlobalPct} %)</dt>
              <dd>−{pesos(d.descuentoGlobalMonto)}</dd>
            </>
          ) : null}
          {d.montoExento > 0 && (
            <>
              <dt>Exento</dt>
              <dd>{pesos(d.montoExento)}</dd>
            </>
          )}
          {d.montoNeto > 0 && (
            <>
              <dt>IVA</dt>
              <dd>{pesos(d.iva)}</dd>
            </>
          )}
          <dt className="total">Total</dt>
          <dd className="total">{pesos(d.montoTotal)}</dd>
        </dl>
      </section>

      {d.referencias.length > 0 && (
        <section className="tarjeta">
          <h2>Referencias</h2>
          <table>
            <tbody>
              {d.referencias.map((r) => (
                <tr key={r.nroLinea}>
                  <td>
                    {TIPOS_REFERENCIA.find((t) => t.codigo === r.tipoDocRef)?.nombre ??
                      r.tipoDocRef}
                  </td>
                  <td className="mono">{r.folioRef}</td>
                  <td>{fecha(r.fechaRef)}</td>
                  <td>{r.razon}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <div className="columnas">
        <section className="tarjeta">
          <h2>Envíos al SII</h2>
          {d.envios.length === 0 ? (
            <p className="tenue">Sin envíos todavía.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>TrackID</th>
                  <th>Estado</th>
                  <th>Intentos</th>
                  <th>Enviado</th>
                </tr>
              </thead>
              <tbody>
                {d.envios.map((e) => (
                  <tr key={e.id}>
                    <td className="mono">{e.trackId ?? '—'}</td>
                    <td title={e.ultimoError ?? e.glosa ?? undefined}>
                      {e.estado}
                      {e.ultimoError && <div className="error">{e.ultimoError.slice(0, 160)}</div>}
                    </td>
                    <td>{e.intentos}</td>
                    <td>{fechaHora(e.enviadoEn)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
        <section className="tarjeta">
          <h2>Historial</h2>
          <ol className="linea-tiempo">
            {(eventos.datos ?? []).map((e) => (
              <li key={e.id}>
                <span className="tenue">{fechaHora(e.ocurridoEn)}</span>
                <strong>{TIPOS_EVENTO[e.tipo] ?? e.tipo}</strong>
                <ResumenEvento evento={e} />
              </li>
            ))}
          </ol>
        </section>
      </div>

      {correo && (
        <EnviarCorreo
          dte={d}
          alCerrar={(encolado) => {
            setCorreo(false);
            if (encolado) {
              recargar();
              // El worker envía en segundos: se refresca el historial para mostrar el resultado.
              setTimeout(recargar, 4000);
            }
          }}
        />
      )}

      {nota && (
        <Modal titulo="Nota de crédito o débito" alCerrar={() => setNota(false)} ancho={520}>
          <div className="pila">
            <p className="tenue">
              La nota referencia este documento ({nombreTipo(d.tipoDte)} N° {d.folio}) y se emite al
              mismo cliente.
            </p>
            <Aviso tipo="alerta">{avisoReferencia(d)}</Aviso>
            <Link className="boton" to={`/emitir?tipo=61&ref=${d.id}&codigo=1`}>
              Nota de crédito que <strong>anula</strong> el documento
            </Link>
            <Link className="boton" to={`/emitir?tipo=61&ref=${d.id}&codigo=3&devolucion=1`}>
              Nota de crédito por <strong>devolución</strong> (elige líneas y cantidades; lo
              devuelto vuelve al stock)
            </Link>
            <Link className="boton" to={`/emitir?tipo=61&ref=${d.id}&codigo=3`}>
              Nota de crédito que <strong>corrige montos</strong>
            </Link>
            <Link className="boton" to={`/emitir?tipo=61&ref=${d.id}&codigo=2`}>
              Nota de crédito que <strong>corrige texto</strong> (montos en cero)
            </Link>
            <Link className="boton" to={`/emitir?tipo=56&ref=${d.id}&codigo=3`}>
              Nota de débito (aumenta montos)
            </Link>
          </div>
        </Modal>
      )}
    </div>
  );
}

function ResumenEvento({ evento }: { evento: EventoDte }) {
  const p = evento.payload ?? {};
  const partes: string[] = [];
  if (typeof p.folio === 'number') partes.push(`folio ${p.folio}`);
  if (typeof p.trackId === 'string') partes.push(`TrackID ${p.trackId}`);
  if (typeof p.estado === 'string')
    partes.push(`${p.estado}${p.glosa ? ` · ${String(p.glosa)}` : ''}`);
  if (typeof p.error === 'string') partes.push(p.error);
  if (Array.isArray(p.para)) partes.push(`a ${p.para.join(', ')}`);
  if (typeof p.motivo === 'string') partes.push(p.motivo);
  return partes.length > 0 ? <span>{partes.join(' · ')}</span> : null;
}
