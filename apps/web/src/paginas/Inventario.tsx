import { Boxes, Download, ShoppingCart, Upload } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { get, mensajeDeError, post } from '../api';
import { Aviso, Cargando, Campo, ImportadorCsv, Modal } from '../componentes';
import { leerNumero } from '../emision/modelo';
import { fecha, hoyChile, monto, numero, pesos, TIPO_CORTO } from '../formato';
import { useCarga, useDiferido, useEmisor, useSesion } from '../hooks';
import type {
  FichaInventario,
  ListadoInventario,
  MovimientoInventario,
  SaldoInventario,
  TipoMovimientoInventario,
} from '../tipos';
import { Boton } from '../ui/boton';
import { CabeceraPagina } from '../ui/cabecera';
import { Entrada } from '../ui/campo';
import { Insignia } from '../ui/insignia';
import { TablaDatos, type ColumnaTabla } from '../ui/tabla-datos';
import { EstadoVacio } from '../ui/vacio';

type Orden = 'nombre' | 'codigo' | 'stock' | 'costo' | 'valor';

const ESTADOS: Record<string, string> = {
  todos: 'Todos',
  con_stock: 'Con stock',
  sin_stock: 'Sin stock',
  negativo: 'Stock negativo',
};

const TIPOS: Record<TipoMovimientoInventario, string> = {
  stock_inicial: 'Stock inicial',
  entrada_compra: 'Compra',
  salida_venta: 'Venta',
  ajuste: 'Ajuste',
  reverso: 'Reverso',
  ajuste_costo: 'Costo final de importación',
  devolucion_venta: 'Devolución (nota de crédito)',
};

/** Costo por unidad: a peso si es entero, con decimales si no. */
const costo = (n: number): string =>
  Number.isInteger(n) ? pesos(n) : `$${n.toLocaleString('es-CL', { maximumFractionDigits: 2 })}`;

export function Inventario() {
  const { emisor } = useEmisor();
  const navegar = useNavigate();
  const [params, setParams] = useSearchParams();
  const filtro = (k: string) => params.get(k) ?? '';
  const poner = (k: string, v: string) => {
    const n = new URLSearchParams(params);
    if (v) n.set(k, v);
    else n.delete(k);
    setParams(n, { replace: true });
  };
  const [q, setQ] = useState(filtro('q'));
  const diferido = useDiferido(q);
  const orden = (filtro('orden') || 'nombre') as Orden;
  const direccion = filtro('direccion') || 'asc';
  const consulta =
    `emisorId=${emisor.id}&orden=${orden}&direccion=${direccion}` +
    `&estado=${filtro('estado') || 'todos'}&activo=${filtro('inactivos') ? 'todos' : 'true'}` +
    (diferido ? `&q=${encodeURIComponent(diferido)}` : '');
  const lista = useCarga(() => get<ListadoInventario>(`/inventario?${consulta}`), [consulta]);
  const cargaStock = useSesion().tiene('inventario:sensible');
  const [importando, setImportando] = useState(false);
  const filas = lista.datos?.data ?? [];

  const ordenarPor = (columna: string) => {
    const n = new URLSearchParams(params);
    if (orden === columna) n.set('direccion', direccion === 'asc' ? 'desc' : 'asc');
    else {
      n.set('orden', columna);
      n.set('direccion', columna === 'nombre' || columna === 'codigo' ? 'asc' : 'desc');
    }
    setParams(n, { replace: true });
  };
  type Fila = ListadoInventario['data'][number];
  const columnas: ColumnaTabla<Fila>[] = [
    {
      clave: 'codigo',
      titulo: 'Código',
      orden: 'codigo',
      fija: true,
      celda: (p) => <span className="font-mono">{p.codigo}</span>,
    },
    {
      clave: 'nombre',
      titulo: 'Producto',
      orden: 'nombre',
      principal: true,
      celda: (p) => p.nombre,
    },
    {
      clave: 'stock',
      titulo: 'Stock',
      orden: 'stock',
      numero: true,
      fija: true,
      celda: (p) => (
        <span className={p.stock < 0 ? 'font-medium text-destructive' : undefined}>
          {numero(p.stock)}
        </span>
      ),
    },
    { clave: 'unidad', titulo: 'Unidad', celda: (p) => p.unidad },
    {
      clave: 'costo',
      titulo: 'Costo prom.',
      orden: 'costo',
      numero: true,
      celda: (p) => costo(p.costoPromedio),
    },
    { clave: 'valor', titulo: 'Valor', orden: 'valor', numero: true, celda: (p) => pesos(p.valor) },
    {
      clave: 'ultimo',
      titulo: 'Último mov.',
      celda: (p) => (p.ultimoMovimiento ? fecha(p.ultimoMovimiento) : 'Sin movimientos'),
    },
  ];

  return (
    <div className="ui mx-auto grid w-full gap-4">
      <CabeceraPagina
        titulo="Inventario"
        descripcion="Stock a costo promedio ponderado de los productos que llevan inventario (se activa en la ficha del producto). Entra con las recepciones de las órdenes de compra y sale al emitir una factura, boleta o guía de venta; la factura que cita una guía no saca otra vez y la nota de crédito que anula devuelve."
        acciones={
          <>
            <Boton asChild>
              <Link to="/inventario/por-reponer">
                <ShoppingCart aria-hidden />
                Por reponer
              </Link>
            </Boton>
            {cargaStock && (
              <Boton onClick={() => setImportando(true)}>
                <Upload aria-hidden />
                Cargar stock inicial
              </Boton>
            )}
            <Boton asChild>
              <a href={`/api/v1/inventario/exportar?${consulta}`} download="inventario.csv">
                <Download aria-hidden />
                Exportar CSV
              </a>
            </Boton>
          </>
        }
      />
      {importando && (
        <Modal titulo="Stock inicial desde CSV" alCerrar={() => setImportando(false)} ancho={620}>
          <ImportadorCsv
            ruta="/inventario/importar"
            alTerminar={() => lista.recargar()}
            resumen={(r) =>
              `${r.creadas} con stock inicial · ${r.actualizadas} empiezan a llevar inventario`
            }
            ayuda={
              <>
                Columnas <code>codigo</code>, <code>cantidad</code> y <code>costo_unitario</code>{' '}
                (pesos por unidad, sin IVA). Sirve para el primer conteo: cada producto debe existir
                en el catálogo y no tener movimientos todavía; si no llevaba inventario, pasa a
                llevarlo. Para corregir después, use un ajuste en el kardex. Revise el archivo antes
                de importarlo.
              </>
            }
          />
        </Modal>
      )}
      {lista.datos && lista.datos.totales.productos > 0 && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1 rounded-lg border bg-card px-4 py-2 text-sm">
          <span>
            <strong>{numero(lista.datos.totales.productos)}</strong>{' '}
            {lista.datos.totales.productos === 1 ? 'producto' : 'productos'} · Valor{' '}
            <strong>{pesos(lista.datos.totales.valor)}</strong>
          </span>
          {lista.datos.totales.negativos > 0 && (
            <Insignia tono="peligro">{lista.datos.totales.negativos} con stock negativo</Insignia>
          )}
        </div>
      )}
      <Aviso>{lista.error}</Aviso>
      {lista.cargando && !lista.datos && <Cargando />}
      <TablaDatos
        clave="inventario"
        columnas={columnas}
        filas={filas}
        idDe={(p) => p.id}
        etiquetaDe={(p) => `${p.codigo} ${p.nombre}`}
        orden={orden}
        direccion={direccion as 'asc' | 'desc'}
        alOrdenar={ordenarPor}
        alAbrirFila={(p) => navegar(`/inventario/${p.id}`)}
        claseFila={(p) => (p.activo ? undefined : 'text-muted-foreground')}
        cargando={lista.cargando}
        filtros={
          <>
            <Entrada
              type="search"
              className="max-w-xs"
              aria-label="Buscar"
              placeholder="Código o nombre…"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                poner('q', e.target.value);
              }}
            />
            <select
              aria-label="Stock"
              className="h-9 rounded-md border border-input bg-background px-2 text-sm"
              value={filtro('estado') || 'todos'}
              onChange={(e) => poner('estado', e.target.value === 'todos' ? '' : e.target.value)}
            >
              {Object.entries(ESTADOS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={!!filtro('inactivos')}
                onChange={(e) => poner('inactivos', e.target.checked ? '1' : '')}
              />
              Incluir inactivos
            </label>
          </>
        }
        vacio={
          lista.datos && (
            <EstadoVacio
              icono={Boxes}
              titulo={
                q || filtro('estado')
                  ? 'Sin productos que coincidan'
                  : 'Ningún producto lleva inventario todavía'
              }
              descripcion={
                q || filtro('estado') ? undefined : (
                  <>
                    Actívelo con «Lleva inventario» en <Link to="/productos">Productos</Link> y
                    cargue su stock inicial aquí.
                  </>
                )
              }
            />
          )
        }
      />
    </div>
  );
}

export function KardexProducto() {
  const { id } = useParams<{ id: string }>();
  const { emisor } = useEmisor();
  const escribe = useSesion().tiene('inventario:sensible');
  const [mas, setMas] = useState<MovimientoInventario[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [registrando, setRegistrando] = useState<'stock_inicial' | 'ajuste' | null>(null);
  const ficha = useCarga(async () => {
    const f = await get<FichaInventario>(`/inventario/productos/${id}?limit=50`);
    setMas([]);
    setCursor(f.movimientos.next_cursor);
    return f;
  }, [id]);
  const movimientos = [...(ficha.datos?.movimientos.data ?? []), ...mas];

  const cargarMas = async () => {
    if (!cursor) return;
    const f = await get<FichaInventario>(`/inventario/productos/${id}?limit=50&cursor=${cursor}`);
    setMas((m) => [...m, ...f.movimientos.data]);
    setCursor(f.movimientos.next_cursor);
  };

  if (ficha.error) return <Aviso>{ficha.error}</Aviso>;
  if (!ficha.datos) return <Cargando />;
  const { producto, preciosCompra } = ficha.datos;
  const sinMovimientos = movimientos.length === 0;

  return (
    <div className="pila ancha">
      <p>
        <Link to="/inventario">← Inventario</Link>
      </p>
      <div className="titulo">
        <h1>
          {producto.nombre} <span className="tenue mono">{producto.codigo}</span>
        </h1>
        <div className="acciones">
          <Link className="boton" to={`/productos/${producto.id}`}>
            Ficha de ventas
          </Link>
          {escribe && producto.controlaStock && (
            <button
              className="primario"
              onClick={() => setRegistrando(sinMovimientos ? 'stock_inicial' : 'ajuste')}
            >
              {sinMovimientos ? 'Stock inicial' : 'Ajustar stock'}
            </button>
          )}
        </div>
      </div>
      {!producto.controlaStock && (
        <Aviso tipo="info">
          Este producto ya no lleva inventario: su stock no se mueve. Se reactiva en Productos.
        </Aviso>
      )}
      <div className="cifras">
        <div className="cifra">
          <span>Stock</span>
          <strong className={producto.stock < 0 ? 'baja' : ''}>
            {numero(producto.stock)} {producto.unidad}
          </strong>
          {producto.stock < 0 && (
            <small>Se vendió más de lo que entró: falta una recepción o un ajuste</small>
          )}
        </div>
        <div className="cifra">
          <span>Costo promedio</span>
          <strong>{costo(producto.costoPromedio)}</strong>
          <small>por {producto.unidad}, neto</small>
        </div>
        <div className="cifra">
          <span>Valor</span>
          <strong>{pesos(producto.valor)}</strong>
        </div>
      </div>

      <div className="tarjeta">
        <h2>Movimientos</h2>
        <div className="tabla-desplazable">
          <table>
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Movimiento</th>
                <th className="num">Cantidad</th>
                <th className="num">Costo unit.</th>
                <th className="num">Stock</th>
                <th className="num">Costo prom.</th>
              </tr>
            </thead>
            <tbody>
              {movimientos.map((m) => (
                <tr key={m.id} className={m.reversado ? 'inactiva' : ''}>
                  <td>{fecha(m.fecha)}</td>
                  <td>
                    {TIPOS[m.tipo]}
                    {m.documento && (
                      <>
                        {' · '}
                        <Link to={`/documentos/${m.documento.id}`}>
                          {TIPO_CORTO[m.documento.tipoDte] ?? `Tipo ${m.documento.tipoDte}`}{' '}
                          {m.documento.folio}
                        </Link>
                      </>
                    )}
                    {m.importacionId && (
                      <>
                        {' · '}
                        <Link to={`/importaciones/${m.importacionId}`}>Importación</Link>
                      </>
                    )}
                    {m.ordenCompra && (
                      <>
                        {' · '}
                        <Link to={`/ordenes-compra/${m.ordenCompra.id}`}>
                          OC {m.ordenCompra.numero}
                        </Link>
                      </>
                    )}
                    {m.reversado && <span className="insignia gris">revertido</span>}
                    {m.nota && <div className="tenue">{m.nota}</div>}
                  </td>
                  {m.valor ? (
                    <td colSpan={2} className="num" title="Cambia el valor, no la cantidad">
                      {m.valor > 0 ? '+' : '−'}
                      {pesos(Math.abs(m.valor))} al valor
                    </td>
                  ) : (
                    <>
                      <td className={`num ${m.cantidad < 0 ? 'baja' : 'sube'}`}>
                        {m.cantidad > 0 ? '+' : ''}
                        {numero(m.cantidad)}
                      </td>
                      <td className="num">{costo(m.costoUnitario)}</td>
                    </>
                  )}
                  <td className="num">{numero(m.stockResultante)}</td>
                  <td className="num">{costo(m.costoResultante)}</td>
                </tr>
              ))}
              {sinMovimientos && (
                <tr>
                  <td colSpan={6} className="tenue">
                    Sin movimientos. Registra el stock inicial con lo que hay hoy en bodega y su
                    costo; desde ahí lo mueven las compras y las ventas.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {cursor && <button onClick={() => void cargarMas()}>Cargar más</button>}
      </div>

      <div className="tarjeta">
        <h2>Últimos precios de compra</h2>
        {preciosCompra.length === 0 ? (
          <p className="tenue">Ninguna orden de compra (enviada o más allá) cita este producto.</p>
        ) : (
          <div className="tabla-desplazable">
            <table>
              <thead>
                <tr>
                  <th>Proveedor</th>
                  <th>Fecha</th>
                  <th>Orden</th>
                  <th className="num">Cantidad</th>
                  <th className="num">Precio unit.</th>
                </tr>
              </thead>
              <tbody>
                {preciosCompra.map((p) => (
                  <tr key={p.proveedorId}>
                    <td>{p.proveedor}</td>
                    <td>{fecha(p.fecha)}</td>
                    <td>
                      <Link to={`/ordenes-compra/${p.ordenCompraId}`}>OC {p.numero}</Link>
                    </td>
                    <td className="num">{numero(p.cantidad)}</td>
                    <td className="num">
                      {monto(p.precioUnitario, p.moneda)}
                      {p.descuentoPct ? (
                        <span className="tenue"> −{numero(p.descuentoPct)} %</span>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {registrando && (
        <RegistrarMovimiento
          emisorId={emisor.id}
          producto={producto}
          tipo={registrando}
          alCerrar={() => setRegistrando(null)}
          alGuardar={() => {
            setRegistrando(null);
            ficha.recargar();
          }}
        />
      )}
    </div>
  );
}

function RegistrarMovimiento({
  emisorId,
  producto,
  tipo,
  alCerrar,
  alGuardar,
}: {
  emisorId: string;
  producto: SaldoInventario;
  tipo: 'stock_inicial' | 'ajuste';
  alCerrar: () => void;
  alGuardar: () => void;
}) {
  const inicial = tipo === 'stock_inicial';
  const [modo, setModo] = useState<'conteo' | 'diferencia'>('conteo');
  const [cantidad, setCantidad] = useState('');
  const [costoTexto, setCostoTexto] = useState('');
  const [fechaMov, setFechaMov] = useState(hoyChile());
  const [nota, setNota] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const valor = leerNumero(cantidad);
  const costoUnitario = costoTexto.trim() ? leerNumero(costoTexto) : undefined;
  const diferencia = inicial || modo === 'diferencia' ? valor : valor - producto.stock;
  const suma = Number.isFinite(diferencia) && diferencia > 0;
  const valido =
    Number.isFinite(valor) &&
    diferencia !== 0 &&
    (costoUnitario === undefined || costoUnitario >= 0) &&
    (inicial ? valor > 0 && costoUnitario !== undefined : nota.trim().length > 0);

  const guardar = async () => {
    setGuardando(true);
    setError(null);
    try {
      await post('/inventario/movimientos', {
        emisorId,
        productoId: producto.id,
        tipo,
        fecha: fechaMov,
        ...(inicial || modo === 'diferencia' ? { cantidad: valor } : { stockContado: valor }),
        ...(suma && costoUnitario !== undefined ? { costoUnitario } : {}),
        ...(nota.trim() ? { nota: nota.trim() } : {}),
      });
      alGuardar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Modal titulo={inicial ? 'Stock inicial' : 'Ajustar stock'} alCerrar={alCerrar} ancho={520}>
      <div className="pila">
        {!inicial && (
          <div className="segmentos">
            <button className={modo === 'conteo' ? 'activo' : ''} onClick={() => setModo('conteo')}>
              Lo que conté
            </button>
            <button
              className={modo === 'diferencia' ? 'activo' : ''}
              onClick={() => setModo('diferencia')}
            >
              Sumar o restar
            </button>
          </div>
        )}
        <div className="fila">
          <Campo
            etiqueta={
              inicial ? 'Cantidad en bodega' : modo === 'conteo' ? 'Stock contado' : 'Diferencia'
            }
            ancho="corto"
            ayuda={
              !inicial && modo === 'conteo' && Number.isFinite(diferencia)
                ? `Hoy: ${numero(producto.stock)} · ${diferencia > 0 ? '+' : ''}${numero(diferencia)}`
                : !inicial && modo === 'diferencia'
                  ? 'Negativa para restar'
                  : undefined
            }
          >
            <input
              className="num"
              inputMode="decimal"
              value={cantidad}
              onChange={(e) => setCantidad(e.target.value)}
              autoFocus
            />
          </Campo>
          <Campo etiqueta="Fecha" ancho="corto">
            <input type="date" value={fechaMov} onChange={(e) => setFechaMov(e.target.value)} />
          </Campo>
        </div>
        {(inicial || suma) && (
          <Campo
            etiqueta="Costo unitario neto"
            ancho="corto"
            ayuda={
              inicial
                ? 'Lo que costó cada unidad, sin IVA'
                : `Vacío: al promedio vigente (${costo(producto.costoPromedio)})`
            }
          >
            <input
              className="num"
              inputMode="decimal"
              value={costoTexto}
              onChange={(e) => setCostoTexto(e.target.value)}
            />
          </Campo>
        )}
        <Campo
          etiqueta={inicial ? 'Nota (opcional)' : 'Motivo'}
          ayuda={inicial ? undefined : 'Merma, conteo físico, muestra, error de registro…'}
        >
          <input value={nota} maxLength={500} onChange={(e) => setNota(e.target.value)} />
        </Campo>
        <Aviso>{error}</Aviso>
        <div className="acciones">
          <button onClick={alCerrar}>Cancelar</button>
          <button
            className="primario"
            disabled={guardando || !valido}
            onClick={() => void guardar()}
          >
            {guardando ? 'Guardando…' : 'Registrar'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
