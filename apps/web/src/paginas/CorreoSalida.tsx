import { useEffect, useState, type FormEvent } from 'react';
import { api, get, mensajeDeError, post } from '../api';
import { Aviso, Campo, Cargando, Interruptor } from '../componentes';
import { fechaHora } from '../formato';
import { useCarga } from '../hooks';
import { useConfirmar } from '../ui/confirmacion';

type Seguridad = 'auto' | 'ssl' | 'starttls';

interface EstadoCorreo {
  origen: 'app' | 'env' | 'ninguno';
  app: {
    activo: boolean;
    host: string;
    puerto: number;
    seguridad: Seguridad;
    usuario: string | null;
    tieneClave: boolean;
    remitente: string;
    nombreRemitente: string | null;
    avisosPara: string[];
    verificadoEn: string | null;
    ultimoError: string | null;
    actualizadoPor: string | null;
    updatedAt: string;
  } | null;
  env: {
    configurado: boolean;
    host: string | null;
    puerto: number;
    remitente: string | null;
    avisosPara: string[];
  };
  recuperacion: { disponible: boolean; motivo: string | null };
  cifrado: boolean;
}

type ResultadoPrueba =
  | { enviado: true; para: string; origen: EstadoCorreo['origen'] }
  | { enviado: false; error: string; origen: EstadoCorreo['origen'] };

const SEGURIDAD: Record<Seguridad, string> = {
  auto: 'Automática (SSL en el 465, STARTTLS en los demás)',
  ssl: 'SSL/TLS directo',
  starttls: 'STARTTLS obligatorio',
};

/** Ejemplos comunes; cualquier servidor SMTP sirve. */
const EJEMPLOS = 'Gmail o Google Workspace: smtp.gmail.com, 587, con una contraseña de aplicación.';

/**
 * Correo de salida de toda la instalación: por dónde salen los documentos a clientes, los avisos y
 * los enlaces de «olvidé mi contraseña». Sin configurarlo aquí vale el SMTP del .env del servidor.
 */
export function CorreoSalida() {
  const confirmar = useConfirmar();
  const estado = useCarga(() => get<EstadoCorreo>('/correo-salida'), []);
  const [form, setForm] = useState({
    host: '',
    puerto: '587',
    seguridad: 'auto' as Seguridad,
    usuario: '',
    clave: '',
    remitente: '',
    nombreRemitente: '',
    avisosPara: '',
    activo: true,
  });
  const [cambiarClave, setCambiarClave] = useState(false);
  const [para, setPara] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [prueba, setPrueba] = useState<ResultadoPrueba | null>(null);

  const app = estado.datos?.app ?? null;
  useEffect(() => {
    const e = estado.datos;
    if (!e) return;
    if (e.app) {
      setForm({
        host: e.app.host,
        puerto: String(e.app.puerto),
        seguridad: e.app.seguridad,
        usuario: e.app.usuario ?? '',
        clave: '',
        remitente: e.app.remitente,
        nombreRemitente: e.app.nombreRemitente ?? '',
        avisosPara: e.app.avisosPara.join(', '),
        activo: e.app.activo,
      });
      setCambiarClave(!e.app.tieneClave);
    } else {
      // Primera vez: parte de lo que hay en el .env, sin usuario ni contraseña.
      setForm((f) => ({
        ...f,
        host: e.env.host ?? '',
        puerto: String(e.env.puerto),
        remitente: e.env.remitente ?? '',
        avisosPara: e.env.avisosPara.join(', '),
      }));
      setCambiarClave(true);
    }
  }, [estado.datos]);

  const campo =
    <K extends keyof typeof form>(k: K) =>
    (v: (typeof form)[K]) =>
      setForm((f) => ({ ...f, [k]: v }));

  const guardar = async (e: FormEvent) => {
    e.preventDefault();
    setOcupado(true);
    setError(null);
    setOk(null);
    setPrueba(null);
    try {
      const avisos = form.avisosPara
        .split(/[,;\s]+/)
        .map((d) => d.trim())
        .filter(Boolean);
      await api<EstadoCorreo>('PUT', '/correo-salida', {
        host: form.host.trim(),
        puerto: Number(form.puerto),
        seguridad: form.seguridad,
        usuario: form.usuario.trim() || null,
        ...(cambiarClave ? { clave: form.clave } : {}),
        remitente: form.remitente.trim(),
        nombreRemitente: form.nombreRemitente.trim() || null,
        avisosPara: avisos,
        activo: form.activo,
      });
      setOk('Guardado. Envíe un correo de prueba para confirmar que funciona.');
      estado.recargar();
    } catch (err) {
      setError(mensajeDeError(err));
    } finally {
      setOcupado(false);
    }
  };

  const probar = async () => {
    setOcupado(true);
    setError(null);
    setOk(null);
    setPrueba(null);
    try {
      setPrueba(
        await post<ResultadoPrueba>(
          '/correo-salida/prueba',
          para.trim() ? { para: para.trim() } : {},
        ),
      );
      estado.recargar();
    } catch (err) {
      setError(mensajeDeError(err));
    } finally {
      setOcupado(false);
    }
  };

  const quitar = async () => {
    const hayEnv = estado.datos?.env.configurado;
    if (
      !(await confirmar({
        titulo: '¿Quitar el correo de salida configurado aquí?',
        descripcion: hayEnv
          ? 'Volverá a usarse el SMTP del .env del servidor.'
          : 'El .env no tiene SMTP: dejarán de salir los correos (documentos, avisos y recuperación de contraseña).',
        confirmar: 'Quitar',
        peligro: true,
      }))
    ) {
      return;
    }
    setOcupado(true);
    setError(null);
    try {
      await api<EstadoCorreo>('DELETE', '/correo-salida');
      setOk('Configuración quitada.');
      estado.recargar();
    } catch (err) {
      setError(mensajeDeError(err));
    } finally {
      setOcupado(false);
    }
  };

  if (estado.cargando && !estado.datos) return <Cargando />;
  const e = estado.datos;

  return (
    <div className="pila ancha">
      <div className="titulo">
        <h1>Correo de salida</h1>
        {e?.origen === 'app' && <span className="insignia verde">Configurado aquí</span>}
        {e?.origen === 'env' && (
          <span className="insignia amarillo" title="SMTP_* del .env del servidor">
            Usando el .env del servidor
          </span>
        )}
        {e?.origen === 'ninguno' && <span className="insignia rojo">Sin configurar</span>}
      </div>
      <p className="tenue">
        Por este servidor salen los documentos a sus clientes, las cotizaciones y órdenes de compra,
        los avisos de folios, CAF y certificado por vencer, y los enlaces de «¿Olvidó su
        contraseña?». Mientras esté configurado y encendido aquí, reemplaza al SMTP del .env, que
        queda de respaldo.
      </p>
      <Aviso>{estado.error}</Aviso>

      {e && (
        <div className="tarjeta">
          <h2>Estado</h2>
          <ul>
            <li>
              {e.origen === 'app'
                ? `Sale por ${app?.host}:${app?.puerto} como ${app?.remitente}.`
                : e.origen === 'env'
                  ? `Sale por ${e.env.host}:${e.env.puerto} como ${e.env.remitente} (del .env).`
                  : 'No hay correo de salida: los correos se omiten y quedan registrados.'}
            </li>
            {app && (
              <li>
                {app.verificadoEn
                  ? `Última prueba correcta: ${fechaHora(app.verificadoEn)}.`
                  : app.ultimoError
                    ? 'La última prueba falló (ver abajo).'
                    : 'Todavía no se ha probado esta configuración.'}
              </li>
            )}
            <li>
              Recuperar contraseña por correo:{' '}
              {e.recuperacion.disponible
                ? 'disponible en la pantalla de ingreso.'
                : `no disponible (${e.recuperacion.motivo ?? 'sin correo de salida'}).`}
            </li>
          </ul>
          {app?.ultimoError && <Aviso tipo="alerta">Último error: {app.ultimoError}</Aviso>}
          <div className="fila">
            <Campo etiqueta="Enviar la prueba a" ayuda="Vacío: a su propio correo.">
              <input
                type="email"
                value={para}
                onChange={(ev) => setPara(ev.target.value)}
                placeholder="usted@empresa.cl"
              />
            </Campo>
          </div>
          <div className="acciones">
            <button onClick={() => void probar()} disabled={ocupado || e.origen === 'ninguno'}>
              {ocupado ? 'Enviando…' : 'Enviar correo de prueba'}
            </button>
          </div>
          {prueba?.enviado && (
            <Aviso tipo="ok">
              Correo de prueba enviado a {prueba.para}. Revise la bandeja de entrada (y la de spam).
            </Aviso>
          )}
          {prueba && !prueba.enviado && <Aviso>No se pudo enviar: {prueba.error}</Aviso>}
        </div>
      )}

      <form className="tarjeta pila" onSubmit={(ev) => void guardar(ev)}>
        <h2>Servidor SMTP</h2>
        <p className="tenue">
          {EJEMPLOS} También sirven Outlook, Zoho, Brevo, Amazon SES o el de su hosting.
        </p>
        {e && !e.cifrado && (
          <Aviso tipo="alerta">
            El servidor no tiene MASTER_KEY: no se puede guardar una contraseña cifrada.
          </Aviso>
        )}
        <div className="fila">
          <Campo etiqueta="Servidor" ancho="largo">
            <input
              required
              value={form.host}
              onChange={(ev) => campo('host')(ev.target.value)}
              placeholder="smtp.gmail.com"
              autoComplete="off"
            />
          </Campo>
          <Campo etiqueta="Puerto" ancho="corto">
            <input
              required
              inputMode="numeric"
              value={form.puerto}
              onChange={(ev) => campo('puerto')(ev.target.value.replace(/\D/g, ''))}
            />
          </Campo>
          <Campo etiqueta="Seguridad" ancho="medio">
            <select
              value={form.seguridad}
              onChange={(ev) => campo('seguridad')(ev.target.value as Seguridad)}
            >
              {(Object.keys(SEGURIDAD) as Seguridad[]).map((s) => (
                <option key={s} value={s}>
                  {SEGURIDAD[s]}
                </option>
              ))}
            </select>
          </Campo>
        </div>
        <div className="fila">
          <Campo etiqueta="Usuario" ayuda="Casi siempre la misma casilla.">
            <input
              value={form.usuario}
              onChange={(ev) => campo('usuario')(ev.target.value)}
              autoComplete="off"
            />
          </Campo>
          <Campo
            etiqueta="Contraseña"
            ayuda={
              app?.tieneClave && !cambiarClave
                ? 'Hay una contraseña guardada (cifrada). No se muestra.'
                : 'Se guarda cifrada y nunca se vuelve a mostrar. Vacía: sin contraseña.'
            }
          >
            {app?.tieneClave && !cambiarClave ? (
              <button type="button" onClick={() => setCambiarClave(true)}>
                Cambiar contraseña
              </button>
            ) : (
              <input
                type="password"
                value={form.clave}
                onChange={(ev) => campo('clave')(ev.target.value)}
                autoComplete="new-password"
              />
            )}
          </Campo>
        </div>
        <div className="fila">
          <Campo
            etiqueta="Remitente"
            ayuda="La casilla de intercambio de la empresa (por ejemplo dte@empresa.cl)."
          >
            <input
              required
              type="email"
              value={form.remitente}
              onChange={(ev) => campo('remitente')(ev.target.value)}
            />
          </Campo>
          <Campo
            etiqueta="Nombre del remitente (opcional)"
            ayuda="En los correos del sistema; los documentos salen con la razón social."
          >
            <input
              value={form.nombreRemitente}
              onChange={(ev) => campo('nombreRemitente')(ev.target.value)}
              placeholder="Emite DTE"
            />
          </Campo>
        </div>
        <Campo
          etiqueta="Avisos de operación a (opcional)"
          ayuda="Correos separados por coma. Vacío: los del .env (AVISO_CORREO) o, sin ellos, el remitente."
        >
          <input
            value={form.avisosPara}
            onChange={(ev) => campo('avisosPara')(ev.target.value)}
            placeholder="administracion@empresa.cl"
          />
        </Campo>
        <Interruptor
          etiqueta="Usar esta configuración"
          encendido={form.activo}
          alCambiar={campo('activo')}
          textoEncendido="Encendida"
          textoApagado="Apagada (vale el .env)"
        />
        <Aviso>{error}</Aviso>
        <Aviso tipo="ok">{ok}</Aviso>
        <div className="acciones">
          {app && (
            <button type="button" onClick={() => void quitar()} disabled={ocupado}>
              Quitar
            </button>
          )}
          <button
            className="primario"
            type="submit"
            disabled={ocupado || !form.host || !form.puerto || !form.remitente}
          >
            {ocupado ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
        {app?.actualizadoPor && (
          <p className="tenue">
            Última modificación: {fechaHora(app.updatedAt)} por {app.actualizadoPor}.
          </p>
        )}
      </form>
    </div>
  );
}
