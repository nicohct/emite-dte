import { Landmark, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, get, mensajeDeError, post } from '../api';
import { Aviso, Cargando } from '../componentes';
import { fecha, hoyChile, pesos } from '../formato';
import { useCarga, useEmisor, useSesion } from '../hooks';
import type { CuentaTesoreria } from '../tipos';
import { Boton } from '../ui/boton';
import { CabeceraPagina } from '../ui/cabecera';
import { CampoFormulario, Entrada, Selector } from '../ui/campo';
import { Insignia } from '../ui/insignia';
import { TablaDatos, type ColumnaTabla } from '../ui/tabla-datos';
import { EstadoVacio } from '../ui/vacio';
import { Ventana } from '../ui/ventana';

const TIPOS: Record<CuentaTesoreria['tipo'], string> = {
  banco: 'Cuenta bancaria',
  caja: 'Caja',
  otra: 'Otra',
};

/** Cuentas de tesorería: caja y bancos, con su saldo según lo registrado. */
export function Tesoreria() {
  const { emisor } = useEmisor();
  const sesion = useSesion();
  const crea = sesion.tiene('finanzas:crear');
  const modifica = sesion.tiene('finanzas:modificar');
  const lista = useCarga(
    () => get<CuentaTesoreria[]>(`/tesoreria/cuentas?emisorId=${emisor.id}`),
    [emisor.id],
  );
  const [editando, setEditando] = useState<CuentaTesoreria | 'nueva' | null>(null);
  const filas = lista.datos ?? [];
  const total = filas.filter((c) => c.activa).reduce((s, c) => s + c.saldo, 0);

  const columnas: ColumnaTabla<CuentaTesoreria>[] = [
    {
      clave: 'nombre',
      titulo: 'Cuenta',
      principal: true,
      celda: (c) => (
        <div className="grid">
          <span>{c.nombre}</span>
          <span className="text-xs text-muted-foreground">
            {[TIPOS[c.tipo], c.banco, c.numero].filter(Boolean).join(' · ')}
          </span>
        </div>
      ),
    },
    {
      clave: 'inicial',
      titulo: 'Saldo inicial',
      numero: true,
      celda: (c) => (
        <div className="grid">
          <span>{pesos(c.saldoInicial)}</span>
          <span className="text-xs text-muted-foreground">al {fecha(c.saldoInicialFecha)}</span>
        </div>
      ),
    },
    { clave: 'cobrado', titulo: 'Entró', numero: true, celda: (c) => pesos(c.cobrado) },
    {
      clave: 'pagado',
      titulo: 'Salió',
      numero: true,
      celda: (c) => (
        <div className="grid">
          <span>{pesos(c.pagado + c.gastado)}</span>
          {c.gastado > 0 && (
            <span className="text-xs text-muted-foreground">{pesos(c.gastado)} en gastos</span>
          )}
        </div>
      ),
    },
    {
      clave: 'traspasos',
      titulo: 'Traspasos',
      numero: true,
      oculta: true,
      celda: (c) => (c.traspasado ? pesos(c.traspasado) : ''),
    },
    {
      clave: 'saldo',
      titulo: 'Saldo',
      numero: true,
      fija: true,
      celda: (c) => (
        <strong className={c.saldo < 0 ? 'text-destructive' : undefined}>{pesos(c.saldo)}</strong>
      ),
    },
    {
      clave: 'estado',
      titulo: 'Estado',
      celda: (c) => (
        <Insignia tono={c.activa ? 'exito' : 'neutro'}>{c.activa ? 'Activa' : 'Inactiva'}</Insignia>
      ),
    },
  ];

  return (
    <div className="ui mx-auto grid w-full max-w-5xl gap-4">
      <CabeceraPagina
        titulo="Cuentas"
        descripcion="Caja y cuentas bancarias. El saldo es el inicial más lo cobrado, menos lo pagado y los gastos sin factura que se registraron en cada cuenta desde la fecha del saldo inicial; cuadrarlo con la cartola del banco viene con la conciliación."
        acciones={
          <>
            <Boton asChild>
              <Link to="/cobros-pagos">Cobros y pagos</Link>
            </Boton>
            {crea && (
              <Boton variante="primario" onClick={() => setEditando('nueva')}>
                <Plus aria-hidden />
                Nueva cuenta
              </Boton>
            )}
          </>
        }
      />
      {filas.length > 0 && (
        <div className="rounded-lg border bg-card px-4 py-2 text-sm">
          Saldo de las cuentas activas: <strong>{pesos(total)}</strong>
        </div>
      )}
      <Aviso>{lista.error}</Aviso>
      {lista.cargando && !lista.datos && <Cargando />}
      <TablaDatos
        clave="tesoreria"
        columnas={columnas}
        filas={filas}
        idDe={(c) => c.id}
        etiquetaDe={(c) => c.nombre}
        alAbrirFila={modifica ? (c) => setEditando(c) : undefined}
        claseFila={(c) => (c.activa ? undefined : 'text-muted-foreground')}
        accionesFila={(c) =>
          modifica ? [{ texto: 'Editar', icono: Pencil, alElegir: () => setEditando(c) }] : []
        }
        cargando={lista.cargando}
        vacio={
          lista.datos && (
            <EstadoVacio
              icono={Landmark}
              titulo="Aún no hay cuentas"
              descripcion="Cree la caja y cada cuenta bancaria con su saldo a una fecha, para que cada cobro y pago diga de dónde salió o adónde llegó."
            />
          )
        }
      />
      {editando && (
        <FormCuenta
          cuenta={editando === 'nueva' ? null : editando}
          alCerrar={(guardada) => {
            setEditando(null);
            if (guardada) lista.recargar();
          }}
        />
      )}
    </div>
  );
}

function FormCuenta({
  cuenta,
  alCerrar,
}: {
  cuenta: CuentaTesoreria | null;
  alCerrar: (guardada?: boolean) => void;
}) {
  const { emisor } = useEmisor();
  const [nombre, setNombre] = useState(cuenta?.nombre ?? '');
  const [tipo, setTipo] = useState<CuentaTesoreria['tipo']>(cuenta?.tipo ?? 'banco');
  const [banco, setBanco] = useState(cuenta?.banco ?? '');
  const [numero, setNumero] = useState(cuenta?.numero ?? '');
  const [saldo, setSaldo] = useState(String(cuenta?.saldoInicial ?? 0));
  const [desde, setDesde] = useState(cuenta?.saldoInicialFecha ?? hoyChile());
  const [activa, setActiva] = useState(cuenta?.activa ?? true);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const saldoNumero = Number(saldo.replace(/[^\d-]/g, ''));
  const valido = nombre.trim() && Number.isFinite(saldoNumero) && desde;

  const guardar = async () => {
    setOcupado(true);
    setError(null);
    const datos = {
      nombre: nombre.trim(),
      tipo,
      saldoInicial: saldoNumero,
      saldoInicialFecha: desde,
    };
    try {
      if (cuenta) {
        await api('PATCH', `/tesoreria/cuentas/${cuenta.id}`, {
          ...datos,
          banco: banco.trim() || null,
          numero: numero.trim() || null,
          activa,
        });
      } else {
        await post('/tesoreria/cuentas', {
          ...datos,
          emisorId: emisor.id,
          ...(banco.trim() ? { banco: banco.trim() } : {}),
          ...(numero.trim() ? { numero: numero.trim() } : {}),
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
      titulo={cuenta ? `Editar ${cuenta.nombre}` : 'Nueva cuenta'}
      pie={
        <>
          <Boton onClick={() => alCerrar()} disabled={ocupado}>
            Cancelar
          </Boton>
          <Boton variante="primario" disabled={!valido || ocupado} onClick={() => void guardar()}>
            {ocupado ? 'Guardando…' : 'Guardar'}
          </Boton>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <CampoFormulario
          etiqueta="Nombre"
          ayuda="Cómo la reconoce: «Banco Estado corriente», «Caja»"
        >
          {(p) => (
            <Entrada
              {...p}
              value={nombre}
              maxLength={60}
              onChange={(e) => setNombre(e.target.value)}
            />
          )}
        </CampoFormulario>
        <CampoFormulario etiqueta="Tipo">
          {(p) => (
            <Selector
              {...p}
              value={tipo}
              onChange={(e) => setTipo(e.target.value as CuentaTesoreria['tipo'])}
            >
              {Object.entries(TIPOS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Selector>
          )}
        </CampoFormulario>
        {tipo === 'banco' && (
          <>
            <CampoFormulario etiqueta="Banco">
              {(p) => (
                <Entrada
                  {...p}
                  value={banco}
                  maxLength={60}
                  onChange={(e) => setBanco(e.target.value)}
                />
              )}
            </CampoFormulario>
            <CampoFormulario etiqueta="N° de cuenta" ayuda="Sólo para reconocerla">
              {(p) => (
                <Entrada
                  {...p}
                  value={numero}
                  maxLength={30}
                  onChange={(e) => setNumero(e.target.value)}
                />
              )}
            </CampoFormulario>
          </>
        )}
        <CampoFormulario etiqueta="Saldo inicial">
          {(p) => (
            <Entrada
              {...p}
              inputMode="numeric"
              className="text-right tabular-nums"
              value={saldo}
              onChange={(e) => setSaldo(e.target.value)}
            />
          )}
        </CampoFormulario>
        <CampoFormulario etiqueta="Al día" ayuda="Cuenta lo cobrado y pagado desde esta fecha">
          {(p) => (
            <Entrada {...p} type="date" value={desde} onChange={(e) => setDesde(e.target.value)} />
          )}
        </CampoFormulario>
      </div>
      {cuenta && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={activa}
            onChange={(e) => setActiva(e.target.checked)}
          />
          Activa (una inactiva no recibe pagos nuevos y su saldo no suma)
        </label>
      )}
      <Aviso>{error}</Aviso>
    </Ventana>
  );
}
