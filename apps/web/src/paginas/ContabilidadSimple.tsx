import { Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { api, get, mensajeDeError, post } from '../api';
import { Aviso, Cargando } from '../componentes';
import { useCarga, useEmisor, useSesion } from '../hooks';
import type {
  ConfigContable,
  CuentaContable,
  ProveedorContable,
  RegimenTributario,
} from '../tipos';
import { Boton } from '../ui/boton';
import { CampoFormulario, Entrada, Selector } from '../ui/campo';
import { cn } from '../ui/cn';
import { Ventana } from '../ui/ventana';

/**
 * Capa simple del plan de cuentas (ADR-035): régimen tributario, vista sin códigos para
 * quien no sabe contabilidad y la cuenta de cada proveedor.
 */

export type ModoContable = 'simple' | 'contador';

export const REGIMENES: Record<RegimenTributario, string> = {
  semi_integrado: 'Semi integrado (14 A)',
  pro_pyme: 'Pro Pyme general (14 D N°3)',
  pro_pyme_transparente: 'Pro Pyme transparente (14 D N°8)',
};

const CLAVE_MODO = 'emite.contabilidad.modo';

/**
 * Vista de cada usuario en este navegador. Sin elección, la del contador para los regímenes con
 * contabilidad completa y la simple para la transparente o sin régimen indicado.
 */
export function useModoContable(regimen: RegimenTributario | null | undefined) {
  const [elegido, setElegido] = useState<ModoContable | null>(
    () => (localStorage.getItem(CLAVE_MODO) as ModoContable | null) ?? null,
  );
  const modo: ModoContable =
    elegido ?? (regimen === 'semi_integrado' || regimen === 'pro_pyme' ? 'contador' : 'simple');
  const cambiar = (m: ModoContable) => {
    localStorage.setItem(CLAVE_MODO, m);
    setElegido(m);
  };
  return [modo, cambiar] as const;
}

export function SelectorModo({
  modo,
  alCambiar,
}: {
  modo: ModoContable;
  alCambiar: (m: ModoContable) => void;
}) {
  return (
    <div role="radiogroup" aria-label="Vista" className="ml-auto flex items-center gap-1 text-sm">
      {(
        [
          ['simple', 'Simple'],
          ['contador', 'Contador'],
        ] as const
      ).map(([m, texto]) => (
        <button
          key={m}
          role="radio"
          aria-checked={modo === m}
          onClick={() => alCambiar(m)}
          className={cn(
            'rounded-md border px-2 py-1',
            modo === m ? 'border-primary text-foreground' : 'text-muted-foreground',
          )}
        >
          {texto}
        </button>
      ))}
    </div>
  );
}

/** Régimen tributario de la empresa: decide si se ofrece la DJ 1847 y la vista por omisión. */
export function Regimen({
  config,
  alCambiar,
}: {
  config: ConfigContable | undefined;
  alCambiar: () => void;
}) {
  const { emisor } = useEmisor();
  const modifica = useSesion().tiene('contabilidad:modificar');
  const [error, setError] = useState<string | null>(null);
  const guardar = async (regimen: string) => {
    setError(null);
    try {
      await api('PUT', '/contabilidad/config', { emisorId: emisor.id, regimen: regimen || null });
      alCambiar();
    } catch (e) {
      setError(mensajeDeError(e));
    }
  };
  if (!config) return null;
  return (
    <div className="grid gap-1 text-sm">
      <label className="flex flex-wrap items-center gap-2">
        <span>Régimen tributario</span>
        <Selector
          className="w-auto"
          disabled={!modifica}
          value={config.regimen ?? ''}
          onChange={(e) => void guardar(e.target.value)}
        >
          <option value="">Sin indicar</option>
          {Object.entries(REGIMENES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Selector>
      </label>
      <p className="text-muted-foreground">
        {config.regimen === 'semi_integrado'
          ? 'La empresa presenta la DJ 1847 cada año: el plan ya trae los códigos que pide el SII.'
          : config.regimen
            ? 'Este régimen no presenta la DJ 1847; los códigos SII quedan listos por si cambia.'
            : 'Si no lo sabe, aparece en el sitio del SII, en los datos de la empresa.'}
      </p>
      <Aviso>{error}</Aviso>
    </div>
  );
}

/**
 * Plan en modo simple: las cuentas por grupo, con su nombre y sin códigos. Agregar una cuenta pide
 * sólo el nombre; el código, la clase y el código SII salen del grupo.
 */
export function PlanSimple({
  cuentas,
  alCambiar,
}: {
  cuentas: CuentaContable[];
  alCambiar: () => void;
}) {
  const sesion = useSesion();
  const crea = sesion.tiene('contabilidad:crear');
  const modifica = sesion.tiene('contabilidad:modificar');
  const [agregando, setAgregando] = useState<CuentaContable | null>(null);
  const [renombrando, setRenombrando] = useState<CuentaContable | null>(null);
  const activas = cuentas.filter((c) => c.activa);
  const grupos = activas.filter((c) => c.nivel === 1);
  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">
        Las cuentas ordenan sus movimientos. Puede cambiarles el nombre y agregar las suyas en el
        grupo que corresponda; los códigos del SII se completan solos.
      </p>
      <div className="grid gap-4 md:grid-cols-2">
        {grupos.map((g) => (
          <section key={g.id} className="grid content-start gap-1 rounded-lg border p-3">
            <h3 className="text-sm font-semibold">{g.nombre}</h3>
            <ul className="grid gap-0.5 text-sm">
              {activas
                .filter((c) => c.codigo.startsWith(`${g.codigo}.`))
                .map((c) => (
                  <li
                    key={c.id}
                    className="flex items-center gap-2"
                    style={{ paddingLeft: `${(c.nivel - 2) * 1}rem` }}
                  >
                    <span className={cn('flex-1', !c.imputable && 'font-medium')}>{c.nombre}</span>
                    {modifica && (
                      <button
                        className="text-muted-foreground hover:text-foreground"
                        aria-label={`Cambiar el nombre de ${c.nombre}`}
                        onClick={() => setRenombrando(c)}
                      >
                        <Pencil className="size-3.5" aria-hidden />
                      </button>
                    )}
                    {crea && !c.imputable && (
                      <button
                        className="text-muted-foreground hover:text-foreground"
                        aria-label={`Agregar una cuenta en ${c.nombre}`}
                        onClick={() => setAgregando(c)}
                      >
                        <Plus className="size-3.5" aria-hidden />
                      </button>
                    )}
                  </li>
                ))}
            </ul>
          </section>
        ))}
      </div>
      {agregando && (
        <FormNombre
          titulo={`Nueva cuenta en ${agregando.nombre}`}
          inicial=""
          guardar={(nombre, emisorId) =>
            post('/contabilidad/cuentas', { emisorId, madre: agregando.codigo, nombre })
          }
          alCerrar={(ok) => {
            setAgregando(null);
            if (ok) alCambiar();
          }}
        />
      )}
      {renombrando && (
        <FormNombre
          titulo="Cambiar el nombre"
          inicial={renombrando.nombre}
          ayuda={
            renombrando.nombreOficial && renombrando.nombreOficial !== renombrando.nombre
              ? `En el plan base se llama «${renombrando.nombreOficial}»`
              : undefined
          }
          guardar={(nombre) => api('PATCH', `/contabilidad/cuentas/${renombrando.id}`, { nombre })}
          alCerrar={(ok) => {
            setRenombrando(null);
            if (ok) alCambiar();
          }}
        />
      )}
    </div>
  );
}

function FormNombre({
  titulo,
  inicial,
  ayuda,
  guardar,
  alCerrar,
}: {
  titulo: string;
  inicial: string;
  ayuda?: string;
  guardar: (nombre: string, emisorId: string) => Promise<unknown>;
  alCerrar: (ok?: boolean) => void;
}) {
  const { emisor } = useEmisor();
  const [nombre, setNombre] = useState(inicial);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const enviar = async () => {
    setOcupado(true);
    setError(null);
    try {
      await guardar(nombre.trim(), emisor.id);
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
      titulo={titulo}
      pie={
        <>
          <Boton onClick={() => alCerrar()} disabled={ocupado}>
            Cancelar
          </Boton>
          <Boton
            variante="primario"
            disabled={!nombre.trim() || ocupado}
            onClick={() => void enviar()}
          >
            Guardar
          </Boton>
        </>
      }
    >
      <CampoFormulario etiqueta="Nombre" ayuda={ayuda}>
        {(p) => (
          <Entrada
            {...p}
            value={nombre}
            maxLength={120}
            autoFocus
            onChange={(e) => setNombre(e.target.value)}
          />
        )}
      </CampoFormulario>
      <Aviso>{error}</Aviso>
    </Ventana>
  );
}

/** Cuenta de las compras de cada proveedor que no traen categoría de gasto. */
export function Proveedores({ cuentas, modo }: { cuentas: CuentaContable[]; modo: ModoContable }) {
  const { emisor } = useEmisor();
  const modifica = useSesion().tiene('contabilidad:modificar');
  const lista = useCarga(
    () => get<ProveedorContable[]>(`/contabilidad/proveedores?emisorId=${emisor.id}`),
    [emisor.id],
  );
  const [error, setError] = useState<string | null>(null);
  const imputables = cuentas.filter((c) => c.imputable && c.activa);
  const asignar = async (rut: string, cuentaId: string) => {
    setError(null);
    try {
      await api('PUT', '/contabilidad/proveedores', {
        emisorId: emisor.id,
        rut,
        cuentaId: cuentaId || null,
      });
      lista.recargar();
    } catch (e) {
      setError(mensajeDeError(e));
    }
  };
  return (
    <div className="grid gap-3">
      <h3 className="text-sm font-semibold">Proveedores</h3>
      <p className="text-sm text-muted-foreground">
        Si una factura recibida no tiene categoría, va a la cuenta de su proveedor; sin cuenta, a
        «Compras». Un cambio se nota al volver a contabilizar el periodo.
      </p>
      <Aviso>{lista.error}</Aviso>
      <Aviso>{error}</Aviso>
      {lista.cargando && !lista.datos && <Cargando />}
      {lista.datos?.length === 0 && (
        <p className="text-sm text-muted-foreground">Todavía no hay compras recibidas.</p>
      )}
      <ul className="grid gap-1">
        {(lista.datos ?? []).map((p) => (
          <li key={p.rut} className="flex flex-wrap items-center gap-2 border-b py-1 text-sm">
            <span className="flex-1">
              {p.nombre}
              <span className="text-xs text-muted-foreground">
                {' '}
                · {p.rut}
                {p.documentos > 0 ? ` · ${p.documentos} documento(s)` : ''}
              </span>
            </span>
            <Selector
              aria-label={`Cuenta de ${p.nombre}`}
              className="w-auto"
              disabled={!modifica}
              value={p.cuenta?.id ?? ''}
              onChange={(e) => void asignar(p.rut, e.target.value)}
            >
              <option value="">Compras (por omisión)</option>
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
