import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, get, mensajeDeError, patch, post } from '../api';
import { Aviso, Cargando, Campo, Modal } from '../componentes';
import { leerNumero } from '../emision/modelo';
import { fecha, hoyChile, monto, numero, pesos, TIPO_CORTO } from '../formato';
import { useCarga, useDiferido, useEmisor, useSesion } from '../hooks';
import type {
  GastoImportacion,
  Importacion,
  ImportacionListado,
  MetodoProrrateo,
  OrdenCompraListado,
  Pagina,
  Recibido,
} from '../tipos';
import { EstadoOc } from './OrdenesCompra';
import { useConfirmar } from '../ui/confirmacion';

const METODOS: Record<MetodoProrrateo, string> = {
  fob: 'Por valor FOB',
  peso: 'Por peso',
  cantidad: 'Por cantidad',
  directo: 'Directo a una línea',
};

const ORIGENES: Record<GastoImportacion['origen'], string> = {
  recibido: 'Recibidos',
  gasto: 'Sin DTE',
  din: 'DIN',
};

/** Costo por unidad: a peso si es entero, con decimales si no. */
const costo = (n: number): string =>
  Number.isInteger(n) ? pesos(n) : `$${n.toLocaleString('es-CL', { maximumFractionDigits: 2 })}`;

const texto = (n: number | null | undefined) => (n ? String(n).replace('.', ',') : '');

function EstadoImportacion({ estado }: { estado: 'abierta' | 'cerrada' }) {
  return (
    <span className={`insignia ${estado === 'cerrada' ? 'verde' : 'azul'}`}>
      {estado === 'cerrada' ? 'Costeada' : 'Abierta'}
    </span>
  );
}

export function Importaciones() {
  const { emisor } = useEmisor();
  const emite = useSesion().tiene('compras:modificar');
  const navegar = useNavigate();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const diferido = useDiferido(q);
  const estado = params.get('estado') ?? '';
  const [error, setError] = useState<string | null>(null);
  const lista = useCarga(
    () =>
      get<ImportacionListado[]>(
        `/importaciones?emisorId=${emisor.id}` +
          (estado ? `&estado=${estado}` : '') +
          (diferido ? `&q=${encodeURIComponent(diferido)}` : ''),
      ),
    [emisor.id, estado, diferido],
  );

  const nueva = async () => {
    setError(null);
    try {
      const i = await post<Importacion>('/importaciones', { emisorId: emisor.id });
      navegar(`/importaciones/${i.id}`);
    } catch (e) {
      setError(mensajeDeError(e));
    }
  };

  return (
    <div className="pila ancha">
      <div className="titulo">
        <h1>Importaciones</h1>
        <div className="acciones">
          <a
            className="boton"
            href={
              `/api/v1/importaciones/exportar?emisorId=${emisor.id}` +
              (estado ? `&estado=${estado}` : '') +
              (diferido ? `&q=${encodeURIComponent(diferido)}` : '')
            }
            download="importaciones.csv"
          >
            Exportar CSV
          </a>
          {emite && (
            <button className="primario" onClick={() => void nueva()}>
              + Nueva importación
            </button>
          )}
        </div>
      </div>
      <p className="tenue">
        Cada carpeta junta las órdenes de compra a un proveedor del extranjero, la DIN y los gastos
        (flete, seguro, agente, derechos). Al cerrarla, el costo final de cada producto pasa al
        inventario; el IVA de la DIN es crédito fiscal y no se suma al costo.
      </p>
      <div className="filtros">
        <input
          type="search"
          placeholder="Número, nombre o DIN…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select
          value={estado}
          aria-label="Estado"
          onChange={(e) => {
            const n = new URLSearchParams(params);
            if (e.target.value) n.set('estado', e.target.value);
            else n.delete('estado');
            setParams(n, { replace: true });
          }}
        >
          <option value="">Todas</option>
          <option value="abierta">Abiertas</option>
          <option value="cerrada">Costeadas</option>
        </select>
      </div>
      <Aviso>{error ?? lista.error}</Aviso>
      {lista.cargando && !lista.datos && <Cargando />}
      <div className="tabla-desplazable">
        <table>
          <thead>
            <tr>
              <th className="num">N°</th>
              <th>Nombre</th>
              <th>Órdenes</th>
              <th>DIN</th>
              <th className="num">Gastos</th>
              <th>Estado</th>
            </tr>
          </thead>
          <tbody>
            {(lista.datos ?? []).map((i) => (
              <tr key={i.id} className="clicable" onClick={() => navegar(`/importaciones/${i.id}`)}>
                <td className="num">{i.numero}</td>
                <td>{i.nombre ?? <span className="tenue">Sin nombre</span>}</td>
                <td>
                  {i.ordenes.map((o) => `OC ${o.numero}`).join(', ')}
                  {i.ordenes[0] && <div className="tenue">{i.ordenes[0].proveedor}</div>}
                </td>
                <td>
                  {i.dinNumero ?? ''}
                  {i.dinFecha && <div className="tenue">{fecha(i.dinFecha)}</div>}
                </td>
                <td className="num">{pesos(i.totalGastos)}</td>
                <td>
                  <EstadoImportacion estado={i.estado} />
                </td>
              </tr>
            ))}
            {lista.datos && lista.datos.length === 0 && (
              <tr>
                <td colSpan={6} className="tenue">
                  Sin importaciones{q ? ' que coincidan' : ''}.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function ImportacionDetalle() {
  const confirmar = useConfirmar();
  const { id } = useParams<{ id: string }>();
  const emite = useSesion().tiene('compras:modificar');
  // Cerrar el costeo es «compras:sensible» (la API lo rechaza sin él).
  const cierra = useSesion().tiene('compras:sensible');
  const navegar = useNavigate();
  const carga = useCarga(() => get<Importacion>(`/importaciones/${id}`), [id]);
  const [datos, setDatos] = useState<Importacion | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [modal, setModal] = useState<'orden' | 'gasto' | null>(null);
  const imp = datos ?? carga.datos;

  const accion = async (fn: () => Promise<Importacion | void>) => {
    setOcupado(true);
    setError(null);
    try {
      const r = await fn();
      if (r) setDatos(r);
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(false);
    }
  };

  if (carga.error) return <Aviso>{carga.error}</Aviso>;
  if (!imp) return <Cargando />;
  const abierta = imp.estado === 'abierta' && emite;
  const lineas = imp.ordenes.flatMap((o) => o.items.map((i) => ({ ...i, numeroOrden: o.numero })));

  return (
    <div className="pila ancha">
      <p>
        <Link to="/importaciones">← Importaciones</Link>
      </p>
      <div className="titulo">
        <h1>
          Importación {imp.numero}
          {imp.nombre ? ` · ${imp.nombre}` : ''} <EstadoImportacion estado={imp.estado} />
        </h1>
        {emite && (
          <div className="acciones">
            {imp.estado === 'abierta' ? (
              <>
                <button
                  disabled={ocupado}
                  onClick={async () => {
                    if (
                      !(await confirmar({
                        titulo: '¿Borrar la carpeta de importación?',
                        descripcion: 'Sus órdenes de compra quedan libres.',
                        confirmar: 'Borrar',
                        peligro: true,
                      }))
                    )
                      return;
                    void accion(async () => {
                      await api('DELETE', `/importaciones/${imp.id}`);
                      navegar('/importaciones');
                    });
                  }}
                >
                  Borrar
                </button>
                {cierra && (
                  <button
                    className="primario"
                    disabled={ocupado || !imp.costeo || !!imp.errorCosteo}
                    title={imp.errorCosteo?.message}
                    onClick={async () => {
                      if (
                        !(await confirmar({
                          titulo: '¿Cerrar el costeo?',
                          descripcion: 'Carga el costo final al inventario. Se puede reabrir.',
                          confirmar: 'Cerrar costeo',
                        }))
                      )
                        return;
                      void accion(() => post<Importacion>(`/importaciones/${imp.id}/cerrar`));
                    }}
                  >
                    Cerrar costeo
                  </button>
                )}
              </>
            ) : (
              <button
                disabled={ocupado}
                onClick={async () => {
                  if (
                    !(await confirmar({
                      titulo: '¿Reabrir el costeo?',
                      descripcion: 'Revierte los ajustes de costo del inventario.',
                      confirmar: 'Reabrir',
                    }))
                  )
                    return;
                  void accion(() => post<Importacion>(`/importaciones/${imp.id}/reabrir`));
                }}
              >
                Reabrir
              </button>
            )}
          </div>
        )}
      </div>
      <Aviso>{error}</Aviso>

      <DatosDin imp={imp} editable={abierta} alGuardar={setDatos} />

      <div className="tarjeta">
        <div className="titulo">
          <h2>Órdenes de compra</h2>
          {abierta && <button onClick={() => setModal('orden')}>+ Agregar OC</button>}
        </div>
        {imp.ordenes.length === 0 ? (
          <p className="tenue">
            Agrega las órdenes de compra al proveedor del extranjero que llegan en este embarque.
          </p>
        ) : (
          <Pesos
            imp={imp}
            editable={abierta}
            alGuardar={setDatos}
            alQuitar={(ocId) =>
              void accion(() =>
                api<Importacion>('DELETE', `/importaciones/${imp.id}/ordenes/${ocId}`),
              )
            }
          />
        )}
      </div>

      <div className="tarjeta">
        <div className="titulo">
          <h2>Gastos</h2>
          {abierta && <button onClick={() => setModal('gasto')}>+ Agregar gasto</button>}
        </div>
        <div className="tabla-desplazable">
          <table>
            <thead>
              <tr>
                <th>Concepto</th>
                <th>Origen</th>
                <th>Reparto</th>
                <th className="num">Monto</th>
                {abierta && <th />}
              </tr>
            </thead>
            <tbody>
              {imp.gastos.map((g) => (
                <tr key={g.id}>
                  <td>
                    {g.concepto}
                    {g.recibido && (
                      <div className="tenue">
                        <Link to={`/recibidos?id=${g.recibido.id}`}>
                          {TIPO_CORTO[g.recibido.tipoDte] ?? `Tipo ${g.recibido.tipoDte}`}{' '}
                          {g.recibido.folio}
                        </Link>{' '}
                        · {fecha(g.recibido.fechaEmision)}
                      </div>
                    )}
                    {g.gasto && (
                      <div className="tenue">
                        {[g.gasto.proveedor, g.gasto.documento, fecha(g.gasto.fecha)]
                          .filter(Boolean)
                          .join(' · ')}
                        {g.gasto.moneda !== 'CLP' &&
                          ` · ${monto(g.gasto.montoMoneda, g.gasto.moneda)} a ${numero(g.gasto.tipoCambio ?? 0)}`}
                      </div>
                    )}
                  </td>
                  <td>{ORIGENES[g.origen]}</td>
                  <td>
                    {METODOS[g.metodo]}
                    {g.metodo === 'directo' && (
                      <div className="tenue">
                        {lineas.find((l) => l.id === g.ordenCompraItemId)?.nombre}
                      </div>
                    )}
                  </td>
                  <td className="num">{pesos(g.monto)}</td>
                  {abierta && (
                    <td>
                      <button
                        className="enlace"
                        disabled={ocupado}
                        onClick={() =>
                          void accion(() =>
                            api<Importacion>('DELETE', `/importaciones/${imp.id}/gastos/${g.id}`),
                          )
                        }
                      >
                        Quitar
                      </button>
                    </td>
                  )}
                </tr>
              ))}
              {imp.gastos.length === 0 && (
                <tr>
                  <td colSpan={5} className="tenue">
                    Sin gastos: flete, seguro, agente de aduana, derechos de la DIN, almacenaje…
                  </td>
                </tr>
              )}
            </tbody>
            {imp.gastos.length > 0 && (
              <tfoot>
                <tr>
                  <td colSpan={3}>Total</td>
                  <td className="num">{pesos(imp.gastos.reduce((s, g) => s + g.monto, 0))}</td>
                  {abierta && <td />}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      <div className="tarjeta">
        <h2>Costeo{imp.estado === 'abierta' ? ' (provisional)' : ''}</h2>
        {imp.errorCosteo && <Aviso tipo="info">{imp.errorCosteo.message}</Aviso>}
        {imp.costeo && (
          <div className="tabla-desplazable">
            <table>
              <thead>
                <tr>
                  <th>Producto</th>
                  <th className="num">Cantidad</th>
                  <th className="num">FOB en pesos</th>
                  <th className="num">Gastos</th>
                  <th className="num">Costo total</th>
                  <th className="num">Costo unit.</th>
                  {imp.estado === 'cerrada' && <th className="num">Ajuste al stock</th>}
                </tr>
              </thead>
              <tbody>
                {imp.costeo.map((l) => (
                  <tr key={l.ordenCompraItemId}>
                    <td>
                      {l.productoId ? (
                        <Link to={`/inventario/${l.productoId}`}>{l.nombre}</Link>
                      ) : (
                        l.nombre
                      )}
                      <div className="tenue">
                        OC {l.numeroOrden}
                        {l.codigo ? ` · ${l.codigo}` : ''}
                      </div>
                    </td>
                    <td className="num">{numero(l.cantidad)}</td>
                    <td className="num">{pesos(l.fob)}</td>
                    <td className="num">{pesos(l.gastos)}</td>
                    <td className="num">{pesos(l.total)}</td>
                    <td className="num">
                      <strong>{costo(l.costoUnitario)}</strong>
                    </td>
                    {imp.estado === 'cerrada' && (
                      <td className="num">
                        {l.ajuste === null ? (
                          <span className="tenue">Sin inventario</span>
                        ) : (
                          `${l.ajuste > 0 ? '+' : ''}${pesos(l.ajuste)}`
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modal === 'orden' && (
        <Modal titulo="Agregar orden de compra" alCerrar={() => setModal(null)} ancho={620}>
          <AgregarOrden
            imp={imp}
            alAgregar={(r) => {
              setDatos(r);
              setModal(null);
            }}
          />
        </Modal>
      )}
      {modal === 'gasto' && (
        <Modal titulo="Agregar gasto" alCerrar={() => setModal(null)} ancho={620}>
          <AgregarGasto
            imp={imp}
            lineas={lineas.filter((l) => l.productoId)}
            alAgregar={(r) => {
              setDatos(r);
              setModal(null);
            }}
          />
        </Modal>
      )}
    </div>
  );
}

function DatosDin({
  imp,
  editable,
  alGuardar,
}: {
  imp: Importacion;
  editable: boolean;
  alGuardar: (i: Importacion) => void;
}) {
  const inicial = () => ({
    nombre: imp.nombre ?? '',
    tipoCambio: texto(imp.tipoCambio),
    dinNumero: imp.dinNumero ?? '',
    dinFecha: imp.dinFecha ? imp.dinFecha.slice(0, 10) : '',
    dinIva: imp.dinIva === null ? '' : String(imp.dinIva),
    notas: imp.notas ?? '',
  });
  const [d, setD] = useState(inicial);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const cambiar = (p: Partial<typeof d>) => setD((x) => ({ ...x, ...p }));
  const cambio = leerNumero(d.tipoCambio);
  const iva = leerNumero(d.dinIva);

  const guardar = async () => {
    setGuardando(true);
    setError(null);
    try {
      alGuardar(
        await patch<Importacion>(`/importaciones/${imp.id}`, {
          nombre: d.nombre.trim() || null,
          tipoCambio: Number.isFinite(cambio) && cambio > 0 ? cambio : null,
          dinNumero: d.dinNumero.trim() || null,
          dinFecha: d.dinFecha || null,
          dinIva: Number.isFinite(iva) ? Math.round(iva) : null,
          notas: d.notas.trim() || null,
        }),
      );
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setGuardando(false);
    }
  };

  const r = imp.registroDin;
  return (
    <div className="tarjeta">
      <h2>Datos y DIN</h2>
      <div className="fila">
        <Campo etiqueta="Nombre" ancho="medio" ayuda="Embarque, contenedor, temporada">
          <input
            value={d.nombre}
            maxLength={120}
            disabled={!editable}
            onChange={(e) => cambiar({ nombre: e.target.value })}
          />
        </Campo>
        <Campo
          etiqueta={`Pesos por ${imp.moneda}`}
          ancho="corto"
          ayuda="El de la DIN: valoriza el FOB"
        >
          <input
            className="num"
            inputMode="decimal"
            value={d.tipoCambio}
            disabled={!editable || imp.moneda === 'CLP'}
            onChange={(e) => cambiar({ tipoCambio: e.target.value })}
          />
        </Campo>
      </div>
      <div className="fila">
        <Campo etiqueta="N° de DIN" ancho="corto">
          <input
            value={d.dinNumero}
            maxLength={30}
            disabled={!editable}
            onChange={(e) => cambiar({ dinNumero: e.target.value })}
          />
        </Campo>
        <Campo etiqueta="Fecha de la DIN" ancho="corto">
          <input
            type="date"
            value={d.dinFecha}
            disabled={!editable}
            onChange={(e) => cambiar({ dinFecha: e.target.value })}
          />
        </Campo>
        <Campo etiqueta="IVA de la DIN" ancho="corto" ayuda="Crédito fiscal, no es costo">
          <input
            className="num"
            inputMode="numeric"
            value={d.dinIva}
            disabled={!editable}
            onChange={(e) => cambiar({ dinIva: e.target.value })}
          />
        </Campo>
      </div>
      <Campo etiqueta="Notas">
        <textarea
          rows={2}
          value={d.notas}
          maxLength={2000}
          disabled={!editable}
          onChange={(e) => cambiar({ notas: e.target.value })}
        />
      </Campo>
      {imp.dinNumero &&
        (r ? (
          <p className={r.iva === imp.dinIva ? 'tenue' : ''}>
            En el Registro de compras ({r.periodo}): DIN del {fecha(r.fechaEmision)} con IVA{' '}
            {pesos(r.iva)}
            {imp.dinIva !== null && r.iva !== imp.dinIva && (
              <span className="insignia amarillo">distinto del anotado aquí</span>
            )}
          </p>
        ) : (
          <p className="tenue">
            La DIN {imp.dinNumero} aún no figura en el Registro de compras (tipo 914): carga el CSV
            del mes en <Link to="/registro">Registro de compras y ventas</Link>.
          </p>
        ))}
      <Aviso>{error}</Aviso>
      {editable && (
        <div className="acciones">
          <button disabled={guardando} onClick={() => void guardar()}>
            {guardando ? 'Guardando…' : 'Guardar datos'}
          </button>
        </div>
      )}
    </div>
  );
}

function Pesos({
  imp,
  editable,
  alGuardar,
  alQuitar,
}: {
  imp: Importacion;
  editable: boolean;
  alGuardar: (i: Importacion) => void;
  alQuitar: (ordenCompraId: string) => void;
}) {
  const [kg, setKg] = useState<Record<string, string>>(() =>
    Object.fromEntries(imp.ordenes.flatMap((o) => o.items.map((i) => [i.id, texto(i.pesoKg)]))),
  );
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const cambiados = imp.ordenes
    .flatMap((o) => o.items)
    .filter((i) => (kg[i.id] ?? '') !== texto(i.pesoKg));

  const guardar = async () => {
    setGuardando(true);
    setError(null);
    try {
      alGuardar(
        await post<Importacion>(`/importaciones/${imp.id}/pesos`, {
          lineas: cambiados.map((i) => {
            const v = leerNumero(kg[i.id] ?? '');
            return { ordenCompraItemId: i.id, pesoKg: Number.isFinite(v) && v > 0 ? v : null };
          }),
        }),
      );
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <>
      {imp.ordenes.map((o) => (
        <div key={o.id} className="pila">
          <div className="fila">
            <strong>
              <Link to={`/ordenes-compra/${o.id}`}>OC {o.numero}</Link>
            </strong>
            <span>{o.proveedor}</span>
            <EstadoOc estado={o.estado} />
            <span className="tenue">{monto(o.montoTotal, o.moneda)}</span>
            {editable && (
              <button className="enlace" onClick={() => alQuitar(o.id)}>
                Quitar de la carpeta
              </button>
            )}
          </div>
          <div className="tabla-desplazable">
            <table>
              <thead>
                <tr>
                  <th>Línea</th>
                  <th className="num">Pedido</th>
                  <th className="num">Llegó</th>
                  <th className="num">Valor</th>
                  <th className="num">Peso kg</th>
                </tr>
              </thead>
              <tbody>
                {o.items.map((i) => (
                  <tr key={i.id}>
                    <td>
                      {i.nombre}
                      {!i.productoId && <span className="insignia gris">sin producto</span>}
                    </td>
                    <td className="num">{numero(i.cantidad)}</td>
                    <td className="num">{numero(i.cantidadRecibida)}</td>
                    <td className="num">{monto(i.monto, o.moneda)}</td>
                    <td className="num">
                      {editable && i.productoId ? (
                        <input
                          className="num corto"
                          inputMode="decimal"
                          aria-label={`Peso de ${i.nombre}`}
                          value={kg[i.id] ?? ''}
                          onChange={(e) => setKg((x) => ({ ...x, [i.id]: e.target.value }))}
                        />
                      ) : i.pesoKg ? (
                        numero(i.pesoKg)
                      ) : (
                        ''
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
      <p className="tenue">
        Las líneas sin producto (embalaje, flete del proveedor) se reparten como un gasto más, por
        FOB. El peso sólo hace falta si algún gasto se reparte por peso.
      </p>
      <Aviso>{error}</Aviso>
      {editable && cambiados.length > 0 && (
        <div className="acciones">
          <button disabled={guardando} onClick={() => void guardar()}>
            {guardando ? 'Guardando…' : 'Guardar pesos'}
          </button>
        </div>
      )}
    </>
  );
}

function AgregarOrden({
  imp,
  alAgregar,
}: {
  imp: Importacion;
  alAgregar: (i: Importacion) => void;
}) {
  const { emisor } = useEmisor();
  const [error, setError] = useState<string | null>(null);
  const moneda = imp.ordenes.length > 0 ? imp.moneda : '';
  const candidatas = useCarga(
    () =>
      get<Pagina<OrdenCompraListado>>(
        `/ordenes-compra?emisorId=${emisor.id}&limit=100` +
          `&estado=borrador,enviada,confirmada,recibida_parcial,recibida,cerrada` +
          (moneda ? `&moneda=${moneda}` : ''),
      ).then((p) => p.data.filter((o) => !o.importacionId && o.moneda !== 'CLP')),
    [emisor.id, moneda],
  );

  const elegir = async (ordenCompraId: string) => {
    setError(null);
    try {
      alAgregar(await post<Importacion>(`/importaciones/${imp.id}/ordenes`, { ordenCompraId }));
    } catch (e) {
      setError(mensajeDeError(e));
    }
  };

  return (
    <div className="pila">
      <p className="tenue">
        Órdenes en moneda extranjera que no están en otra carpeta
        {moneda ? `, en ${moneda} como esta` : ''}.
      </p>
      <Aviso>{error ?? candidatas.error}</Aviso>
      {candidatas.cargando && <Cargando />}
      {candidatas.datos && candidatas.datos.length === 0 && (
        <p className="tenue">No hay órdenes disponibles.</p>
      )}
      {candidatas.datos && candidatas.datos.length > 0 && (
        <table>
          <tbody>
            {candidatas.datos.map((o) => (
              <tr key={o.id} className="clicable" onClick={() => void elegir(o.id)}>
                <td className="num">OC {o.numero}</td>
                <td>{fecha(o.fechaEmision)}</td>
                <td>{o.proveedorSnapshot.razonSocial}</td>
                <td className="num">{monto(o.montoTotal, o.moneda)}</td>
                <td>
                  <EstadoOc estado={o.estado} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function AgregarGasto({
  imp,
  lineas,
  alAgregar,
}: {
  imp: Importacion;
  lineas: Array<{ id: string; nombre: string; numeroOrden: number }>;
  alAgregar: (i: Importacion) => void;
}) {
  const { emisor } = useEmisor();
  const [origen, setOrigen] = useState<GastoImportacion['origen']>('gasto');
  const [metodo, setMetodo] = useState<MetodoProrrateo>('fob');
  const [lineaId, setLineaId] = useState('');
  const [concepto, setConcepto] = useState('');
  const [montoTexto, setMontoTexto] = useState('');
  const [g, setG] = useState({
    fecha: hoyChile(),
    proveedor: '',
    documento: '',
    moneda: imp.moneda,
    montoMoneda: '',
    tipoCambio: texto(imp.tipoCambio),
  });
  const [buscar, setBuscar] = useState('');
  const diferido = useDiferido(buscar);
  const [recibido, setRecibido] = useState<Recibido | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const recibidos = useCarga(
    () =>
      origen === 'recibido'
        ? get<Pagina<Recibido>>(
            `/recibidos?emisorId=${emisor.id}&limit=15` +
              (diferido ? `&q=${encodeURIComponent(diferido)}` : ''),
          ).then((p) => p.data)
        : Promise.resolve([] as Recibido[]),
    [origen, diferido, emisor.id],
  );
  const montoPesos = leerNumero(montoTexto);
  const enMoneda = leerNumero(g.montoMoneda);
  const cambio = leerNumero(g.tipoCambio);
  const extranjera = g.moneda !== 'CLP';

  const valido =
    (metodo !== 'directo' || lineaId) &&
    (origen === 'din'
      ? concepto.trim() && montoPesos > 0
      : origen === 'recibido'
        ? !!recibido
        : concepto.trim() && enMoneda > 0 && (!extranjera || cambio > 0));

  const guardar = async () => {
    setGuardando(true);
    setError(null);
    try {
      alAgregar(
        await post<Importacion>(`/importaciones/${imp.id}/gastos`, {
          origen,
          metodo,
          ...(metodo === 'directo' ? { ordenCompraItemId: lineaId } : {}),
          ...(concepto.trim() ? { concepto: concepto.trim() } : {}),
          ...(montoPesos > 0 ? { monto: Math.round(montoPesos) } : {}),
          ...(origen === 'recibido' ? { recibidoId: recibido!.id } : {}),
          ...(origen === 'gasto'
            ? {
                gasto: {
                  fecha: g.fecha,
                  descripcion: concepto.trim(),
                  ...(g.proveedor.trim() ? { proveedor: g.proveedor.trim() } : {}),
                  ...(g.documento.trim() ? { documento: g.documento.trim() } : {}),
                  moneda: g.moneda,
                  montoMoneda: enMoneda,
                  ...(extranjera ? { tipoCambio: cambio } : {}),
                },
              }
            : {}),
        }),
      );
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="pila">
      <div className="segmentos" role="radiogroup" aria-label="Origen del gasto">
        {(['gasto', 'recibido', 'din'] as const).map((o) => (
          <button key={o} className={origen === o ? 'activo' : ''} onClick={() => setOrigen(o)}>
            {o === 'gasto'
              ? 'Sin DTE'
              : o === 'recibido'
                ? 'Factura en Recibidos'
                : 'Cargo de la DIN'}
          </button>
        ))}
      </div>

      {origen === 'recibido' ? (
        <>
          <input
            type="search"
            placeholder="Proveedor, RUT o folio…"
            value={buscar}
            onChange={(e) => setBuscar(e.target.value)}
          />
          <div className="tabla-desplazable">
            <table>
              <tbody>
                {(recibidos.datos ?? []).map((r) => (
                  <tr
                    key={r.id}
                    className={`clicable ${recibido?.id === r.id ? 'seleccionada' : ''}`}
                    onClick={() => setRecibido(r)}
                  >
                    <td>{recibido?.id === r.id ? '●' : ''}</td>
                    <td>
                      {TIPO_CORTO[r.tipoDte] ?? r.tipoDte} {r.folio}
                    </td>
                    <td>{r.razonSocialEmisor}</td>
                    <td>{fecha(r.fechaEmision)}</td>
                    <td className="num">{pesos(r.montoNeto + r.montoExento)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Campo
            etiqueta="Monto al costo (opcional)"
            ancho="corto"
            ayuda="Vacío: el neto y exento que queda por asignar; el IVA no es costo"
          >
            <input
              className="num"
              inputMode="numeric"
              value={montoTexto}
              onChange={(e) => setMontoTexto(e.target.value)}
            />
          </Campo>
        </>
      ) : (
        <Campo
          etiqueta={origen === 'din' ? 'Concepto' : 'Descripción'}
          ayuda={
            origen === 'din'
              ? 'Derechos ad valorem, tasa de despacho…'
              : 'Flete internacional, seguro…'
          }
        >
          <input value={concepto} maxLength={120} onChange={(e) => setConcepto(e.target.value)} />
        </Campo>
      )}

      {origen === 'din' && (
        <Campo etiqueta="Monto en pesos" ancho="corto">
          <input
            className="num"
            inputMode="numeric"
            value={montoTexto}
            onChange={(e) => setMontoTexto(e.target.value)}
          />
        </Campo>
      )}

      {origen === 'gasto' && (
        <>
          <div className="fila">
            <Campo etiqueta="Fecha" ancho="corto">
              <input
                type="date"
                value={g.fecha}
                onChange={(e) => setG({ ...g, fecha: e.target.value })}
              />
            </Campo>
            <Campo etiqueta="Proveedor" ancho="medio">
              <input
                value={g.proveedor}
                maxLength={120}
                onChange={(e) => setG({ ...g, proveedor: e.target.value })}
              />
            </Campo>
            <Campo etiqueta="Documento" ancho="corto">
              <input
                value={g.documento}
                maxLength={60}
                onChange={(e) => setG({ ...g, documento: e.target.value })}
              />
            </Campo>
          </div>
          <div className="fila">
            <Campo etiqueta="Moneda" ancho="corto">
              <select value={g.moneda} onChange={(e) => setG({ ...g, moneda: e.target.value })}>
                {[...new Set(['CLP', imp.moneda, 'USD', 'EUR'])].map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </Campo>
            <Campo etiqueta="Monto" ancho="corto">
              <input
                className="num"
                inputMode="decimal"
                value={g.montoMoneda}
                onChange={(e) => setG({ ...g, montoMoneda: e.target.value })}
              />
            </Campo>
            {extranjera && (
              <Campo
                etiqueta={`Pesos por ${g.moneda}`}
                ancho="corto"
                ayuda={
                  enMoneda > 0 && cambio > 0
                    ? `= ${pesos(Math.round(enMoneda * cambio))}`
                    : undefined
                }
              >
                <input
                  className="num"
                  inputMode="decimal"
                  value={g.tipoCambio}
                  onChange={(e) => setG({ ...g, tipoCambio: e.target.value })}
                />
              </Campo>
            )}
          </div>
        </>
      )}

      <div className="fila">
        <Campo etiqueta="Reparto" ancho="medio">
          <select value={metodo} onChange={(e) => setMetodo(e.target.value as MetodoProrrateo)}>
            {Object.entries(METODOS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Campo>
        {metodo === 'directo' && (
          <Campo etiqueta="Línea" ancho="medio">
            <select value={lineaId} onChange={(e) => setLineaId(e.target.value)}>
              <option value="">Elegir…</option>
              {lineas.map((l) => (
                <option key={l.id} value={l.id}>
                  OC {l.numeroOrden} · {l.nombre}
                </option>
              ))}
            </select>
          </Campo>
        )}
      </div>
      <Aviso>{error}</Aviso>
      <div className="acciones">
        <button className="primario" disabled={guardando || !valido} onClick={() => void guardar()}>
          {guardando ? 'Guardando…' : 'Agregar'}
        </button>
      </div>
    </div>
  );
}
