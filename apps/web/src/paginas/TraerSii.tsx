import { useState } from 'react';
import { get, mensajeDeError, post } from '../api';
import { Aviso, Campo, Cargando } from '../componentes';
import { fechaHora, hoyChile, nombreTipo } from '../formato';
import { useCarga, useEmisor, useIntervalo } from '../hooks';
import type { ContadoresTarea, TareaSii } from '../tipos';

const ESTADO: Record<TareaSii['estado'], { texto: string; clase: string }> = {
  pendiente: { texto: 'En cola', clase: 'gris' },
  en_curso: { texto: 'En curso', clase: 'amarillo' },
  completada: { texto: 'Completada', clase: 'verde' },
  error: { texto: 'Con error', clase: 'rojo' },
};

/** Qué hacer ante cada error del portal: el texto del SII se muestra tal cual al lado. */
const AYUDA_ERROR: Record<string, string> = {
  CAPTCHA:
    'El SII activó el captcha en el respaldo: no se puede automatizar mientras siga encendido. Reintente otro día o descargue el respaldo a mano desde sii.cl e impórtelo en «Importar historial».',
  BLOQUEO_WAAP:
    'El firewall del SII bloqueó la conexión. Espere al menos una hora antes de reintentar.',
  LIMITE_SESIONES:
    'El certificado tiene demasiadas sesiones abiertas en el SII. Cierre sesión en sii.cl y espere unos 30 minutos.',
  CERTIFICADO_NO_HABILITADO:
    'El certificado no está habilitado para entrar al SII: en sii.cl, Clave Tributaria, habilite la autenticación con certificado digital.',
  INDETERMINADO: 'El portal no dio un veredicto claro. Reintente en unos minutos.',
  RED: 'No hubo conexión estable con el SII. Reintente en unos minutos.',
  INTERRUMPIDA: 'El worker se reinició. Vuelva a lanzarla: lo ya descargado no se repite.',
  BLOQUEO_TIMBRAJE:
    'El SII no autoriza timbraje para este tipo. Suele deberse a folios acumulados sin usar o a situaciones tributarias pendientes: revise en sii.cl, Factura electrónica, Solicitud de timbraje.',
  TOPE_INSUFICIENTE:
    'El SII autoriza menos folios de los pedidos. Pida a lo más el máximo que muestra la consulta, o anule folios que no se usarán.',
  SIN_PERMISO:
    'El titular del certificado no tiene permiso para timbrar en esta empresa: el representante legal debe autorizarlo en sii.cl.',
  SITUACIONES_PENDIENTES:
    'El SII bloquea los trámites de factura electrónica por situaciones pendientes del contribuyente. Se resuelven en el SII, no aquí.',
  TRAMITE_PRESENCIAL: 'El SII exige un trámite presencial antes de autorizar folios.',
  VERIFICACION_ACTIVIDADES:
    'Falta la verificación de actividades para este tipo de documento: hágala en sii.cl y vuelva a pedir.',
};

/** Errores tras los que el SII pudo haber autorizado los folios igual: se recupera, no se repite. */
export const TIMBRAJE_INCIERTO = ['INDETERMINADO', 'RED', 'INTERRUMPIDA', 'RESPUESTA_INESPERADA'];

const tramo = (desde: number, hasta: number) =>
  desde === hasta ? `${desde}` : `${desde}–${hasta}`;

function titulo(tarea: TareaSii): string {
  const p = tarea.parametros;
  switch (tarea.tipo) {
    case 'respaldo':
      return `Respaldo ${String(p.desde)} a ${String(p.hasta)}`;
    case 'registro':
      return `Registro de compras y ventas ${String(p.desde)} a ${String(p.hasta)}`;
    case 'timbraje':
      return p.modo === 'recuperar'
        ? `Recuperar CAF de ${nombreTipo(Number(p.tipoDte))}`
        : `Pedir ${String(p.cantidad)} folios de ${nombreTipo(Number(p.tipoDte))}`;
    case 'anulacion':
      return `Anular ${nombreTipo(Number(p.tipoDte))} ${tramo(Number(p.desde), Number(p.hasta))}`;
    default:
      return 'Casillas de intercambio';
  }
}

function Contadores({ titulo, c }: { titulo: string; c?: ContadoresTarea }) {
  if (!c) return null;
  return (
    <li>
      <strong>{titulo}</strong>: {c.documentos} documento(s) en {c.tramos} descarga(s) ·{' '}
      {c.importados} nuevos · {c.yaImportados} ya estaban · {c.conError} con error
    </li>
  );
}

export function FichaTarea({ tarea }: { tarea: TareaSii }) {
  const e = ESTADO[tarea.estado];
  const a = tarea.avance;
  return (
    <div className="pila">
      <div>
        <span className={`insignia ${e.clase}`}>{e.texto}</span>{' '}
        <span className="tenue">
          {titulo(tarea)} · {fechaHora(tarea.createdAt)}
          {tarea.estado === 'en_curso' && a.etapa && ` · ahora: ${a.etapa}`}
        </span>
      </div>
      <ul>
        <Contadores titulo="Emitidos (al historial)" c={a.emitidos} />
        <Contadores titulo="Recibidos (a la bandeja)" c={a.recibidos} />
        {a.registro && (
          <li>
            <strong>Registro de compras y ventas</strong>: {a.registro.mesesListos} de{' '}
            {a.registro.meses} meses · {a.registro.consultas} consultas · {a.registro.conError} con
            error
          </li>
        )}
        {a.timbraje && (
          <li>
            <strong>Folios</strong>:{' '}
            {a.timbraje.cafs.length > 0
              ? `${a.timbraje.otorgados} autorizados y cargados (${a.timbraje.cafs.map((c) => tramo(c.desde, c.hasta)).join(', ')})`
              : 'ningún CAF cargado'}
            {a.timbraje.pedidos !== null &&
              a.timbraje.cafs.length > 0 &&
              a.timbraje.otorgados < a.timbraje.pedidos &&
              ` de ${a.timbraje.pedidos} pedidos`}
          </li>
        )}
        {a.anulacion && (
          <li>
            <strong>Anulación</strong>: {a.anulacion.anulados} anulados · {a.anulacion.yaAnulados}{' '}
            ya estaban anulados · {a.anulacion.rechazados} no anulados
          </li>
        )}
        {a.casillas && (
          <li>
            <strong>Casillas de intercambio</strong>: {a.casillas.consultados} de{' '}
            {a.casillas.clientes} clientes consultados · {a.casillas.agregadas} agregadas ·{' '}
            {a.casillas.yaEstaban} ya estaban · {a.casillas.sinCasilla} sin casilla ·{' '}
            {a.casillas.conError} con error
          </li>
        )}
      </ul>
      {tarea.errorCodigo && (
        <Aviso>
          <strong>{tarea.errorCodigo}</strong>: {tarea.errorMensaje}
          {AYUDA_ERROR[tarea.errorCodigo] && <div>{AYUDA_ERROR[tarea.errorCodigo]}</div>}
        </Aviso>
      )}
      {tarea.detalle.length > 0 && (
        <details>
          <summary>{tarea.detalle.length} aviso(s) por documento o cliente</summary>
          <ul className="tenue">
            {tarea.detalle.map((d, i) => (
              <li key={i}>
                <span className="mono">{d.referencia}</span>: {d.mensaje}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export function TraerSii() {
  const { emisor } = useEmisor();
  const tareas = useCarga(() => get<TareaSii[]>(`/emisores/${emisor.id}/tareas-sii`), [emisor.id]);
  const salud = useCarga(() => get<{ ambiente: string }>('/salud'), []);
  const [desde, setDesde] = useState(`${Number(hoyChile().slice(0, 4)) - 1}-01-01`);
  const [hasta, setHasta] = useState(hoyChile());
  const [opciones, setOpciones] = useState({
    emitidos: true,
    recibidos: true,
    crearProductos: true,
    casillas: true,
  });
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const activa = tareas.datos?.find((t) => t.estado === 'pendiente' || t.estado === 'en_curso');
  useIntervalo(tareas.recargar, 3000, !!activa);

  const lanzar = async (ruta: 'respaldo' | 'casillas') => {
    setError(null);
    setEnviando(true);
    try {
      await post<TareaSii>(
        `/emisores/${emisor.id}/tareas-sii/${ruta}`,
        ruta === 'respaldo' ? { desde, hasta, ...opciones } : {},
      );
      tareas.recargar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setEnviando(false);
    }
  };

  const enCertificacion = salud.datos?.ambiente === 'certificacion';
  const opcion = (clave: keyof typeof opciones, texto: string) => (
    <label>
      <input
        type="checkbox"
        checked={opciones[clave]}
        onChange={(e) => setOpciones((o) => ({ ...o, [clave]: e.target.checked }))}
      />{' '}
      {texto}
    </label>
  );

  return (
    <div className="pila ancha">
      <div className="titulo">
        <h1>Traer desde el SII</h1>
      </div>
      <p className="tenue">
        Entra al SII con el certificado digital del emisor (sin clave tributaria) y baja del
        «Respaldo de DTE» los XML del sistema de facturación gratuito: los emitidos pasan al
        historial (como los importados, verificados e inmutables, con origen «sistema gratuito») y
        los recibidos de proveedores a la bandeja de recibidos. El SII entrega 20 documentos por
        descarga; el trabajo sigue en segundo plano aunque cierre esta página. Repetirlo no duplica
        nada.
      </p>
      {enCertificacion && (
        <Aviso tipo="alerta">
          Esta instalación es de certificación. El respaldo del SII sólo tiene documentos de
          producción, así que se trae en la instalación de producción.
        </Aviso>
      )}
      <section className="tarjeta pila">
        <div className="fila">
          <Campo etiqueta="Desde" ancho="corto">
            <input
              type="date"
              value={desde}
              max={hasta}
              onChange={(e) => setDesde(e.target.value)}
            />
          </Campo>
          <Campo etiqueta="Hasta" ancho="corto">
            <input
              type="date"
              value={hasta}
              min={desde}
              max={hoyChile()}
              onChange={(e) => setHasta(e.target.value)}
            />
          </Campo>
        </div>
        {opcion('emitidos', 'Documentos emitidos (al historial)')}
        {opcion('recibidos', 'Documentos recibidos de proveedores (a la bandeja de recibidos)')}
        {opcion('crearProductos', 'Crear productos desde las líneas de lo emitido')}
        {opcion(
          'casillas',
          'Al terminar, agregar la casilla de intercambio que el SII registra para cada cliente',
        )}
        <div className="acciones">
          <button
            disabled={enviando || !!activa}
            onClick={() => void lanzar('casillas')}
            title="Consulta en el SII la casilla de intercambio de todos los clientes activos"
          >
            Sólo casillas de todos los clientes
          </button>
          <button
            className="primario"
            disabled={
              enviando || !!activa || enCertificacion || (!opciones.emitidos && !opciones.recibidos)
            }
            onClick={() => void lanzar('respaldo')}
          >
            Traer desde el SII
          </button>
        </div>
        {activa && (
          <Aviso tipo="info">
            Hay una tarea en curso; la siguiente se puede lanzar al terminar.
          </Aviso>
        )}
        <Aviso>{error}</Aviso>
      </section>

      <h2>Tareas recientes</h2>
      {tareas.cargando && !tareas.datos && <Cargando />}
      <Aviso>{tareas.error}</Aviso>
      {tareas.datos?.length === 0 && <p className="tenue">Todavía no hay tareas.</p>}
      {tareas.datos?.map((t) => (
        <section className="tarjeta" key={t.id}>
          <FichaTarea tarea={t} />
        </section>
      ))}
    </div>
  );
}
