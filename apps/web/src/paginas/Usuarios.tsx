import { useState } from 'react';
import { get, mensajeDeError, patch, post } from '../api';
import { Aviso, Campo, Cargando, Modal } from '../componentes';
import { fechaHora } from '../formato';
import { useCarga, useSesion } from '../hooks';
import type { Rol, Usuario } from '../tipos';

export const ROLES: Record<Rol, { nombre: string; descripcion: string }> = {
  admin: {
    nombre: 'Administrador',
    descripcion: 'todo, incluidos usuarios, API keys, certificado, CAF y plantilla',
  },
  emisor: { nombre: 'Emisor', descripcion: 'emite documentos y mantiene clientes y productos' },
  consulta: { nombre: 'Consulta', descripcion: 'sólo ve documentos y catálogos' },
};

export function Usuarios() {
  const { yo } = useSesion();
  const lista = useCarga(() => get<Usuario[]>('/usuarios'), []);
  const [nuevo, setNuevo] = useState(false);
  const [temporal, setTemporal] = useState<{ email: string; clave: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cambiar = async (u: Usuario, datos: Partial<Pick<Usuario, 'rol' | 'activo'>>) => {
    setError(null);
    try {
      await patch(`/usuarios/${u.id}`, datos);
      lista.recargar();
    } catch (e) {
      setError(mensajeDeError(e));
    }
  };

  const restablecer = async (u: Usuario) => {
    if (
      !window.confirm(`¿Dar una contraseña temporal nueva a ${u.email}? Se cerrarán sus sesiones.`)
    ) {
      return;
    }
    setError(null);
    try {
      const r = await post<{ claveTemporal: string }>(`/usuarios/${u.id}/restablecer-clave`);
      setTemporal({ email: u.email, clave: r.claveTemporal });
      lista.recargar();
    } catch (e) {
      setError(mensajeDeError(e));
    }
  };

  return (
    <div className="pila ancha">
      <div className="titulo">
        <h1>Usuarios</h1>
        <button className="primario" onClick={() => setNuevo(true)}>
          Nuevo usuario
        </button>
      </div>
      <p className="tenue">
        {Object.values(ROLES)
          .map((r) => `${r.nombre}: ${r.descripcion}`)
          .join(' · ')}
        .
      </p>
      <Aviso>{error ?? lista.error}</Aviso>
      {lista.cargando && !lista.datos && <Cargando />}
      <div className="tabla-desplazable">
        <table>
          <thead>
            <tr>
              <th>Nombre</th>
              <th>Correo</th>
              <th>Rol</th>
              <th>Último acceso</th>
              <th>Estado</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {(lista.datos ?? []).map((u) => {
              const soyYo = u.id === yo.usuario.id;
              return (
                <tr key={u.id} className={u.activo ? '' : 'inactiva'}>
                  <td>
                    {u.nombre}
                    {soyYo && <span className="insignia azul">usted</span>}
                  </td>
                  <td>{u.email}</td>
                  <td>
                    <select
                      value={u.rol}
                      disabled={soyYo}
                      aria-label={`Rol de ${u.email}`}
                      onChange={(e) => void cambiar(u, { rol: e.target.value as Rol })}
                    >
                      {Object.entries(ROLES).map(([k, r]) => (
                        <option key={k} value={k}>
                          {r.nombre}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="tenue">{u.ultimoAcceso ? fechaHora(u.ultimoAcceso) : 'Nunca'}</td>
                  <td>
                    {!u.activo ? (
                      <span className="insignia gris">Inactivo</span>
                    ) : u.bloqueadoHasta && new Date(u.bloqueadoHasta) > new Date() ? (
                      <span
                        className="insignia rojo"
                        title="Por intentos fallidos; «Restablecer contraseña» lo desbloquea"
                      >
                        Bloqueado hasta {fechaHora(u.bloqueadoHasta).split(' ').pop()}
                      </span>
                    ) : u.debeCambiarClave ? (
                      <span className="insignia amarillo">Clave temporal</span>
                    ) : (
                      <span className="insignia verde">Activo</span>
                    )}
                  </td>
                  <td className="acciones">
                    {!soyYo && (
                      <>
                        <button onClick={() => void restablecer(u)}>Restablecer contraseña</button>
                        <button onClick={() => void cambiar(u, { activo: !u.activo })}>
                          {u.activo ? 'Desactivar' : 'Activar'}
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {nuevo && (
        <Modal titulo="Nuevo usuario" alCerrar={() => setNuevo(false)} ancho={560}>
          <FormUsuario
            alCrear={(email, clave) => {
              setNuevo(false);
              setTemporal({ email, clave });
              lista.recargar();
            }}
          />
        </Modal>
      )}
      {temporal && (
        <Modal titulo="Contraseña temporal" alCerrar={() => setTemporal(null)} ancho={560}>
          <SecretoUnaVez
            texto={temporal.clave}
            explicacion={
              <>
                Entréguela a <strong>{temporal.email}</strong> por un canal seguro. Al ingresar se
                le pedirá elegir una propia. No se volverá a mostrar.
              </>
            }
          />
        </Modal>
      )}
    </div>
  );
}

function FormUsuario({ alCrear }: { alCrear: (email: string, clave: string) => void }) {
  const [email, setEmail] = useState('');
  const [nombre, setNombre] = useState('');
  const [rol, setRol] = useState<Rol>('emisor');
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const crear = async () => {
    setOcupado(true);
    setError(null);
    try {
      const r = await post<{ usuario: Usuario; claveTemporal: string }>('/usuarios', {
        email,
        nombre,
        rol,
      });
      alCrear(r.usuario.email, r.claveTemporal);
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(false);
    }
  };
  return (
    <div className="pila">
      <Campo etiqueta="Nombre">
        <input value={nombre} maxLength={100} onChange={(e) => setNombre(e.target.value)} />
      </Campo>
      <Campo etiqueta="Correo">
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </Campo>
      <Campo etiqueta="Rol" ayuda={ROLES[rol].descripcion}>
        <select value={rol} onChange={(e) => setRol(e.target.value as Rol)}>
          {Object.entries(ROLES).map(([k, r]) => (
            <option key={k} value={k}>
              {r.nombre}
            </option>
          ))}
        </select>
      </Campo>
      <Aviso>{error}</Aviso>
      <div className="acciones">
        <button
          className="primario"
          disabled={ocupado || !email || !nombre.trim()}
          onClick={() => void crear()}
        >
          Crear
        </button>
      </div>
    </div>
  );
}

/** Muestra un secreto (contraseña temporal o API key) con botón de copiar. */
export function SecretoUnaVez({
  texto,
  explicacion,
}: {
  texto: string;
  explicacion: React.ReactNode;
}) {
  const [copiado, setCopiado] = useState(false);
  return (
    <div className="pila">
      <p>{explicacion}</p>
      <div className="secreto">
        <code>{texto}</code>
        <button
          onClick={() =>
            void navigator.clipboard.writeText(texto).then(
              () => setCopiado(true),
              () => setCopiado(false),
            )
          }
        >
          {copiado ? 'Copiado' : 'Copiar'}
        </button>
      </div>
    </div>
  );
}
