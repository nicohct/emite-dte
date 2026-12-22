import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { get, mensajeDeError } from '../api';
import { Aviso, Cargando, Modal } from '../componentes';
import { ESTADOS, TIPO_CORTO, fecha, numero, pesos, rut } from '../formato';
import { BarrasMeses, SelectorAnio, Variacion, nombreMes, textoTramo } from '../graficos';
import { useCarga, useEmisor, useSesion } from '../hooks';
import type {
  DocumentoVenta,
  Empresa,
  EstadoCuenta,
  EstadoDte,
  FichaCliente,
  FichaProducto,
  SentidoPago,
} from '../tipos';
import { VentanaEstadoCuenta } from './Antiguedad';
import { FormEmpresa } from './Empresas';
import { ventaNeta } from './Panel';
import { FormProducto } from './Productos';

/** Año elegido, guardado en la dirección para volver al mismo con «atrás». */
function useAnio(): [number, (anio: number) => void] {
  const [params, setParams] = useSearchParams();
  const anio = Number(params.get('anio')) || new Date().getFullYear();
  return [anio, (a) => setParams({ anio: String(a) }, { replace: true })];
}

function Documento({ d }: { d: DocumentoVenta }) {
  const nombre = `${TIPO_CORTO[d.tipoDte] ?? `Tipo ${d.tipoDte}`} ${d.folio ?? ''}`;
  return d.fuente === 'dte' ? (
    <Link to={`/documentos/${d.id}`}>{nombre}</Link>
  ) : (
    <span title="Emitido en otro sistema sin XML; datos del registro de ventas del SII">
      {nombre} <span className="tenue">(sin XML)</span>
    </span>
  );
}

function EstadoVenta({ estado }: { estado: string }) {
  const e = ESTADOS[estado as EstadoDte];
  return e ? <span className={`insignia ${e.clase}`}>{e.texto}</span> : <>{estado}</>;
}

/** Ficha de cliente (ADR-022, fase 6): lo que compra, cuándo y cuánto. */
export function FichaClientePagina() {
  const { id } = useParams();
  const [anio, setAnio] = useAnio();
  const datos = useCarga(
    () => get<FichaCliente>(`/reportes/clientes/${id}?anio=${anio}`),
    [id, anio],
  );
  const sesion = useSesion();
  const escribe = sesion.tiene('ventas:modificar', 'compras:modificar');
  const verFinanzas = sesion.tiene('finanzas:ver');
  const [editando, setEditando] = useState<Empresa | null>(null);
  const [errorEditar, setErrorEditar] = useState<string | null>(null);
  const d = datos.datos;
  if (datos.cargando && !d) return <Cargando />;
  if (!d) return <Aviso>{datos.error}</Aviso>;

  const editar = async () => {
    setErrorEditar(null);
    try {
      setEditando(await get<Empresa>(`/empresas/${id}`));
    } catch (e) {
      setErrorEditar(mensajeDeError(e));
    }
  };
  const netoAnio = ventaNeta(d.totales.actual);
  const enCurso = !d.actual.hasta.endsWith('-12-31');
  const primerAnio = d.porAnio[d.porAnio.length - 1]?.anio;

  return (
    <div className="pila ancha">
      <div className="titulo">
        <div>
          <h1>{d.empresa.razonSocial}</h1>
          <span className="tenue">
            {rut(d.empresa.rut)}
            {d.empresa.giro ? ` · ${d.empresa.giro}` : ''}
          </span>
        </div>
        <div className="acciones">
          {escribe && (
            <button className="primario" onClick={() => void editar()}>
              Editar
            </button>
          )}
          <Link className="boton" to={`/documentos?q=${encodeURIComponent(d.empresa.rut)}`}>
            Ver sus documentos
          </Link>
          <Link className="boton" to="/clientes">
            Clientes
          </Link>
        </div>
      </div>
      <Aviso>{datos.error}</Aviso>
      <Aviso>{errorEditar}</Aviso>
      {editando && (
        <Modal titulo={editando.razonSocial} alCerrar={() => setEditando(null)} ancho={860}>
          <FormEmpresa
            empresa={editando}
            alGuardar={() => {
              setEditando(null);
              datos.recargar();
            }}
          />
        </Modal>
      )}

      <div className="cifras">
        <div className="cifra">
          <span>Venta neta {enCurso ? `de ${d.anio} a la fecha` : `en ${d.anio}`}</span>
          <strong>{pesos(netoAnio)}</strong>
          <small>
            <Variacion actual={netoAnio} anterior={ventaNeta(d.totales.anterior)} /> frente a{' '}
            {textoTramo(d)}
          </small>
        </div>
        <div className="cifra">
          <span>Venta neta histórica</span>
          <strong>{pesos(ventaNeta(d.resumen))}</strong>
          <small>{pesos(d.resumen.montoTotal)} con IVA</small>
        </div>
        <div className="cifra">
          <span>Documentos</span>
          <strong>{numero(d.resumen.documentos)}</strong>
          <small>desde {fecha(d.resumen.primera) || '—'}</small>
        </div>
        <div className="cifra">
          <span>Última compra</span>
          <strong>{fecha(d.resumen.ultima) || '—'}</strong>
          <small>{d.productos.length} producto(s) distintos</small>
        </div>
      </div>

      {verFinanzas && id && <SaldosEmpresa empresaId={id} />}

      <div className="tarjeta">
        <div className="filtros">
          <SelectorAnio anio={anio} desde={primerAnio} alCambiar={setAnio} />
        </div>
        <BarrasMeses
          titulo="Venta neta por mes"
          anio={d.anio}
          puntos={d.meses.map((m) => ({
            mes: m.mes,
            actual: ventaNeta(m),
            anterior: ventaNeta(m.anterior),
          }))}
        />
      </div>

      <div className="columnas">
        <div className="tarjeta">
          <h2>Por año</h2>
          <table>
            <thead>
              <tr>
                <th>Año</th>
                <th className="num">Docs</th>
                <th className="num">Venta neta</th>
                <th className="num">Total</th>
              </tr>
            </thead>
            <tbody>
              {d.porAnio.map((a) => (
                <tr key={a.anio}>
                  <td>{a.anio}</td>
                  <td className="num">{a.documentos}</td>
                  <td className="num">{pesos(ventaNeta(a))}</td>
                  <td className="num">{pesos(a.montoTotal)}</td>
                </tr>
              ))}
              {d.porAnio.length === 0 && (
                <tr>
                  <td colSpan={4} className="tenue">
                    Sin ventas a este cliente.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="tarjeta">
          <h2>Facturas a crédito por vencer</h2>
          {d.porVencer.length === 0 ? (
            <p className="tenue">Ninguna factura a crédito vence desde hoy.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Documento</th>
                  <th>Vence</th>
                  <th className="num">Total</th>
                </tr>
              </thead>
              <tbody>
                {d.porVencer.map((v) => (
                  <tr key={v.id}>
                    <td>
                      <Documento d={v} />
                    </td>
                    <td>{fecha(v.fechaVencimiento)}</td>
                    <td className="num">{pesos(v.montoTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="tenue">El sistema aún no registra los pagos: esto no dice si ya pagó.</p>
        </div>
      </div>

      <div className="columnas">
        <div className="tarjeta">
          <h2>Productos que compra</h2>
          <div className="tabla-desplazable">
            <table>
              <thead>
                <tr>
                  <th>Producto</th>
                  <th className="num">Cantidad</th>
                  <th className="num">Neto</th>
                  <th>Última vez</th>
                </tr>
              </thead>
              <tbody>
                {d.productos.map((p) => (
                  <tr key={p.productoId}>
                    <td>
                      <Link to={`/productos/${p.productoId}`}>{p.nombre}</Link>
                    </td>
                    <td className="num">{numero(p.cantidad)}</td>
                    <td className="num">{pesos(p.monto)}</td>
                    <td className="sin-corte">{fecha(p.ultimaVez)}</td>
                  </tr>
                ))}
                {d.productos.length === 0 && (
                  <tr>
                    <td colSpan={4} className="tenue">
                      Sin líneas con producto del catálogo.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="tarjeta">
          <h2>Últimos documentos</h2>
          <div className="tabla-desplazable">
            <table>
              <thead>
                <tr>
                  <th>Documento</th>
                  <th>Fecha</th>
                  <th className="num">Total</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {d.recientes.map((r) => (
                  <tr key={r.id}>
                    <td className="sin-corte">
                      <Documento d={r} />
                    </td>
                    <td className="sin-corte">{fecha(r.fechaEmision)}</td>
                    <td className="num">{pesos(r.montoTotal)}</td>
                    <td>
                      <EstadoVenta estado={r.estado} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Ficha de producto (ADR-022, fase 6): cuánto se vende, a quién y a qué precio. */
export function FichaProductoPagina() {
  const { id } = useParams();
  const [anio, setAnio] = useAnio();
  const datos = useCarga(
    () => get<FichaProducto>(`/reportes/productos/${id}?anio=${anio}`),
    [id, anio],
  );
  const escribe = useSesion().tiene('inventario:modificar');
  const [editando, setEditando] = useState(false);
  const d = datos.datos;
  if (datos.cargando && !d) return <Cargando />;
  if (!d) return <Aviso>{datos.error}</Aviso>;
  {
    editando && (
      <Modal titulo="Producto" alCerrar={() => setEditando(false)} ancho={760}>
        <FormProducto
          id={id}
          alGuardar={() => {
            setEditando(false);
            datos.recargar();
          }}
        />
      </Modal>
    );
  }

  const p = d.producto;
  const { actual, anterior } = d.totales;
  const enCurso = !d.actual.hasta.endsWith('-12-31');
  const primerAnio = d.porAnio[d.porAnio.length - 1]?.anio;
  const conVentas = d.meses.filter((m) => m.cantidad !== 0 || m.anterior.cantidad !== 0);

  return (
    <div className="pila ancha">
      <div className="titulo">
        <div>
          <h1>{p.nombre}</h1>
          <span className="tenue">
            <span className="mono">{p.codigo}</span> · {p.unidad} · precio neto de catálogo{' '}
            {pesos(p.precioNeto)}
            {p.exento ? ' (exento)' : ''}
            {p.activo ? '' : ' · inactivo'}
          </span>
        </div>
        <div className="acciones">
          {escribe && (
            <button className="primario" onClick={() => setEditando(true)}>
              Editar
            </button>
          )}
          <Link className="boton" to={`/documentos?producto=${encodeURIComponent(p.codigo)}`}>
            Ver documentos con este producto
          </Link>
          <Link className="boton" to="/productos">
            Productos
          </Link>
        </div>
      </div>
      <Aviso>{datos.error}</Aviso>

      <div className="cifras">
        <div className="cifra">
          <span>Neto vendido {enCurso ? `de ${d.anio} a la fecha` : `en ${d.anio}`}</span>
          <strong>{pesos(actual.monto)}</strong>
          <small>
            <Variacion actual={actual.monto} anterior={anterior.monto} /> frente a {textoTramo(d)}
          </small>
        </div>
        <div className="cifra">
          <span>Cantidad {enCurso ? 'a la fecha' : `en ${d.anio}`}</span>
          <strong>{numero(actual.cantidad)}</strong>
          <small>
            {p.unidad} · {numero(anterior.cantidad)} en {textoTramo(d)}
          </small>
        </div>
        <div className="cifra">
          <span>Histórico</span>
          <strong>{pesos(d.resumen.monto)}</strong>
          <small>
            {numero(d.resumen.cantidad)} {p.unidad} en {d.resumen.documentos} documento(s)
          </small>
        </div>
        <div className="cifra">
          <span>Clientes</span>
          <strong>{numero(d.resumen.clientes)}</strong>
          <small>última venta {fecha(d.resumen.ultima) || '—'}</small>
        </div>
      </div>

      <div className="tarjeta">
        <div className="filtros">
          <SelectorAnio anio={anio} desde={primerAnio} alCambiar={setAnio} />
        </div>
        <BarrasMeses
          titulo="Neto vendido por mes"
          anio={d.anio}
          puntos={d.meses.map((m) => ({ mes: m.mes, actual: m.monto, anterior: m.anterior.monto }))}
        />
        <p className="tenue">
          Neto de las líneas (las de boleta, sin IVA), sin el descuento global del documento; las
          notas de crédito restan.
        </p>
      </div>

      <div className="columnas">
        <div className="tarjeta">
          <h2>Cantidad y precio por mes</h2>
          {conVentas.length === 0 ? (
            <p className="tenue">
              Sin ventas en {d.anio} ni en {d.anio - 1}.
            </p>
          ) : (
            <div className="tabla-desplazable">
              <table>
                <thead>
                  <tr>
                    <th>Mes</th>
                    <th className="num">Cantidad</th>
                    <th className="num">Precio promedio</th>
                    <th className="num">Cantidad {d.anio - 1}</th>
                  </tr>
                </thead>
                <tbody>
                  {conVentas.map((m) => (
                    <tr key={m.mes}>
                      <td>{nombreMes(m.mes)}</td>
                      <td className="num">{numero(m.cantidad)}</td>
                      <td className="num">
                        {m.precioPromedio === null ? '' : pesos(m.precioPromedio)}
                      </td>
                      <td className="num">{numero(m.anterior.cantidad)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="tarjeta">
          <h2>Por año</h2>
          <table>
            <thead>
              <tr>
                <th>Año</th>
                <th className="num">Docs</th>
                <th className="num">Cantidad</th>
                <th className="num">Neto</th>
              </tr>
            </thead>
            <tbody>
              {d.porAnio.map((a) => (
                <tr key={a.anio}>
                  <td>{a.anio}</td>
                  <td className="num">{a.documentos}</td>
                  <td className="num">{numero(a.cantidad)}</td>
                  <td className="num">{pesos(a.monto)}</td>
                </tr>
              ))}
              {d.porAnio.length === 0 && (
                <tr>
                  <td colSpan={4} className="tenue">
                    Todavía no se ha vendido.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="columnas">
        <div className="tarjeta">
          <h2>Clientes que lo compran</h2>
          <div className="tabla-desplazable">
            <table>
              <thead>
                <tr>
                  <th>Cliente</th>
                  <th className="num">Cantidad</th>
                  <th className="num">Neto</th>
                  <th>Última vez</th>
                </tr>
              </thead>
              <tbody>
                {d.clientes.map((c) => (
                  <tr key={c.rut}>
                    <td>
                      {c.empresaId ? (
                        <Link to={`/clientes/${c.empresaId}`}>{c.razonSocial}</Link>
                      ) : (
                        c.razonSocial
                      )}
                    </td>
                    <td className="num">{numero(c.cantidad)}</td>
                    <td className="num">{pesos(c.monto)}</td>
                    <td className="sin-corte">{fecha(c.ultimaVez)}</td>
                  </tr>
                ))}
                {d.clientes.length === 0 && (
                  <tr>
                    <td colSpan={4} className="tenue">
                      Sin clientes todavía.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="tarjeta">
          <h2>Precios del catálogo</h2>
          {d.precios.length === 0 ? (
            <p className="tenue">Sin cambios de precio registrados.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Desde</th>
                  <th className="num">Precio neto</th>
                </tr>
              </thead>
              <tbody>
                {d.precios.map((x) => (
                  <tr key={x.vigenteDesde}>
                    <td>{fecha(x.vigenteDesde)}</td>
                    <td className="num">{pesos(x.precioNeto)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Lo que el cliente debe y lo que se le debe a él como proveedor, con el estado
 * de cuenta de cada lado.
 */
function SaldosEmpresa({ empresaId }: { empresaId: string }) {
  const { emisor } = useEmisor();
  const [viendo, setViendo] = useState<SentidoPago | null>(null);
  const saldos = useCarga(
    () =>
      Promise.all(
        (['cobro', 'pago'] as const).map((s) =>
          get<EstadoCuenta>(
            `/pagos/estado-cuenta?emisorId=${emisor.id}&empresaId=${empresaId}&sentido=${s}`,
          ),
        ),
      ),
    [emisor.id, empresaId],
  );
  if (!saldos.datos) return <Aviso>{saldos.error}</Aviso>;
  const [cobro, pago] = saldos.datos;
  const vencido = (e: EstadoCuenta) => e.totales.total - e.totales.al_dia;
  if (cobro!.totales.total === 0 && pago!.totales.total === 0) return null;
  return (
    <div className="cifras">
      {(
        [
          ['cobro', cobro!, 'Nos debe'],
          ['pago', pago!, 'Le debemos'],
        ] as const
      )
        .filter(([, e]) => e.totales.total > 0)
        .map(([s, e, titulo]) => (
          <div key={s} className="cifra">
            <span>{titulo}</span>
            <strong>{pesos(e.totales.total)}</strong>
            <small>
              {vencido(e) > 0 ? `${pesos(vencido(e))} vencido · ` : 'Al día · '}
              {e.totales.documentos} doc.{' '}
              <button className="enlace" onClick={() => setViendo(s)}>
                Estado de cuenta
              </button>
            </small>
          </div>
        ))}
      {viendo && (
        <VentanaEstadoCuenta
          empresaId={empresaId}
          sentido={viendo}
          alCerrar={() => setViendo(null)}
        />
      )}
    </div>
  );
}
