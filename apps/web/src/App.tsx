import { useEffect, useMemo, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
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
import { CambiarClave, Ingreso } from './paginas/Ingreso';
import { ImportarHistorial } from './paginas/ImportarHistorial';
import { Conector } from './paginas/Conector';
import { Integraciones } from './paginas/Integraciones';
import { Ia } from './paginas/Ia';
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
import { Webhooks } from './paginas/Webhooks';
import type { Emisor, Yo } from './tipos';

const CLAVE_EMISOR = 'emite.emisorId';

const CLAVE_CONFIGURACION = 'emite.menuConfiguracion';

/** Páginas del grupo «Configuración» del menú. */
const RUTAS_CONFIGURACION = [
  '/emisor',
  '/folios',
  '/plantilla',
  '/puesta-en-marcha',
  '/usuarios',
  '/integraciones',
  '/conector',
  '/ia',
  '/webhooks',
  '/importar-historial',
  '/traer-sii',
  '/emisores/nuevo',
];

function leerConfiguracionAbierta(): boolean {
  try {
    return localStorage.getItem(CLAVE_CONFIGURACION) === '1';
  } catch {
    return false;
  }
}

function leerEmisorGuardado(): string | null {
  try {
    return localStorage.getItem(CLAVE_EMISOR);
  } catch {
    return null;
  }
}

/** Sesión primero: sin sesión, ingreso; con contraseña temporal, cambio obligatorio. */
export function App() {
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
            cerrarSesion,
          }
        : null,
    [actual],
  );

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
  const { yo, puede } = useSesion();
  const [cuenta, setCuenta] = useState(false);
  const [elegido, setElegido] = useState<string | null>(leerEmisorGuardado);
  const navegar = useNavigate();
  // En pantallas angostas el menú va plegado bajo la marca; se cierra al cambiar de página.
  const [menuAbierto, setMenuAbierto] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => setMenuAbierto(false), [pathname]);
  // La configuración va plegada; se abre sola en sus páginas y recuerda si se dejó abierta.
  const [configuracionGuardada, setConfiguracionGuardada] = useState(leerConfiguracionAbierta);
  const configuracionAbierta =
    configuracionGuardada || RUTAS_CONFIGURACION.some((r) => pathname.startsWith(r));
  const alternarConfiguracion = (abierta: boolean) => {
    setConfiguracionGuardada(abierta);
    try {
      localStorage.setItem(CLAVE_CONFIGURACION, abierta ? '1' : '0');
    } catch {
      // sin almacenamiento: el estado dura la sesión
    }
  };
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

  const soloAdmin = (elemento: JSX.Element) =>
    puede('admin') ? elemento : <Aviso tipo="info">Sólo para administradores.</Aviso>;
  const soloEmite = (elemento: JSX.Element) =>
    puede('dte:emitir') ? elemento : <Aviso tipo="info">Su rol no emite.</Aviso>;

  return (
    <div className="marco">
      <aside className={`lateral${menuAbierto ? ' abierto' : ''}`}>
        <div className="cabecera-lateral">
          <div className="marca">
            Emite <span>DTE</span>
          </div>
          <button
            className="boton-menu"
            aria-expanded={menuAbierto}
            aria-controls="menu-lateral"
            onClick={() => setMenuAbierto((a) => !a)}
          >
            {menuAbierto ? '✕ Cerrar' : '☰ Menú'}
            {!menuAbierto && nPendientes > 0 && (
              <span className="contador" title="Envíos pendientes al SII">
                {nPendientes}
              </span>
            )}
          </button>
        </div>
        {contexto && (
          <div className="emisor-actual">
            <strong>{contexto.emisor.razonSocial}</strong>
            <span>{rut(contexto.emisor.rut)}</span>
            <span
              className={`insignia ${contexto.emisor.ambiente === 'produccion' ? 'verde' : 'amarillo'}`}
            >
              {contexto.emisor.ambiente === 'produccion' ? 'Producción' : 'Certificación (Maullin)'}
            </span>
          </div>
        )}
        <nav id="menu-lateral">
          {puede('dte:emitir') && (
            <NavLink to="/emitir" className="destacado">
              + Emitir documento
            </NavLink>
          )}
          <NavLink to="/panel">Panel de ventas</NavLink>
          <NavLink to="/documentos">Documentos</NavLink>
          {nPendientes > 0 && (
            <NavLink to="/envios" className="pendientes">
              Envíos pendientes <span className="contador">{nPendientes}</span>
            </NavLink>
          )}
          <NavLink to="/cotizaciones">Cotizaciones</NavLink>
          <NavLink to="/recibidos">Recibidos</NavLink>
          <NavLink to="/ordenes-compra">Órdenes de compra</NavLink>
          <NavLink to="/importaciones">Importaciones</NavLink>
          <NavLink to="/registro">Registro de compras y ventas</NavLink>
          {puede('catalogo:leer') && <NavLink to="/clientes">Clientes y proveedores</NavLink>}
          {puede('catalogo:leer') && <NavLink to="/productos">Productos</NavLink>}
          {puede('catalogo:leer') && <NavLink to="/inventario">Inventario</NavLink>}
          <button
            className={`grupo-menu${configuracionAbierta ? ' abierto' : ''}`}
            aria-expanded={configuracionAbierta}
            aria-controls="menu-configuracion"
            onClick={() => alternarConfiguracion(!configuracionAbierta)}
          >
            Configuración
          </button>
          <div id="menu-configuracion" className="submenu" hidden={!configuracionAbierta}>
            <NavLink to="/emisor">Datos del emisor</NavLink>
            <NavLink to="/folios">Folios y certificado</NavLink>
            <NavLink to="/plantilla">Plantillas del PDF</NavLink>
            {puede('admin') && (
              <>
                <span className="separador">Administración</span>
                <NavLink to="/puesta-en-marcha">Puesta en marcha</NavLink>
                <NavLink to="/usuarios">Usuarios</NavLink>
                <NavLink to="/integraciones">Integraciones (API keys)</NavLink>
                {yo.conector && <NavLink to="/conector">Conector</NavLink>}
                <NavLink to="/ia">Inteligencia artificial</NavLink>
                <NavLink to="/webhooks">Webhooks</NavLink>
                <NavLink to="/importar-historial">Importar historial</NavLink>
                <NavLink to="/traer-sii">Traer desde el SII</NavLink>
                <NavLink to="/emisores/nuevo">Nuevo emisor</NavLink>
              </>
            )}
          </div>
        </nav>
        <div className="pie-lateral">
          <button className="enlace" onClick={() => setCuenta(true)}>
            {yo.usuario.nombre} · {ROLES[yo.usuario.rol].nombre}
          </button>
          {salud.datos && (
            <span className="tenue">
              {salud.datos.ambiente} · {salud.datos.sha.slice(0, 7)}
            </span>
          )}
        </div>
      </aside>
      <main className="principal">
        {cargando && <Cargando />}
        {error && <Aviso>No se pudo contactar la API: {error}</Aviso>}
        {emisores &&
          emisores.length === 0 &&
          (puede('admin') ? (
            <PuestaEnMarcha
              alCrearEmisor={(e) => {
                navegar('/puesta-en-marcha');
                setElegido(e.id);
                recargarEmisores();
              }}
            />
          ) : (
            <Aviso tipo="info">
              No hay emisores cargados. Un administrador los crea desde «Nuevo emisor».
            </Aviso>
          ))}
        {contexto && (
          <EmisorContexto.Provider value={contexto}>
            <Routes>
              <Route path="/" element={<Navigate to="/documentos" replace />} />
              <Route
                path="/emitir"
                element={
                  puede('dte:emitir') ? <Emitir /> : <Aviso tipo="info">Su rol no emite.</Aviso>
                }
              />
              <Route path="/cotizaciones" element={<Cotizaciones />} />
              <Route path="/cotizaciones/nueva" element={soloEmite(<Cotizar />)} />
              <Route path="/cotizaciones/:id" element={<Cotizacion />} />
              <Route path="/cotizaciones/:id/editar" element={soloEmite(<Cotizar />)} />
              <Route path="/ordenes-compra" element={<OrdenesCompra />} />
              <Route path="/ordenes-compra/nueva" element={soloEmite(<OrdenarCompra />)} />
              <Route path="/ordenes-compra/:id" element={<OrdenCompra />} />
              <Route path="/ordenes-compra/:id/editar" element={soloEmite(<OrdenarCompra />)} />
              <Route path="/panel" element={<Panel />} />
              <Route path="/documentos" element={<Documentos />} />
              <Route path="/documentos/sin-xml" element={<DocumentosSinXml />} />
              <Route path="/envios" element={<EnviosPendientes />} />
              <Route path="/documentos/:id" element={<Documento />} />
              <Route path="/recibidos" element={<Recibidos />} />
              <Route path="/registro" element={<Registro />} />
              <Route path="/clientes" element={<Empresas />} />
              <Route path="/clientes/:id" element={<FichaClientePagina />} />
              <Route path="/productos" element={<Productos />} />
              <Route path="/productos/:id" element={<FichaProductoPagina />} />
              <Route path="/inventario" element={<Inventario />} />
              <Route path="/importaciones" element={<Importaciones />} />
              <Route path="/importaciones/:id" element={<ImportacionDetalle />} />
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
              <Route path="/integraciones" element={soloAdmin(<Integraciones />)} />
              <Route path="/conector" element={soloAdmin(<Conector />)} />
              <Route path="/ia" element={soloAdmin(<Ia />)} />
              <Route path="/webhooks" element={soloAdmin(<Webhooks />)} />
              <Route
                path="/importar-historial"
                element={soloAdmin(
                  <div className="pila ancha">
                    <ImportarHistorial />
                    <ImportarSinXml />
                  </div>,
                )}
              />
              <Route path="/traer-sii" element={soloAdmin(<TraerSii />)} />
              <Route
                path="/emisores/nuevo"
                element={soloAdmin(
                  <NuevoEmisor
                    alCrear={(e) => {
                      contexto.elegir(e.id);
                      recargarEmisores();
                      navegar('/folios');
                    }}
                  />,
                )}
              />
              <Route path="*" element={<Aviso tipo="info">Página no encontrada.</Aviso>} />
            </Routes>
          </EmisorContexto.Provider>
        )}
      </main>
      {cuenta && (
        <Cuenta
          emisores={emisores ?? []}
          emisorId={contexto?.emisor.id}
          alElegir={(id) => contexto?.elegir(id)}
          alCerrar={() => setCuenta(false)}
        />
      )}
    </div>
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
