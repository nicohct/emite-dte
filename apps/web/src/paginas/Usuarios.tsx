import { ACCIONES, AREAS, PERMISOS, type Area } from '@emite-dte/shared';
import { Check, Copy, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, get, mensajeDeError, patch, post } from '../api';
import { Aviso, Cargando, Modal } from '../componentes';
import { fechaHora, rut } from '../formato';
import { useCarga, useEmisor, useSesion } from '../hooks';
import type { Rol, RolMatriz, Usuario } from '../tipos';
import { Boton } from '../ui/boton';
import { CabeceraPagina } from '../ui/cabecera';
import { CampoFormulario, Entrada, Selector } from '../ui/campo';
import { cn } from '../ui/cn';
import { useConfirmar } from '../ui/confirmacion';
import { Insignia } from '../ui/insignia';
import {
  Tarjeta,
  TarjetaCabecera,
  TarjetaContenido,
  TarjetaDescripcion,
  TarjetaPie,
  TarjetaTitulo,
} from '../ui/tarjeta';
import { Ventana } from '../ui/ventana';

export const ROLES: Record<Rol, { nombre: string; descripcion: string }> = {
  admin: {
    nombre: 'Administrador',
    descripcion: 'todo, incluidos usuarios, API keys, certificado, CAF y plantilla',
  },
  emisor: { nombre: 'Emisor', descripcion: 'emite documentos y mantiene clientes y productos' },
  consulta: { nombre: 'Consulta', descripcion: 'sólo ve documentos y catálogos' },
};

export function Usuarios() {
  const [params, setParams] = useSearchParams();
  const pestana = params.get('pestana') === 'roles' ? 'roles' : 'usuarios';
  const roles = useCarga(() => get<RolMatriz[]>('/roles'), []);
  return (
    <div className="pila ancha">
      <CabeceraPagina
        titulo="Usuarios y roles"
        descripcion="Quién entra, qué puede hacer en cada área y qué empresas ve."
      />
      <div role="tablist" aria-label="Usuarios y roles" className="flex gap-1 border-b">
        {(
          [
            ['usuarios', 'Usuarios'],
            ['roles', 'Roles y permisos'],
          ] as const
        ).map(([clave, texto]) => (
          <button
            key={clave}
            role="tab"
            type="button"
            aria-selected={pestana === clave}
            onClick={() => setParams(clave === 'roles' ? { pestana: 'roles' } : {})}
            className={cn(
              '-mb-px cursor-pointer border-b-2 px-3 py-2 text-sm font-medium',
              pestana === clave
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {texto}
          </button>
        ))}
      </div>
      <Aviso>{roles.error}</Aviso>
      {pestana === 'usuarios' ? (
        <ListaUsuarios roles={roles.datos ?? []} alCambiarRoles={roles.recargar} />
      ) : (
        <ListaRoles roles={roles.datos} alCambiar={roles.recargar} />
      )}
    </div>
  );
}

/** Id del rol que rige a un usuario: el asignado o el base equivalente a su rol fijo. */
function rolDe(u: Usuario, roles: RolMatriz[]): string {
  if (u.rolId) return u.rolId;
  const clave = { admin: 'administrador', emisor: 'emisor', consulta: 'consulta' }[u.rol];
  return roles.find((r) => r.clave === clave)?.id ?? '';
}

function ListaUsuarios({
  roles,
  alCambiarRoles,
}: {
  roles: RolMatriz[];
  alCambiarRoles: () => void;
}) {
  const confirmar = useConfirmar();
  const { yo } = useSesion();
  const { emisores } = useEmisor();
  const lista = useCarga(() => get<Usuario[]>('/usuarios'), []);
  const [nuevo, setNuevo] = useState(false);
  const [empresasDe, setEmpresasDe] = useState<Usuario | null>(null);
  const [temporal, setTemporal] = useState<{ email: string; clave: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cambiar = async (
    u: Usuario,
    datos: { rolId?: string; activo?: boolean; emisorIds?: string[] },
  ) => {
    setError(null);
    try {
      await patch(`/usuarios/${u.id}`, datos);
      lista.recargar();
      alCambiarRoles();
      return true;
    } catch (e) {
      setError(mensajeDeError(e));
      return false;
    }
  };

  const restablecer = async (u: Usuario) => {
    if (
      !(await confirmar({
        titulo: `¿Dar una contraseña temporal nueva a ${u.email}?`,
        descripcion: 'Se cerrarán sus sesiones abiertas.',
        confirmar: 'Dar contraseña nueva',
      }))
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

  const nombreEmpresas = (ids: string[] | null | undefined) =>
    !ids
      ? 'Todas'
      : ids
          .map((id) => emisores.find((e) => e.id === id)?.razonSocial ?? 'otra empresa')
          .join(', ');

  return (
    <div className="pila">
      <div className="flex justify-end">
        <Boton variante="primario" onClick={() => setNuevo(true)}>
          <Plus /> Nuevo usuario
        </Boton>
      </div>
      <Aviso>{error ?? lista.error}</Aviso>
      {lista.cargando && !lista.datos && <Cargando />}
      <div className="tabla-desplazable">
        <table>
          <thead>
            <tr>
              <th>Nombre</th>
              <th>Correo</th>
              <th>Rol</th>
              <th>Empresas</th>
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
                    {soyYo && (
                      <Insignia tono="info" className="ml-1.5">
                        usted
                      </Insignia>
                    )}
                  </td>
                  <td>{u.email}</td>
                  <td>
                    <Selector
                      value={rolDe(u, roles)}
                      disabled={soyYo || roles.length === 0}
                      aria-label={`Rol de ${u.email}`}
                      className="h-8 w-44"
                      onChange={(e) => void cambiar(u, { rolId: e.target.value })}
                    >
                      {roles.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.nombre}
                        </option>
                      ))}
                    </Selector>
                  </td>
                  <td>
                    <span className={cn(!u.emisorIds && 'text-muted-foreground')}>
                      {nombreEmpresas(u.emisorIds)}
                    </span>
                    {!soyYo && emisores.length > 1 && (
                      <Boton
                        variante="enlace"
                        tamano="chico"
                        onClick={() => setEmpresasDe(u)}
                        aria-label={`Cambiar las empresas de ${u.email}`}
                      >
                        Cambiar
                      </Boton>
                    )}
                  </td>
                  <td className="tenue">{u.ultimoAcceso ? fechaHora(u.ultimoAcceso) : 'Nunca'}</td>
                  <td>
                    {!u.activo ? (
                      <Insignia>Inactivo</Insignia>
                    ) : u.bloqueadoHasta && new Date(u.bloqueadoHasta) > new Date() ? (
                      <Insignia
                        tono="peligro"
                        title="Por intentos fallidos; «Restablecer contraseña» lo desbloquea"
                      >
                        Bloqueado hasta {fechaHora(u.bloqueadoHasta).split(' ').pop()}
                      </Insignia>
                    ) : u.debeCambiarClave ? (
                      <Insignia tono="alerta">Clave temporal</Insignia>
                    ) : (
                      <Insignia tono="exito">Activo</Insignia>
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

      <Ventana abierta={nuevo} alCambiar={setNuevo} titulo="Nuevo usuario" ancho="lg">
        <FormUsuario
          roles={roles}
          alCrear={(email, clave) => {
            setNuevo(false);
            setTemporal({ email, clave });
            lista.recargar();
            alCambiarRoles();
          }}
        />
      </Ventana>
      {empresasDe && (
        <VentanaEmpresas
          usuario={empresasDe}
          alCerrar={() => setEmpresasDe(null)}
          alGuardar={async (ids) => {
            if (await cambiar(empresasDe, { emisorIds: ids })) setEmpresasDe(null);
          }}
        />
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

/** Todas las empresas, o sólo las marcadas. */
function EleccionEmpresas({
  ids,
  alCambiar,
}: {
  ids: string[] | null;
  alCambiar: (ids: string[] | null) => void;
}) {
  const { emisores } = useEmisor();
  return (
    <fieldset className="grid gap-2">
      <legend className="pb-1 text-sm font-medium">Empresas que ve</legend>
      <label className="flex items-center gap-2 text-sm">
        <input type="radio" checked={ids === null} onChange={() => alCambiar(null)} />
        Todas, también las que se agreguen después
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="radio"
          checked={ids !== null}
          onChange={() => alCambiar(ids ?? [])}
          disabled={emisores.length < 2}
        />
        Sólo algunas
      </label>
      {ids !== null && (
        <div className="ml-6 grid gap-1.5">
          {emisores.map((e) => (
            <label key={e.id} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={ids.includes(e.id)}
                onChange={(ev) =>
                  alCambiar(ev.target.checked ? [...ids, e.id] : ids.filter((x) => x !== e.id))
                }
              />
              {e.razonSocial} <span className="text-muted-foreground">({rut(e.rut)})</span>
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}

function VentanaEmpresas({
  usuario,
  alCerrar,
  alGuardar,
}: {
  usuario: Usuario;
  alCerrar: () => void;
  alGuardar: (ids: string[]) => void;
}) {
  const [ids, setIds] = useState<string[] | null>(usuario.emisorIds ?? null);
  return (
    <Ventana
      abierta
      alCambiar={(a) => !a && alCerrar()}
      titulo={`Empresas de ${usuario.nombre}`}
      descripcion="Sólo verá documentos, catálogos y configuración de estas empresas."
      pie={
        <>
          <Boton onClick={alCerrar}>Cancelar</Boton>
          <Boton
            variante="primario"
            disabled={ids !== null && ids.length === 0}
            onClick={() => alGuardar(ids ?? [])}
          >
            Guardar
          </Boton>
        </>
      }
    >
      <EleccionEmpresas ids={ids} alCambiar={setIds} />
    </Ventana>
  );
}

function FormUsuario({
  roles,
  alCrear,
}: {
  roles: RolMatriz[];
  alCrear: (email: string, clave: string) => void;
}) {
  const [email, setEmail] = useState('');
  const [nombre, setNombre] = useState('');
  const [rolId, setRolId] = useState(() => roles.find((r) => r.clave === 'emisor')?.id ?? '');
  const [ids, setIds] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const rol = roles.find((r) => r.id === rolId);
  const crear = async () => {
    setOcupado(true);
    setError(null);
    try {
      const r = await post<{ usuario: Usuario; claveTemporal: string }>('/usuarios', {
        email,
        nombre,
        rolId,
        ...(ids ? { emisorIds: ids } : {}),
      });
      alCrear(r.usuario.email, r.claveTemporal);
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(false);
    }
  };
  return (
    <div className="grid gap-4">
      <CampoFormulario etiqueta="Nombre">
        {(p) => (
          <Entrada
            {...p}
            value={nombre}
            maxLength={100}
            onChange={(e) => setNombre(e.target.value)}
          />
        )}
      </CampoFormulario>
      <CampoFormulario etiqueta="Correo">
        {(p) => (
          <Entrada {...p} type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        )}
      </CampoFormulario>
      <CampoFormulario etiqueta="Rol" ayuda={rol?.descripcion}>
        {(p) => (
          <Selector {...p} value={rolId} onChange={(e) => setRolId(e.target.value)}>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.nombre}
              </option>
            ))}
          </Selector>
        )}
      </CampoFormulario>
      <EleccionEmpresas ids={ids} alCambiar={setIds} />
      <Aviso>{error}</Aviso>
      <div className="flex justify-end">
        <Boton
          variante="primario"
          disabled={ocupado || !email || !nombre.trim() || !rolId || (ids !== null && !ids.length)}
          onClick={() => void crear()}
        >
          Crear usuario
        </Boton>
      </div>
    </div>
  );
}

function ListaRoles({
  roles,
  alCambiar,
}: {
  roles: RolMatriz[] | undefined;
  alCambiar: () => void;
}) {
  const confirmar = useConfirmar();
  const [editando, setEditando] = useState<Partial<RolMatriz> | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!roles) return <Cargando />;

  const borrar = async (r: RolMatriz) => {
    if (
      !(await confirmar({
        titulo: `¿Borrar el rol «${r.nombre}»?`,
        confirmar: 'Borrar',
        peligro: true,
      }))
    )
      return;
    setError(null);
    try {
      await api('DELETE', `/roles/${r.id}`);
      alCambiar();
    } catch (e) {
      setError(mensajeDeError(e));
    }
  };

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          «Sensible» es lo que no se deshace ante el SII o mueve plata, como emitir o registrar
          pagos. Los roles base no se editan: duplíquelos para armar uno a su medida.
        </p>
        <Boton
          variante="primario"
          onClick={() => setEditando({ nombre: '', descripcion: '', permisos: [] })}
        >
          <Plus /> Nuevo rol
        </Boton>
      </div>
      <Aviso>{error}</Aviso>
      <div className="grid gap-4 lg:grid-cols-2">
        {roles.map((r) => (
          <Tarjeta key={r.id}>
            <TarjetaCabecera>
              <div className="flex flex-wrap items-center gap-2">
                <TarjetaTitulo>{r.nombre}</TarjetaTitulo>
                {r.base && <Insignia>Base</Insignia>}
                <span className="ml-auto text-xs text-muted-foreground">
                  {r.usuarios === 1 ? '1 usuario' : `${r.usuarios} usuarios`}
                </span>
              </div>
              {r.descripcion && <TarjetaDescripcion>{r.descripcion}</TarjetaDescripcion>}
            </TarjetaCabecera>
            <TarjetaContenido>
              <MatrizPermisos todo={r.todo} permisos={r.permisos} />
            </TarjetaContenido>
            <TarjetaPie className="justify-end">
              <Boton
                tamano="chico"
                onClick={() =>
                  setEditando({
                    nombre: `${r.nombre} (copia)`,
                    descripcion: r.descripcion,
                    permisos: r.todo ? [...PERMISOS] : r.permisos,
                  })
                }
              >
                <Copy /> Duplicar
              </Boton>
              {!r.base && (
                <>
                  <Boton tamano="chico" onClick={() => setEditando(r)}>
                    <Pencil /> Editar
                  </Boton>
                  <Boton
                    tamano="chico"
                    variante="fantasma"
                    className="text-destructive"
                    onClick={() => void borrar(r)}
                    disabled={r.usuarios > 0}
                    title={
                      r.usuarios > 0 ? 'Tiene usuarios: cámbielos antes de borrarlo' : undefined
                    }
                  >
                    <Trash2 /> Borrar
                  </Boton>
                </>
              )}
            </TarjetaPie>
          </Tarjeta>
        ))}
      </div>
      {editando && (
        <EditorRol
          inicial={editando}
          alCerrar={() => setEditando(null)}
          alGuardar={() => {
            setEditando(null);
            alCambiar();
          }}
        />
      )}
    </div>
  );
}

/** Matriz área × acción. Editable si recibe `alCambiar`. */
export function MatrizPermisos({
  todo = false,
  permisos,
  alCambiar,
}: {
  todo?: boolean;
  permisos: string[];
  alCambiar?: (permisos: string[]) => void;
}) {
  const areas = Object.entries(AREAS) as [Area, (typeof AREAS)[Area]][];
  const alternar = (p: string, si: boolean) =>
    alCambiar?.(si ? [...permisos, p] : permisos.filter((x) => x !== p));
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-xs text-muted-foreground">
            <th className="py-1 pr-2 text-left font-medium">Área</th>
            {ACCIONES.map((a) => (
              <th key={a} className="px-1 py-1 text-center font-medium">
                {NOMBRE_ACCION[a]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {areas.map(([area, def]) => (
            <tr key={area} className="border-t">
              <th scope="row" className="py-1.5 pr-2 text-left font-normal" title={def.cubre}>
                {def.nombre}
              </th>
              {ACCIONES.map((accion) => {
                const p = `${area}:${accion}`;
                if (!(def.acciones as readonly string[]).includes(accion)) {
                  return (
                    <td key={accion} className="text-center text-muted-foreground">
                      —
                    </td>
                  );
                }
                const marcado = todo || permisos.includes(p);
                const etiqueta = `${def.nombre}: ${NOMBRE_ACCION[accion]}${accion === 'sensible' ? ` (${def.sensible})` : ''}`;
                return (
                  <td key={accion} className="px-1 text-center">
                    {alCambiar ? (
                      <input
                        type="checkbox"
                        aria-label={etiqueta}
                        title={etiqueta}
                        checked={marcado}
                        onChange={(e) => alternar(p, e.target.checked)}
                      />
                    ) : marcado ? (
                      <Check
                        className="mx-auto size-4 text-success"
                        aria-label={`${etiqueta}: sí`}
                      />
                    ) : (
                      <span className="text-muted-foreground" aria-label={`${etiqueta}: no`}>
                        ·
                      </span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const NOMBRE_ACCION: Record<string, string> = {
  ver: 'Ver',
  crear: 'Crear',
  modificar: 'Modificar',
  sensible: 'Sensible',
};

function EditorRol({
  inicial,
  alCerrar,
  alGuardar,
}: {
  inicial: Partial<RolMatriz>;
  alCerrar: () => void;
  alGuardar: () => void;
}) {
  const [nombre, setNombre] = useState(inicial.nombre ?? '');
  const [descripcion, setDescripcion] = useState(inicial.descripcion ?? '');
  const [permisos, setPermisos] = useState<string[]>(inicial.permisos ?? []);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  // Sin «ver», crear o modificar no sirve en la pantalla: se marca solo.
  const cambiarPermisos = (nuevos: string[]) => {
    const conVer = new Set(nuevos);
    for (const p of nuevos) {
      const [area, accion] = p.split(':');
      if (accion !== 'ver') conVer.add(`${area}:ver`);
    }
    setPermisos(PERMISOS.filter((p) => conVer.has(p)));
  };
  const guardar = async () => {
    setOcupado(true);
    setError(null);
    try {
      const datos = { nombre, descripcion, permisos };
      if (inicial.id) await patch(`/roles/${inicial.id}`, datos);
      else await post('/roles', datos);
      alGuardar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(false);
    }
  };
  return (
    <Ventana
      abierta
      alCambiar={(a) => !a && alCerrar()}
      titulo={inicial.id ? `Editar «${inicial.nombre}»` : 'Nuevo rol'}
      descripcion="Marque lo que este rol puede hacer en cada área."
      ancho="lg"
      pie={
        <>
          <Boton onClick={alCerrar}>Cancelar</Boton>
          <Boton
            variante="primario"
            disabled={ocupado || !nombre.trim()}
            onClick={() => void guardar()}
          >
            Guardar rol
          </Boton>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <CampoFormulario etiqueta="Nombre">
          {(p) => (
            <Entrada
              {...p}
              value={nombre}
              maxLength={60}
              onChange={(e) => setNombre(e.target.value)}
            />
          )}
        </CampoFormulario>
        <CampoFormulario etiqueta="Descripción">
          {(p) => (
            <Entrada
              {...p}
              value={descripcion}
              maxLength={200}
              onChange={(e) => setDescripcion(e.target.value)}
            />
          )}
        </CampoFormulario>
      </div>
      <MatrizPermisos permisos={permisos} alCambiar={cambiarPermisos} />
      <Aviso>{error}</Aviso>
    </Ventana>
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
