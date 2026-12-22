import {
  Building2,
  ChevronsLeft,
  ChevronsRight,
  ChevronsUpDown,
  CircleHelp,
  LogOut,
  Menu as IconoMenu,
  Monitor,
  Moon,
  Plus,
  Search,
  Sun,
  UserRound,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { rut } from '../formato';
import { guardarTema, leerTema, type Tema } from '../tema';
import type { Emisor } from '../tipos';
import { Boton } from '../ui/boton';
import { cn } from '../ui/cn';
import { Insignia } from '../ui/insignia';
import {
  MenuDesplegable,
  MenuDesplegableContenido,
  MenuDesplegableDisparador,
  MenuDesplegableItem,
  MenuDesplegableRadio,
  MenuDesplegableRadios,
  MenuDesplegableSeparador,
  MenuDesplegableSub,
  MenuDesplegableSubContenido,
  MenuDesplegableSubDisparador,
  MenuDesplegableTitulo,
} from '../ui/menu-desplegable';
import { PanelLateral } from '../ui/panel-lateral';
import { enlaceAyuda } from '../ayuda/temas';
import { accionesVisibles, esAtajoPaleta } from './acciones';
import { Paleta } from './Paleta';
import {
  ENTRADA_AYUDA,
  ENTRADA_CONFIGURACION,
  MENU,
  MENU_CONFIGURACION,
  activa,
  esConfiguracion,
  visibles,
  type Acceso,
  type EntradaMenu,
} from './navegacion';

const CLAVE_PLEGADO = 'emite.menuPlegado';

function leerPlegado(): boolean {
  try {
    return localStorage.getItem(CLAVE_PLEGADO) === '1';
  } catch {
    return false;
  }
}

export interface PropsMarco {
  acceso: Acceso;
  emisores: Emisor[];
  emisor: Emisor | null;
  alElegirEmisor: (id: string) => void;
  usuario: { nombre: string; rol: string };
  version: string | null;
  /** Documentos que esperan respuesta del SII: se muestran en el menú si hay alguno. */
  pendientesSii: number;
  alAbrirCuenta: () => void;
  alCerrarSesion: () => void;
  children: ReactNode;
}

/**
 * Marco de la aplicación: menú lateral por áreas que se pliega a un riel de
 * íconos (y lo recuerda), selector de empresa arriba, usuario al pie y, en el teléfono, un panel
 * deslizable. Las páginas de Configuración llevan su propio menú.
 */
export function Marco(props: PropsMarco) {
  const { pathname, search } = useLocation();
  const [plegado, setPlegado] = useState(leerPlegado);
  const [movil, setMovil] = useState(false);
  useEffect(() => setMovil(false), [pathname, search]);
  const plegar = (p: boolean) => {
    setPlegado(p);
    try {
      localStorage.setItem(CLAVE_PLEGADO, p ? '1' : '0');
    } catch {
      // sin almacenamiento: dura la sesión
    }
  };
  const configuracion = esConfiguracion(pathname);
  const [paleta, setPaleta] = useState(false);
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      if (!esAtajoPaleta(e)) return;
      e.preventDefault();
      setPaleta((p) => !p);
    };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, []);
  const alBuscar = () => {
    setMovil(false);
    setPaleta(true);
  };

  return (
    <div className="flex min-h-screen bg-background">
      <aside
        className={cn(
          'ui sticky top-0 hidden h-screen shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] md:flex',
          plegado ? 'w-16' : 'w-64',
        )}
      >
        <ContenidoMenu {...props} plegado={plegado} alBuscar={alBuscar} />
        <div className={cn('border-t border-sidebar-border p-2', plegado && 'flex justify-center')}>
          <button
            type="button"
            onClick={() => plegar(!plegado)}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-white"
            aria-label={plegado ? 'Desplegar el menú' : 'Plegar el menú'}
            title={plegado ? 'Desplegar el menú' : 'Plegar el menú'}
          >
            {plegado ? <ChevronsRight className="size-4" /> : <ChevronsLeft className="size-4" />}
            {!plegado && 'Plegar'}
          </button>
        </div>
      </aside>

      <PanelLateral abierto={movil} alCambiar={setMovil} titulo="Menú">
        <div className="ui flex h-full flex-col bg-sidebar text-sidebar-foreground">
          <ContenidoMenu {...props} plegado={false} alBuscar={alBuscar} />
        </div>
      </PanelLateral>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="ui sticky top-0 z-30 flex items-center gap-3 border-b bg-card px-4 py-2 md:hidden">
          <Boton
            variante="fantasma"
            tamano="icono"
            onClick={() => setMovil(true)}
            aria-label="Abrir el menú"
          >
            <IconoMenu />
          </Boton>
          <span className="font-semibold">
            Emite <span className="text-primary">DTE</span>
          </span>
          <Boton
            variante="fantasma"
            tamano="icono"
            className="ml-auto"
            onClick={alBuscar}
            aria-label="Buscar"
          >
            <Search />
          </Boton>
          {props.pendientesSii > 0 && (
            <Link to="/envios" title="Pendientes ante el SII">
              <Insignia tono="alerta">{props.pendientesSii} pendientes</Insignia>
            </Link>
          )}
        </div>
        {configuracion ? (
          <div className="flex min-w-0 flex-1 flex-col lg:flex-row">
            <MenuConfiguracion acceso={props.acceso} />
            <main className="principal min-w-0 flex-1">{props.children}</main>
          </div>
        ) : (
          <main className="principal min-w-0 flex-1">{props.children}</main>
        )}
      </div>
      {pathname !== '/ayuda' && (
        <Link
          to={enlaceAyuda(pathname, search)}
          title="Ayuda de esta pantalla"
          aria-label="Ayuda de esta pantalla"
          className="ui fixed right-4 bottom-4 z-30 flex size-10 items-center justify-center rounded-full border bg-card text-muted-foreground shadow-md hover:text-primary print:hidden"
        >
          <CircleHelp className="size-5" />
        </Link>
      )}
      <Paleta
        abierta={paleta}
        alCambiar={setPaleta}
        acceso={props.acceso}
        emisorId={props.emisor?.id ?? null}
      />
    </div>
  );
}

function ContenidoMenu(props: PropsMarco & { plegado: boolean; alBuscar: () => void }) {
  const { pathname, search } = useLocation();
  const { plegado, acceso } = props;
  const grupos = visibles(MENU, acceso);
  return (
    <>
      <div className={cn('flex flex-col gap-3 p-3', plegado && 'items-center px-2')}>
        <Link to="/" className="px-1 text-lg font-semibold text-white" aria-label="Emite DTE">
          {plegado ? (
            <span className="text-sidebar-foreground">
              E<span className="text-primary">D</span>
            </span>
          ) : (
            <>
              Emite <span className="text-primary">DTE</span>
            </>
          )}
        </Link>
        <SelectorEmpresa {...props} />
        <div className={cn('flex w-full flex-col gap-2', plegado && 'items-center')}>
          <BotonNuevo plegado={plegado} acceso={acceso} />
          <button
            type="button"
            onClick={props.alBuscar}
            title="Buscar o ir a (Ctrl+K)"
            aria-label="Buscar"
            aria-keyshortcuts="Control+K Meta+K"
            className={cn(
              'flex items-center gap-2 rounded-md border border-sidebar-border px-2 py-1.5 text-sm text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-white',
              plegado ? 'size-9 justify-center px-0' : 'w-full',
            )}
          >
            <Search className="size-4 shrink-0" />
            {!plegado && (
              <>
                <span className="truncate">Buscar</span>
                <kbd className="ml-auto rounded whitespace-nowrap border border-sidebar-border px-1 font-sans text-[0.65rem] text-sidebar-foreground/60">
                  {atajo()}
                </kbd>
              </>
            )}
          </button>
        </div>
      </div>
      <nav
        aria-label="Menú principal"
        className={cn('flex-1 overflow-y-auto px-3 pb-3', plegado && 'px-2')}
      >
        {grupos.map((g, i) => (
          <div key={g.titulo ?? i} className="mt-3 first:mt-0">
            {g.titulo &&
              (plegado ? (
                <div className="mx-auto my-2 h-px w-6 bg-sidebar-border" aria-hidden />
              ) : (
                <div className="px-2 pb-1 text-[0.7rem] font-semibold tracking-wider text-sidebar-foreground/60 uppercase">
                  {g.titulo}
                </div>
              ))}
            <ul className="grid gap-0.5">
              {g.entradas.map((e) => (
                <li key={e.a}>
                  <EnlaceMenu
                    entrada={e}
                    activo={activa(e.a, pathname, search)}
                    plegado={plegado}
                    contador={e.a === '/documentos' ? props.pendientesSii : 0}
                  />
                </li>
              ))}
              {g.titulo === 'Ventas' && props.pendientesSii > 0 && !plegado && (
                <li>
                  <Link
                    to="/envios"
                    className={cn(
                      'flex items-center gap-2 rounded-md py-1 pr-2 pl-9 text-xs text-amber-300 hover:bg-sidebar-accent',
                      pathname === '/envios' && 'bg-sidebar-accent',
                    )}
                  >
                    Pendientes ante el SII
                  </Link>
                </li>
              )}
            </ul>
          </div>
        ))}
        <div className="mt-3 border-t border-sidebar-border pt-3">
          <EnlaceMenu
            entrada={ENTRADA_CONFIGURACION}
            activo={esConfiguracion(pathname)}
            plegado={plegado}
          />
          <EnlaceMenu entrada={ENTRADA_AYUDA} activo={pathname === '/ayuda'} plegado={plegado} />
        </div>
      </nav>
      <MenuUsuario {...props} />
    </>
  );
}

function EnlaceMenu({
  entrada,
  activo,
  plegado,
  contador = 0,
}: {
  entrada: EntradaMenu;
  activo: boolean;
  plegado: boolean;
  contador?: number;
}) {
  const Icono = entrada.icono;
  return (
    <Link
      to={entrada.a}
      aria-current={activo ? 'page' : undefined}
      title={plegado ? entrada.texto : undefined}
      aria-label={plegado ? entrada.texto : undefined}
      className={cn(
        'relative flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm text-sidebar-foreground transition-colors hover:bg-sidebar-accent hover:text-white',
        activo && 'bg-sidebar-accent font-medium text-white',
        plegado && 'justify-center px-0',
      )}
    >
      <Icono className="size-4 shrink-0" aria-hidden />
      {!plegado && <span className="truncate">{entrada.texto}</span>}
      {contador > 0 &&
        (plegado ? (
          <span className="absolute top-0.5 right-1 size-2 rounded-full bg-amber-400" aria-hidden />
        ) : (
          <span
            className="ml-auto rounded-full bg-amber-400/20 px-1.5 text-xs text-amber-300"
            title="Pendientes ante el SII"
          >
            {contador}
          </span>
        ))}
    </Link>
  );
}

function SelectorEmpresa({
  emisores,
  emisor,
  alElegirEmisor,
  plegado,
}: PropsMarco & { plegado: boolean }) {
  if (!emisor) return null;
  const produccion = emisor.ambiente === 'produccion';
  const ficha = (
    <>
      <Building2 className="size-4 shrink-0" aria-hidden />
      {!plegado && (
        <span className="grid min-w-0 flex-1 text-left">
          <span className="truncate text-sm font-medium text-white">{emisor.razonSocial}</span>
          <span className="flex items-center gap-1.5 text-xs text-sidebar-foreground/70">
            {rut(emisor.rut)}
            <span
              className={cn(
                'size-1.5 rounded-full',
                produccion ? 'bg-emerald-400' : 'bg-amber-400',
              )}
              aria-hidden
            />
            {produccion ? 'Producción' : 'Certificación'}
          </span>
        </span>
      )}
    </>
  );
  const clases = cn(
    'flex w-full items-center gap-2 rounded-md border border-sidebar-border px-2 py-1.5 text-sidebar-foreground',
    plegado && 'size-10 justify-center px-0',
  );
  if (emisores.length < 2) {
    return (
      <div className={clases} title={plegado ? emisor.razonSocial : undefined}>
        {ficha}
      </div>
    );
  }
  return (
    <MenuDesplegable>
      <MenuDesplegableDisparador
        className={cn(clases, 'cursor-pointer hover:bg-sidebar-accent')}
        aria-label={`Empresa: ${emisor.razonSocial}. Cambiar de empresa`}
      >
        {ficha}
        {!plegado && <ChevronsUpDown className="size-4 shrink-0 opacity-60" aria-hidden />}
      </MenuDesplegableDisparador>
      <MenuDesplegableContenido align="start" className="w-64">
        <MenuDesplegableTitulo>Empresas</MenuDesplegableTitulo>
        <MenuDesplegableRadios value={emisor.id} onValueChange={alElegirEmisor}>
          {emisores.map((e) => (
            <MenuDesplegableRadio key={e.id} value={e.id}>
              <span className="grid min-w-0">
                <span className="truncate">{e.razonSocial}</span>
                <span className="text-xs text-muted-foreground">
                  {rut(e.rut)} · {e.ambiente === 'produccion' ? 'Producción' : 'Certificación'}
                </span>
              </span>
            </MenuDesplegableRadio>
          ))}
        </MenuDesplegableRadios>
      </MenuDesplegableContenido>
    </MenuDesplegable>
  );
}

function MenuUsuario({
  usuario,
  version,
  alAbrirCuenta,
  alCerrarSesion,
  plegado,
}: PropsMarco & { plegado: boolean }) {
  const [tema, setTema] = useState<Tema>(leerTema);
  return (
    <div className={cn('border-t border-sidebar-border p-2', plegado && 'flex justify-center')}>
      <MenuDesplegable>
        <MenuDesplegableDisparador
          className={cn(
            'flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-sidebar-accent',
            plegado && 'size-10 justify-center px-0',
          )}
          aria-label={`${usuario.nombre}: menú de la cuenta`}
        >
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-sidebar-accent text-xs font-semibold text-white">
            {iniciales(usuario.nombre)}
          </span>
          {!plegado && (
            <span className="grid min-w-0 flex-1">
              <span className="truncate text-white">{usuario.nombre}</span>
              <span className="truncate text-xs text-sidebar-foreground/70">{usuario.rol}</span>
            </span>
          )}
        </MenuDesplegableDisparador>
        <MenuDesplegableContenido side="top" align="start" className="w-60">
          <MenuDesplegableTitulo>{usuario.nombre}</MenuDesplegableTitulo>
          <MenuDesplegableItem onSelect={alAbrirCuenta}>
            <UserRound /> Mi cuenta
          </MenuDesplegableItem>
          <MenuDesplegableSub>
            <MenuDesplegableSubDisparador>
              {tema === 'oscuro' ? <Moon /> : tema === 'claro' ? <Sun /> : <Monitor />} Tema
            </MenuDesplegableSubDisparador>
            <MenuDesplegableSubContenido>
              <MenuDesplegableRadios
                value={tema}
                onValueChange={(v) => {
                  setTema(v as Tema);
                  guardarTema(v as Tema);
                }}
              >
                <MenuDesplegableRadio value="sistema">Según el sistema</MenuDesplegableRadio>
                <MenuDesplegableRadio value="claro">Claro</MenuDesplegableRadio>
                <MenuDesplegableRadio value="oscuro">Oscuro</MenuDesplegableRadio>
              </MenuDesplegableRadios>
            </MenuDesplegableSubContenido>
          </MenuDesplegableSub>
          <MenuDesplegableSeparador />
          <MenuDesplegableItem onSelect={alCerrarSesion}>
            <LogOut /> Cerrar sesión
          </MenuDesplegableItem>
          {version && (
            <>
              <MenuDesplegableSeparador />
              <div className="px-2 py-1 text-xs text-muted-foreground">Versión {version}</div>
            </>
          )}
        </MenuDesplegableContenido>
      </MenuDesplegable>
    </div>
  );
}

function iniciales(nombre: string): string {
  const partes = nombre.trim().split(/\s+/);
  return ((partes[0]?.[0] ?? '') + (partes[1]?.[0] ?? '')).toUpperCase() || '?';
}

/** Menú propio de Configuración: columna a la izquierda en pantallas anchas, fila arriba en el teléfono. */
function MenuConfiguracion({ acceso }: { acceso: Acceso }) {
  const { pathname, search } = useLocation();
  const grupos = visibles(MENU_CONFIGURACION, acceso);
  return (
    <nav
      aria-label="Configuración"
      className="ui shrink-0 border-b bg-card px-3 py-3 lg:w-56 lg:border-r lg:border-b-0 lg:py-6"
    >
      <div className="px-2 pb-2 text-sm font-semibold">Configuración</div>
      <div className="flex gap-4 overflow-x-auto lg:grid lg:gap-4">
        {grupos.map((g) => (
          <div key={g.titulo} className="shrink-0">
            <div className="px-2 pb-1 text-[0.7rem] font-semibold tracking-wider text-muted-foreground uppercase">
              {g.titulo}
            </div>
            <ul className="flex gap-1 lg:grid lg:gap-0.5">
              {g.entradas.map((e) => {
                const actual = activa(e.a, pathname, search);
                return (
                  <li key={e.a}>
                    <Link
                      to={e.a}
                      aria-current={actual ? 'page' : undefined}
                      className={cn(
                        'block rounded-md px-2 py-1.5 text-sm whitespace-nowrap hover:bg-muted',
                        actual && 'bg-accent font-medium text-accent-foreground',
                      )}
                    >
                      {e.texto}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  );
}

/** ⌘K en Mac, Ctrl K en lo demás. */
function atajo(): string {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
    ? '⌘K'
    : 'Ctrl K';
}

/** «+ Nuevo»: lo que el rol puede crear, en un menú. */
function BotonNuevo({ plegado, acceso }: { plegado: boolean; acceso: Acceso }) {
  const navegar = useNavigate();
  const acciones = accionesVisibles(acceso);
  if (acciones.length === 0) return null;
  return (
    <MenuDesplegable>
      <MenuDesplegableDisparador asChild>
        <Boton
          variante="primario"
          tamano={plegado ? 'icono' : 'normal'}
          className={plegado ? undefined : 'w-full justify-start'}
          aria-label="Nuevo"
          title="Nuevo"
        >
          <Plus />
          {!plegado && 'Nuevo'}
        </Boton>
      </MenuDesplegableDisparador>
      <MenuDesplegableContenido align="start" className="min-w-60">
        <MenuDesplegableTitulo>Crear</MenuDesplegableTitulo>
        {acciones.map((a) => {
          const Icono = a.icono;
          return (
            <MenuDesplegableItem key={a.clave} onSelect={() => navegar(a.a)}>
              <Icono />
              {a.texto}
            </MenuDesplegableItem>
          );
        })}
      </MenuDesplegableContenido>
    </MenuDesplegable>
  );
}
