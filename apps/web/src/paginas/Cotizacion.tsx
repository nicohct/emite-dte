import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { archivo, claveIdempotencia, entregar, get, mensajeDeError, post } from '../api';
import { Aviso, Campo, Cargando, Modal } from '../componentes';
import { ESTADOS, fecha, fechaHora, nombreTipo, numero, pesos, rut } from '../formato';
import { useCarga, useSesion } from '../hooks';
import type { Cotizacion as CotizacionTipo, DteDetalle } from '../tipos';
import { EstadoCot } from './Cotizaciones';
import { EnviarCorreo } from './EnviarCorreo';

const FORMAS_PAGO: Record<number, string> = { 1: 'Contado', 2: 'Crédito', 3: 'Sin costo' };
const ABIERTAS = ['borrador', 'enviada', 'aceptada', 'vencida'];

export function Cotizacion() {
  const sesion = useSesion();
  const emite = sesion.tiene('ventas:modificar');
  // Facturar crea y emite documentos ante el SII: es una acción sensible de Ventas.
  const factura = sesion.tiene('ventas:sensible');
  const navegar = useNavigate();
  const { id = '' } = useParams();
  const cot = useCarga(() => get<CotizacionTipo>(`/cotizaciones/${id}`), [id]);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [correo, setCorreo] = useState(false);
  const [facturar, setFacturar] = useState(false);
  const [aceptarFacturar, setAceptarFacturar] = useState(false);
  // Desde la lista, «Facturar» llega con ?facturar=1.
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    if (params.get('facturar') !== '1' || !cot.datos) return;
    if (cot.datos.items.every((i) => i.cantidadFacturada === 0)) setAceptarFacturar(true);
    else setFacturar(true);
    const n = new URLSearchParams(params);
    n.delete('facturar');
    setParams(n, { replace: true });
  }, [params, cot.datos]);

  const c = cot.datos;
  const accion = async (nombre: string, fn: () => Promise<unknown>) => {
    setOcupado(nombre);
    setError(null);
    try {
      await fn();
      cot.recargar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(null);
    }
  };
  if (!c) return cot.error ? <Aviso>{cot.error}</Aviso> : <Cargando />;

  const abierta = ABIERTAS.includes(c.estado);
  const pendiente = c.items.reduce((a, i) => a + (i.cantidad - i.cantidadFacturada), 0);
  const nadaFacturado = c.items.every((i) => i.cantidadFacturada === 0);
  const r = c.receptorSnapshot;
  const cambiarEstado = (estado: string, pedirNota = false) => {
    let nota: string | undefined;
    if (pedirNota) {
      const texto = window.prompt('Motivo (opcional):');
      if (texto === null) return;
      nota = texto.trim() || undefined;
    }
    void accion(estado, () =>
      post(`/cotizaciones/${c.id}/estado`, { estado, ...(nota ? { nota } : {}) }),
    );
  };

  return (
    <div className="pila ancha">
      <div className="titulo">
        <div>
          <Link to="/cotizaciones" className="tenue">
            ← Cotizaciones
          </Link>
          <h1>Cotización {c.numeroExterno ?? `N° ${c.numero}`}</h1>
        </div>
        <div>
          <EstadoCot estado={c.estado} />
          {c.origen === 'externa' && (
            <span className="insignia gris">
              {c.origenNombre ?? 'externa'}
              {c.numeroExterno
                ? ` · N° ${c.numero} en Emite DTE`
                : c.idExterno
                  ? ` · ${c.idExterno}`
                  : ''}
            </span>
          )}
        </div>
      </div>
      {c.estadoNota && (
        <Aviso tipo="info">
          {c.estado}: {c.estadoNota}
        </Aviso>
      )}
      <Aviso tipo="ok">{aviso}</Aviso>
      <Aviso>{error}</Aviso>

      <div className="acciones">
        {factura && abierta && pendiente > 0 && nadaFacturado && (
          <button
            className="primario"
            disabled={!!ocupado}
            title="Marca la cotización aceptada y factura todas sus líneas"
            onClick={() => setAceptarFacturar(true)}
          >
            {c.estado === 'aceptada' ? 'Facturar todo…' : 'Aceptar y facturar…'}
          </button>
        )}
        {factura && abierta && pendiente > 0 && (
          <button
            className={nadaFacturado ? undefined : 'primario'}
            disabled={!!ocupado}
            onClick={() => setFacturar(true)}
          >
            {nadaFacturado ? 'Facturar una parte…' : 'Facturar lo pendiente…'}
          </button>
        )}
        {emite && abierta && (
          <button disabled={!!ocupado} onClick={() => navegar(`/cotizaciones/${c.id}/editar`)}>
            Editar
          </button>
        )}
        <button
          disabled={!!ocupado}
          onClick={() =>
            void accion('pdf', async () =>
              entregar(
                await archivo(`/cotizaciones/${c.id}/pdf`),
                `cotizacion-${c.numeroExterno ?? c.numero}.pdf`,
                'abrir',
              ),
            )
          }
        >
          {ocupado === 'pdf' ? 'Generando…' : 'Ver PDF'}
        </button>
        {emite && c.estado !== 'anulada' && (
          <button disabled={!!ocupado} onClick={() => setCorreo(true)}>
            ✉ Enviar por correo
          </button>
        )}
        {emite && (
          <button
            disabled={!!ocupado}
            onClick={() =>
              void accion('duplicar', async () => {
                const copia = await post<CotizacionTipo>(`/cotizaciones/${c.id}/duplicar`);
                navegar(`/cotizaciones/${copia.id}`);
              })
            }
          >
            Duplicar
          </button>
        )}
        {emite && c.estado === 'borrador' && (
          <button disabled={!!ocupado} onClick={() => cambiarEstado('enviada')}>
            Marcar enviada
          </button>
        )}
        {emite && (c.estado === 'enviada' || c.estado === 'vencida') && (
          <button disabled={!!ocupado} onClick={() => cambiarEstado('aceptada')}>
            Marcar aceptada
          </button>
        )}
        {emite && (c.estado === 'enviada' || c.estado === 'aceptada') && (
          <button disabled={!!ocupado} onClick={() => cambiarEstado('rechazada', true)}>
            Marcar rechazada
          </button>
        )}
        {emite && c.estado !== 'anulada' && c.estado !== 'facturada' && (
          <button disabled={!!ocupado} onClick={() => cambiarEstado('anulada', true)}>
            Anular
          </button>
        )}
      </div>

      <section className="tarjeta">
        <h2>Cliente y condiciones</h2>
        <div className="fila arriba">
          <div className="crece">
            <strong>{r.razonSocial}</strong> · {rut(r.rut)}
            <div className="tenue">
              {[r.giro, r.direccion && `${r.direccion}${r.comuna ? `, ${r.comuna}` : ''}`]
                .filter(Boolean)
                .join(' · ')}
            </div>
            {(r.contacto || r.correo) && (
              <div className="tenue">{[r.contacto, r.correo].filter(Boolean).join(' · ')}</div>
            )}
          </div>
          <dl className="datos-doc">
            <dt>Fecha</dt>
            <dd>{fecha(c.fechaEmision)}</dd>
            <dt>Válida hasta</dt>
            <dd>{c.vigenteHasta ? fecha(c.vigenteHasta) : 'sin plazo'}</dd>
            <dt>Forma de pago</dt>
            <dd>{c.formaPago ? FORMAS_PAGO[c.formaPago] : ''}</dd>
            {c.ocNumero && (
              <>
                <dt>OC del cliente</dt>
                <dd>
                  {c.ocNumero}
                  {c.ocFecha ? ` · ${fecha(c.ocFecha)}` : ''}
                </dd>
              </>
            )}
            {c.enviadaEn && (
              <>
                <dt>Enviada</dt>
                <dd>{fechaHora(c.enviadaEn)}</dd>
              </>
            )}
          </dl>
        </div>
        {c.condiciones && (
          <p className="prelinea">
            <strong>Condiciones:</strong> {c.condiciones}
          </p>
        )}
        {c.observaciones && <p className="tenue prelinea">Notas internas: {c.observaciones}</p>}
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
                <th className="num">Precio neto</th>
                <th className="num">Desc.</th>
                <th className="num">Monto</th>
                <th className="num">Facturado</th>
              </tr>
            </thead>
            <tbody>
              {c.items.map((i) => (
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
                  <td className="num">{pesos(i.monto)}</td>
                  <td className="num tenue">
                    {i.cantidadFacturada > 0 ? numero(i.cantidadFacturada) : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="totales">
          {c.montoNeto > 0 && (
            <>
              <dt>Neto</dt>
              <dd>{pesos(c.montoNeto)}</dd>
            </>
          )}
          {c.descuentoGlobalMonto ? (
            <>
              <dt>Descuento global {c.descuentoGlobalPct}%</dt>
              <dd>−{pesos(c.descuentoGlobalMonto)}</dd>
            </>
          ) : null}
          {c.montoExento > 0 && (
            <>
              <dt>Exento</dt>
              <dd>{pesos(c.montoExento)}</dd>
            </>
          )}
          {c.montoNeto > 0 && (
            <>
              <dt>IVA {c.tasaIva} %</dt>
              <dd>{pesos(c.iva)}</dd>
            </>
          )}
          <dt className="total">Total</dt>
          <dd className="total">{pesos(c.montoTotal)}</dd>
        </dl>
      </section>

      {c.dtes && c.dtes.length > 0 && (
        <section className="tarjeta">
          <h2>Documentos facturados desde esta cotización</h2>
          <ul>
            {c.dtes.map((d) => (
              <li key={d.id}>
                <Link to={`/documentos/${d.id}`}>
                  {nombreTipo(d.tipoDte)} {d.folio ? `N° ${d.folio}` : '(borrador)'}
                </Link>{' '}
                · {fecha(d.fechaEmision)} ·{' '}
                <span className={`insignia ${ESTADOS[d.estado]?.clase ?? 'gris'}`}>
                  {ESTADOS[d.estado]?.texto ?? d.estado}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {correo && (
        <EnviarCorreo
          dte={{ id: c.id, receptorId: c.receptorId, receptorSnapshot: c.receptorSnapshot }}
          ruta={`/cotizaciones/${c.id}/enviar-correo`}
          titulo={`Enviar la cotización ${c.numeroExterno ?? `N° ${c.numero}`} por correo`}
          descripcion={`Se envía el PDF a ${r.razonSocial}.`}
          alCerrar={(encolado) => {
            setCorreo(false);
            if (encolado) {
              setAviso('Correo encolado: se envía en unos segundos.');
              cot.recargar();
            }
          }}
        />
      )}
      {aceptarFacturar && (
        <Modal
          titulo={c.estado === 'aceptada' ? 'Facturar la cotización' : 'Aceptar y facturar'}
          alCerrar={() => setAceptarFacturar(false)}
          ancho={560}
        >
          <AceptarFacturar
            cotizacion={c}
            alTerminar={(ruta) => {
              setAceptarFacturar(false);
              navegar(ruta);
            }}
          />
        </Modal>
      )}
      {facturar && (
        <Modal
          titulo="Facturar desde la cotización"
          alCerrar={() => setFacturar(false)}
          ancho={720}
        >
          <Facturar
            cotizacion={c}
            alTerminar={(dte) => {
              setFacturar(false);
              navegar(`/emitir?editar=${dte.id}`);
            }}
          />
        </Modal>
      )}
    </div>
  );
}

/**
 * En un paso: marca la cotización aceptada, crea la factura con todas sus líneas y la emite. «Revisar
 * antes» deja la factura como borrador abierto en Emitir. Si la emisión falla, el borrador queda.
 */
function AceptarFacturar({
  cotizacion: c,
  alTerminar,
}: {
  cotizacion: CotizacionTipo;
  alTerminar: (ruta: string) => void;
}) {
  const todoExento = c.items.every((i) => i.exento);
  const [tipoDte, setTipoDte] = useState<33 | 34>(todoExento ? 34 : 33);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<'emitir' | 'revisar' | null>(null);
  // Un doble clic no emite dos veces; el borrador creado se reutiliza si se reintenta.
  const claveEmitir = useRef(claveIdempotencia());
  const borrador = useRef<string | null>(null);

  const ejecutar = async (modo: 'emitir' | 'revisar') => {
    setOcupado(modo);
    setError(null);
    try {
      if (!borrador.current) {
        if (c.estado !== 'aceptada') {
          await post(`/cotizaciones/${c.id}/estado`, { estado: 'aceptada' });
        }
        const dte = await post<DteDetalle>(`/cotizaciones/${c.id}/facturar`, { tipoDte });
        borrador.current = dte.id;
      }
      if (modo === 'revisar') {
        alTerminar(`/emitir?editar=${borrador.current}`);
        return;
      }
      await post(
        `/dtes/${borrador.current}/emitir`,
        {},
        { 'idempotency-key': claveEmitir.current },
      );
      alTerminar(`/documentos/${borrador.current}`);
    } catch (e) {
      setError(
        borrador.current
          ? `${mensajeDeError(e)} La factura quedó como borrador: puede revisarla y emitirla desde «Revisar antes».`
          : mensajeDeError(e),
      );
      setOcupado(null);
    }
  };

  return (
    <div className="pila">
      <p>
        Se emitirá una <strong>{tipoDte === 34 ? 'factura exenta' : 'factura electrónica'}</strong>{' '}
        a <strong>{c.receptorSnapshot.razonSocial}</strong> ({rut(c.receptorSnapshot.rut)}) por{' '}
        <strong>{pesos(c.montoTotal)}</strong>, con las {c.items.length}{' '}
        {c.items.length === 1 ? 'línea' : 'líneas'} de la cotización y su referencia
        {c.ocNumero ? ' y la orden de compra del cliente' : ''}.
      </p>
      {c.estado !== 'aceptada' && (
        <p className="tenue">La cotización queda marcada como aceptada.</p>
      )}
      <p className="tenue">
        Se asigna el folio, se timbra, se firma y se envía al SII. Un documento emitido no se puede
        modificar: se corrige con una nota de crédito o débito.
      </p>
      {!todoExento && c.items.some((i) => i.exento) ? null : (
        <Campo etiqueta="Documento" ancho="medio">
          <select
            value={tipoDte}
            onChange={(e) => setTipoDte(Number(e.target.value) as 33 | 34)}
            disabled={!!ocupado || !!borrador.current}
          >
            <option value={33}>Factura electrónica</option>
            <option value={34}>Factura no afecta o exenta</option>
          </select>
        </Campo>
      )}
      <Aviso>{error}</Aviso>
      <div className="acciones">
        <button disabled={!!ocupado} onClick={() => void ejecutar('revisar')}>
          {ocupado === 'revisar' ? 'Creando borrador…' : 'Revisar antes'}
        </button>
        <button
          className="primario"
          autoFocus
          disabled={!!ocupado}
          onClick={() => void ejecutar('emitir')}
        >
          {ocupado === 'emitir' ? 'Emitiendo…' : 'Emitir factura'}
        </button>
      </div>
    </div>
  );
}

/** Elegir el tipo de documento y cuánto de cada línea; crea un borrador que se revisa en Emitir. */
function Facturar({
  cotizacion: c,
  alTerminar,
}: {
  cotizacion: CotizacionTipo;
  alTerminar: (dte: DteDetalle) => void;
}) {
  const [tipoDte, setTipoDte] = useState<33 | 34 | 52>(33);
  const [cantidades, setCantidades] = useState<Record<number, string>>(() =>
    Object.fromEntries(
      c.items.map((i) => [i.nroLinea, String(i.cantidad - i.cantidadFacturada).replace('.', ',')]),
    ),
  );
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const leer = (t: string) => Number(t.replace(/\./g, '').replace(',', '.'));
  const lineas = c.items
    .map((i) => ({ nroLinea: i.nroLinea, cantidad: leer(cantidades[i.nroLinea] ?? '0') }))
    .filter((l) => l.cantidad > 0);
  const excede = c.items.some(
    (i) => leer(cantidades[i.nroLinea] ?? '0') > i.cantidad - i.cantidadFacturada + 1e-9,
  );

  const crear = async () => {
    setOcupado(true);
    setError(null);
    try {
      const dte = await post<DteDetalle>(`/cotizaciones/${c.id}/facturar`, { tipoDte, lineas });
      alTerminar(dte);
    } catch (e) {
      setError(mensajeDeError(e));
      setOcupado(false);
    }
  };

  return (
    <div className="pila">
      <p className="tenue">
        Se crea un borrador con estas líneas y la referencia a la cotización; se revisa y se emite
        en «Emitir». Lo que no se facture ahora queda pendiente para otro documento.
      </p>
      <Campo etiqueta="Documento" ancho="medio">
        <select
          value={tipoDte}
          onChange={(e) => setTipoDte(Number(e.target.value) as 33 | 34 | 52)}
        >
          <option value={33}>Factura electrónica</option>
          <option value={34}>Factura no afecta o exenta</option>
          <option value={52}>Guía de despacho</option>
        </select>
      </Campo>
      <table>
        <thead>
          <tr>
            <th>Línea</th>
            <th className="num">Cotizado</th>
            <th className="num">Ya facturado</th>
            <th className="num">Facturar ahora</th>
          </tr>
        </thead>
        <tbody>
          {c.items.map((i) => (
            <tr key={i.id}>
              <td>{i.nombre}</td>
              <td className="num">{numero(i.cantidad)}</td>
              <td className="num tenue">{numero(i.cantidadFacturada)}</td>
              <td className="num">
                <input
                  className="num corto"
                  inputMode="decimal"
                  value={cantidades[i.nroLinea] ?? ''}
                  onChange={(e) => setCantidades((x) => ({ ...x, [i.nroLinea]: e.target.value }))}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {excede && <Aviso tipo="alerta">Alguna línea supera lo que falta por facturar.</Aviso>}
      <Aviso>{error}</Aviso>
      <div className="acciones">
        <button
          className="primario"
          disabled={ocupado || excede || lineas.length === 0}
          onClick={() => void crear()}
        >
          {ocupado ? 'Creando borrador…' : 'Crear borrador y revisar'}
        </button>
      </div>
    </div>
  );
}
