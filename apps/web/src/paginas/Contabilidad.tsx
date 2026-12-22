import { BookOpenCheck, Calculator, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, get, mensajeDeError, post } from '../api';
import { Aviso, Cargando } from '../componentes';
import { fecha, hoyChile, pesos } from '../formato';
import { useCarga, useEmisor, useSesion } from '../hooks';
import type {
  AsientoContable,
  CategoriaContable,
  ClasificadorSii,
  ConfigContable,
  CuentaContable,
  OrigenAsiento,
  Pagina,
  ResultadoContabilizar,
  ResultadoPlanBase,
  TipoCuentaContable,
  VersionPlanCuentas,
} from '../tipos';
import { Boton } from '../ui/boton';
import { CabeceraPagina } from '../ui/cabecera';
import { CampoFormulario, Entrada, Selector } from '../ui/campo';
import { cn } from '../ui/cn';
import { Insignia } from '../ui/insignia';
import { TablaDatos, type ColumnaTabla } from '../ui/tabla-datos';
import { EstadoVacio } from '../ui/vacio';
import { Ventana } from '../ui/ventana';
import { Cierres } from './ContabilidadCierres';
import { Dj1847 } from './ContabilidadDj1847';
import {
  PlanSimple,
  Proveedores,
  Regimen,
  SelectorModo,
  useModoContable,
  type ModoContable,
} from './ContabilidadSimple';
import { Libros } from './ContabilidadLibros';

export const TIPOS_CUENTA: Record<TipoCuentaContable, string> = {
  activo: 'Activo',
  pasivo: 'Pasivo',
  patrimonio: 'Patrimonio',
  ingreso: 'Ingreso',
  gasto: 'Gasto',
};

export const ORIGENES: Record<OrigenAsiento, string> = {
  venta: 'Venta',
  compra: 'Compra',
  cobro: 'Cobro',
  pago: 'Pago',
  gasto: 'Gasto',
  traspaso: 'Traspaso',
  manual: 'Manual',
  apertura: 'Apertura',
  cierre: 'Cierre anual',
};

type Vista = 'asientos' | 'libros' | 'cierres' | 'dj1847' | 'plan' | 'categorias';

/**
 * Contabilidad (ADR-034): plan de cuentas, a qué cuenta va cada categoría de gasto y los
 * asientos, que salen solos de lo registrado al contabilizar un periodo.
 */
export function Contabilidad() {
  const { emisor } = useEmisor();
  const [params, setParams] = useSearchParams();
  const vista = (params.get('vista') as Vista) || 'asientos';
  const plan = useCarga(
    () => get<CuentaContable[]>(`/contabilidad/cuentas?emisorId=${emisor.id}`),
    [emisor.id],
  );
  const config = useCarga(
    () => get<ConfigContable>(`/contabilidad/config?emisorId=${emisor.id}`),
    [emisor.id],
  );
  const [modo, setModo] = useModoContable(config.datos?.regimen);
  const modifica = useSesion().tiene('contabilidad:modificar');
  const [creando, setCreando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const crearPlan = async () => {
    setCreando(true);
    setError(null);
    try {
      await post('/contabilidad/cuentas/plan-base', { emisorId: emisor.id });
      plan.recargar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setCreando(false);
    }
  };
  const sinPlan = plan.datos && plan.datos.length === 0;

  return (
    <div className="ui mx-auto grid w-full max-w-6xl gap-4">
      <CabeceraPagina
        titulo="Contabilidad"
        descripcion="Los asientos salen solos de ventas, compras, cobros, pagos, gastos y traspasos al contabilizar un periodo; el contador revisa los libros y agrega asientos manuales cuando hace falta."
      />
      <Aviso>{plan.error}</Aviso>
      <Aviso>{error}</Aviso>
      {plan.cargando && !plan.datos && <Cargando />}
      {sinPlan && (
        <EstadoVacio
          icono={BookOpenCheck}
          titulo="Aún no hay plan de cuentas"
          descripcion="Parta del plan base para pymes: activo, pasivo, patrimonio, ingresos y gastos. Cada cuenta ya viene asociada al código que pide el SII, así que sirve tal cual; después puede cambiarles el nombre, agregar subcuentas o desactivar las que no use."
          accion={
            modifica && (
              <Boton variante="primario" disabled={creando} onClick={() => void crearPlan()}>
                {creando ? 'Creando…' : 'Crear el plan base'}
              </Boton>
            )
          }
        />
      )}
      {plan.datos && plan.datos.length > 0 && (
        <>
          <div role="tablist" className="flex gap-1 border-b">
            {(
              [
                ['asientos', 'Asientos'],
                ['libros', 'Libros y balance'],
                ['cierres', 'Cierres y apertura'],
                ['dj1847', 'DJ 1847'],
                ['plan', 'Plan de cuentas'],
                ['categorias', 'Categorías y proveedores'],
              ] as const
            ).map(([v, texto]) => (
              <button
                key={v}
                role="tab"
                aria-selected={vista === v}
                onClick={() => setParams({ vista: v }, { replace: true })}
                className={cn(
                  '-mb-px border-0 border-b-2 bg-transparent px-3 py-2 text-sm font-medium',
                  vista === v
                    ? 'border-primary text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground',
                )}
              >
                {texto}
              </button>
            ))}
            <SelectorModo modo={modo} alCambiar={setModo} />
          </div>
          {vista === 'libros' ? (
            <Libros cuentas={plan.datos} />
          ) : vista === 'dj1847' ? (
            <Dj1847 />
          ) : vista === 'cierres' ? (
            <Cierres
              apertura={(alCerrar) => (
                <AsientoManual
                  apertura
                  cuentas={plan.datos!.filter((c) => c.imputable && c.activa)}
                  alCerrar={alCerrar}
                />
              )}
            />
          ) : vista === 'plan' ? (
            <div className="grid gap-4">
              <Regimen config={config.datos} alCambiar={config.recargar} />
              {modo === 'simple' ? (
                <PlanSimple cuentas={plan.datos} alCambiar={plan.recargar} />
              ) : (
                <Plan cuentas={plan.datos} alCambiar={plan.recargar} />
              )}
            </div>
          ) : vista === 'categorias' ? (
            <div className="grid gap-6">
              <Categorias cuentas={plan.datos} modo={modo} />
              <Proveedores cuentas={plan.datos} modo={modo} />
            </div>
          ) : (
            <Asientos cuentas={plan.datos} />
          )}
        </>
      )}
    </div>
  );
}

function Plan({ cuentas, alCambiar }: { cuentas: CuentaContable[]; alCambiar: () => void }) {
  const sesion = useSesion();
  const crea = sesion.tiene('contabilidad:crear');
  const modifica = sesion.tiene('contabilidad:modificar');
  const [editando, setEditando] = useState<CuentaContable | 'nueva' | null>(null);
  const [verInactivas, setVerInactivas] = useState(false);
  const filas = cuentas.filter((c) => verInactivas || c.activa);
  const columnas: ColumnaTabla<CuentaContable>[] = [
    {
      clave: 'codigo',
      titulo: 'Código',
      fija: true,
      celda: (c) => <span className="font-mono text-xs">{c.codigo}</span>,
    },
    {
      clave: 'nombre',
      titulo: 'Cuenta',
      principal: true,
      celda: (c) => (
        <span
          className={cn(!c.imputable && 'font-semibold', !c.activa && 'text-muted-foreground')}
          style={{ paddingLeft: `${(c.nivel - 1) * 1}rem` }}
        >
          {c.nombre}
        </span>
      ),
    },
    { clave: 'tipo', titulo: 'Tipo', celda: (c) => TIPOS_CUENTA[c.tipo] },
    {
      clave: 'codigoSii',
      titulo: 'Código SII',
      celda: (c) =>
        c.codigoSiiEfectivo ? (
          <span
            className={cn('font-mono text-xs', c.heredado && 'text-muted-foreground')}
            title={c.heredado ? 'Heredado de la cuenta madre' : undefined}
          >
            {c.codigoSiiEfectivo}
            {c.conceptoSiiEfectivo ? ` · ${c.conceptoSiiEfectivo}` : ''}
          </span>
        ) : (
          ''
        ),
    },
    {
      clave: 'marcas',
      titulo: '',
      celda: (c) => (
        <span className="flex gap-1">
          {c.sinCodigoSii && <Insignia tono="alerta">Falta código SII</Insignia>}
          {c.sistema && <Insignia tono="info">Automática</Insignia>}
          {!c.imputable && <Insignia>Título</Insignia>}
          {!c.activa && <Insignia>Inactiva</Insignia>}
        </span>
      ),
    },
    { clave: 'lineas', titulo: 'Líneas', numero: true, celda: (c) => (c.lineas ? c.lineas : '') },
  ];
  return (
    <div className="grid gap-4">
      <VersionPlan alCambiar={alCambiar} />
      <TablaDatos
        clave="contabilidad-plan"
        columnas={columnas}
        filas={filas}
        idDe={(c) => c.id}
        etiquetaDe={(c) => `${c.codigo} ${c.nombre}`}
        alAbrirFila={modifica ? (c) => setEditando(c) : undefined}
        accionesFila={(c) =>
          modifica ? [{ texto: 'Editar', icono: Pencil, alElegir: () => setEditando(c) }] : []
        }
        filtros={
          <>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={verInactivas}
                onChange={(e) => setVerInactivas(e.target.checked)}
              />
              Ver inactivas
            </label>
            {crea && (
              <Boton className="ml-auto" onClick={() => setEditando('nueva')}>
                <Plus aria-hidden />
                Nueva cuenta
              </Boton>
            )}
          </>
        }
      />
      {editando && (
        <FormCuenta
          cuenta={editando === 'nueva' ? null : editando}
          alCerrar={(guardada) => {
            setEditando(null);
            if (guardada) alCambiar();
          }}
        />
      )}
    </div>
  );
}

/**
 * Aviso de una versión nueva del plan global (ADR-035): qué trae y un botón para aplicarla. No
 * cambia nombres propios, subcuentas ni asientos.
 */
function VersionPlan({ alCambiar }: { alCambiar: () => void }) {
  const { emisor } = useEmisor();
  const modifica = useSesion().tiene('contabilidad:modificar');
  const estado = useCarga(
    () => get<VersionPlanCuentas>(`/contabilidad/cuentas/version?emisorId=${emisor.id}`),
    [emisor.id],
  );
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultado, setResultado] = useState<ResultadoPlanBase | null>(null);
  const aplicar = async () => {
    setOcupado(true);
    setError(null);
    try {
      setResultado(
        await post<ResultadoPlanBase>('/contabilidad/cuentas/plan-base', { emisorId: emisor.id }),
      );
      estado.recargar();
      alCambiar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(false);
    }
  };
  const d = estado.datos;
  const pendiente = d && (d.cambios.length > 0 || d.cuentasNuevas > 0 || d.cuentasCorregidas > 0);
  return (
    <>
      <Aviso>{error}</Aviso>
      {resultado && (
        <Aviso tipo="ok">
          Plan al día (versión {resultado.version}): {resultado.cuentas} cuentas agregadas y{' '}
          {resultado.actualizadas} con su código SII corregido. Sus nombres, subcuentas y asientos
          quedaron como estaban.
        </Aviso>
      )}
      {pendiente && (
        <div className="grid gap-2 rounded-lg border p-4 text-sm">
          <p className="font-medium">
            Hay una versión nueva del plan base (versión {d.vigente}): {d.cuentasNuevas} cuentas
            nuevas y {d.cuentasCorregidas} con su código SII corregido.
          </p>
          {d.cambios.length > 0 && (
            <ul className="ml-4 list-disc text-muted-foreground">
              {d.cambios
                .flatMap((c) => c.cambios)
                .map((t) => (
                  <li key={t}>{t}</li>
                ))}
            </ul>
          )}
          <p className="text-muted-foreground">
            No cambia los nombres que usted puso, sus subcuentas ni los asientos.
          </p>
          {modifica && (
            <div>
              <Boton variante="primario" disabled={ocupado} onClick={() => void aplicar()}>
                {ocupado ? 'Actualizando…' : 'Actualizar el plan'}
              </Boton>
            </div>
          )}
        </div>
      )}
      {d && d.conflictos.length > 0 && (
        <details className="text-sm text-muted-foreground">
          <summary>
            {d.conflictos.length} cuentas del plan base no se agregaron porque su código lo usa una
            cuenta propia
          </summary>
          <ul className="ml-4 mt-1 list-disc">
            {d.conflictos.map((c) => (
              <li key={c.codigo}>
                {c.codigo} {c.nombre}: {c.motivo}
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function FormCuenta({
  cuenta,
  alCerrar,
}: {
  cuenta: CuentaContable | null;
  alCerrar: (guardada?: boolean) => void;
}) {
  const { emisor } = useEmisor();
  const clasificador = useCarga(() => get<ClasificadorSii>('/contabilidad/clasificador'), []);
  const [codigo, setCodigo] = useState(cuenta?.codigo ?? '');
  const [nombre, setNombre] = useState(cuenta?.nombre ?? '');
  const [tipo, setTipo] = useState<TipoCuentaContable>(cuenta?.tipo ?? 'gasto');
  const [imputable, setImputable] = useState(cuenta?.imputable ?? true);
  const [activa, setActiva] = useState(cuenta?.activa ?? true);
  const [codigoSii, setCodigoSii] = useState(cuenta?.codigoSii ?? '');
  const [conceptoSii, setConceptoSii] = useState(cuenta?.conceptoSii?.toString() ?? '');
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const base = !!cuenta?.baseCodigo;
  const deResultado = tipo === 'ingreso' || tipo === 'gasto';
  const codigos = (clasificador.datos?.codigos ?? []).filter((c) => sirveParaTipo(c.codigo, tipo));
  const conceptos = (clasificador.datos?.conceptos ?? []).filter((c) =>
    tipo === 'ingreso' ? c.grupo === 'ingresos' : c.grupo !== 'ingresos',
  );
  const codigosSii = {
    codigoSii: codigoSii || null,
    conceptoSii: deResultado && conceptoSii ? Number(conceptoSii) : null,
  };
  const guardar = async () => {
    setOcupado(true);
    setError(null);
    try {
      if (cuenta) {
        await api('PATCH', `/contabilidad/cuentas/${cuenta.id}`, {
          nombre: nombre.trim(),
          imputable,
          activa,
          ...(base ? {} : codigosSii),
        });
      } else {
        await post('/contabilidad/cuentas', {
          emisorId: emisor.id,
          codigo: codigo.trim(),
          nombre: nombre.trim(),
          tipo,
          imputable,
          ...codigosSii,
        });
      }
      alCerrar(true);
    } catch (e) {
      setError(mensajeDeError(e));
      setOcupado(false);
    }
  };
  return (
    <Ventana
      abierta
      alCambiar={(a) => !a && alCerrar()}
      titulo={cuenta ? `${cuenta.codigo} ${cuenta.nombre}` : 'Nueva cuenta'}
      descripcion={
        cuenta?.sistema
          ? 'La usan los asientos automáticos: se puede cambiar el nombre, pero no desactivarla.'
          : !cuenta
            ? 'Va bajo su cuenta madre (5.2.12 va bajo 5.2) y es de la misma clase. Si no elige código SII, usa el de su cuenta madre.'
            : undefined
      }
      pie={
        <>
          <Boton onClick={() => alCerrar()} disabled={ocupado}>
            Cancelar
          </Boton>
          <Boton
            variante="primario"
            disabled={
              !nombre.trim() || (!cuenta && !/^\d+(\.\d+)*$/.test(codigo.trim())) || ocupado
            }
            onClick={() => void guardar()}
          >
            Guardar
          </Boton>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {!cuenta && (
          <CampoFormulario etiqueta="Código" ayuda="Números separados por punto, como 5.2.12">
            {(p) => <Entrada {...p} value={codigo} onChange={(e) => setCodigo(e.target.value)} />}
          </CampoFormulario>
        )}
        <CampoFormulario
          etiqueta="Nombre"
          className={cuenta ? 'sm:col-span-2' : undefined}
          ayuda={
            cuenta?.nombreOficial && cuenta.nombreOficial !== nombre.trim()
              ? `En el plan base se llama «${cuenta.nombreOficial}»`
              : undefined
          }
        >
          {(p) => (
            <Entrada
              {...p}
              value={nombre}
              maxLength={120}
              onChange={(e) => setNombre(e.target.value)}
            />
          )}
        </CampoFormulario>
        {!cuenta && (
          <CampoFormulario etiqueta="Tipo">
            {(p) => (
              <Selector
                {...p}
                value={tipo}
                onChange={(e) => {
                  setTipo(e.target.value as TipoCuentaContable);
                  setCodigoSii('');
                  setConceptoSii('');
                }}
              >
                {Object.entries(TIPOS_CUENTA).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Selector>
            )}
          </CampoFormulario>
        )}
      </div>
      {base ? (
        <p className="text-sm text-muted-foreground">
          Código SII{' '}
          <span className="font-mono">
            {cuenta?.codigoSii ?? 'no se declara (lo calcula el balance)'}
          </span>
          {cuenta?.conceptoSii ? (
            <>
              {' '}
              · concepto <span className="font-mono">{cuenta.conceptoSii}</span>
            </>
          ) : null}
          . Viene del plan base y no se cambia.
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <CampoFormulario
            etiqueta="Código SII"
            ayuda={
              cuenta?.heredado && !codigoSii
                ? `Usa el de su cuenta madre: ${cuenta.codigoSiiEfectivo}`
                : 'El clasificador de la DJ 1847'
            }
          >
            {(p) => (
              <Selector {...p} value={codigoSii} onChange={(e) => setCodigoSii(e.target.value)}>
                <option value="">El de su cuenta madre</option>
                {codigos.map((c) => (
                  <option key={c.codigo} value={c.codigo}>
                    {c.codigo} {c.nombre}
                  </option>
                ))}
              </Selector>
            )}
          </CampoFormulario>
          {deResultado && (
            <CampoFormulario etiqueta="Concepto" ayuda="Lo pide la DJ 1847 en ingresos y gastos">
              {(p) => (
                <Selector
                  {...p}
                  value={conceptoSii}
                  onChange={(e) => setConceptoSii(e.target.value)}
                >
                  <option value="">El de su cuenta madre</option>
                  {conceptos.map((c) => (
                    <option key={c.codigo} value={c.codigo}>
                      {c.codigo} {c.nombre}
                    </option>
                  ))}
                </Selector>
              )}
            </CampoFormulario>
          )}
        </div>
      )}
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-4 accent-primary"
          checked={imputable}
          disabled={!!cuenta?.sistema}
          onChange={(e) => setImputable(e.target.checked)}
        />
        Recibe asientos (si no, es un título que agrupa)
      </label>
      {cuenta && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={activa}
            disabled={!!cuenta.sistema}
            onChange={(e) => setActiva(e.target.checked)}
          />
          Activa
        </label>
      )}
      <Aviso>{clasificador.error}</Aviso>
      <Aviso>{error}</Aviso>
    </Ventana>
  );
}

/** Secciones del clasificador que sirven para cada clase (ADR-035). */
function sirveParaTipo(codigo: string, tipo: TipoCuentaContable): boolean {
  if (tipo === 'activo') return codigo.startsWith('1.');
  if (tipo === 'pasivo') return codigo.startsWith('2.01.') || codigo.startsWith('2.02.');
  if (tipo === 'patrimonio') return codigo.startsWith('2.03.');
  return codigo.startsWith('3.');
}

function Categorias({ cuentas, modo }: { cuentas: CuentaContable[]; modo: ModoContable }) {
  const { emisor } = useEmisor();
  const modifica = useSesion().tiene('contabilidad:modificar');
  const lista = useCarga(
    () => get<CategoriaContable[]>(`/contabilidad/categorias?emisorId=${emisor.id}`),
    [emisor.id],
  );
  const [error, setError] = useState<string | null>(null);
  const imputables = cuentas.filter((c) => c.imputable && c.activa);
  const asignar = async (categoria: string, cuentaId: string) => {
    setError(null);
    try {
      await api('PUT', '/contabilidad/categorias', {
        emisorId: emisor.id,
        categoria,
        cuentaId: cuentaId || null,
      });
      lista.recargar();
    } catch (e) {
      setError(mensajeDeError(e));
    }
  };
  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted-foreground">
        A qué cuenta va cada categoría de los gastos sin factura y de los recibidos. Sin cuenta, va
        a «Otros gastos». Un cambio se nota al volver a contabilizar el periodo.
      </p>
      <Aviso>{lista.error}</Aviso>
      <Aviso>{error}</Aviso>
      {lista.cargando && !lista.datos && <Cargando />}
      <ul className="grid gap-1">
        {(lista.datos ?? []).map((c) => (
          <li key={c.categoria} className="flex flex-wrap items-center gap-2 border-b py-1 text-sm">
            <span className="flex-1">
              {c.nombre}
              {c.usos > 0 && (
                <span className="text-xs text-muted-foreground"> · {c.usos} uso(s)</span>
              )}
            </span>
            <Selector
              aria-label={`Cuenta de ${c.nombre}`}
              className="w-auto"
              disabled={!modifica}
              value={c.cuenta?.id ?? ''}
              onChange={(e) => void asignar(c.categoria, e.target.value)}
            >
              <option value="">Otros gastos (por omisión)</option>
              {imputables.map((x) => (
                <option key={x.id} value={x.id}>
                  {modo === 'contador' ? `${x.codigo} ` : ''}
                  {x.nombre}
                </option>
              ))}
            </Selector>
          </li>
        ))}
      </ul>
    </div>
  );
}

function primeroDelMes(): string {
  return `${hoyChile().slice(0, 7)}-01`;
}

function Asientos({ cuentas }: { cuentas: CuentaContable[] }) {
  const { emisor } = useEmisor();
  const sesion = useSesion();
  const contabiliza = sesion.tiene('contabilidad:modificar');
  const manual = sesion.tiene('contabilidad:sensible');
  const [desde, setDesde] = useState(primeroDelMes());
  const [hasta, setHasta] = useState(hoyChile());
  const [origen, setOrigen] = useState<OrigenAsiento | ''>('');
  const [resultado, setResultado] = useState<ResultadoContabilizar | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [nuevo, setNuevo] = useState(false);
  const [viendo, setViendo] = useState<AsientoContable | null>(null);
  const [mas, setMas] = useState<AsientoContable[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const consulta = `/contabilidad/asientos?emisorId=${emisor.id}&desde=${desde}&hasta=${hasta}&limit=100${origen ? `&origen=${origen}` : ''}`;
  const lista = useCarga(async () => {
    const p = await get<Pagina<AsientoContable>>(consulta);
    setMas([]);
    setCursor(p.next_cursor);
    return p.data;
  }, [consulta]);
  const filas = [...(lista.datos ?? []), ...mas];
  const cargarMas = async () => {
    if (!cursor) return;
    const p = await get<Pagina<AsientoContable>>(`${consulta}&cursor=${cursor}`);
    setMas((m) => [...m, ...p.data]);
    setCursor(p.next_cursor);
  };
  const contabilizar = async () => {
    setOcupado(true);
    setError(null);
    setResultado(null);
    try {
      setResultado(
        await post<ResultadoContabilizar>('/contabilidad/contabilizar', {
          emisorId: emisor.id,
          desde,
          hasta,
        }),
      );
      lista.recargar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(false);
    }
  };
  const columnas: ColumnaTabla<AsientoContable>[] = [
    { clave: 'numero', titulo: 'N°', fija: true, numero: true, celda: (a) => a.numero },
    {
      clave: 'fecha',
      titulo: 'Fecha',
      celda: (a) => <span className="whitespace-nowrap">{fecha(a.fecha)}</span>,
    },
    {
      clave: 'glosa',
      titulo: 'Glosa',
      principal: true,
      celda: (a) => (
        <div className="grid">
          <span className={a.anuladoEn ? 'line-through text-muted-foreground' : undefined}>
            {a.glosa}
          </span>
          <span className="text-xs text-muted-foreground">
            {a.lineas.map((l) => l.cuenta.nombre).join(' · ')}
          </span>
        </div>
      ),
    },
    { clave: 'origen', titulo: 'Origen', celda: (a) => <Insignia>{ORIGENES[a.origen]}</Insignia> },
    { clave: 'monto', titulo: 'Monto', numero: true, celda: (a) => pesos(a.debe) },
  ];
  return (
    <div className="grid gap-4">
      <Aviso>{error}</Aviso>
      {resultado && (
        <Aviso tipo={resultado.errores.length ? 'alerta' : 'ok'}>
          {resultado.creados} asiento(s) nuevo(s), {resultado.rehechos} rehecho(s),{' '}
          {resultado.anulados} anulado(s) y {resultado.sinCambios} sin cambios.
          {resultado.errores.length > 0 &&
            ` No se pudieron: ${resultado.errores.slice(0, 5).join('; ')}`}
        </Aviso>
      )}
      <Aviso>{lista.error}</Aviso>
      {lista.cargando && !lista.datos && <Cargando />}
      <TablaDatos
        clave="contabilidad-asientos"
        columnas={columnas}
        filas={filas}
        idDe={(a) => a.id}
        etiquetaDe={(a) => `Asiento ${a.numero}`}
        alAbrirFila={(a) => setViendo(a)}
        cargando={lista.cargando}
        filtros={
          <>
            <label className="flex items-center gap-2 text-sm">
              Desde
              <Entrada
                type="date"
                className="w-auto"
                value={desde}
                onChange={(e) => setDesde(e.target.value)}
              />
            </label>
            <label className="flex items-center gap-2 text-sm">
              Hasta
              <Entrada
                type="date"
                className="w-auto"
                value={hasta}
                onChange={(e) => setHasta(e.target.value)}
              />
            </label>
            <Selector
              aria-label="Origen"
              className="w-auto"
              value={origen}
              onChange={(e) => setOrigen(e.target.value as OrigenAsiento | '')}
            >
              <option value="">Todo origen</option>
              {Object.entries(ORIGENES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Selector>
            <span className="ml-auto flex gap-2">
              {contabiliza && (
                <Boton
                  variante="primario"
                  disabled={ocupado || !desde || !hasta}
                  onClick={() => void contabilizar()}
                >
                  <Calculator aria-hidden />
                  {ocupado ? 'Contabilizando…' : 'Contabilizar el periodo'}
                </Boton>
              )}
              {manual && (
                <Boton onClick={() => setNuevo(true)}>
                  <Plus aria-hidden />
                  Asiento manual
                </Boton>
              )}
            </span>
          </>
        }
        vacio={
          lista.datos && (
            <EstadoVacio
              icono={BookOpenCheck}
              titulo="Sin asientos en estas fechas"
              descripcion="Contabilice el periodo para generar los asientos de lo registrado."
            />
          )
        }
        pie={
          cursor && (
            <Boton className="justify-self-start" onClick={() => void cargarMas()}>
              Cargar más
            </Boton>
          )
        }
      />
      {viendo && (
        <VerAsiento
          asiento={viendo}
          alCerrar={(cambio) => {
            setViendo(null);
            if (cambio) lista.recargar();
          }}
        />
      )}
      {nuevo && (
        <AsientoManual
          cuentas={cuentas.filter((c) => c.imputable && c.activa)}
          alCerrar={(creado) => {
            setNuevo(false);
            if (creado) lista.recargar();
          }}
        />
      )}
    </div>
  );
}

function VerAsiento({
  asiento: a,
  alCerrar,
}: {
  asiento: AsientoContable;
  alCerrar: (cambio?: boolean) => void;
}) {
  const anula = useSesion().tiene('contabilidad:sensible') && a.origen === 'manual' && !a.anuladoEn;
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const anular = async () => {
    setError(null);
    try {
      await post(`/contabilidad/asientos/${a.id}/anular`, { motivo: motivo.trim() });
      alCerrar(true);
    } catch (e) {
      setError(mensajeDeError(e));
    }
  };
  return (
    <Ventana
      abierta
      alCambiar={(x) => !x && alCerrar()}
      titulo={`Asiento ${a.numero} · ${fecha(a.fecha)}`}
      descripcion={`${ORIGENES[a.origen]} · ${a.glosa}`}
      ancho="lg"
      pie={
        <>
          <Boton onClick={() => alCerrar()}>Cerrar</Boton>
          {anula && (
            <Boton variante="peligro" disabled={!motivo.trim()} onClick={() => void anular()}>
              Anular
            </Boton>
          )}
        </>
      }
    >
      {a.anuladoEn && <Aviso tipo="alerta">Anulado: {a.anuladoMotivo}</Aviso>}
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-muted-foreground">
          <tr>
            <th className="py-1 font-medium">Cuenta</th>
            <th className="text-right font-medium">Debe</th>
            <th className="text-right font-medium">Haber</th>
          </tr>
        </thead>
        <tbody>
          {a.lineas.map((l) => (
            <tr key={l.id} className="border-t">
              <td className="py-1">
                <span className="font-mono text-xs">{l.cuenta.codigo}</span> {l.cuenta.nombre}
                {l.glosa && <span className="text-xs text-muted-foreground"> · {l.glosa}</span>}
              </td>
              <td className="text-right tabular-nums">{l.debe ? pesos(l.debe) : ''}</td>
              <td className="text-right tabular-nums">{l.haber ? pesos(l.haber) : ''}</td>
            </tr>
          ))}
          <tr className="border-t font-semibold">
            <td className="py-1">Total</td>
            <td className="text-right tabular-nums">{pesos(a.debe)}</td>
            <td className="text-right tabular-nums">{pesos(a.haber)}</td>
          </tr>
        </tbody>
      </table>
      {a.origen !== 'manual' && (
        <p className="text-xs text-muted-foreground">
          Asiento automático: se corrige en su documento, pago o gasto y se vuelve a contabilizar.
        </p>
      )}
      {anula && (
        <CampoFormulario etiqueta="Motivo para anular">
          {(p) => (
            <Entrada
              {...p}
              value={motivo}
              maxLength={300}
              onChange={(e) => setMotivo(e.target.value)}
            />
          )}
        </CampoFormulario>
      )}
      <Aviso>{error}</Aviso>
    </Ventana>
  );
}

interface LineaForm {
  cuentaId: string;
  debe: string;
  haber: string;
}

export function AsientoManual({
  cuentas,
  alCerrar,
  apertura = false,
}: {
  cuentas: CuentaContable[];
  alCerrar: (creado?: boolean) => void;
  /** Saldos iniciales de una empresa que empieza a llevar la contabilidad aquí. */
  apertura?: boolean;
}) {
  const { emisor } = useEmisor();
  const [dia, setDia] = useState(apertura ? `${hoyChile().slice(0, 4)}-01-01` : hoyChile());
  const [glosa, setGlosa] = useState(apertura ? 'Saldos iniciales' : '');
  const [lineas, setLineas] = useState<LineaForm[]>([
    { cuentaId: '', debe: '', haber: '' },
    { cuentaId: '', debe: '', haber: '' },
  ]);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const n = (t: string) => Number(t.replace(/\D/g, '')) || 0;
  const debe = lineas.reduce((s, l) => s + n(l.debe), 0);
  const haber = lineas.reduce((s, l) => s + n(l.haber), 0);
  const validas = lineas.filter((l) => l.cuentaId && n(l.debe) > 0 !== n(l.haber) > 0);
  const valido =
    glosa.trim() &&
    validas.length >= 2 &&
    validas.length === lineas.length &&
    debe === haber &&
    debe > 0;
  const cambiar = (i: number, campo: keyof LineaForm, valor: string) =>
    setLineas((ls) => ls.map((l, j) => (j === i ? { ...l, [campo]: valor } : l)));
  const guardar = async () => {
    setOcupado(true);
    setError(null);
    try {
      await post('/contabilidad/asientos', {
        emisorId: emisor.id,
        fecha: dia,
        glosa: glosa.trim(),
        apertura,
        lineas: lineas.map((l) => ({ cuentaId: l.cuentaId, debe: n(l.debe), haber: n(l.haber) })),
      });
      alCerrar(true);
    } catch (e) {
      setError(mensajeDeError(e));
      setOcupado(false);
    }
  };
  return (
    <Ventana
      abierta
      alCambiar={(a) => !a && alCerrar()}
      titulo={apertura ? 'Saldos de apertura' : 'Asiento manual'}
      descripcion={
        apertura
          ? 'El saldo de cada cuenta el día en que la empresa empieza a llevar la contabilidad aquí: deudores al debe y acreedores al haber. La diferencia suele ir a Capital o Resultados acumulados.'
          : 'Para ajustes del contador. Lo que sale de documentos, pagos y gastos se asienta solo.'
      }
      ancho="xl"
      pie={
        <>
          <Boton onClick={() => alCerrar()} disabled={ocupado}>
            Cancelar
          </Boton>
          <Boton variante="primario" disabled={!valido || ocupado} onClick={() => void guardar()}>
            Guardar
          </Boton>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-[auto_1fr]">
        <CampoFormulario etiqueta="Fecha">
          {(p) => (
            <Entrada {...p} type="date" value={dia} onChange={(e) => setDia(e.target.value)} />
          )}
        </CampoFormulario>
        <CampoFormulario etiqueta="Glosa">
          {(p) => (
            <Entrada
              {...p}
              value={glosa}
              maxLength={300}
              onChange={(e) => setGlosa(e.target.value)}
            />
          )}
        </CampoFormulario>
      </div>
      <div className="grid gap-2">
        {lineas.map((l, i) => (
          <div key={i} className="grid grid-cols-[1fr_8rem_8rem_auto] items-center gap-2">
            <Selector
              aria-label="Cuenta"
              value={l.cuentaId}
              onChange={(e) => cambiar(i, 'cuentaId', e.target.value)}
            >
              <option value="">Elegir cuenta</option>
              {cuentas.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.codigo} {c.nombre}
                </option>
              ))}
            </Selector>
            <Entrada
              aria-label="Debe"
              inputMode="numeric"
              placeholder="Debe"
              className="text-right tabular-nums"
              value={l.debe}
              onChange={(e) => cambiar(i, 'debe', e.target.value)}
            />
            <Entrada
              aria-label="Haber"
              inputMode="numeric"
              placeholder="Haber"
              className="text-right tabular-nums"
              value={l.haber}
              onChange={(e) => cambiar(i, 'haber', e.target.value)}
            />
            <Boton
              tamano="icono"
              variante="fantasma"
              aria-label="Quitar línea"
              disabled={lineas.length <= 2}
              onClick={() => setLineas((ls) => ls.filter((_, j) => j !== i))}
            >
              <Trash2 aria-hidden />
            </Boton>
          </div>
        ))}
        <div className="flex items-center gap-2 text-sm">
          <Boton
            tamano="chico"
            variante="fantasma"
            onClick={() => setLineas((ls) => [...ls, { cuentaId: '', debe: '', haber: '' }])}
          >
            <Plus aria-hidden />
            Agregar línea
          </Boton>
          <span className="ml-auto tabular-nums">
            Debe {pesos(debe)} · Haber {pesos(haber)}
          </span>
          {debe !== haber && <Insignia tono="alerta">Diferencia {pesos(debe - haber)}</Insignia>}
        </div>
      </div>
      <Aviso>{error}</Aviso>
    </Ventana>
  );
}
