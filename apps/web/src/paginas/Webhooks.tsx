import { useState } from 'react';
import { Link } from 'react-router-dom';
import { get, mensajeDeError, patch, post } from '../api';
import { Aviso, Campo, Cargando, Modal } from '../componentes';
import { fechaHora, rut } from '../formato';
import { useCarga, useEmisor, useIntervalo } from '../hooks';
import type { EventoWebhook, Webhook, WebhookEntrega } from '../tipos';
import { SecretoUnaVez } from './Usuarios';

const EVENTOS: Record<EventoWebhook, string> = {
  'dte.emitido': 'Documento emitido (folio, timbre y firma)',
  'dte.enviado_sii': 'Enviado al SII (con TrackID)',
  'dte.aceptado': 'Aceptado por el SII, con o sin reparos',
  'dte.rechazado': 'Rechazado por el SII',
  'dte.correo_enviado': 'Enviado por correo al receptor',
  'cotizacion.facturada': 'Cotización llevada a un borrador de documento',
};

const ESTADO_ENTREGA: Record<WebhookEntrega['estado'], { texto: string; clase: string }> = {
  pendiente: { texto: 'Pendiente', clase: 'amarillo' },
  entregada: { texto: 'Entregada', clase: 'verde' },
  fallida: { texto: 'Fallida', clase: 'rojo' },
};

export function Webhooks() {
  const { emisor } = useEmisor();
  const lista = useCarga(() => get<Webhook[]>(`/emisores/${emisor.id}/webhooks`), [emisor.id]);
  const [editando, setEditando] = useState<Webhook | 'nuevo' | null>(null);
  const [secreto, setSecreto] = useState<string | null>(null);
  const [elegido, setElegido] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  const ejecutar = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      lista.recargar();
    } catch (e) {
      setError(mensajeDeError(e));
    }
  };

  const rotar = (w: Webhook) => {
    if (
      !window.confirm(
        `¿Rotar el secreto de ${w.url}? Las entregas siguientes se firmarán con el nuevo: actualícelo de inmediato en el sistema que las recibe.`,
      )
    ) {
      return;
    }
    void ejecutar(async () => {
      const r = await post<{ secreto: string }>(`/webhooks/${w.id}/rotar-secreto`);
      setSecreto(r.secreto);
    });
  };

  const probar = (w: Webhook) =>
    void ejecutar(async () => {
      await post(`/webhooks/${w.id}/probar`);
      setElegido(w.id);
      setVersion((v) => v + 1);
    });

  const webhookElegido = lista.datos?.find((w) => w.id === elegido);

  return (
    <div className="pila ancha">
      <div className="titulo">
        <h1>Webhooks</h1>
        <button className="primario" onClick={() => setEditando('nuevo')}>
          Nuevo webhook
        </button>
      </div>
      <p className="tenue">
        Avisos a otros sistemas (CRM, tienda, contabilidad) cuando cambia un documento de{' '}
        <strong>{emisor.razonSocial}</strong> ({rut(emisor.rut)}). Cada aviso es un{' '}
        <code>POST</code> JSON firmado con HMAC-SHA256 según{' '}
        <a href="https://www.standardwebhooks.com" target="_blank" rel="noreferrer">
          Standard Webhooks
        </a>{' '}
        (headers <code>webhook-id</code>, <code>webhook-timestamp</code> y{' '}
        <code>webhook-signature</code>). Una respuesta 2xx confirma la recepción; si no, se
        reintenta durante unas 28 horas.
      </p>
      <Aviso>{error ?? lista.error}</Aviso>
      {lista.cargando && !lista.datos && <Cargando />}
      <div className="tabla-desplazable">
        <table>
          <thead>
            <tr>
              <th>Destino</th>
              <th>Eventos</th>
              <th>Estado</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {(lista.datos ?? []).map((w) => (
              <tr key={w.id} className={w.activo ? '' : 'inactiva'}>
                <td>
                  <div className="mono">{w.url}</div>
                  {w.descripcion && <div className="tenue">{w.descripcion}</div>}
                </td>
                <td>
                  {w.eventos.map((e) => (
                    <span key={e} className="insignia gris" title={EVENTOS[e]}>
                      {e}
                    </span>
                  ))}
                </td>
                <td>
                  <span className={`insignia ${w.activo ? 'verde' : 'gris'}`}>
                    {w.activo ? 'Activo' : 'Inactivo'}
                  </span>
                </td>
                <td className="acciones">
                  <button onClick={() => setElegido(w.id === elegido ? null : w.id)}>
                    {w.id === elegido ? 'Ocultar entregas' : 'Entregas'}
                  </button>
                  {w.activo && <button onClick={() => probar(w)}>Probar</button>}
                  <button onClick={() => setEditando(w)}>Editar</button>
                  <button onClick={() => rotar(w)}>Rotar secreto</button>
                </td>
              </tr>
            ))}
            {lista.datos?.length === 0 && (
              <tr>
                <td colSpan={4} className="tenue">
                  Este emisor no tiene webhooks.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {webhookElegido && (
        <Entregas key={`${webhookElegido.id}-${version}`} webhook={webhookElegido} />
      )}

      {editando && (
        <Modal
          titulo={editando === 'nuevo' ? 'Nuevo webhook' : 'Editar webhook'}
          alCerrar={() => setEditando(null)}
          ancho={640}
        >
          <FormWebhook
            emisorId={emisor.id}
            webhook={editando === 'nuevo' ? null : editando}
            alGuardar={(nuevoSecreto) => {
              setEditando(null);
              if (nuevoSecreto) setSecreto(nuevoSecreto);
              lista.recargar();
            }}
          />
        </Modal>
      )}
      {secreto && (
        <Modal titulo="Secreto de firma" alCerrar={() => setSecreto(null)} ancho={680}>
          <SecretoUnaVez
            texto={secreto}
            explicacion={
              <>
                Configúrelo en el sistema que recibe los avisos para verificar la firma: no se
                volverá a mostrar. Si se pierde, rote el secreto.
              </>
            }
          />
        </Modal>
      )}
    </div>
  );
}

function FormWebhook({
  emisorId,
  webhook,
  alGuardar,
}: {
  emisorId: string;
  webhook: Webhook | null;
  alGuardar: (secreto?: string) => void;
}) {
  const [url, setUrl] = useState(webhook?.url ?? 'https://');
  const [descripcion, setDescripcion] = useState(webhook?.descripcion ?? '');
  const [eventos, setEventos] = useState<EventoWebhook[]>(
    webhook?.eventos ?? ['dte.aceptado', 'dte.rechazado'],
  );
  const [activo, setActivo] = useState(webhook?.activo ?? true);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const guardar = async () => {
    setOcupado(true);
    setError(null);
    try {
      if (webhook) {
        await patch(`/webhooks/${webhook.id}`, {
          url,
          descripcion: descripcion || null,
          eventos,
          activo,
        });
        alGuardar();
      } else {
        const r = await post<{ secreto: string }>(`/emisores/${emisorId}/webhooks`, {
          url,
          descripcion: descripcion || undefined,
          eventos,
        });
        alGuardar(r.secreto);
      }
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div className="pila">
      <Campo
        etiqueta="URL que recibe los avisos"
        ayuda="https en producción; debe responder 2xx en menos de 10 s"
      >
        <input type="url" value={url} maxLength={2000} onChange={(e) => setUrl(e.target.value)} />
      </Campo>
      <Campo etiqueta="Descripción" ayuda="Por ejemplo: «Conector del CRM»">
        <input
          value={descripcion}
          maxLength={200}
          onChange={(e) => setDescripcion(e.target.value)}
        />
      </Campo>
      <fieldset>
        <legend>Eventos</legend>
        {(Object.keys(EVENTOS) as EventoWebhook[]).map((e) => (
          <label key={e} className="interruptor">
            <input
              type="checkbox"
              checked={eventos.includes(e)}
              onChange={(ev) =>
                setEventos((xs) => (ev.target.checked ? [...xs, e] : xs.filter((x) => x !== e)))
              }
            />
            <code>{e}</code> — {EVENTOS[e]}
          </label>
        ))}
      </fieldset>
      {webhook && (
        <label className="interruptor">
          <input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} />
          Activo (desactivado no recibe avisos; las entregas pendientes quedan fallidas)
        </label>
      )}
      <Aviso>{error}</Aviso>
      <div className="acciones">
        <button
          className="primario"
          disabled={ocupado || !/^https?:\/\/.+/.test(url) || eventos.length === 0}
          onClick={() => void guardar()}
        >
          {webhook ? 'Guardar' : 'Crear'}
        </button>
      </div>
    </div>
  );
}

function Entregas({ webhook }: { webhook: Webhook }) {
  const entregas = useCarga(
    () => get<WebhookEntrega[]>(`/webhooks/${webhook.id}/entregas?limit=50`),
    [webhook.id],
  );
  const [cuerpo, setCuerpo] = useState<WebhookEntrega | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pendientes = (entregas.datos ?? []).some((e) => e.estado === 'pendiente');
  useIntervalo(entregas.recargar, 3000, pendientes);

  const reintentar = async (e: WebhookEntrega) => {
    setError(null);
    try {
      await post(`/webhooks/entregas/${e.id}/reintentar`);
      entregas.recargar();
    } catch (err) {
      setError(mensajeDeError(err));
    }
  };

  return (
    <section className="pila">
      <div className="titulo">
        <h2>Entregas a {webhook.url}</h2>
        <button onClick={entregas.recargar}>Actualizar</button>
      </div>
      <Aviso>{error ?? entregas.error}</Aviso>
      {entregas.cargando && !entregas.datos && <Cargando />}
      <div className="tabla-desplazable">
        <table>
          <thead>
            <tr>
              <th>Fecha</th>
              <th>Evento</th>
              <th>Estado</th>
              <th className="num">Intentos</th>
              <th>Resultado</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {(entregas.datos ?? []).map((e) => (
              <tr key={e.id}>
                <td className="tenue">{fechaHora(e.createdAt)}</td>
                <td>
                  <code>{e.evento}</code>
                  {e.dteId && (
                    <div>
                      <Link to={`/documentos/${e.dteId}`}>Ver documento</Link>
                    </div>
                  )}
                </td>
                <td>
                  <span className={`insignia ${ESTADO_ENTREGA[e.estado].clase}`}>
                    {ESTADO_ENTREGA[e.estado].texto}
                  </span>
                  {e.estado === 'pendiente' && e.intentos > 0 && (
                    <div className="tenue">próximo: {fechaHora(e.proximoIntentoEn)}</div>
                  )}
                </td>
                <td className="num">{e.intentos}</td>
                <td className="tenue">
                  {e.estado === 'entregada'
                    ? `HTTP ${e.ultimoStatus} · ${fechaHora(e.entregadaEn)}`
                    : (e.ultimoError ?? '—')}
                </td>
                <td className="acciones">
                  <button onClick={() => setCuerpo(e)}>Ver</button>
                  {e.estado !== 'entregada' && (
                    <button onClick={() => void reintentar(e)}>Reintentar</button>
                  )}
                </td>
              </tr>
            ))}
            {entregas.datos?.length === 0 && (
              <tr>
                <td colSpan={6} className="tenue">
                  Sin entregas todavía. «Probar» envía un evento <code>webhook.prueba</code>.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {cuerpo && (
        <Modal titulo={`Entrega ${cuerpo.evento}`} alCerrar={() => setCuerpo(null)} ancho={760}>
          <div className="pila">
            <div className="tenue mono">webhook-id: {cuerpo.id}</div>
            <pre className="bloque-codigo">
              {JSON.stringify(JSON.parse(cuerpo.cuerpo), null, 2)}
            </pre>
            {cuerpo.ultimaRespuesta && (
              <>
                <strong>Última respuesta del destino (HTTP {cuerpo.ultimoStatus})</strong>
                <pre className="bloque-codigo">{cuerpo.ultimaRespuesta}</pre>
              </>
            )}
          </div>
        </Modal>
      )}
    </section>
  );
}
