import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, archivo, entregar, get, mensajeDeError, post } from '../api';
import { Aviso, Campo, Cargando, Modal } from '../componentes';
import { fecha, fechaHora, hoyChile, monto, nombreTipo, numero, pesos } from '../formato';
import { useCarga, useEmisor, useSesion } from '../hooks';
import type { OrdenCompraDetalle, Pagina, Recibido } from '../tipos';
import { EnviarCorreo } from './EnviarCorreo';
import { EstadoOc, idProveedor } from './OrdenesCompra';
import { useConfirmar } from '../ui/confirmacion';

const FORMAS_PAGO: Record<number, string> = { 1: 'Contado', 2: 'Crédito', 3: 'Sin costo' };
const EDITABLES = ['borrador', 'enviada', 'confirmada'];
const RECIBEN = ['borrador', 'enviada', 'confirmada', 'recibida_parcial'];
const CERRABLES = ['enviada', 'confirmada', 'recibida_parcial', 'recibida'];
const VINCULABLES = ['enviada', 'confirmada', 'recibida_parcial', 'recibida', 'cerrada'];
const ESTADO_RECIBIDO: Record<string, string> = {
  pendiente: 'Por decidir',
  aceptado: 'Aceptado',
  reclamado: 'Reclamado',
};

export function OrdenCompra() {
  const confirmar = useConfirmar();
  const sesion = useSesion();
  const emite = sesion.tiene('compras:modificar');
  const creaImportacion = sesion.tiene('compras:crear');
  const navegar = useNavigate();
  const { id = '' } = useParams();
  const oc = useCarga(() => get<OrdenCompraDetalle>(`/ordenes-compra/${id}`), [id]);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [correo, setCorreo] = useState(false);
  const [recibir, setRecibir] = useState(false);
  const [vincular, setVincular] = useState(false);

  const o = oc.datos;
  const accion = async (nombre: string, fn: () => Promise<unknown>) => {
    setOcupado(nombre);
    setError(null);
    try {
      await fn();
      oc.recargar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(null);
    }
  };
  if (!o) return oc.error ? <Aviso>{oc.error}</Aviso> : <Cargando />;

  const p = o.proveedorSnapshot;
  const enMoneda = (n: number) => monto(n, o.moneda);
  const conRecepciones = o.recepciones.length > 0;
  const pendiente = o.items.reduce((a, i) => a + Math.max(0, i.cantidad - i.cantidadRecibida), 0);
  const cambiarEstado = (estado: string, pedirNota = false) => {
    let nota: string | undefined;
    if (pedirNota) {
      const texto = window.prompt('Motivo (opcional):');
      if (texto === null) return;
      nota = texto.trim() || undefined;
    }
    void accion(estado, () =>
      post(`/ordenes-compra/${o.id}/estado`, { estado, ...(nota ? { nota } : {}) }),
    );
  };

  return (
    <div className="pila ancha">
      <div className="titulo">
        <div>
          <Link to="/ordenes-compra" className="tenue">
            ← Órdenes de compra
          </Link>
          <h1>Orden de compra N° {o.numero}</h1>
        </div>
        <div>
          <EstadoOc estado={o.estado} />
          {o.moneda !== 'CLP' && <span className="insignia gris">{o.moneda}</span>}
          {o.importacionId && (
            <Link to={`/importaciones/${o.importacionId}`} className="insignia azul">
              Importación
            </Link>
          )}
        </div>
      </div>
      {o.estadoNota && (
        <Aviso tipo="info">
          {o.estado}: {o.estadoNota}
        </Aviso>
      )}
      <Aviso tipo="ok">{aviso}</Aviso>
      <Aviso>{error}</Aviso>

      <div className="acciones">
        {emite && RECIBEN.includes(o.estado) && pendiente > 0 && (
          <button className="primario" disabled={!!ocupado} onClick={() => setRecibir(true)}>
            Registrar recepción…
          </button>
        )}
        {emite && EDITABLES.includes(o.estado) && !conRecepciones && (
          <button disabled={!!ocupado} onClick={() => navegar(`/ordenes-compra/${o.id}/editar`)}>
            Editar
          </button>
        )}
        <button
          disabled={!!ocupado}
          onClick={() =>
            void accion('pdf', async () =>
              entregar(
                await archivo(`/ordenes-compra/${o.id}/pdf`),
                `orden-compra-${o.numero}.pdf`,
                'abrir',
              ),
            )
          }
        >
          {ocupado === 'pdf' ? 'Generando…' : 'Ver PDF'}
        </button>
        {emite && o.estado !== 'anulada' && (
          <button disabled={!!ocupado} onClick={() => setCorreo(true)}>
            ✉ Enviar por correo
          </button>
        )}
        {creaImportacion && o.moneda !== 'CLP' && !o.importacionId && o.estado !== 'anulada' && (
          <button
            disabled={!!ocupado}
            title="Abre una carpeta de importación con esta orden, para sumar la DIN y los gastos"
            onClick={() =>
              void accion('importacion', async () => {
                const i = await post<{ id: string }>('/importaciones', {
                  emisorId: o.emisorId,
                  ordenCompraIds: [o.id],
                });
                navegar(`/importaciones/${i.id}`);
              })
            }
          >
            {ocupado === 'importacion' ? 'Creando…' : 'Crear importación'}
          </button>
        )}
        {emite && VINCULABLES.includes(o.estado) && p.rut && (
          <button disabled={!!ocupado} onClick={() => setVincular(true)}>
            Vincular factura…
          </button>
        )}
        {emite && (
          <button
            disabled={!!ocupado}
            onClick={() =>
              void accion('duplicar', async () => {
                const copia = await post<{ id: string }>(`/ordenes-compra/${o.id}/duplicar`);
                navegar(`/ordenes-compra/${copia.id}`);
              })
            }
          >
            Duplicar
          </button>
        )}
        {emite && o.estado === 'borrador' && (
          <button disabled={!!ocupado} onClick={() => cambiarEstado('enviada')}>
            Marcar enviada
          </button>
        )}
        {emite && (o.estado === 'borrador' || o.estado === 'enviada') && (
          <button disabled={!!ocupado} onClick={() => cambiarEstado('confirmada')}>
            Marcar confirmada
          </button>
        )}
        {emite && CERRABLES.includes(o.estado) && (
          <button
            disabled={!!ocupado}
            title="No se espera nada más del proveedor, aunque falte"
            onClick={() => cambiarEstado('cerrada', pendiente > 0)}
          >
            Cerrar
          </button>
        )}
        {emite && EDITABLES.includes(o.estado) && !conRecepciones && (
          <button disabled={!!ocupado} onClick={() => cambiarEstado('anulada', true)}>
            Anular
          </button>
        )}
      </div>

      <section className="tarjeta">
        <h2>Proveedor y entrega</h2>
        <div className="fila arriba">
          <div className="crece">
            <strong>{p.razonSocial}</strong> · {idProveedor(p)}
            {p.codigoPais !== 'CL' && <span className="insignia gris">{p.codigoPais}</span>}
            <div className="tenue">
              {[p.giro, p.direccion && `${p.direccion}${p.comuna ? `, ${p.comuna}` : ''}`]
                .filter(Boolean)
                .join(' · ')}
            </div>
            {(p.contacto || p.correo) && (
              <div className="tenue">{[p.contacto, p.correo].filter(Boolean).join(' · ')}</div>
            )}
          </div>
          <dl className="datos-doc">
            <dt>Fecha</dt>
            <dd>{fecha(o.fechaEmision)}</dd>
            <dt>Entrega</dt>
            <dd>{o.fechaEntrega ? fecha(o.fechaEntrega) : 'sin fecha'}</dd>
            {o.lugarEntrega && (
              <>
                <dt>Lugar</dt>
                <dd>{o.lugarEntrega}</dd>
              </>
            )}
            <dt>Forma de pago</dt>
            <dd>{o.formaPago ? FORMAS_PAGO[o.formaPago] : ''}</dd>
            {o.incoterm && (
              <>
                <dt>Incoterm</dt>
                <dd>{o.incoterm}</dd>
              </>
            )}
            {o.tipoCambio && (
              <>
                <dt>Tipo de cambio</dt>
                <dd>$ {o.tipoCambio.toLocaleString('es-CL', { maximumFractionDigits: 4 })}</dd>
              </>
            )}
            {o.enviadaEn && (
              <>
                <dt>Enviada</dt>
                <dd>{fechaHora(o.enviadaEn)}</dd>
              </>
            )}
          </dl>
        </div>
        {o.condiciones && (
          <p className="prelinea">
            <strong>Condiciones:</strong> {o.condiciones}
          </p>
        )}
        {o.observaciones && <p className="tenue prelinea">Notas internas: {o.observaciones}</p>}
      </section>

      <section className="tarjeta">
        <h2>Detalle</h2>
        <div className="tabla-desplazable">
          <table>
            <thead>
              <tr>
                <th>Código</th>
                <th>Nombre</th>
                <th className="num">Cant.</th>
                <th>Unidad</th>
                <th className="num">Precio</th>
                <th className="num">Desc.</th>
                <th className="num">Monto</th>
                <th className="num">Recibido</th>
              </tr>
            </thead>
            <tbody>
              {o.items.map((i) => (
                <tr key={i.id}>
                  <td className="mono">{i.codigo}</td>
                  <td>
                    {i.nombre}
                    {i.descripcion && <div className="tenue">{i.descripcion}</div>}
                    {i.exento && <span className="insignia gris">exento</span>}
                  </td>
                  <td className="num">{numero(i.cantidad)}</td>
                  <td>{i.unidad}</td>
                  <td className="num">{numero(i.precioUnitario)}</td>
                  <td className="num">{i.descuentoPct ? `${numero(i.descuentoPct)} %` : ''}</td>
                  <td className="num">{enMoneda(i.monto)}</td>
                  <td className={`num ${i.cantidadRecibida >= i.cantidad - 1e-9 ? '' : 'tenue'}`}>
                    {i.cantidadRecibida > 0 ? numero(i.cantidadRecibida) : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="totales">
          {o.descuentoGlobalMonto ? (
            <>
              <dt>Descuento global {o.descuentoGlobalPct}%</dt>
              <dd>−{enMoneda(o.descuentoGlobalMonto)}</dd>
            </>
          ) : null}
          {o.montoNeto > 0 && (
            <>
              <dt>Neto</dt>
              <dd>{enMoneda(o.montoNeto)}</dd>
            </>
          )}
          {o.montoExento > 0 && (
            <>
              <dt>Exento</dt>
              <dd>{enMoneda(o.montoExento)}</dd>
            </>
          )}
          {o.iva > 0 && (
            <>
              <dt>IVA {o.tasaIva} %</dt>
              <dd>{enMoneda(o.iva)}</dd>
            </>
          )}
          <dt className="total">Total</dt>
          <dd className="total">{enMoneda(o.montoTotal)}</dd>
          {o.tipoCambio && o.moneda !== 'CLP' && (
            <>
              <dt className="tenue">En pesos (aprox.)</dt>
              <dd className="tenue">{pesos(o.montoTotal * o.tipoCambio)}</dd>
            </>
          )}
        </dl>
      </section>

      <section className="tarjeta">
        <h2>Recepciones</h2>
        {o.recepciones.length === 0 ? (
          <p className="tenue">
            Todavía no llega nada. Al recibir la mercadería, regístrela con «Registrar recepción»:
            la orden pasa a recibida en parte o recibida.
          </p>
        ) : (
          <ul>
            {o.recepciones.map((r) => (
              <li key={r.id}>
                <strong>{fecha(r.fecha)}</strong> ·{' '}
                {r.items
                  .map((x) => {
                    const item = o.items.find((i) => i.nroLinea === x.nroLinea);
                    return `${numero(x.cantidad)} ${item?.unidad ?? ''} ${item?.nombre ?? `línea ${x.nroLinea}`}`;
                  })
                  .join(', ')}
                {r.nota && <span className="tenue"> · {r.nota}</span>}
                {emite && o.estado !== 'cerrada' && o.estado !== 'anulada' && (
                  <>
                    {' '}
                    <button
                      className="enlace"
                      disabled={!!ocupado}
                      onClick={async () => {
                        if (
                          !(await confirmar({
                            titulo: '¿Deshacer esta recepción?',
                            confirmar: 'Deshacer',
                          }))
                        )
                          return;
                        void accion('deshacer', () =>
                          api('DELETE', `/ordenes-compra/${o.id}/recepciones/${r.id}`),
                        );
                      }}
                    >
                      Deshacer
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="tarjeta">
        <h2>Facturas del proveedor</h2>
        {o.recibidos.length === 0 ? (
          <p className="tenue">
            Sin facturas vinculadas. Una factura que llega a Recibidos con la referencia 801 y el
            número {o.numero} se vincula sola; si no, use «Vincular factura».
          </p>
        ) : (
          <>
            <ul>
              {o.recibidos.map((r) => (
                <li key={r.id}>
                  <Link to={`/recibidos?id=${r.id}`}>
                    {nombreTipo(r.tipoDte)} N° {r.folio}
                  </Link>{' '}
                  · {fecha(r.fechaEmision)} · {pesos(r.montoTotal)} ·{' '}
                  <span className="tenue">{ESTADO_RECIBIDO[r.estado] ?? r.estado}</span>
                  {emite && (
                    <>
                      {' '}
                      <button
                        className="enlace"
                        disabled={!!ocupado}
                        onClick={() =>
                          void accion('desvincular', () =>
                            api('DELETE', `/ordenes-compra/${o.id}/recibidos/${r.id}`),
                          )
                        }
                      >
                        Desvincular
                      </button>
                    </>
                  )}
                </li>
              ))}
            </ul>
            {o.facturado !== null && (
              <p className="tenue">
                Facturado {pesos(o.facturado)} de {pesos(o.montoNeto + o.montoExento)} netos de la
                orden.
              </p>
            )}
          </>
        )}
      </section>

      {correo && (
        <EnviarCorreo
          dte={{
            id: o.id,
            receptorId: o.proveedorId,
            receptorSnapshot: { ...p, rut: p.rut ?? '' },
          }}
          ruta={`/ordenes-compra/${o.id}/enviar-correo`}
          titulo={`Enviar la orden de compra N° ${o.numero} por correo`}
          descripcion={`Se envía el PDF a ${p.razonSocial}.`}
          alCerrar={(encolado) => {
            setCorreo(false);
            if (encolado) {
              setAviso('Correo encolado: se envía en unos segundos.');
              oc.recargar();
            }
          }}
        />
      )}
      {recibir && (
        <Modal titulo="Registrar recepción" alCerrar={() => setRecibir(false)} ancho={720}>
          <Recibir
            orden={o}
            alTerminar={() => {
              setRecibir(false);
              oc.recargar();
            }}
          />
        </Modal>
      )}
      {vincular && (
        <Modal titulo="Vincular factura del proveedor" alCerrar={() => setVincular(false)}>
          <Vincular
            orden={o}
            alTerminar={() => {
              setVincular(false);
              oc.recargar();
            }}
          />
        </Modal>
      )}
    </div>
  );
}

/** Lo que llegó de cada línea, por omisión todo lo pendiente. */
function Recibir({ orden: o, alTerminar }: { orden: OrdenCompraDetalle; alTerminar: () => void }) {
  const [fechaRecepcion, setFecha] = useState(hoyChile());
  const [nota, setNota] = useState('');
  const extranjera = o.moneda !== 'CLP';
  const [cambio, setCambio] = useState(o.tipoCambio ? String(o.tipoCambio).replace('.', ',') : '');
  const [cantidades, setCantidades] = useState<Record<number, string>>(() =>
    Object.fromEntries(
      o.items.map((i) => [
        i.nroLinea,
        String(Math.max(0, i.cantidad - i.cantidadRecibida)).replace('.', ','),
      ]),
    ),
  );
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const leer = (t: string) => Number(t.replace(/\./g, '').replace(',', '.'));
  const lineas = o.items
    .map((i) => ({ nroLinea: i.nroLinea, cantidad: leer(cantidades[i.nroLinea] ?? '0') }))
    .filter((l) => l.cantidad > 0);
  const excede = o.items.some(
    (i) => leer(cantidades[i.nroLinea] ?? '0') > i.cantidad - i.cantidadRecibida + 1e-9,
  );

  const guardar = async () => {
    setOcupado(true);
    setError(null);
    try {
      await post(`/ordenes-compra/${o.id}/recepciones`, {
        fecha: fechaRecepcion,
        lineas,
        ...(nota.trim() ? { nota: nota.trim() } : {}),
        ...(extranjera && leer(cambio) > 0 ? { tipoCambio: leer(cambio) } : {}),
      });
      alTerminar();
    } catch (e) {
      setError(mensajeDeError(e));
      setOcupado(false);
    }
  };

  return (
    <div className="pila">
      <div className="fila">
        <Campo etiqueta="Fecha" ancho="corto">
          <input type="date" value={fechaRecepcion} onChange={(e) => setFecha(e.target.value)} />
        </Campo>
        <Campo etiqueta="Nota" ancho="largo" ayuda="Guía de despacho, bultos, observaciones">
          <input value={nota} maxLength={500} onChange={(e) => setNota(e.target.value)} />
        </Campo>
        {extranjera && (
          <Campo
            etiqueta={`Pesos por ${o.moneda}`}
            ancho="corto"
            ayuda="Valoriza la entrada al inventario; provisional hasta el costeo de la importación"
          >
            <input
              className="num"
              inputMode="decimal"
              value={cambio}
              onChange={(e) => setCambio(e.target.value)}
            />
          </Campo>
        )}
      </div>
      <table>
        <thead>
          <tr>
            <th>Línea</th>
            <th className="num">Pedido</th>
            <th className="num">Ya recibido</th>
            <th className="num">Llega ahora</th>
          </tr>
        </thead>
        <tbody>
          {o.items.map((i) => (
            <tr key={i.id}>
              <td>{i.nombre}</td>
              <td className="num">{numero(i.cantidad)}</td>
              <td className="num tenue">{numero(i.cantidadRecibida)}</td>
              <td className="num">
                <input
                  className="num corto"
                  inputMode="decimal"
                  aria-label={`Cantidad recibida de ${i.nombre}`}
                  value={cantidades[i.nroLinea] ?? ''}
                  onChange={(e) => setCantidades((x) => ({ ...x, [i.nroLinea]: e.target.value }))}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {excede && <Aviso tipo="alerta">Alguna línea supera lo que falta por recibir.</Aviso>}
      <Aviso>{error}</Aviso>
      <div className="acciones">
        <button
          className="primario"
          disabled={ocupado || excede || lineas.length === 0}
          onClick={() => void guardar()}
        >
          {ocupado ? 'Guardando…' : 'Registrar recepción'}
        </button>
      </div>
    </div>
  );
}

/** Facturas del mismo RUT en Recibidos que todavía no tienen orden. */
function Vincular({ orden: o, alTerminar }: { orden: OrdenCompraDetalle; alTerminar: () => void }) {
  const { emisor } = useEmisor();
  const rutProveedor = o.proveedorSnapshot.rut ?? '';
  const candidatos = useCarga(
    () =>
      get<Pagina<Recibido>>(
        `/recibidos?emisorId=${emisor.id}&q=${encodeURIComponent(rutProveedor)}&limit=50`,
      ).then((p) => p.data.filter((r) => r.rutEmisor === rutProveedor && !r.ordenCompraId)),
    [rutProveedor],
  );
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const elegir = async (r: Recibido) => {
    setOcupado(true);
    setError(null);
    try {
      await post(`/ordenes-compra/${o.id}/recibidos`, { recibidoId: r.id });
      alTerminar();
    } catch (e) {
      setError(mensajeDeError(e));
      setOcupado(false);
    }
  };

  return (
    <div className="pila">
      <p className="tenue">
        Documentos de {o.proveedorSnapshot.razonSocial} en Recibidos sin orden de compra.
      </p>
      <Aviso>{candidatos.error ?? error}</Aviso>
      {candidatos.cargando && <Cargando />}
      {candidatos.datos && candidatos.datos.length === 0 && (
        <p className="tenue">No hay documentos de este proveedor por vincular.</p>
      )}
      <ul>
        {candidatos.datos?.map((r) => (
          <li key={r.id}>
            <button className="enlace" disabled={ocupado} onClick={() => void elegir(r)}>
              {nombreTipo(r.tipoDte)} N° {r.folio}
            </button>{' '}
            · {fecha(r.fechaEmision)} · {pesos(r.montoTotal)}
          </li>
        ))}
      </ul>
    </div>
  );
}
