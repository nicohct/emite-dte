import { Download, Pencil, Plus, Receipt, Repeat, Trash2, Upload } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, get, mensajeDeError, post } from '../api';
import { Aviso, Cargando, ImportadorCsv } from '../componentes';
import { fecha, hoyChile, pesos } from '../formato';
import { useCarga, useEmisor, useSesion } from '../hooks';
import type { CategoriaGasto, CuentaTesoreria, Gasto, PaginaGastos } from '../tipos';
import { Boton } from '../ui/boton';
import { CabeceraPagina } from '../ui/cabecera';
import { CampoFormulario, Entrada, Selector } from '../ui/campo';
import { Insignia } from '../ui/insignia';
import { TablaDatos, type ColumnaTabla } from '../ui/tabla-datos';
import { EstadoVacio } from '../ui/vacio';
import { Ventana } from '../ui/ventana';

const claseSelect = 'h-9 rounded-md border border-input bg-background px-2 text-sm';

/**
 * Gastos generales sin DTE: arriendo, sueldos, honorarios, comisiones y todo lo
 * que no llega como factura electrónica. Con la cuenta de donde salió, descuentan de su saldo; los
 * recurrentes entran en la proyección de caja.
 */
export function Gastos() {
  const { emisor } = useEmisor();
  const sesion = useSesion();
  const crea = sesion.tiene('finanzas:crear');
  const modifica = sesion.tiene('finanzas:modificar');
  const [q, setQ] = useState('');
  const [categoria, setCategoria] = useState('');
  const [cuentaId, setCuentaId] = useState('');
  const [recurrente, setRecurrente] = useState('');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [mas, setMas] = useState<Gasto[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [editando, setEditando] = useState<Gasto | 'nuevo' | null>(null);
  const [borrando, setBorrando] = useState<Gasto | null>(null);
  const [importando, setImportando] = useState(false);

  const filtros = new URLSearchParams({ emisorId: emisor.id });
  if (q.trim()) filtros.set('q', q.trim());
  if (categoria) filtros.set('categoria', categoria);
  if (cuentaId) filtros.set('cuentaId', cuentaId);
  if (recurrente) filtros.set('recurrente', recurrente);
  if (desde) filtros.set('desde', desde);
  if (hasta) filtros.set('hasta', hasta);
  const consulta = filtros.toString();

  const categorias = useCarga(
    () => get<CategoriaGasto[]>(`/gastos/categorias?emisorId=${emisor.id}`),
    [emisor.id],
  );
  const cuentas = useCarga(
    () => get<CuentaTesoreria[]>(`/tesoreria/cuentas?emisorId=${emisor.id}`),
    [emisor.id],
  );
  const lista = useCarga(async () => {
    const p = await get<PaginaGastos>(`/gastos?${consulta}&limit=50`);
    setMas([]);
    setCursor(p.next_cursor);
    return p;
  }, [consulta]);
  const filas = [...(lista.datos?.data ?? []), ...mas];
  const cargarMas = async () => {
    if (!cursor) return;
    const p = await get<PaginaGastos>(`/gastos?${consulta}&limit=50&cursor=${cursor}`);
    setMas((m) => [...m, ...p.data]);
    setCursor(p.next_cursor);
  };
  const recargar = () => {
    lista.recargar();
    categorias.recargar();
  };

  const columnas: ColumnaTabla<Gasto>[] = [
    {
      clave: 'fecha',
      titulo: 'Fecha',
      fija: true,
      celda: (g) => <span className="whitespace-nowrap">{fecha(g.fecha)}</span>,
    },
    {
      clave: 'descripcion',
      titulo: 'Gasto',
      principal: true,
      celda: (g) => (
        <div className="grid">
          <span className="flex items-center gap-1">
            {g.descripcion}
            {g.recurrente && (
              <Repeat aria-label="Se repite cada mes" className="size-3.5 text-muted-foreground" />
            )}
          </span>
          {(g.proveedor || g.documento) && (
            <span className="text-xs text-muted-foreground">
              {[g.proveedor, g.documento].filter(Boolean).join(' · ')}
            </span>
          )}
        </div>
      ),
    },
    {
      clave: 'categoria',
      titulo: 'Categoría',
      celda: (g) => (g.categoria ? <Insignia>{g.categoria}</Insignia> : null),
    },
    {
      clave: 'cuenta',
      titulo: 'Pagado desde',
      celda: (g) => g.cuenta?.nombre ?? <span className="text-muted-foreground">Sin cuenta</span>,
    },
    {
      clave: 'monto',
      titulo: 'Monto',
      numero: true,
      celda: (g) => (
        <div className="grid">
          <span>{pesos(g.monto)}</span>
          {g.moneda !== 'CLP' && (
            <span className="text-xs text-muted-foreground">
              {g.moneda} {g.montoMoneda}
            </span>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="ui mx-auto grid w-full max-w-6xl gap-4">
      <CabeceraPagina
        titulo="Gastos"
        descripcion="Lo que se paga sin factura electrónica: arriendo, sueldos, honorarios, comisiones del banco, cuentas del extranjero. Con la cuenta de donde salió, se descuenta de su saldo; los que se repiten cada mes entran en la proyección de caja."
        acciones={
          <>
            <Boton asChild>
              <Link to="/tesoreria">Cuentas</Link>
            </Boton>
            {crea && (
              <Boton onClick={() => setImportando(true)}>
                <Upload aria-hidden />
                Importar CSV
              </Boton>
            )}
            <Boton asChild>
              <a href={`/api/v1/gastos/exportar?${consulta}`} download="gastos.csv">
                <Download aria-hidden />
                Exportar CSV
              </a>
            </Boton>
            {crea && (
              <Boton variante="primario" onClick={() => setEditando('nuevo')}>
                <Plus aria-hidden />
                Nuevo gasto
              </Boton>
            )}
          </>
        }
      />
      {lista.datos && lista.datos.totales.gastos > 0 && (
        <div className="rounded-lg border bg-card px-4 py-2 text-sm">
          <strong>{lista.datos.totales.gastos}</strong>{' '}
          {lista.datos.totales.gastos === 1 ? 'gasto' : 'gastos'} con estos filtros · Total{' '}
          <strong>{pesos(lista.datos.totales.monto)}</strong>
        </div>
      )}
      <Aviso>{lista.error}</Aviso>
      {lista.cargando && !lista.datos && <Cargando />}
      <TablaDatos
        clave="gastos"
        columnas={columnas}
        filas={filas}
        idDe={(g) => g.id}
        etiquetaDe={(g) => g.descripcion}
        alAbrirFila={modifica ? (g) => setEditando(g) : undefined}
        accionesFila={(g) =>
          modifica
            ? [
                { texto: 'Editar', icono: Pencil, alElegir: () => setEditando(g) },
                { texto: 'Borrar', icono: Trash2, peligro: true, alElegir: () => setBorrando(g) },
              ]
            : []
        }
        cargando={lista.cargando}
        filtros={
          <>
            <Entrada
              type="search"
              aria-label="Buscar"
              placeholder="Buscar descripción, proveedor o documento"
              className="w-64"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <select
              aria-label="Categoría"
              className={claseSelect}
              value={categoria}
              onChange={(e) => setCategoria(e.target.value)}
            >
              <option value="">Toda categoría</option>
              {(categorias.datos ?? [])
                .filter((c) => c.gastos > 0)
                .map((c) => (
                  <option key={c.categoria} value={c.categoria}>
                    {c.categoria}
                  </option>
                ))}
            </select>
            <select
              aria-label="Cuenta"
              className={claseSelect}
              value={cuentaId}
              onChange={(e) => setCuentaId(e.target.value)}
            >
              <option value="">Toda cuenta</option>
              {(cuentas.datos ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
            <select
              aria-label="Recurrente"
              className={claseSelect}
              value={recurrente}
              onChange={(e) => setRecurrente(e.target.value)}
            >
              <option value="">Recurrentes y no</option>
              <option value="si">Sólo recurrentes</option>
              <option value="no">Sólo no recurrentes</option>
            </select>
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
          </>
        }
        vacio={
          lista.datos && (
            <EstadoVacio
              icono={Receipt}
              titulo="No hay gastos con estos filtros"
              descripcion="Registre aquí lo que se paga sin factura electrónica, uno a uno o desde una planilla CSV."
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
      {importando && (
        <Ventana
          abierta
          alCambiar={(v) => !v && setImportando(false)}
          titulo="Gastos desde CSV"
          ancho="lg"
        >
          <ImportadorCsv
            ruta="/gastos/importar"
            alTerminar={recargar}
            resumen={(r) => `${r.creadas} ${r.creadas === 1 ? 'gasto' : 'gastos'}`}
            ayuda={
              <>
                Columnas <code>fecha</code> (DD-MM-AAAA o AAAA-MM-DD), <code>descripcion</code> y{' '}
                <code>monto</code> en pesos. Opcionales: <code>categoria</code>,{' '}
                <code>proveedor</code>, <code>documento</code>, <code>cuenta</code> (el nombre de
                una cuenta activa), <code>recurrente</code> (sí o no) y <code>notas</code>. Cada
                fila crea un gasto nuevo, así que importar dos veces el mismo archivo lo duplica:
                simule primero.
              </>
            }
          />
        </Ventana>
      )}
      {editando && (
        <FormGasto
          gasto={editando === 'nuevo' ? null : editando}
          categorias={(categorias.datos ?? []).map((c) => c.categoria)}
          cuentas={(cuentas.datos ?? []).filter(
            (c) => c.activa || (editando !== 'nuevo' && c.id === editando.cuentaId),
          )}
          alCerrar={(guardado) => {
            setEditando(null);
            if (guardado) recargar();
          }}
        />
      )}
      {borrando && (
        <BorrarGasto
          gasto={borrando}
          alCerrar={(borrado) => {
            setBorrando(null);
            if (borrado) recargar();
          }}
        />
      )}
    </div>
  );
}

function FormGasto({
  gasto,
  categorias,
  cuentas,
  alCerrar,
}: {
  gasto: Gasto | null;
  categorias: string[];
  cuentas: CuentaTesoreria[];
  alCerrar: (guardado?: boolean) => void;
}) {
  const { emisor } = useEmisor();
  const [dia, setDia] = useState(gasto?.fecha.slice(0, 10) ?? hoyChile());
  const [descripcion, setDescripcion] = useState(gasto?.descripcion ?? '');
  const [categoria, setCategoria] = useState(gasto?.categoria ?? '');
  const [proveedor, setProveedor] = useState(gasto?.proveedor ?? '');
  const [documento, setDocumento] = useState(gasto?.documento ?? '');
  const [moneda, setMoneda] = useState(gasto?.moneda ?? 'CLP');
  const [monto, setMonto] = useState(gasto ? String(gasto.montoMoneda) : '');
  const [tipoCambio, setTipoCambio] = useState(gasto?.tipoCambio ? String(gasto.tipoCambio) : '');
  const [cuentaId, setCuentaId] = useState(gasto?.cuentaId ?? '');
  const [recurrente, setRecurrente] = useState(gasto?.recurrente ?? false);
  const [notas, setNotas] = useState(gasto?.notas ?? '');
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const enPesos = moneda === 'CLP';
  const numeroDe = (t: string) => Number(t.replace(/\./g, '').replace(',', '.'));
  const montoNumero = numeroDe(monto);
  const cambioNumero = numeroDe(tipoCambio);
  const valido =
    dia &&
    descripcion.trim() &&
    montoNumero > 0 &&
    /^[A-Z]{3}$/.test(moneda) &&
    (enPesos || cambioNumero > 0);

  const guardar = async () => {
    setOcupado(true);
    setError(null);
    const datos = {
      fecha: dia,
      descripcion: descripcion.trim(),
      moneda,
      montoMoneda: montoNumero,
      ...(enPesos ? {} : { tipoCambio: cambioNumero }),
      recurrente,
    };
    try {
      if (gasto) {
        await api('PATCH', `/gastos/${gasto.id}`, {
          ...datos,
          categoria: categoria.trim(),
          proveedor: proveedor.trim(),
          documento: documento.trim(),
          notas: notas.trim(),
          cuentaId: cuentaId || null,
        });
      } else {
        await post('/gastos', {
          ...datos,
          emisorId: emisor.id,
          ...(categoria.trim() ? { categoria: categoria.trim() } : {}),
          ...(proveedor.trim() ? { proveedor: proveedor.trim() } : {}),
          ...(documento.trim() ? { documento: documento.trim() } : {}),
          ...(notas.trim() ? { notas: notas.trim() } : {}),
          ...(cuentaId ? { cuentaId } : {}),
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
      titulo={gasto ? 'Editar gasto' : 'Nuevo gasto'}
      ancho="lg"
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
        <CampoFormulario etiqueta="Descripción" className="sm:col-span-2">
          {(p) => (
            <Entrada
              {...p}
              value={descripcion}
              maxLength={200}
              placeholder="Arriendo bodega diciembre"
              onChange={(e) => setDescripcion(e.target.value)}
            />
          )}
        </CampoFormulario>
        <CampoFormulario etiqueta="Fecha">
          {(p) => (
            <Entrada {...p} type="date" value={dia} onChange={(e) => setDia(e.target.value)} />
          )}
        </CampoFormulario>
        <CampoFormulario etiqueta="Categoría" ayuda="Elija una o escriba otra">
          {(p) => (
            <>
              <Entrada
                {...p}
                list="categorias-gasto"
                value={categoria}
                maxLength={60}
                onChange={(e) => setCategoria(e.target.value)}
              />
              <datalist id="categorias-gasto">
                {categorias.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </>
          )}
        </CampoFormulario>
        <CampoFormulario etiqueta="Monto">
          {(p) => (
            <Entrada
              {...p}
              inputMode="decimal"
              className="text-right tabular-nums"
              value={monto}
              onChange={(e) => setMonto(e.target.value)}
            />
          )}
        </CampoFormulario>
        <CampoFormulario etiqueta="Moneda">
          {(p) => (
            <Selector {...p} value={moneda} onChange={(e) => setMoneda(e.target.value)}>
              {[
                'CLP',
                'USD',
                'EUR',
                'CNY',
                ...(gasto && !['CLP', 'USD', 'EUR', 'CNY'].includes(gasto.moneda)
                  ? [gasto.moneda]
                  : []),
              ].map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </Selector>
          )}
        </CampoFormulario>
        {!enPesos && (
          <CampoFormulario etiqueta="Tipo de cambio" ayuda="Pesos por unidad de la moneda">
            {(p) => (
              <Entrada
                {...p}
                inputMode="decimal"
                className="text-right tabular-nums"
                value={tipoCambio}
                onChange={(e) => setTipoCambio(e.target.value)}
              />
            )}
          </CampoFormulario>
        )}
        <CampoFormulario etiqueta="Pagado desde" ayuda="Se descuenta del saldo de esa cuenta">
          {(p) => (
            <Selector {...p} value={cuentaId} onChange={(e) => setCuentaId(e.target.value)}>
              <option value="">Sin cuenta</option>
              {cuentas.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </Selector>
          )}
        </CampoFormulario>
        <CampoFormulario etiqueta="Proveedor">
          {(p) => (
            <Entrada
              {...p}
              value={proveedor}
              maxLength={120}
              onChange={(e) => setProveedor(e.target.value)}
            />
          )}
        </CampoFormulario>
        <CampoFormulario etiqueta="Documento" ayuda="Boleta de honorarios, liquidación, recibo">
          {(p) => (
            <Entrada
              {...p}
              value={documento}
              maxLength={60}
              onChange={(e) => setDocumento(e.target.value)}
            />
          )}
        </CampoFormulario>
        <CampoFormulario etiqueta="Notas" className="sm:col-span-2">
          {(p) => (
            <Entrada
              {...p}
              value={notas}
              maxLength={1000}
              onChange={(e) => setNotas(e.target.value)}
            />
          )}
        </CampoFormulario>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-4 accent-primary"
          checked={recurrente}
          onChange={(e) => setRecurrente(e.target.checked)}
        />
        Se repite cada mes (entra en la proyección de caja)
      </label>
      <Aviso>{error}</Aviso>
    </Ventana>
  );
}

function BorrarGasto({ gasto, alCerrar }: { gasto: Gasto; alCerrar: (borrado?: boolean) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const borrar = async () => {
    setOcupado(true);
    setError(null);
    try {
      await api('DELETE', `/gastos/${gasto.id}`);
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
      titulo="¿Borrar este gasto?"
      descripcion={`${gasto.descripcion} · ${fecha(gasto.fecha)} · ${pesos(gasto.monto)}`}
      pie={
        <>
          <Boton onClick={() => alCerrar()} disabled={ocupado}>
            Cancelar
          </Boton>
          <Boton variante="peligro" disabled={ocupado} onClick={() => void borrar()}>
            {ocupado ? 'Borrando…' : 'Borrar'}
          </Boton>
        </>
      }
    >
      <p className="text-sm text-muted-foreground">
        Si estaba asignado a una carpeta de importación, primero hay que quitarlo de ella. El cambio
        queda en el registro de cambios.
      </p>
      <Aviso>{error}</Aviso>
    </Ventana>
  );
}
