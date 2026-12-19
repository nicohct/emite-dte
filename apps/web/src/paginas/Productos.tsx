import { netoDesdeBruto } from '@emite-dte/shared';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { get, mensajeDeError, patch, post } from '../api';
import { Aviso, BuscadorProducto, Campo, Cargando, ImportadorCsv, Modal } from '../componentes';
import { leerNumero } from '../emision/modelo';
import { fecha, fechaHora, numero, pesos } from '../formato';
import { useCarga, useDiferido, useEmisor, useSesion } from '../hooks';
import type { GrupoDuplicados, Pagina, Producto } from '../tipos';

type Orden = 'nombre' | 'codigo' | 'precio' | 'reciente';
type Origen = '' | 'manual' | 'csv' | 'historial';

const ORIGENES: Record<Exclude<Origen, ''>, string> = {
  manual: 'manual',
  csv: 'CSV',
  historial: 'historial',
};

export function Productos() {
  const { emisor } = useEmisor();
  const escribe = useSesion().puede('catalogo:escribir');
  const [q, setQ] = useState('');
  const [inactivos, setInactivos] = useState(false);
  const [origen, setOrigen] = useState<Origen>('');
  const [orden, setOrden] = useState<Orden>('nombre');
  const [direccion, setDireccion] = useState<'asc' | 'desc'>('asc');
  const [editando, setEditando] = useState<string | 'nuevo' | null>(null);
  const [importar, setImportar] = useState(false);
  const [duplicados, setDuplicados] = useState(false);
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set());
  const [fusionando, setFusionando] = useState<Producto[] | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mas, setMas] = useState<Producto[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const diferido = useDiferido(q);
  const consulta =
    `/productos?emisorId=${emisor.id}&limit=50&activo=${inactivos ? 'todos' : 'true'}` +
    `&orden=${orden}&direccion=${direccion}` +
    (origen ? `&origen=${origen}` : '') +
    (diferido ? `&q=${encodeURIComponent(diferido)}` : '');
  const lista = useCarga(async () => {
    const p = await get<Pagina<Producto>>(consulta);
    setMas([]);
    setCursor(p.next_cursor);
    return p.data;
  }, [consulta]);

  const cargarMas = async () => {
    if (!cursor) return;
    const p = await get<Pagina<Producto>>(`${consulta}&cursor=${cursor}`);
    setMas((m) => [...m, ...p.data]);
    setCursor(p.next_cursor);
  };

  const ordenarPor = (columna: Orden) => {
    if (orden === columna) setDireccion((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setOrden(columna);
      setDireccion('asc');
    }
  };
  const flecha = (columna: Orden) => (orden === columna ? (direccion === 'asc' ? ' ▲' : ' ▼') : '');

  const filas = [...(lista.datos ?? []), ...mas];
  const seleccionados = filas.filter((p) => seleccion.has(p.id));
  const alternar = (id: string) =>
    setSeleccion((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const todosMarcados = filas.length > 0 && filas.every((p) => seleccion.has(p.id));

  const recargar = () => {
    setSeleccion(new Set());
    lista.recargar();
  };

  const activarVarios = async (activo: boolean) => {
    setError(null);
    try {
      const r = await post<{ cambiados: number }>('/productos/activar-varios', {
        emisorId: emisor.id,
        ids: [...seleccion],
        activo,
      });
      setAviso(`${r.cambiados} ${activo ? 'activados' : 'desactivados'}.`);
      recargar();
    } catch (e) {
      setError(mensajeDeError(e));
    }
  };

  return (
    <div className="pila ancha">
      <div className="titulo">
        <h1>Productos y servicios</h1>
        <div className="acciones">
          <a
            className="boton"
            href={`/api/v1/productos/exportar?emisorId=${emisor.id}`}
            download="productos.csv"
          >
            Exportar CSV
          </a>
          {escribe && (
            <>
              <button
                className={duplicados ? 'activo' : ''}
                onClick={() => setDuplicados((d) => !d)}
              >
                {duplicados ? 'Volver a la lista' : 'Buscar duplicados'}
              </button>
              <button onClick={() => setImportar(true)}>Importar CSV</button>
              <button className="primario" onClick={() => setEditando('nuevo')}>
                Nuevo producto
              </button>
            </>
          )}
        </div>
      </div>
      <Aviso tipo="ok">{aviso}</Aviso>
      <Aviso>{error}</Aviso>

      {duplicados ? (
        <Duplicados
          alFusionar={(productos) => setFusionando(productos)}
          alEditar={(id) => setEditando(id)}
        />
      ) : (
        <>
          <div className="fila">
            <input
              type="search"
              className="crece"
              placeholder="Buscar por código, nombre o descripción…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <Campo etiqueta="Origen" ancho="corto">
              <select value={origen} onChange={(e) => setOrigen(e.target.value as Origen)}>
                <option value="">Todos</option>
                <option value="manual">Creados a mano</option>
                <option value="csv">Importados de CSV</option>
                <option value="historial">Del historial</option>
              </select>
            </Campo>
            <label className="interruptor">
              <input
                type="checkbox"
                checked={inactivos}
                onChange={(e) => setInactivos(e.target.checked)}
              />
              Incluir inactivos
            </label>
          </div>
          {escribe && seleccion.size > 0 && (
            <div className="barra-seleccion">
              <span>
                {seleccion.size} {seleccion.size === 1 ? 'seleccionado' : 'seleccionados'}
              </span>
              <button
                disabled={seleccionados.length < 2}
                onClick={() => setFusionando(seleccionados)}
                title="Dejar uno y que los demás pasen a ser alias de él"
              >
                Fusionar en…
              </button>
              <button onClick={() => void activarVarios(false)}>Desactivar</button>
              <button onClick={() => void activarVarios(true)}>Activar</button>
              <button className="enlace" onClick={() => setSeleccion(new Set())}>
                Quitar selección
              </button>
            </div>
          )}
          <Aviso>{lista.error}</Aviso>
          {lista.cargando && !lista.datos && <Cargando />}
          <div className="tabla-desplazable">
            <table>
              <thead>
                <tr>
                  {escribe && (
                    <th>
                      <input
                        type="checkbox"
                        aria-label="Seleccionar todos"
                        checked={todosMarcados}
                        onChange={() =>
                          setSeleccion(todosMarcados ? new Set() : new Set(filas.map((p) => p.id)))
                        }
                      />
                    </th>
                  )}
                  <th className="ordenable" onClick={() => ordenarPor('codigo')}>
                    Código{flecha('codigo')}
                  </th>
                  <th className="ordenable" onClick={() => ordenarPor('nombre')}>
                    Nombre{flecha('nombre')}
                  </th>
                  <th>Tipo</th>
                  <th>Unidad</th>
                  <th className="num ordenable" onClick={() => ordenarPor('precio')}>
                    Precio neto{flecha('precio')}
                  </th>
                  <th className="num">Con IVA</th>
                  <th className="num" title="Documentos emitidos o importados que lo citan">
                    Docs.
                  </th>
                  <th>Última vez</th>
                  <th>Categoría</th>
                </tr>
              </thead>
              <tbody>
                {filas.map((p) => (
                  <tr
                    key={p.id}
                    className={`${escribe ? 'clicable' : ''} ${p.activo ? '' : 'inactiva'}`}
                    onClick={escribe ? () => setEditando(p.id) : undefined}
                  >
                    {escribe && (
                      <td onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`Seleccionar ${p.codigo}`}
                          checked={seleccion.has(p.id)}
                          disabled={!!p.fusionadoEnId}
                          onChange={() => alternar(p.id)}
                        />
                      </td>
                    )}
                    <td className="mono">{p.codigo}</td>
                    <td>
                      <Link to={`/productos/${p.id}`} onClick={(ev) => ev.stopPropagation()}>
                        {p.nombre}
                      </Link>
                      <Insignias p={p} />
                    </td>
                    <td>{p.tipo === 'servicio' ? 'Servicio' : 'Bien'}</td>
                    <td>{p.unidad}</td>
                    <td className="num">{numero(p.precioNeto)}</td>
                    <td className="num">{pesos(p.exento ? p.precioNeto : p.precioNeto * 1.19)}</td>
                    <td className="num">{p.uso?.documentos ?? ''}</td>
                    <td className="tenue">{p.uso?.ultimaVez ? fecha(p.uso.ultimaVez) : ''}</td>
                    <td className="tenue">{p.categoria}</td>
                  </tr>
                ))}
                {lista.datos && filas.length === 0 && (
                  <tr>
                    <td colSpan={escribe ? 10 : 9} className="tenue">
                      Sin productos{q ? ' que coincidan' : ''}.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {cursor && <button onClick={() => void cargarMas()}>Cargar más</button>}
        </>
      )}

      {editando && (
        <Modal
          titulo={editando === 'nuevo' ? 'Nuevo producto' : 'Producto'}
          alCerrar={() => setEditando(null)}
          ancho={760}
        >
          <FormProducto
            id={editando === 'nuevo' ? undefined : editando}
            alGuardar={() => {
              setEditando(null);
              recargar();
            }}
          />
        </Modal>
      )}
      {fusionando && (
        <Modal titulo="Fusionar productos" alCerrar={() => setFusionando(null)} ancho={760}>
          <Fusion
            productos={fusionando}
            alTerminar={(mensaje) => {
              setFusionando(null);
              setAviso(mensaje);
              recargar();
            }}
          />
        </Modal>
      )}
      {importar && (
        <Modal titulo="Importar productos" alCerrar={() => setImportar(false)} ancho={720}>
          <ImportadorCsv
            ruta="/productos/importar"
            alTerminar={recargar}
            ayuda={
              <>
                CSV con cabecera (el que entrega «Exportar CSV» sirve tal cual). Obligatoria:{' '}
                <code>codigo</code>. Opcionales: <code>nombre</code> (obligatorio si es nuevo),{' '}
                <code>descripcion</code>, <code>tipo</code> (bien o servicio), <code>unidad</code>,{' '}
                <code>precio_neto</code> o <code>precio_bruto</code> (con IVA), <code>exento</code>,{' '}
                <code>categoria</code>, <code>activo</code>. Un código existente se actualiza y un
                precio distinto queda en el historial. Para depurar: <code>codigo_nuevo</code>{' '}
                cambia el código (el viejo queda como alias) y <code>fusionar_en</code> absorbe la
                fila en el producto con ese código: sus documentos pasan a apuntar allí y la fila
                queda inactiva.
              </>
            }
          />
        </Modal>
      )}
    </div>
  );
}

function Insignias({ p }: { p: Producto }) {
  return (
    <>
      {p.exento && <span className="insignia gris">exento</span>}
      {p.origen !== 'manual' && <span className="insignia gris">{ORIGENES[p.origen]}</span>}
      {p.fusionadoEnId && <span className="insignia amarillo">fusionado</span>}
      {p.controlaStock && (
        <span className={`insignia ${p.stock < 0 ? 'rojo' : 'azul'}`} title="Stock">
          {numero(p.stock)} {p.unidad}
        </span>
      )}
    </>
  );
}

/** Grupos de productos con el mismo nombre o código normalizados; cada uno se fusiona aparte. */
function Duplicados({
  alFusionar,
  alEditar,
}: {
  alFusionar: (productos: Producto[]) => void;
  alEditar: (id: string) => void;
}) {
  const { emisor } = useEmisor();
  const grupos = useCarga(
    () => get<GrupoDuplicados[]>(`/productos/duplicados?emisorId=${emisor.id}`),
    [emisor.id],
  );
  if (grupos.error) return <Aviso>{grupos.error}</Aviso>;
  if (!grupos.datos) return <Cargando texto="Comparando nombres y códigos…" />;
  if (grupos.datos.length === 0) {
    return (
      <Aviso tipo="ok">
        Sin duplicados evidentes: ningún par de productos activos comparte nombre ni código.
      </Aviso>
    );
  }
  return (
    <div className="pila">
      <p className="tenue">
        {grupos.datos.length} {grupos.datos.length === 1 ? 'grupo' : 'grupos'} con el mismo nombre o
        código (sin mayúsculas, tildes ni signos). Fusionar deja uno y convierte los demás en alias
        suyos; los documentos ya emitidos no cambian. Los nombres parecidos pero no iguales se
        fusionan desde la lista, seleccionándolos.
      </p>
      {grupos.datos.map((g) => (
        <div key={`${g.motivo}:${g.clave}`} className="tarjeta">
          <div className="titulo">
            <strong>
              {g.motivo === 'nombre' ? 'Mismo nombre' : 'Mismo código'}: {g.clave}
            </strong>
            <button className="primario" onClick={() => alFusionar(g.productos)}>
              Fusionar estos {g.productos.length}
            </button>
          </div>
          <table>
            <thead>
              <tr>
                <th>Código</th>
                <th>Nombre</th>
                <th className="num">Precio neto</th>
                <th className="num">Docs.</th>
                <th>Última vez</th>
              </tr>
            </thead>
            <tbody>
              {g.productos.map((p) => (
                <tr key={p.id} className="clicable" onClick={() => alEditar(p.id)}>
                  <td className="mono">{p.codigo}</td>
                  <td>
                    {p.nombre}
                    <Insignias p={p} />
                  </td>
                  <td className="num">{numero(p.precioNeto)}</td>
                  <td className="num">{p.uso?.documentos ?? 0}</td>
                  <td className="tenue">{p.uso?.ultimaVez ? fecha(p.uso.ultimaVez) : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}

/** Elegir cuál queda (por omisión el más usado) o buscar otro del catálogo como destino. */
function Fusion({
  productos,
  alTerminar,
}: {
  productos: Producto[];
  alTerminar: (mensaje: string) => void;
}) {
  const { emisor } = useEmisor();
  const masUsado = [...productos].sort(
    (a, b) => (b.uso?.documentos ?? 0) - (a.uso?.documentos ?? 0),
  )[0]!;
  const [destino, setDestino] = useState<Producto>(masUsado);
  const [otro, setOtro] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const origenes = productos.filter((p) => p.id !== destino.id);

  const fusionar = async () => {
    setOcupado(true);
    setError(null);
    try {
      const r = await post<{ fusionados: number; lineasReapuntadas: number }>(
        '/productos/fusionar',
        { emisorId: emisor.id, destinoId: destino.id, origenIds: origenes.map((p) => p.id) },
      );
      alTerminar(
        `${r.fusionados} ${r.fusionados === 1 ? 'producto fusionado' : 'productos fusionados'} en «${destino.nombre}»; ${r.lineasReapuntadas} ${r.lineasReapuntadas === 1 ? 'línea de documento apunta' : 'líneas de documentos apuntan'} ahora a él.`,
      );
    } catch (e) {
      setError(mensajeDeError(e));
      setOcupado(false);
    }
  };

  return (
    <div className="pila">
      <p className="tenue">
        Queda uno; los demás pasan a inactivos y su código y nombre quedan como alias del que queda,
        así una línea del historial o un CSV con el nombre viejo cae en el correcto. Las líneas de
        los documentos emitidos pasan a apuntar al que queda; lo impreso y firmado no cambia. No se
        puede deshacer.
      </p>
      <table>
        <thead>
          <tr>
            <th>Queda</th>
            <th>Código</th>
            <th>Nombre</th>
            <th className="num">Precio neto</th>
            <th className="num">Docs.</th>
          </tr>
        </thead>
        <tbody>
          {[destino, ...origenes].map((p) => (
            <tr key={p.id}>
              <td>
                <input
                  type="radio"
                  name="destino"
                  aria-label={`Dejar ${p.codigo}`}
                  checked={p.id === destino.id}
                  onChange={() => setDestino(p)}
                />
              </td>
              <td className="mono">{p.codigo}</td>
              <td>{p.nombre}</td>
              <td className="num">{numero(p.precioNeto)}</td>
              <td className="num">{p.uso?.documentos ?? 0}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {otro ? (
        <Campo etiqueta="Fusionar todos en otro producto del catálogo">
          <BuscadorProducto
            alElegir={(p) => {
              setDestino(p);
              setOtro(false);
            }}
          />
        </Campo>
      ) : (
        <button className="enlace" onClick={() => setOtro(true)}>
          Elegir otro destino del catálogo…
        </button>
      )}
      <Aviso>{error}</Aviso>
      <div className="acciones">
        <button
          className="primario"
          disabled={ocupado || origenes.length === 0}
          onClick={() => void fusionar()}
        >
          {ocupado ? 'Fusionando…' : `Fusionar ${origenes.length} en «${destino.codigo}»`}
        </button>
      </div>
    </div>
  );
}

export function FormProducto({ id, alGuardar }: { id?: string; alGuardar: () => void }) {
  const { emisor } = useEmisor();
  const existente = useCarga(
    () => (id ? get<Producto>(`/productos/${id}`) : Promise.resolve(undefined)),
    [id],
  );
  if (id && !existente.datos)
    return existente.error ? <Aviso>{existente.error}</Aviso> : <Cargando />;
  return (
    <FormProductoDatos producto={existente.datos} emisorId={emisor.id} alGuardar={alGuardar} />
  );
}

function FormProductoDatos({
  producto,
  emisorId,
  alGuardar,
}: {
  producto?: Producto;
  emisorId: string;
  alGuardar: () => void;
}) {
  const [d, setD] = useState({
    codigo: producto?.codigo ?? '',
    nombre: producto?.nombre ?? '',
    descripcion: producto?.descripcion ?? '',
    tipo: producto?.tipo ?? 'bien',
    unidad: producto?.unidad ?? 'UN',
    precio: producto ? String(producto.precioNeto).replace('.', ',') : '',
    conIva: false,
    exento: producto?.exento ?? false,
    categoria: producto?.categoria ?? '',
    activo: producto?.activo ?? true,
    controlaStock: producto?.controlaStock ?? false,
  });
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const cambiar = (p: Partial<typeof d>) => setD((x) => ({ ...x, ...p }));
  const escrito = leerNumero(d.precio);
  const neto = Number.isFinite(escrito)
    ? d.conIva && !d.exento
      ? netoDesdeBruto(escrito)
      : escrito
    : NaN;
  const recodifica = !!producto && d.codigo.trim() !== producto.codigo;

  const guardar = async () => {
    setGuardando(true);
    setError(null);
    const cuerpo = {
      codigo: d.codigo.trim(),
      nombre: d.nombre.trim(),
      ...(d.descripcion.trim() ? { descripcion: d.descripcion.trim() } : {}),
      tipo: d.tipo,
      unidad: d.unidad.trim() || 'UN',
      precioNeto: neto,
      exento: d.exento,
      // Al editar, vacía la quita; al crear, simplemente no va.
      ...(d.categoria.trim()
        ? { categoria: d.categoria.trim() }
        : producto
          ? { categoria: null }
          : {}),
      activo: d.activo,
      controlaStock: d.tipo === 'bien' && d.controlaStock,
    };
    try {
      if (producto) await patch(`/productos/${producto.id}`, cuerpo);
      else await post('/productos', { ...cuerpo, emisorId });
      alGuardar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="pila">
      {producto?.fusionadoEnId && (
        <Aviso tipo="info">
          Este producto fue fusionado en otro: está inactivo y las líneas nuevas con su código o
          nombre caen en el que lo absorbió.
        </Aviso>
      )}
      {producto && (
        <p className="tenue">
          Origen: {ORIGENES[producto.origen] ?? producto.origen}
          {producto.uso &&
            ` · en ${producto.uso.documentos} ${producto.uso.documentos === 1 ? 'documento' : 'documentos'}` +
              (producto.uso.ultimaVez
                ? `, la última vez el ${fecha(producto.uso.ultimaVez)}`
                : '') +
              (producto.uso.clientes > 0
                ? `, ${producto.uso.clientes} ${producto.uso.clientes === 1 ? 'cliente' : 'clientes'}`
                : '')}
        </p>
      )}
      <div className="fila">
        <Campo
          etiqueta="Código"
          ancho="corto"
          ayuda={recodifica ? 'El código anterior queda como alias' : undefined}
        >
          <input
            value={d.codigo}
            maxLength={35}
            onChange={(e) => cambiar({ codigo: e.target.value })}
          />
        </Campo>
        <Campo
          etiqueta="Nombre"
          ancho="largo"
          ayuda="Hasta 80 caracteres; va en el detalle del DTE"
        >
          <input
            value={d.nombre}
            maxLength={80}
            onChange={(e) => cambiar({ nombre: e.target.value })}
          />
        </Campo>
      </div>
      <Campo etiqueta="Descripción" ayuda="Específica: el SII cuestiona las glosas genéricas">
        <textarea
          rows={2}
          value={d.descripcion}
          maxLength={1000}
          onChange={(e) => cambiar({ descripcion: e.target.value })}
        />
      </Campo>
      <div className="fila">
        <Campo etiqueta="Tipo (RCV)" ancho="corto">
          <select
            value={d.tipo}
            onChange={(e) => cambiar({ tipo: e.target.value as 'bien' | 'servicio' })}
          >
            <option value="bien">Bien</option>
            <option value="servicio">Servicio</option>
          </select>
        </Campo>
        <Campo etiqueta="Unidad" ancho="corto">
          <input
            value={d.unidad}
            maxLength={4}
            onChange={(e) => cambiar({ unidad: e.target.value.toUpperCase() })}
          />
        </Campo>
        <Campo
          etiqueta={d.conIva && !d.exento ? 'Precio con IVA' : 'Precio neto'}
          ancho="corto"
          ayuda={
            Number.isFinite(neto)
              ? `Neto ${numero(neto)} · con IVA ${pesos(d.exento ? neto : neto * 1.19)}`
              : undefined
          }
        >
          <input
            className="num"
            inputMode="decimal"
            value={d.precio}
            onChange={(e) => cambiar({ precio: e.target.value })}
          />
        </Campo>
        <label className="interruptor">
          <input
            type="checkbox"
            checked={d.conIva}
            onChange={(e) => cambiar({ conIva: e.target.checked })}
          />
          Escribir con IVA
        </label>
      </div>
      <div className="fila">
        <Campo etiqueta="Categoría" ancho="medio">
          <input
            value={d.categoria}
            maxLength={60}
            onChange={(e) => cambiar({ categoria: e.target.value })}
          />
        </Campo>
        <label className="interruptor">
          <input
            type="checkbox"
            checked={d.exento}
            onChange={(e) => cambiar({ exento: e.target.checked })}
          />
          Exento de IVA
        </label>
        <label className="interruptor">
          <input
            type="checkbox"
            checked={d.activo}
            disabled={!!producto?.fusionadoEnId}
            onChange={(e) => cambiar({ activo: e.target.checked })}
          />
          Activo
        </label>
        <label
          className="interruptor"
          title={d.tipo === 'servicio' ? 'Un servicio no lleva inventario' : undefined}
        >
          <input
            type="checkbox"
            checked={d.tipo === 'bien' && d.controlaStock}
            disabled={d.tipo === 'servicio'}
            onChange={(e) => cambiar({ controlaStock: e.target.checked })}
          />
          Lleva inventario
        </label>
      </div>
      {producto?.controlaStock && (
        <p className="tenue">
          Stock {numero(producto.stock)} {producto.unidad} a {pesos(producto.costoPromedio)}{' '}
          promedio · <Link to={`/inventario/${producto.id}`}>Ver el kardex</Link>
        </p>
      )}
      {producto?.precios && producto.precios.length > 0 && (
        <details>
          <summary>Historial de precios ({producto.precios.length})</summary>
          <table>
            <tbody>
              {producto.precios.map((p) => (
                <tr key={p.vigenteDesde}>
                  <td>{fechaHora(p.vigenteDesde)}</td>
                  <td className="num">{numero(p.precioNeto)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
      <Aviso>{error}</Aviso>
      <div className="acciones">
        <button
          className="primario"
          disabled={guardando || !d.codigo.trim() || !d.nombre.trim() || !(neto >= 0)}
          onClick={() => void guardar()}
        >
          {guardando ? 'Guardando…' : 'Guardar'}
        </button>
      </div>
    </div>
  );
}
