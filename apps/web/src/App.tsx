import { useEffect, useMemo, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { ErrorApi, EVENTO_SIN_SESION, get, post } from './api';
import { Aviso, Cargando, Modal } from './componentes';
import { rut } from './formato';
import { EmisorContexto, SesionContexto, useCarga, useSesion, type ContextoSesion } from './hooks';
import { Cotizacion } from './paginas/Cotizacion';
import { Cotizaciones } from './paginas/Cotizaciones';
import { Cotizar } from './paginas/Cotizar';
import { OrdenarCompra } from './paginas/OrdenarCompra';
import { OrdenCompra } from './paginas/OrdenCompra';
import { OrdenesCompra } from './paginas/OrdenesCompra';
import { Inventario, KardexProducto } from './paginas/Inventario';
import { ImportacionDetalle, Importaciones } from './paginas/Importaciones';
import { DatosEmisor } from './paginas/DatosEmisor';
import { Documento } from './paginas/Documento';
import { Documentos } from './paginas/Documentos';
import { Emitir } from './paginas/Emitir';
import { FichaClientePagina, FichaProductoPagina } from './paginas/Fichas';
import { Empresas } from './paginas/Empresas';
import { EnviosPendientes, type EnvioPendiente } from './paginas/EnviosPendientes';
import { Folios } from './paginas/Folios';
import { CambiarClave, Ingreso, RecuperarClave } from './paginas/Ingreso';
import { CorreoSalida } from './paginas/CorreoSalida';
import { ImportarHistorial } from './paginas/ImportarHistorial';
import { Marco } from './marco/Marco';
import { tienePermiso } from './permisos';
import { Componentes } from './paginas/Componentes';
import { Conector } from './paginas/Conector';
import { Integraciones } from './paginas/Integraciones';
import { Ia } from './paginas/Ia';
import { Inicio } from './paginas/Inicio';
import { Panel } from './paginas/Panel';
import { NuevoEmisor } from './paginas/NuevoEmisor';
import { Plantillas } from './paginas/Plantillas';
import { Productos } from './paginas/Productos';
import { DocumentosSinXml, ImportarSinXml } from './paginas/SinXml';
import { PuestaEnMarcha } from './paginas/PuestaEnMarcha';
import { Recibidos } from './paginas/Recibidos';
import { Registro } from './paginas/Registro';
import { TraerSii } from './paginas/TraerSii';
import { ROLES, Usuarios } from './paginas/Usuarios';
import { Auditoria } from './paginas/Auditoria';
import { PorReponer } from './paginas/PorReponer';
import { CerrarMes } from './paginas/CerrarMes';
import { CobrosPagos } from './paginas/CobrosPagos';
import { Tesoreria } from './paginas/Tesoreria';
import { Gastos } from './paginas/Gastos';
import { FlujoCaja } from './paginas/FlujoCaja';
import { EstoTienes } from './paginas/EstoTienes';
import { Bancos } from './paginas/Bancos';
import { Contabilidad } from './paginas/Contabilidad';
import { LimiteError } from './ui/limite-error';
import { Webhooks } from './paginas/Webhooks';
import { Ayuda } from './paginas/Ayuda';
import type { Emisor, Yo } from './tipos';

const CLAVE_EMISOR = 'emite.emisorId';

function leerEmisorGuardado(): string | null {
  try {
    return localStorage.getItem(CLAVE_EMISOR);
  } catch {
    return null;
  }
}

/** Sesión primero: sin sesión, ingreso; con contraseña temporal, cambio obligatorio. */
export function App() {
  const ubicacion = useLocation();
  const [version, setVersion] = useState(0);
  const [expirada, setExpirada] = useState(false);
  const yo = useCarga(
    () =>
      get<Yo>('/auth/yo').catch((e: unknown) => {
        if (e instanceof ErrorApi && e.status === 401) return null;
        throw e;
      }),
    [version],
  );
  const [actual, setActual] = useState<Yo | null>(null);
  useEffect(() => setActual(yo.datos ?? null), [yo.datos]);
  useEffect(() => {
    const sinSesion = () => {
      setActual((a) => {
        if (a) setExpirada(true);
        return null;
      });
    };
    window.addEventListener(EVENTO_SIN_SESION, sinSesion);
    return () => window.removeEventListener(EVENTO_SIN_SESION, sinSesion);
  }, []);

  const recargar = () => {
    setExpirada(false);
    setVersion((v) => v + 1);
  };
  const cerrarSesion = () => {
    void post('/auth/cerrar-sesion')
      .catch(() => undefined)
      .finally(() => {
        setActual(null);
        recargar();
      });
  };

  const sesion = useMemo<ContextoSesion | null>(
    () =>
      actual
        ? {
            yo: actual,
            puede: (a) => actual.alcances.includes('admin') || actual.alcances.includes(a),
            tiene: (...permisos) => tienePermiso(actual, permisos),
            cerrarSesion,
          }
        : null,
    [actual],
  );

  // El enlace de «olvidé mi contraseña» funciona con o sin sesión.
  if (ubicacion.pathname === '/recuperar-clave') return <RecuperarClave />;
  if (yo.cargando && !yo.datos && !actual) return <Cargando texto="Cargando…" />;
  if (yo.error && !actual) return <Aviso>No se pudo contactar la API: {yo.error}</Aviso>;
  if (!sesion) {
    return (
      <Ingreso
        alEntrar={recargar}
        aviso={expirada ? 'Su sesión venció. Ingrese de nuevo para continuar.' : null}
      />
    );
  }
  if (sesion.yo.debeCambiarClave) {
    return <CambiarClave obligatorio alCambiar={setActual} alSalir={cerrarSesion} />;
  }
  return (
    <SesionContexto.Provider value={sesion}>
      <Aplicacion />
    </SesionContexto.Provider>
  );
}

function Aplicacion() {
  const { yo, tiene, cerrarSesion } = useSesion();
  const [cuenta, setCuenta] = useState(false);
  const [elegido, setElegido] = useState<string | null>(leerEmisorGuardado);
  const navegar = useNavigate();
  const { pathname } = useLocation();
  const {
    datos: emisores,
    error,
    cargando,
    recargar: recargarEmisores,
  } = useCarga(() => get<Emisor[]>('/emisores'), []);
  const salud = useCarga(() => get<{ ambiente: string; sha: string }>('/salud'), []);

  const contexto = useMemo(() => {
    if (!emisores || emisores.length === 0) return null;
    const emisor = emisores.find((e) => e.id === elegido) ?? emisores[0]!;
    return {
      emisor,
      emisores,
      elegir: (id: string) => {
        setElegido(id);
        try {
          localStorage.setItem(CLAVE_EMISOR, id);
        } catch {
          // sin almacenamiento: la elección dura la sesión
        }
      },
    };
  }, [emisores, elegido]);
  // Cuántos documentos esperan respuesta del SII: se muestra en el menú sólo si hay alguno.
  const emisorId = contexto?.emisor.id;
  const pendientes = useCarga(
    () =>
      emisorId
        ? get<EnvioPendiente[]>(`/envios-sii/pendientes?emisorId=${emisorId}`)
        : Promise.resolve([]),
    [emisorId, pathname],
  );
  const nPendientes = pendientes.datos?.length ?? 0;

  /** La página, o un aviso si su rol no tiene ninguno de los permisos (ADR-033). */
  const con = (permisos: Parameters<typeof tiene>, elemento: JSX.Element) =>
    tiene(...permisos) ? (
      elemento
    ) : (
      <Aviso tipo="info">Su rol no tiene acceso a esta página.</Aviso>
    );
  const soloAdmin = (elemento: JSX.Element) => con(['administracion:ver'], elemento);

  return (
    <Marco
      acceso={{ tiene, conector: !!yo.conector }}
      emisores={emisores ?? []}
      emisor={contexto?.emisor ?? null}
      alElegirEmisor={(id) => contexto?.elegir(id)}
      usuario={{
        nombre: yo.usuario.nombre,
        rol: yo.usuario.rolNombre ?? ROLES[yo.usuario.rol].nombre,
      }}
      version={salud.datos ? `${salud.datos.ambiente} · ${salud.datos.sha.slice(0, 7)}` : null}
      pendientesSii={nPendientes}
      alAbrirCuenta={() => setCuenta(true)}
      alCerrarSesion={cerrarSesion}
    >
      {cargando && <Cargando />}
      {error && <Aviso>No se pudo contactar la API: {error}</Aviso>}
      {emisores &&
        emisores.length === 0 &&
        (tiene('administracion:crear') ? (
          <PuestaEnMarcha
            alCrearEmisor={(e) => {
              navegar('/puesta-en-marcha');
              setElegido(e.id);
              recargarEmisores();
            }}
          />
        ) : (
          <Aviso tipo="info">
            No hay emisores cargados. Un administrador los crea en Configuración, «Nueva empresa».
          </Aviso>
        ))}
      {contexto && (
        <EmisorContexto.Provider value={contexto}>
          <LimiteError clave={pathname}>
            <Routes>
              <Route
                path="/"
                element={
                  tiene('ventas:ver', 'compras:ver', 'finanzas:ver', 'configuracion:ver') ? (
                    <Inicio />
                  ) : (
                    <Navigate to="/inventario" replace />
                  )
                }
              />
              <Route path="/emitir" element={con(['ventas:crear'], <Emitir />)} />
              <Route path="/cotizaciones" element={<Cotizaciones />} />
              <Route
                path="/cotizaciones/nueva"
                element={con(['ventas:crear', 'ventas:modificar'], <Cotizar />)}
              />
              <Route path="/cotizaciones/:id" element={<Cotizacion />} />
              <Route
                path="/cotizaciones/:id/editar"
                element={con(['ventas:crear', 'ventas:modificar'], <Cotizar />)}
              />
              <Route path="/ordenes-compra" element={<OrdenesCompra />} />
              <Route
                path="/ordenes-compra/nueva"
                element={con(['compras:crear', 'compras:modificar'], <OrdenarCompra />)}
              />
              <Route path="/ordenes-compra/:id" element={<OrdenCompra />} />
              <Route
                path="/ordenes-compra/:id/editar"
                element={con(['compras:crear', 'compras:modificar'], <OrdenarCompra />)}
              />
              <Route path="/panel" element={<Panel />} />
              <Route path="/documentos" element={<Documentos />} />
              <Route path="/documentos/sin-xml" element={<DocumentosSinXml />} />
              <Route path="/envios" element={<EnviosPendientes />} />
              <Route path="/documentos/:id" element={<Documento />} />
              <Route path="/recibidos" element={<Recibidos />} />
              <Route path="/registro" element={<Registro />} />
              <Route path="/cerrar-mes" element={<CerrarMes />} />
              <Route path="/cobros-pagos" element={<CobrosPagos />} />
              <Route path="/tesoreria" element={<Tesoreria />} />
              <Route path="/gastos" element={<Gastos />} />
              <Route path="/flujo-caja" element={<FlujoCaja />} />
              <Route path="/esto-tienes" element={<EstoTienes />} />
              <Route path="/bancos" element={<Bancos />} />
              <Route path="/contabilidad" element={<Contabilidad />} />
              <Route path="/clientes" element={<Empresas />} />
              <Route path="/clientes/:id" element={<FichaClientePagina />} />
              <Route path="/productos" element={<Productos />} />
              <Route path="/productos/:id" element={<FichaProductoPagina />} />
              <Route path="/inventario" element={<Inventario />} />
              <Route path="/importaciones" element={<Importaciones />} />
              <Route path="/importaciones/:id" element={<ImportacionDetalle />} />
              <Route path="/inventario/por-reponer" element={<PorReponer />} />
              <Route path="/inventario/:id" element={<KardexProducto />} />
              <Route path="/emisor" element={<DatosEmisor alGuardar={recargarEmisores} />} />
              <Route path="/folios" element={<Folios />} />
              <Route path="/plantilla" element={<Plantillas />} />
              <Route
                path="/puesta-en-marcha"
                element={soloAdmin(
                  <PuestaEnMarcha
                    emisor={contexto.emisor}
                    alCrearEmisor={(e) => {
                      contexto.elegir(e.id);
                      recargarEmisores();
                    }}
                  />,
                )}
              />
              <Route path="/usuarios" element={soloAdmin(<Usuarios />)} />
              <Route path="/auditoria" element={soloAdmin(<Auditoria />)} />
              <Route path="/integraciones" element={soloAdmin(<Integraciones />)} />
              <Route path="/conector" element={soloAdmin(<Conector />)} />
              <Route path="/ia" element={soloAdmin(<Ia />)} />
              <Route path="/correo" element={soloAdmin(<CorreoSalida />)} />
              <Route path="/webhooks" element={soloAdmin(<Webhooks />)} />
              <Route
                path="/importar-historial"
                element={con(
                  ['administracion:modificar'],
                  <div className="pila ancha">
                    <ImportarHistorial />
                    <ImportarSinXml />
                  </div>,
                )}
              />
              <Route
                path="/traer-sii"
                element={con(['administracion:modificar', 'finanzas:sensible'], <TraerSii />)}
              />
              <Route
                path="/emisores/nuevo"
                element={con(
                  ['administracion:crear'],
                  <NuevoEmisor
                    alCrear={(e) => {
                      contexto.elegir(e.id);
                      recargarEmisores();
                      navegar('/folios');
                    }}
                  />,
                )}
              />
              <Route path="/ayuda" element={<Ayuda />} />
              <Route path="/componentes" element={<Componentes />} />
              <Route path="*" element={<Aviso tipo="info">Página no encontrada.</Aviso>} />
            </Routes>
          </LimiteError>
        </EmisorContexto.Provider>
      )}
      {cuenta && (
        <Cuenta
          emisores={emisores ?? []}
          emisorId={contexto?.emisor.id}
          alElegir={(id) => contexto?.elegir(id)}
          alCerrar={() => setCuenta(false)}
        />
      )}
    </Marco>
  );
}

function Cuenta({
  emisores,
  emisorId,
  alElegir,
  alCerrar,
}: {
  emisores: Emisor[];
  emisorId?: string;
  alElegir: (id: string) => void;
  alCerrar: () => void;
}) {
  const { yo, cerrarSesion } = useSesion();
  const [cambiando, setCambiando] = useState(false);
  const [listo, setListo] = useState(false);
  return (
    <Modal titulo="Mi cuenta" alCerrar={alCerrar} ancho={520}>
      <div className="pila">
        <p>
          <strong>{yo.usuario.nombre}</strong> · {yo.usuario.email}
          <br />
          <span className="tenue">
            {ROLES[yo.usuario.rol].nombre}: {ROLES[yo.usuario.rol].descripcion}.
          </span>
        </p>
        {emisores.length > 1 && (
          <label className="campo">
            <span>Emisor</span>
            <select value={emisorId} onChange={(e) => alElegir(e.target.value)}>
              {emisores.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.razonSocial} ({rut(e.rut)})
                </option>
              ))}
            </select>
          </label>
        )}
        <Aviso tipo="ok">{listo ? 'Contraseña cambiada.' : null}</Aviso>
        {cambiando ? (
          <CambiarClave
            alCambiar={() => {
              setCambiando(false);
              setListo(true);
            }}
          />
        ) : (
          <div className="acciones">
            <button onClick={() => setCambiando(true)}>Cambiar contraseña</button>
            <button className="primario" onClick={cerrarSesion}>
              Cerrar sesión
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}
