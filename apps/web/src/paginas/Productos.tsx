import { limpiarGtin, netoDesdeBruto, tipoGtin, validarGtin } from '@emite-dte/shared';
import { Boxes, Download, Eye, Package, Pencil, Plus, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, base64DesdeArchivo, get, mensajeDeError, patch, post } from '../api';
import {
  Aviso,
  BuscadorEmpresa,
  BuscadorProducto,
  Campo,
  Cargando,
  ImportadorCsv,
  Modal,
} from '../componentes';
import { leerNumero } from '../emision/modelo';
import { fecha, fechaHora, numero, pesos } from '../formato';
import { useCarga, useDiferido, useEmisor, useSesion } from '../hooks';
import type { CategoriaProductos, Empresa, GrupoDuplicados, Pagina, Producto } from '../tipos';
import { Boton } from '../ui/boton';
import { CabeceraPagina } from '../ui/cabecera';
import { Entrada } from '../ui/campo';
import { Insignia } from '../ui/insignia';
import { TablaDatos, type ColumnaTabla } from '../ui/tabla-datos';
import { EstadoVacio } from '../ui/vacio';

type Orden = 'nombre' | 'codigo' | 'precio' | 'reciente';
type Origen = '' | 'manual' | 'csv' | 'historial';

/**
 * Impuestos adicionales más comunes (códigos del SII). Se guardan en la ficha; la emisión todavía
 * no los calcula en el documento.
 */
export const IMPUESTOS_ADICIONALES: Array<{ codigo: number; nombre: string }> = [
  { codigo: 27, nombre: 'Bebidas analcohólicas y minerales (10%)' },
  { codigo: 271, nombre: 'Bebidas analcohólicas con elevado azúcar (18%)' },
  { codigo: 26, nombre: 'Cervezas y bebidas alcohólicas (20,5%)' },
  { codigo: 25, nombre: 'Vinos (20,5%)' },
  { codigo: 24, nombre: 'Licores, pisco y destilados (31,5%)' },
  { codigo: 23, nombre: 'Artículos suntuarios (15%)' },
  { codigo: 44, nombre: 'Otros artículos del artículo 37 (15%)' },
  { codigo: 45, nombre: 'Pirotecnia (50%)' },
];

/** Categorías en uso, para el filtro y las sugerencias de la ficha. */
function useCategorias() {
  const { emisor } = useEmisor();
  return useCarga(
    () => get<CategoriaProductos[]>(`/productos/categorias?emisorId=${emisor.id}`),
    [emisor.id],
  );
}

const ORIGENES: Record<Exclude<Origen, ''>, string> = {
  manual: 'manual',
  csv: 'CSV',
  historial: 'historial',
};

export function Productos() {
  const { emisor } = useEmisor();
  const escribe = useSesion().tiene('inventario:crear', 'inventario:modificar');
  const navegar = useNavigate();
  const [q, setQ] = useState('');
  const [inactivos, setInactivos] = useState(false);
  const [origen, setOrigen] = useState<Origen>('');
  const [categoria, setCategoria] = useState('');
  const categorias = useCategorias();
  const [orden, setOrden] = useState<Orden>('nombre');
  const [direccion, setDireccion] = useState<'asc' | 'desc'>('asc');
  const [editando, setEditando] = useState<string | 'nuevo' | null>(null);
  // «+ Nuevo» y la paleta abren la ficha vacía con ?nuevo=1.
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    if (params.get('nuevo') !== '1') return;
    if (escribe) setEditando('nuevo');
    const n = new URLSearchParams(params);
    n.delete('nuevo');
    setParams(n, { replace: true });
  }, [params]);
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
    (categoria ? `&categoria=${encodeURIComponent(categoria)}` : '') +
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

  const ordenarPor = (columna: string) => {
    if (orden === columna) setDireccion((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setOrden(columna as Orden);
      setDireccion('asc');
    }
  };

  const filas = [...(lista.datos ?? []), ...mas];
  const seleccionados = filas.filter((p) => seleccion.has(p.id));

  const recargar = () => {
    setSeleccion(new Set());
    lista.recargar();
    categorias.recargar();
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

  const claseSelect = 'h-9 rounded-md border border-input bg-background px-2 text-sm';
  const columnas: ColumnaTabla<Producto>[] = [
    {
      clave: 'codigo',
      titulo: 'Código',
      orden: 'codigo',
      fija: true,
      celda: (p) => <span className="font-mono">{p.codigo}</span>,
    },
    {
      clave: 'nombre',
      titulo: 'Nombre',
      orden: 'nombre',
      principal: true,
      celda: (p) => (
        <div className="grid gap-1">
          <Link to={`/productos/${p.id}`} onClick={(ev) => ev.stopPropagation()}>
            {p.nombre}
          </Link>
          <Insignias p={p} />
        </div>
      ),
    },
    { clave: 'tipo', titulo: 'Tipo', celda: (p) => (p.tipo === 'servicio' ? 'Servicio' : 'Bien') },
    { clave: 'unidad', titulo: 'Unidad', oculta: true, celda: (p) => p.unidad },
    {
      clave: 'precio',
      titulo: 'Precio neto',
      orden: 'precio',
      numero: true,
      celda: (p) => numero(p.precioNeto),
    },
    {
      clave: 'con-iva',
      titulo: 'Con IVA',
      numero: true,
      celda: (p) => pesos(p.exento ? p.precioNeto : p.precioNeto * 1.19),
    },
    { clave: 'marca', titulo: 'Marca', oculta: true, celda: (p) => p.marca ?? '' },
    { clave: 'documentos', titulo: 'Docs.', numero: true, celda: (p) => p.uso?.documentos ?? '' },
    {
      clave: 'ultima',
      titulo: 'Última vez',
      celda: (p) => (p.uso?.ultimaVez ? fecha(p.uso.ultimaVez) : ''),
    },
    {
      clave: 'categoria',
      titulo: 'Categoría',
      celda: (p) =>
        p.categoria && (
          <Boton
            variante="enlace"
            tamano="chico"
            className="h-auto px-0"
            title="Filtrar por esta categoría"
            onClick={(ev) => {
              ev.stopPropagation();
              setCategoria(p.categoria!);
            }}
          >
            {p.categoria}
          </Boton>
        ),
    },
  ];

  return (
    <div className="ui mx-auto grid w-full gap-4">
      <CabeceraPagina
        titulo="Productos y servicios"
        descripcion="El catálogo que se usa al emitir, cotizar y comprar."
        acciones={
          <>
            <Boton asChild>
              <a href={`/api/v1/productos/exportar?emisorId=${emisor.id}`} download="productos.csv">
                <Download aria-hidden />
                Exportar CSV
              </a>
            </Boton>
            {escribe && (
              <>
                <Boton
                  variante={duplicados ? 'secundario' : 'contorno'}
                  onClick={() => setDuplicados((d) => !d)}
                >
                  {duplicados ? 'Volver a la lista' : 'Buscar duplicados'}
                </Boton>
                <Boton onClick={() => setImportar(true)}>
                  <Upload aria-hidden />
                  Importar CSV
                </Boton>
                <Boton variante="primario" onClick={() => setEditando('nuevo')}>
                  <Plus aria-hidden />
                  Nuevo producto
                </Boton>
              </>
            )}
          </>
        }
      />
      <Aviso tipo="ok">{aviso}</Aviso>
      <Aviso>{error}</Aviso>

      {duplicados ? (
        <Duplicados
          alFusionar={(productos) => setFusionando(productos)}
          alEditar={(id) => setEditando(id)}
        />
      ) : (
        <>
          <Aviso>{lista.error}</Aviso>
          {lista.cargando && !lista.datos && <Cargando />}
          <TablaDatos
            clave="productos"
            columnas={columnas}
            filas={filas}
            idDe={(p) => p.id}
            etiquetaDe={(p) => `${p.codigo} ${p.nombre}`}
            orden={orden}
            direccion={direccion}
            alOrdenar={ordenarPor}
            alAbrirFila={escribe ? (p) => setEditando(p.id) : undefined}
            claseFila={(p) => (p.activo ? undefined : 'text-muted-foreground')}
            {...(escribe
              ? {
                  // Un producto ya fusionado no vuelve a fusionarse ni se activa en lote.
                  seleccion,
                  alSeleccionar: (n: Set<string>) =>
                    setSeleccion(
                      new Set(
                        [...n].filter((id) => !filas.find((p) => p.id === id)?.fusionadoEnId),
                      ),
                    ),
                  accionesSeleccion: () => (
                    <>
                      <Boton
                        tamano="chico"
                        disabled={seleccionados.length < 2}
                        onClick={() => setFusionando(seleccionados)}
                        title="Dejar uno y que los demás pasen a ser alias de él"
                      >
                        Fusionar en…
                      </Boton>
                      <Boton tamano="chico" onClick={() => void activarVarios(false)}>
                        Desactivar
                      </Boton>
                      <Boton tamano="chico" onClick={() => void activarVarios(true)}>
                        Activar
                      </Boton>
                    </>
                  ),
                }
              : {})}
            accionesFila={(p) => [
              {
                texto: 'Ver ficha',
                icono: Eye,
                alElegir: () => navegar(`/productos/${p.id}`),
              },
              ...(escribe
                ? [{ texto: 'Editar', icono: Pencil, alElegir: () => setEditando(p.id) }]
                : []),
              ...(p.controlaStock
                ? [
                    {
                      texto: 'Ver kardex',
                      icono: Boxes,
                      alElegir: () => navegar(`/inventario/${p.id}`),
                    },
                  ]
                : []),
            ]}
            cargando={lista.cargando}
            filtros={
              <>
                <Entrada
                  type="search"
                  className="max-w-sm"
                  aria-label="Buscar"
                  placeholder="Código, nombre, marca o código de barras…"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
                <select
                  aria-label="Categoría"
                  className={claseSelect}
                  value={categoria}
                  onChange={(e) => setCategoria(e.target.value)}
                >
                  <option value="">Todas las categorías</option>
                  {(categorias.datos ?? []).map((c) => (
                    <option key={c.categoria} value={c.categoria}>
                      {c.categoria} ({c.productos})
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Origen"
                  className={claseSelect}
                  value={origen}
                  onChange={(e) => setOrigen(e.target.value as Origen)}
                >
                  <option value="">Todos los orígenes</option>
                  <option value="manual">Creados a mano</option>
                  <option value="csv">Importados de CSV</option>
                  <option value="historial">Del historial</option>
                </select>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={inactivos}
                    onChange={(e) => setInactivos(e.target.checked)}
                  />
                  Incluir inactivos
                </label>
              </>
            }
            vacio={
              lista.datos && (
                <EstadoVacio
                  icono={Package}
                  titulo={q || categoria ? 'Sin productos que coincidan' : 'Aún no hay productos'}
                  descripcion={
                    q || categoria
                      ? 'Pruebe con otra búsqueda o categoría.'
                      : 'Cree uno o impórtelos desde un CSV.'
                  }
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
  const hay = p.exento || p.impuestoAdicionalCodigo || p.origen !== 'manual' || p.fusionadoEnId;
  if (!hay && !p.controlaStock) return null;
  return (
    <div className="flex flex-wrap gap-1">
      {p.exento && <Insignia>exento</Insignia>}
      {p.impuestoAdicionalCodigo && (
        <Insignia title="Código de impuesto adicional del SII">
          imp. {p.impuestoAdicionalCodigo}
        </Insignia>
      )}
      {p.origen !== 'manual' && <Insignia>{ORIGENES[p.origen]}</Insignia>}
      {p.fusionadoEnId && <Insignia tono="alerta">fusionado</Insignia>}
      {p.controlaStock && (
        <Insignia tono={p.stock < 0 ? 'peligro' : 'info'} title="Stock">
          {numero(p.stock)} {p.unidad}
        </Insignia>
      )}
    </div>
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

/** Campo opcional del cuerpo: con valor va; vacío, al editar va `null` (lo quita) y al crear no va. */
function opcional<K extends string, V>(clave: K, valor: V | null, editando: boolean) {
  if (valor !== null) return { [clave]: valor } as Record<K, V>;
  return editando ? ({ [clave]: null } as Record<K, null>) : {};
}

const FORMATOS_FOTO = 'image/jpeg,image/png,image/webp';

/** Foto de la ficha: se sube aparte del formulario, al elegir el archivo. */
function FotoProducto({ producto }: { producto: Producto }) {
  const [tiene, setTiene] = useState(!!producto.tieneFoto);
  const [version, setVersion] = useState(0);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const puede = useSesion().tiene('inventario:modificar');

  const subir = async (archivo: File) => {
    setError(null);
    if (archivo.size > 2 * 1024 * 1024) {
      setError('La foto pesa más de 2 MB: achíquela antes de subirla.');
      return;
    }
    setOcupado(true);
    try {
      await api('PUT', `/productos/${producto.id}/foto`, {
        imagenBase64: await base64DesdeArchivo(archivo),
      });
      setTiene(true);
      setVersion((v) => v + 1);
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(false);
    }
  };

  const quitar = async () => {
    setOcupado(true);
    setError(null);
    try {
      await api('DELETE', `/productos/${producto.id}/foto`);
      setTiene(false);
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div className="fila">
      {tiene ? (
        <img
          src={`/api/v1/productos/${producto.id}/foto?v=${version}`}
          alt={`Foto de ${producto.nombre}`}
          style={{ maxWidth: 160, maxHeight: 160, objectFit: 'contain', borderRadius: 8 }}
        />
      ) : (
        <span className="tenue">Sin foto</span>
      )}
      {puede && (
        <div className="pila">
          <label className="boton">
            {ocupado ? 'Subiendo…' : tiene ? 'Cambiar foto' : 'Subir foto'}
            <input
              type="file"
              accept={FORMATOS_FOTO}
              hidden
              disabled={ocupado}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void subir(f);
              }}
            />
          </label>
          {tiene && (
            <button className="enlace" disabled={ocupado} onClick={() => void quitar()}>
              Quitar foto
            </button>
          )}
          <span className="tenue">JPG, PNG o WebP de hasta 2 MB</span>
        </div>
      )}
      <Aviso>{error}</Aviso>
    </div>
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
    impuesto: producto?.impuestoAdicionalCodigo ? String(producto.impuestoAdicionalCodigo) : '',
    activo: producto?.activo ?? true,
    controlaStock: producto?.controlaStock ?? false,
    marca: producto?.marca ?? '',
    codigoBarras: producto?.codigoBarras ?? '',
    stockMinimo:
      producto?.stockMinimo != null ? String(producto.stockMinimo).replace('.', ',') : '',
    proveedorId: producto?.proveedorPreferidoId ?? '',
  });
  const proveedorActual = useCarga(
    () =>
      producto?.proveedorPreferidoId
        ? get<Empresa>(`/empresas/${producto.proveedorPreferidoId}`)
        : Promise.resolve(undefined),
    [producto?.proveedorPreferidoId],
  );
  const [proveedorNombre, setProveedorNombre] = useState<string | null>(null);
  const nombreProveedor =
    proveedorNombre ??
    (d.proveedorId && d.proveedorId === producto?.proveedorPreferidoId
      ? (proveedorActual.datos?.razonSocial ?? '…')
      : null);
  const barras = limpiarGtin(d.codigoBarras);
  const barrasValido = !barras || validarGtin(barras);
  const minimo = d.stockMinimo.trim() ? leerNumero(d.stockMinimo) : null;
  const minimoValido = minimo === null || (Number.isFinite(minimo) && minimo >= 0);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const categorias = useCategorias();
  const cambiar = (p: Partial<typeof d>) => setD((x) => ({ ...x, ...p }));
  const impuesto = d.impuesto.trim() ? Number(d.impuesto) : null;
  const impuestoValido = impuesto === null || (Number.isInteger(impuesto) && impuesto > 0);
  const impuestoConocido = IMPUESTOS_ADICIONALES.some((i) => String(i.codigo) === d.impuesto);
  const [otroImpuesto, setOtroImpuesto] = useState(!!d.impuesto && !impuestoConocido);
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
      // Igual que la categoría: al editar, vacío lo quita.
      ...(impuesto !== null
        ? { impuestoAdicionalCodigo: impuesto }
        : producto
          ? { impuestoAdicionalCodigo: null }
          : {}),
      activo: d.activo,
      controlaStock: d.tipo === 'bien' && d.controlaStock,
      // Los campos opcionales siguen la regla de la categoría: vacíos, al editar se quitan.
      ...opcional('marca', d.marca.trim() || null, !!producto),
      ...opcional('codigoBarras', barras || null, !!producto),
      ...opcional('stockMinimo', minimo, !!producto),
      ...opcional('proveedorPreferidoId', d.proveedorId || null, !!producto),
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
        <Campo
          etiqueta="Categoría"
          ancho="medio"
          ayuda="Elige una existente para no repetirla con otra grafía"
        >
          <input
            value={d.categoria}
            maxLength={60}
            list="categorias-producto"
            onChange={(e) => cambiar({ categoria: e.target.value })}
          />
          <datalist id="categorias-producto">
            {(categorias.datos ?? []).map((c) => (
              <option key={c.categoria} value={c.categoria} />
            ))}
          </datalist>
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
      <div className="fila">
        <Campo
          etiqueta="Impuesto adicional"
          ancho="largo"
          ayuda="Queda en la ficha; la emisión todavía no lo suma al documento"
        >
          {otroImpuesto ? (
            <input
              className="num"
              inputMode="numeric"
              placeholder="Código del SII"
              value={d.impuesto}
              onChange={(e) => cambiar({ impuesto: e.target.value.replace(/\D/g, '') })}
            />
          ) : (
            <select
              value={d.impuesto}
              onChange={(e) => {
                if (e.target.value === 'otro') {
                  setOtroImpuesto(true);
                  cambiar({ impuesto: '' });
                } else cambiar({ impuesto: e.target.value });
              }}
            >
              <option value="">Ninguno</option>
              {IMPUESTOS_ADICIONALES.map((i) => (
                <option key={i.codigo} value={String(i.codigo)}>
                  {i.codigo} · {i.nombre}
                </option>
              ))}
              <option value="otro">Otro código…</option>
            </select>
          )}
        </Campo>
        {otroImpuesto && (
          <button
            className="enlace"
            onClick={() => {
              setOtroImpuesto(false);
              cambiar({ impuesto: '' });
            }}
          >
            Elegir de la lista
          </button>
        )}
      </div>
      <div className="fila">
        <Campo etiqueta="Marca" ancho="medio">
          <input
            value={d.marca}
            maxLength={60}
            onChange={(e) => cambiar({ marca: e.target.value })}
          />
        </Campo>
        <Campo
          etiqueta="Código de barras"
          ancho="medio"
          ayuda={
            !barras
              ? 'EAN-13, EAN-8, UPC o DUN-14; va al SII junto al código'
              : barrasValido
                ? `${tipoGtin(barras)} válido`
                : 'El dígito verificador no cuadra: revise el número'
          }
        >
          <input
            className="mono"
            inputMode="numeric"
            value={d.codigoBarras}
            maxLength={18}
            aria-invalid={!barrasValido}
            onChange={(e) => cambiar({ codigoBarras: e.target.value })}
          />
        </Campo>
      </div>
      {d.tipo === 'bien' && d.controlaStock && (
        <div className="fila">
          <Campo
            etiqueta="Stock mínimo"
            ancho="corto"
            ayuda={minimoValido ? 'Bajo esto aparece en «Por reponer»' : 'Número igual o mayor a 0'}
          >
            <input
              className="num"
              inputMode="decimal"
              value={d.stockMinimo}
              onChange={(e) => cambiar({ stockMinimo: e.target.value })}
            />
          </Campo>
          <Campo etiqueta="Proveedor preferido" ancho="largo">
            {d.proveedorId ? (
              <div className="fila">
                <span>{nombreProveedor}</span>
                <button
                  className="enlace"
                  onClick={() => {
                    cambiar({ proveedorId: '' });
                    setProveedorNombre(null);
                  }}
                >
                  Cambiar
                </button>
              </div>
            ) : (
              <BuscadorEmpresa
                proveedor
                alElegir={(e) => {
                  cambiar({ proveedorId: e.id });
                  setProveedorNombre(e.razonSocial);
                }}
              />
            )}
          </Campo>
        </div>
      )}
      {producto && <FotoProducto producto={producto} />}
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
          disabled={
            guardando ||
            !d.codigo.trim() ||
            !d.nombre.trim() ||
            !(neto >= 0) ||
            !impuestoValido ||
            !barrasValido ||
            !minimoValido
          }
          onClick={() => void guardar()}
        >
          {guardando ? 'Guardando…' : 'Guardar'}
        </button>
      </div>
    </div>
  );
}
