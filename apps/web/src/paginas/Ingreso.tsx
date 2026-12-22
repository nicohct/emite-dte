import { useState, type FormEvent } from 'react';
import { get, mensajeDeError, post } from '../api';
import { Aviso, Campo, Cargando } from '../componentes';
import { useCarga } from '../hooks';
import type { Yo } from '../tipos';
import { PrimerAdministrador } from './PuestaEnMarcha';

/** Pantalla de inicio de sesión; en una instalación sin usuarios, el alta del primer administrador. */
export function Ingreso({ alEntrar, aviso }: { alEntrar: () => void; aviso?: string | null }) {
  const estado = useCarga(() => get<{ necesitaAdministrador: boolean }>('/puesta-en-marcha'), []);
  if (estado.cargando && !estado.datos) return <Cargando texto="Cargando…" />;
  if (estado.datos?.necesitaAdministrador) return <PrimerAdministrador alCrear={alEntrar} />;
  return <FormIngreso alEntrar={alEntrar} aviso={aviso} />;
}

function FormIngreso({ alEntrar, aviso }: { alEntrar: () => void; aviso?: string | null }) {
  const recuperacion = useCarga(
    () =>
      get<{ disponible: boolean }>('/auth/recuperar-clave').catch(() => ({ disponible: false })),
    [],
  );
  const [olvido, setOlvido] = useState(false);
  const [email, setEmail] = useState('');
  const [clave, setClave] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const entrar = async (e: FormEvent) => {
    e.preventDefault();
    setOcupado(true);
    setError(null);
    try {
      await post('/auth/iniciar-sesion', { email, clave });
      setClave('');
      alEntrar();
    } catch (err) {
      setError(mensajeDeError(err));
    } finally {
      setOcupado(false);
    }
  };

  if (olvido) {
    return <SolicitarRecuperacion emailInicial={email} alVolver={() => setOlvido(false)} />;
  }

  return (
    <div className="pantalla-ingreso">
      <form className="tarjeta ingreso" onSubmit={(e) => void entrar(e)}>
        <div className="marca oscura">
          Emite <span>DTE</span>
        </div>
        <h1>Ingresar</h1>
        <Aviso tipo="info">{aviso}</Aviso>
        <Campo etiqueta="Correo">
          <input
            type="email"
            autoComplete="username"
            autoFocus
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Campo>
        <Campo etiqueta="Contraseña">
          <input
            type="password"
            autoComplete="current-password"
            required
            value={clave}
            onChange={(e) => setClave(e.target.value)}
          />
        </Campo>
        <Aviso>{error}</Aviso>
        <button className="primario" type="submit" disabled={ocupado || !email || !clave}>
          {ocupado ? 'Ingresando…' : 'Ingresar'}
        </button>
        {recuperacion.datos?.disponible ? (
          <button type="button" className="enlace" onClick={() => setOlvido(true)}>
            ¿Olvidó su contraseña?
          </button>
        ) : (
          <p className="tenue">
            ¿Olvidó su contraseña? Pida a un administrador que se la restablezca.
          </p>
        )}
      </form>
    </div>
  );
}

/** Pide el enlace de recuperación. La respuesta es la misma exista o no la cuenta. */
function SolicitarRecuperacion({
  emailInicial,
  alVolver,
}: {
  emailInicial: string;
  alVolver: () => void;
}) {
  const [email, setEmail] = useState(emailInicial);
  const [enviado, setEnviado] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const pedir = async (e: FormEvent) => {
    e.preventDefault();
    setOcupado(true);
    setError(null);
    try {
      const r = await post<{ mensaje: string }>('/auth/recuperar-clave', { email });
      setEnviado(r.mensaje);
    } catch (err) {
      setError(mensajeDeError(err));
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div className="pantalla-ingreso">
      <form className="tarjeta ingreso" onSubmit={(e) => void pedir(e)}>
        <div className="marca oscura">
          Emite <span>DTE</span>
        </div>
        <h1>Recuperar contraseña</h1>
        {enviado ? (
          <>
            <Aviso tipo="ok">{enviado}</Aviso>
            <p className="tenue">
              Si no llega en unos minutos, revise la carpeta de spam o pida a un administrador que
              se la restablezca.
            </p>
          </>
        ) : (
          <>
            <p className="tenue">
              Escriba el correo con que ingresa y le enviaremos un enlace para elegir una contraseña
              nueva.
            </p>
            <Campo etiqueta="Correo">
              <input
                type="email"
                autoComplete="username"
                autoFocus
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Campo>
            <Aviso>{error}</Aviso>
            <button className="primario" type="submit" disabled={ocupado || !email}>
              {ocupado ? 'Enviando…' : 'Enviar enlace'}
            </button>
          </>
        )}
        <button type="button" className="enlace" onClick={alVolver}>
          Volver a ingresar
        </button>
      </form>
    </div>
  );
}

/** Lee el token del fragmento (`#token=…`) una vez y lo saca de la barra de direcciones. */
function leerToken(): string | null {
  const m = /(?:^#|&)token=([A-Za-z0-9_-]+)/.exec(window.location.hash);
  if (m) window.history.replaceState(null, '', window.location.pathname);
  return m?.[1] ?? null;
}

/** Pantalla del enlace del correo: elegir la contraseña nueva. */
export function RecuperarClave() {
  const [token] = useState(leerToken);
  const [nueva, setNueva] = useState('');
  const [repetida, setRepetida] = useState('');
  const [listo, setListo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const problema =
    nueva && nueva.length < 12
      ? 'Al menos 12 caracteres'
      : repetida && nueva !== repetida
        ? 'Las contraseñas no coinciden'
        : null;

  const cambiar = async (e: FormEvent) => {
    e.preventDefault();
    setOcupado(true);
    setError(null);
    try {
      await post('/auth/restablecer-clave', { token, nueva });
      setNueva('');
      setRepetida('');
      setListo(true);
    } catch (err) {
      setError(mensajeDeError(err));
    } finally {
      setOcupado(false);
    }
  };

  const ingresar = () => window.location.assign('/');

  return (
    <div className="pantalla-ingreso">
      <form className="tarjeta ingreso" onSubmit={(e) => void cambiar(e)}>
        <div className="marca oscura">
          Emite <span>DTE</span>
        </div>
        <h1>Elija una contraseña nueva</h1>
        {listo ? (
          <>
            <Aviso tipo="ok">
              Listo: su contraseña cambió y se cerraron sus sesiones abiertas. Ya puede ingresar.
            </Aviso>
            <button type="button" className="primario" onClick={ingresar}>
              Ir a ingresar
            </button>
          </>
        ) : !token ? (
          <>
            <Aviso>
              El enlace está incompleto. Ábralo tal como llegó en el correo o pida uno nuevo.
            </Aviso>
            <button type="button" onClick={ingresar}>
              Volver a ingresar
            </button>
          </>
        ) : (
          <>
            <p className="tenue">Una frase larga es más segura y fácil de recordar.</p>
            <Campo etiqueta="Contraseña nueva" ayuda="Al menos 12 caracteres">
              <input
                type="password"
                autoComplete="new-password"
                autoFocus
                required
                value={nueva}
                onChange={(e) => setNueva(e.target.value)}
              />
            </Campo>
            <Campo etiqueta="Repita la contraseña nueva">
              <input
                type="password"
                autoComplete="new-password"
                required
                value={repetida}
                onChange={(e) => setRepetida(e.target.value)}
              />
            </Campo>
            <Aviso tipo="alerta">{problema}</Aviso>
            <Aviso>{error}</Aviso>
            <button
              className="primario"
              type="submit"
              disabled={ocupado || nueva.length < 12 || nueva !== repetida}
            >
              {ocupado ? 'Guardando…' : 'Guardar contraseña'}
            </button>
            <button type="button" className="enlace" onClick={ingresar}>
              Volver a ingresar
            </button>
          </>
        )}
      </form>
    </div>
  );
}

/**
 * Cambio de contraseña. Obligatorio tras una contraseña temporal (pantalla completa) o voluntario
 * desde el menú de la cuenta (dentro de un modal).
 */
export function CambiarClave({
  obligatorio,
  alCambiar,
  alSalir,
}: {
  obligatorio?: boolean;
  alCambiar: (yo: Yo) => void;
  alSalir?: () => void;
}) {
  const [actual, setActual] = useState('');
  const [nueva, setNueva] = useState('');
  const [repetida, setRepetida] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const problema =
    nueva && nueva.length < 12
      ? 'Al menos 12 caracteres'
      : repetida && nueva !== repetida
        ? 'Las contraseñas no coinciden'
        : null;

  const cambiar = async (e: FormEvent) => {
    e.preventDefault();
    setOcupado(true);
    setError(null);
    try {
      alCambiar(await post<Yo>('/auth/cambiar-clave', { actual, nueva }));
    } catch (err) {
      setError(mensajeDeError(err));
    } finally {
      setOcupado(false);
    }
  };

  const formulario = (
    <form className="pila" onSubmit={(e) => void cambiar(e)}>
      {obligatorio && (
        <>
          <h1>Elija su contraseña</h1>
          <p className="tenue">
            Ingresó con una contraseña temporal. Elija una propia para continuar; una frase larga es
            más segura y fácil de recordar.
          </p>
        </>
      )}
      <Campo etiqueta={obligatorio ? 'Contraseña temporal' : 'Contraseña actual'}>
        <input
          type="password"
          autoComplete="current-password"
          required
          value={actual}
          onChange={(e) => setActual(e.target.value)}
        />
      </Campo>
      <Campo etiqueta="Contraseña nueva" ayuda="Al menos 12 caracteres">
        <input
          type="password"
          autoComplete="new-password"
          required
          value={nueva}
          onChange={(e) => setNueva(e.target.value)}
        />
      </Campo>
      <Campo etiqueta="Repita la contraseña nueva">
        <input
          type="password"
          autoComplete="new-password"
          required
          value={repetida}
          onChange={(e) => setRepetida(e.target.value)}
        />
      </Campo>
      <Aviso tipo="alerta">{problema}</Aviso>
      <Aviso>{error}</Aviso>
      <div className="acciones">
        {alSalir && (
          <button type="button" onClick={alSalir}>
            Cerrar sesión
          </button>
        )}
        <button
          className="primario"
          type="submit"
          disabled={ocupado || !actual || !nueva || nueva !== repetida || nueva.length < 12}
        >
          {ocupado ? 'Guardando…' : 'Cambiar contraseña'}
        </button>
      </div>
      {!obligatorio && (
        <p className="tenue">Se cerrarán sus sesiones abiertas en otros navegadores.</p>
      )}
    </form>
  );

  return obligatorio ? (
    <div className="pantalla-ingreso">
      <div className="tarjeta ingreso">{formulario}</div>
    </div>
  ) : (
    formulario
  );
}
