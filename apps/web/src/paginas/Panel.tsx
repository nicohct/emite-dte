import { useState } from 'react';
import { Link } from 'react-router-dom';
import { get } from '../api';
import { Aviso, Cargando } from '../componentes';
import { ESTADOS, TIPO_CORTO, fecha, numero, pesos } from '../formato';
import { BarrasMeses, SelectorAnio, Variacion, compacto, textoTramo } from '../graficos';
import { useCarga, useEmisor } from '../hooks';
import type { EstadoDte, MontosVenta, PanelVentas } from '../tipos';

/** Venta neta: lo afecto más lo exento, sin IVA. */
export const ventaNeta = (m: MontosVenta): number => m.montoNeto + m.montoExento;

/** Orden en que se muestran los estados ante el SII. */
const ORDEN_ESTADOS: EstadoDte[] = [
  'aceptado',
  'aceptado_reparos',
  'enviado_sii',
  'emitido',
  'rechazado',
  'anulado',
  'folio_anulado',
];

/**
 * Panel de ventas (ADR-022, fase 6): el año por mes frente al anterior, los clientes y productos
 * que más venden y lo que espera algo del SII o de nosotros.
 */
export function Panel() {
  const { emisor } = useEmisor();
  const [anio, setAnio] = useState(new Date().getFullYear());
  const datos = useCarga(
    () => get<PanelVentas>(`/reportes/panel?emisorId=${emisor.id}&anio=${anio}`),
    [emisor.id, anio],
  );
  const d = datos.datos;

  return (
    <div className="pila ancha">
      <div className="titulo">
        <h1>Panel de ventas</h1>
        <div className="filtros">
          <SelectorAnio anio={anio} alCambiar={setAnio} />
        </div>
      </div>
      <p className="tenue">
        Facturas, boletas, notas y documentos de exportación emitidos en producción, incluido el
        historial importado y lo emitido sin XML; las notas de crédito restan. No cuentan
        borradores, rechazados ni anulados, ni lo emitido en certificación.
      </p>
      {datos.cargando && !d && <Cargando />}
      <Aviso>{datos.error}</Aviso>
      {d && <Contenido d={d} />}
    </div>
  );
}

function Contenido({ d }: { d: PanelVentas }) {
  const { actual, anterior } = d.totales;
  const enCurso = !d.actual.hasta.endsWith('-12-31');
  const tramo = textoTramo(d);
  const netoAnio = ventaNeta(actual);
  const estados = ORDEN_ESTADOS.filter((e) => d.estados[e]);

  return (
    <>
      <div className="cifras">
        <div className="cifra">
          <span>Venta neta {enCurso ? `de ${d.anio} a la fecha` : `de ${d.anio}`}</span>
          <strong>{pesos(netoAnio)}</strong>
          <small>
            <Variacion actual={netoAnio} anterior={ventaNeta(anterior)} /> frente a {tramo} (
            {compacto(ventaNeta(anterior))})
          </small>
        </div>
        <div className="cifra">
          <span>IVA débito</span>
          <strong>{pesos(actual.iva)}</strong>
          <small>
            <Variacion actual={actual.iva} anterior={anterior.iva} />
          </small>
        </div>
        <div className="cifra">
          <span>Total facturado</span>
          <strong>{pesos(actual.montoTotal)}</strong>
          <small>con IVA</small>
        </div>
        <div className="cifra">
          <span>Documentos</span>
          <strong>{numero(actual.documentos)}</strong>
          <small>
            {numero(anterior.documentos)} en {tramo}
          </small>
        </div>
        <div className="cifra">
          <span>Clientes</span>
          <strong>{numero(d.totales.clientes)}</strong>
          <small>con ventas en el año</small>
        </div>
      </div>

      <div className="tarjeta">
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
          <h2>Clientes que más compran</h2>
          <div className="tabla-desplazable">
            <table>
              <thead>
                <tr>
                  <th>Cliente</th>
                  <th className="num">Venta neta</th>
                  <th className="num">Del año</th>
                  <th className="num">Docs</th>
                </tr>
              </thead>
              <tbody>
                {d.clientes.map((c) => {
                  const parte = netoAnio > 0 ? (ventaNeta(c) / netoAnio) * 100 : 0;
                  return (
                    <tr key={c.rut}>
                      <td>
                        {c.empresaId ? (
                          <Link to={`/clientes/${c.empresaId}?anio=${d.anio}`}>
                            {c.razonSocial}
                          </Link>
                        ) : (
                          c.razonSocial
                        )}
                      </td>
                      <td className="num">{pesos(ventaNeta(c))}</td>
                      <td className="num sin-corte">
                        <span
                          className="participacion"
                          style={{ width: `${Math.max(3, Math.min(60, parte * 1.5))}px` }}
                        />
                        {numero(Math.round(parte * 10) / 10)} %
                      </td>
                      <td className="num">{c.documentos}</td>
                    </tr>
                  );
                })}
                {d.clientes.length === 0 && (
                  <tr>
                    <td colSpan={4} className="tenue">
                      Sin ventas en el año.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="tarjeta">
          <h2>Productos más vendidos</h2>
          <div className="tabla-desplazable">
            <table>
              <thead>
                <tr>
                  <th>Producto</th>
                  <th className="num">Cantidad</th>
                  <th className="num">Neto</th>
                </tr>
              </thead>
              <tbody>
                {d.productos.map((p) => (
                  <tr key={p.productoId}>
                    <td>
                      <Link to={`/productos/${p.productoId}?anio=${d.anio}`}>{p.nombre}</Link>
                      <div className="tenue mono">{p.codigo}</div>
                    </td>
                    <td className="num">{numero(p.cantidad)}</td>
                    <td className="num">{pesos(p.monto)}</td>
                  </tr>
                ))}
                {d.productos.length === 0 && (
                  <tr>
                    <td colSpan={3} className="tenue">
                      Sin líneas con producto del catálogo en el año.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="tenue">
            Neto de las líneas, sin el descuento global del documento. Lo emitido sin XML no tiene
            líneas.
            {d.lineasSinProducto > 0 &&
              ` Hay ${pesos(d.lineasSinProducto)} en líneas sin producto del catálogo.`}
          </p>
        </div>
      </div>

      <div className="columnas">
        <div className="tarjeta">
          <h2>Ante el SII en {d.anio}</h2>
          {estados.length === 0 ? (
            <p className="tenue">Sin documentos propios emitidos en producción este año.</p>
          ) : (
            <table>
              <tbody>
                {estados.map((e) => (
                  <tr key={e}>
                    <td>
                      <span className={`insignia ${ESTADOS[e].clase}`}>{ESTADOS[e].texto}</span>
                    </td>
                    <td className="num">{numero(d.estados[e])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {d.pendientesSii > 0 ? (
            <Aviso tipo="info">
              {d.pendientesSii} documento(s) esperan la respuesta del SII.{' '}
              <Link to="/envios">Ver envíos pendientes</Link>
            </Aviso>
          ) : (
            <p className="tenue">Nada pendiente en el SII.</p>
          )}
        </div>

        <div className="tarjeta">
          <h2>Recibidos por decidir</h2>
          {d.recibidosPorVencer.cantidad === 0 ? (
            <p className="tenue">Ningún recibido pendiente con plazo de reclamo vigente.</p>
          ) : (
            <>
              <p>
                {d.recibidosPorVencer.cantidad} documento(s) de proveedores por{' '}
                {pesos(d.recibidosPorVencer.montoTotal)} aún se pueden aceptar o reclamar.
              </p>
              <table>
                <thead>
                  <tr>
                    <th>Proveedor</th>
                    <th>Documento</th>
                    <th>Plazo</th>
                    <th className="num">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {d.recibidosPorVencer.proximos.map((r) => (
                    <tr key={r.id}>
                      <td>{r.razonSocialEmisor}</td>
                      <td className="sin-corte">
                        {TIPO_CORTO[r.tipoDte] ?? r.tipoDte} {r.folio}
                      </td>
                      <td className="sin-corte">{fecha(r.plazoReclamo)}</td>
                      <td className="num">{pesos(r.montoTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          <Link to="/recibidos">Ir a Recibidos</Link>
        </div>
      </div>
    </>
  );
}
