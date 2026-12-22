import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, get, mensajeDeError, post } from '../api';
import { Aviso, Campo, Cargando } from '../componentes';
import { TIPO_CORTO, fecha, fechaHora, numero, pesos, rut } from '../formato';
import { useCarga, useDiferido, useEmisor, useSesion } from '../hooks';
import { mesActual } from '../listados';
import type {
  CalculoIva,
  ConfigIva,
  CuadraturaRcv,
  EstadoRcv,
  F29Periodo,
  OperacionRcv,
  Pagina,
  RcvDocumento,
  RcvPeriodo,
  RcvSeccionVista,
  ResultadoCargaRcv,
  TareaSii,
  TotalesTipoRcv,
} from '../tipos';

const ESTADOS: Record<EstadoRcv, string> = {
  REGISTRO: 'Registro',
  PENDIENTE: 'Pendientes',
  NO_INCLUIR: 'No incluir',
  RECLAMADO: 'Reclamados',
};

const CUADRATURA: Record<CuadraturaRcv, { texto: string; clase: string; ayuda: string }> = {
  coincide: { texto: 'Coincide', clase: 'verde', ayuda: 'Mismos montos que el documento propio' },
  monto_distinto: {
    texto: 'Monto distinto',
    clase: 'amarillo',
    ayuda: 'El SII informa montos distintos',
  },
  solo_sii: { texto: 'Sólo SII', clase: 'rojo', ayuda: 'El SII lo tiene y el sistema no' },
};

const ORIGEN_REMANENTE = {
  declarado: 'declarado el mes anterior',
  estimado: 'estimado por el sistema para el mes anterior',
  configuracion: 'remanente inicial configurado',
  ninguno: 'sin remanente anterior',
} as const;

const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

function nombreMes(periodo: string): string {
  const [a, m] = periodo.split('-').map(Number);
  return `${MESES[(m ?? 1) - 1]} de ${a}`;
}

function mesAnterior(periodo: string): string {
  const [a, m] = periodo.split('-').map(Number) as [number, number];
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`;
}

/** El CSV del RCV viene en UTF-8; si no lo es, se lee como latin1 (tildes intactas en ambos). */
async function leerTexto(f: File): Promise<string> {
  const bytes = await f.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('iso-8859-1').decode(bytes);
  }
}

const sumar = (xs: TotalesTipoRcv[], k: keyof TotalesTipoRcv): number =>
  xs.reduce((a, t) => a + Number(t[k] ?? 0), 0);

/**
 * Registro de Compras y Ventas del SII por mes (ADR-024): totales oficiales traídos con el
 * certificado, detalle subido desde el CSV de sii.cl, cuadratura con lo propio e IVA del F29.
 */
export function Registro() {
  const { emisor } = useEmisor();
  const { tiene } = useSesion();
  // ?periodo= llega desde «Cerrar mes».
  const [params] = useSearchParams();
  const [periodo, setPeriodo] = useState(
    /^\d{4}-\d{2}$/.test(params.get('periodo') ?? '')
      ? params.get('periodo')!
      : mesAnterior(mesActual()),
  );
  const [pestana, setPestana] = useState<'ventas' | 'compras' | 'iva'>('ventas');
  const [version, setVersion] = useState(0);
  const [subiendo, setSubiendo] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lanzando, setLanzando] = useState(false);
  const datos = useCarga(
    () => get<RcvPeriodo>(`/registro/${periodo}?emisorId=${emisor.id}`),
    [periodo, emisor.id, version],
  );
  const recargar = () => setVersion((v) => v + 1);
  const d = datos.datos;
  const consulta = `emisorId=${emisor.id}`;

  const traerTotales = async () => {
    setError(null);
    setAviso(null);
    setLanzando(true);
    try {
      await post<TareaSii>(`/emisores/${emisor.id}/tareas-sii/registro`, {
        desde: periodo,
        hasta: periodo,
      });
      setAviso(
        'Tarea creada: el worker consulta los totales del SII con el certificado. Al terminar, recargue esta página.',
      );
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setLanzando(false);
    }
  };

  const hayDetalle = d?.secciones.some((s) => s.detalleEn) ?? false;

  return (
    <div className="pila ancha">
      <div className="titulo">
        <h1>Registro de compras y ventas</h1>
        <div className="acciones">
          {hayDetalle && (
            <>
              <a
                className="boton"
                href={`/api/v1/registro/${periodo}/exportar?${consulta}&formato=csv`}
                download
              >
                Exportar CSV
              </a>
              <a
                className="boton"
                href={`/api/v1/registro/${periodo}/exportar?${consulta}&formato=xlsx`}
                download
              >
                Exportar Excel
              </a>
            </>
          )}
          {tiene('finanzas:sensible') && (
            <button
              onClick={() => void traerTotales()}
              disabled={lanzando}
              title="Consulta los totales oficiales del RCV de este mes con el certificado (una sesión corta con el SII)"
            >
              Traer totales del SII
            </button>
          )}
          {tiene('finanzas:crear') && (
            <button className="primario" onClick={() => setSubiendo((s) => !s)}>
              Subir CSV del SII
            </button>
          )}
        </div>
      </div>
      <p className="tenue">
        El registro oficial del SII, tal como él lo tiene: la base del IVA del F29. Los totales se
        traen con el certificado; el detalle documento a documento se descarga a mano en sii.cl
        (Registro de Compras y Ventas → «Descargar Detalles», ventas por mes y compras por cada
        estado) y se sube aquí. Cada documento se compara con lo propio: lo emitido (Documentos) y
        lo recibido (Recibidos).
      </p>
      <div className="filtros">
        <label>
          Mes{' '}
          <input
            type="month"
            value={periodo}
            max={mesActual()}
            onChange={(e) => e.target.value && setPeriodo(e.target.value)}
          />
        </label>
        <div className="segmentos">
          {(['ventas', 'compras', 'iva'] as const).map((p) => (
            <button key={p} className={pestana === p ? 'activo' : ''} onClick={() => setPestana(p)}>
              {p === 'iva' ? 'IVA del F29' : p === 'ventas' ? 'Ventas' : 'Compras'}
            </button>
          ))}
        </div>
      </div>
      {subiendo && (
        <SubirCsv
          periodo={periodo}
          alCargar={(mensaje) => {
            setAviso(mensaje);
            setSubiendo(false);
            recargar();
          }}
        />
      )}
      <Aviso tipo="ok">{aviso}</Aviso>
      <Aviso>{error}</Aviso>
      {datos.cargando && !d && <Cargando />}
      <Aviso>{datos.error}</Aviso>
      {d && pestana !== 'iva' && (
        <Operacion
          periodo={periodo}
          operacion={pestana}
          datos={d}
          secciones={d.secciones.filter((s) => s.operacion === pestana)}
        />
      )}
      {d && pestana === 'iva' && <PestanaIva periodo={periodo} datos={d} alCambiar={recargar} />}
    </div>
  );
}

function SubirCsv({ periodo, alCargar }: { periodo: string; alCargar: (mensaje: string) => void }) {
  const { emisor } = useEmisor();
  const [archivos, setArchivos] = useState<File[]>([]);
  const [manual, setManual] = useState<{ operacion: OperacionRcv | ''; estado: EstadoRcv | '' }>({
    operacion: '',
    estado: '',
  });
  const [resultado, setResultado] = useState<ResultadoCargaRcv | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const enviar = async (simular: boolean) => {
    setOcupado(true);
    setError(null);
    try {
      const r = await post<ResultadoCargaRcv>('/registro/cargar', {
        emisorId: emisor.id,
        simular,
        ...(archivos.length === 1 && manual.operacion
          ? {
              periodo,
              operacion: manual.operacion,
              estado: manual.estado || (manual.operacion === 'ventas' ? 'REGISTRO' : undefined),
            }
          : {}),
        archivos: await Promise.all(
          archivos.map(async (f) => ({ nombre: f.name, contenido: await leerTexto(f) })),
        ),
      });
      setResultado(r);
      if (!simular) {
        const ok = r.archivos.filter((a) => a.cuadratura);
        alCargar(
          `${ok.length} archivo(s) cargado(s): ${ok.map((a) => `${a.nombre} (${a.filas} documentos)`).join(', ')}`,
        );
      }
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(false);
    }
  };

  const listos = resultado?.simulado && resultado.archivos.some((a) => a.cuadratura);

  return (
    <section className="tarjeta pila">
      <h2>Subir el detalle del RCV</h2>
      <p className="tenue">
        En sii.cl, Registro de Compras y Ventas, elija el mes y use «Descargar Detalles»: en Venta
        un archivo (<span className="mono">RCV_VENTA_&lt;rut&gt;_AAAAMM.csv</span>); en Compra uno
        por pestaña: Registro, Pendientes, No incluir y Reclamados (
        <span className="mono">RCV_COMPRA_&lt;ESTADO&gt;_&lt;rut&gt;_AAAAMM.csv</span>). El nombre
        dice el mes y la sección; si lo cambió, indíquelos abajo con un solo archivo. Volver a subir
        un archivo reemplaza el detalle de esa sección.
      </p>
      <div className="fila arriba">
        <Campo etiqueta="Archivos CSV del RCV" ancho="medio">
          <input
            type="file"
            accept=".csv,text/csv"
            multiple
            onChange={(e) => {
              setArchivos([...(e.target.files ?? [])]);
              setResultado(null);
            }}
          />
        </Campo>
        {archivos.length === 1 && (
          <>
            <Campo etiqueta={`Sección (si el nombre no la dice): mes ${periodo}`} ancho="corto">
              <select
                value={manual.operacion}
                onChange={(e) =>
                  setManual({ operacion: e.target.value as OperacionRcv | '', estado: '' })
                }
              >
                <option value="">Según el nombre</option>
                <option value="ventas">Ventas</option>
                <option value="compras">Compras</option>
              </select>
            </Campo>
            {manual.operacion === 'compras' && (
              <Campo etiqueta="Estado" ancho="corto">
                <select
                  value={manual.estado}
                  onChange={(e) =>
                    setManual((m) => ({ ...m, estado: e.target.value as EstadoRcv | '' }))
                  }
                >
                  <option value="">Elija…</option>
                  {Object.entries(ESTADOS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </Campo>
            )}
          </>
        )}
      </div>
      <div className="acciones">
        <button disabled={!archivos.length || ocupado} onClick={() => void enviar(true)}>
          Revisar
        </button>
        <button
          className="primario"
          disabled={!listos || ocupado}
          onClick={() => void enviar(false)}
        >
          Cargar
        </button>
      </div>
      {ocupado && <Cargando texto="Leyendo los archivos…" />}
      <Aviso>{error}</Aviso>
      {resultado && (
        <ul>
          {resultado.archivos.map((a) => (
            <li key={a.nombre}>
              <strong>{a.nombre}</strong>
              {a.periodo &&
                ` · ${a.periodo} · ${a.operacion} · ${a.estado ? ESTADOS[a.estado] : ''}`}
              {a.cuadratura && (
                <>
                  {' '}
                  · {a.filas} documentos ({a.cuadratura.coincide} coinciden,{' '}
                  {a.cuadratura.monto_distinto} con monto distinto, {a.cuadratura.solo_sii} sólo en
                  el SII)
                  {a.repetidas ? ` · ${a.repetidas} repetidos` : ''}
                  {a.filasAnteriores ? ` · reemplaza ${a.filasAnteriores} cargados antes` : ''}
                </>
              )}
              {a.avisos.map((v) => (
                <div key={v} className="tenue">
                  {v}
                </div>
              ))}
              {a.errores.length > 0 && (
                <ul className="error">
                  {a.errores.slice(0, 10).map((e) => (
                    <li key={`${e.linea}-${e.motivo}`}>
                      {e.linea ? `Línea ${e.linea}: ` : ''}
                      {e.motivo}
                    </li>
                  ))}
                  {a.errores.length > 10 && <li>… y {a.errores.length - 10} más</li>}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function TablaTotales({
  titulo,
  filas,
  compras,
}: {
  titulo: string;
  filas: TotalesTipoRcv[];
  compras: boolean;
}) {
  if (filas.length === 0) return null;
  return (
    <div className="tabla-desplazable">
      <table>
        <thead>
          <tr>
            <th>{titulo}</th>
            <th className="num">Docs</th>
            <th className="num">Exento</th>
            <th className="num">Neto</th>
            <th className="num">{compras ? 'IVA recup.' : 'IVA'}</th>
            {compras && <th className="num">No recup.</th>}
            {compras && <th className="num">Uso común</th>}
            {compras && <th className="num">Activo fijo</th>}
            <th className="num">Total</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((t) => (
            <tr key={t.tipoDte}>
              <td>
                {TIPO_CORTO[t.tipoDte] ?? t.nombre ?? `Tipo ${t.tipoDte}`}{' '}
                <span className="tenue mono">{t.tipoDte}</span>
              </td>
              <td className="num">{numero(t.documentos)}</td>
              <td className="num">{pesos(t.montoExento)}</td>
              <td className="num">{pesos(t.montoNeto)}</td>
              <td className="num">{pesos(t.iva)}</td>
              {compras && <td className="num">{pesos(t.ivaNoRecuperable)}</td>}
              {compras && <td className="num">{pesos(t.ivaUsoComun)}</td>}
              {compras && <td className="num">{pesos(t.ivaActivoFijo)}</td>}
              <td className="num">{pesos(t.montoTotal)}</td>
            </tr>
          ))}
          <tr>
            <td>
              <strong>Total</strong>
            </td>
            <td className="num">{numero(sumar(filas, 'documentos'))}</td>
            <td className="num">{pesos(sumar(filas, 'montoExento'))}</td>
            <td className="num">{pesos(sumar(filas, 'montoNeto'))}</td>
            <td className="num">{pesos(sumar(filas, 'iva'))}</td>
            {compras && <td className="num">{pesos(sumar(filas, 'ivaNoRecuperable'))}</td>}
            {compras && <td className="num">{pesos(sumar(filas, 'ivaUsoComun'))}</td>}
            {compras && <td className="num">{pesos(sumar(filas, 'ivaActivoFijo'))}</td>}
            <td className="num">{pesos(sumar(filas, 'montoTotal'))}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function Operacion({
  periodo,
  operacion,
  datos,
  secciones,
}: {
  periodo: string;
  operacion: OperacionRcv;
  datos: RcvPeriodo;
  secciones: RcvSeccionVista[];
}) {
  const [estado, setEstado] = useState<EstadoRcv>('REGISTRO');
  const seccion = secciones.find((s) => s.estado === estado) ?? secciones[0];
  const propios = operacion === 'ventas' ? datos.propios.ventas : datos.propios.compras;
  const compras = operacion === 'compras';
  const soloPropio = operacion === 'ventas' ? datos.soloPropio.ventas : datos.soloPropio.compras;
  const totalSii = seccion?.resumenSii ? sumar(seccion.resumenSii, 'montoTotal') : null;
  const totalDetalle = seccion?.detalleEn ? sumar(seccion.detalle, 'montoTotal') : null;
  const totalPropio = sumar(propios, 'montoTotal');
  return (
    <div className="pila">
      {compras && (
        <div className="segmentos">
          {(Object.keys(ESTADOS) as EstadoRcv[]).map((e) => {
            const s = secciones.find((x) => x.estado === e);
            return (
              <button key={e} className={estado === e ? 'activo' : ''} onClick={() => setEstado(e)}>
                {ESTADOS[e]}
                {s?.detalleEn
                  ? ` (${s.filas})`
                  : s?.resumenSii
                    ? ` (${sumar(s.resumenSii, 'documentos')})`
                    : ''}
              </button>
            );
          })}
        </div>
      )}
      <div className="barra-totales">
        <span>
          SII (totales oficiales){' '}
          <strong>{totalSii === null ? 'sin traer' : pesos(totalSii)}</strong>
          {seccion?.resumenEn && <span className="tenue"> · {fechaHora(seccion.resumenEn)}</span>}
        </span>
        <span>
          Detalle cargado{' '}
          <strong>{totalDetalle === null ? 'sin cargar' : pesos(totalDetalle)}</strong>
          {seccion?.detalleEn && (
            <span className="tenue">
              {' '}
              · {seccion.archivoNombre} · {fechaHora(seccion.detalleEn)}
              {seccion.filasConError ? ` · ${seccion.filasConError} filas con error` : ''}
            </span>
          )}
        </span>
        {estado === 'REGISTRO' && (
          <span>
            Propio ({operacion === 'ventas' ? 'emitido en el mes' : 'recibido en el mes'}){' '}
            <strong>{pesos(totalPropio)}</strong>
          </span>
        )}
        {totalSii !== null && totalDetalle !== null && totalSii !== totalDetalle && (
          <span
            className="insignia amarillo"
            title="El detalle cargado no suma lo mismo que los totales oficiales: el CSV está incompleto o desactualizado"
          >
            Detalle ≠ totales del SII
          </span>
        )}
        {seccion?.detalleEn && (
          <span>
            <span className="insignia verde">{seccion.cuadratura.coincide} coinciden</span>{' '}
            {seccion.cuadratura.monto_distinto > 0 && (
              <span className="insignia amarillo">
                {seccion.cuadratura.monto_distinto} monto distinto
              </span>
            )}{' '}
            {seccion.cuadratura.solo_sii > 0 && (
              <span className="insignia rojo">{seccion.cuadratura.solo_sii} sólo en el SII</span>
            )}
          </span>
        )}
      </div>
      {seccion?.resumenSii && (
        <TablaTotales
          titulo="Según el SII (totales oficiales)"
          filas={seccion.resumenSii}
          compras={compras}
        />
      )}
      {seccion?.detalleEn && !seccion.resumenSii && (
        <TablaTotales titulo="Detalle cargado" filas={seccion.detalle} compras={compras} />
      )}
      {estado === 'REGISTRO' && (
        <TablaTotales
          titulo={
            operacion === 'ventas' ? 'Propio: emitido en el mes' : 'Propio: recibido en el mes'
          }
          filas={propios}
          compras={false}
        />
      )}
      {!seccion?.resumenSii && !seccion?.detalleEn && (
        <Aviso tipo="info">
          Nada del SII para {ESTADOS[estado].toLowerCase()} de {operacion} en {nombreMes(periodo)}:
          traiga los totales con el certificado o suba el CSV.
        </Aviso>
      )}
      {seccion?.detalleEn && (
        <TablaDocumentos periodo={periodo} operacion={operacion} estado={estado} />
      )}
      {estado === 'REGISTRO' && soloPropio.length > 0 && (
        <section className="tarjeta pila">
          <h2>
            {operacion === 'ventas'
              ? 'Emitido por el sistema y no listado por el SII'
              : 'Recibido en la bandeja y no listado por el SII'}{' '}
            ({soloPropio.length})
          </h2>
          <p className="tenue">
            {operacion === 'ventas'
              ? 'Documentos propios con fecha de emisión en el mes que no aparecen en el registro de ventas: rechazados, nunca enviados o registrados en otro período.'
              : 'Recibidos en la bandeja durante el mes que no aparecen en ninguna sección del registro de compras del período: el SII los asigna al mes en que él los recibió.'}
          </p>
          <div className="tabla-desplazable">
            <table>
              <thead>
                <tr>
                  <th>Documento</th>
                  <th>{operacion === 'ventas' ? 'Cliente' : 'Proveedor'}</th>
                  <th>Emisión</th>
                  <th className="num">Total</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {operacion === 'ventas'
                  ? datos.soloPropio.ventas.map((v) => (
                      <tr key={v.id}>
                        <td className="sin-corte">
                          {v.fuente === 'dte' ? (
                            <Link to={`/documentos/${v.id}`}>
                              {TIPO_CORTO[v.tipoDte] ?? v.tipoDte} {v.folio}
                            </Link>
                          ) : (
                            `${TIPO_CORTO[v.tipoDte] ?? v.tipoDte} ${v.folio}`
                          )}
                        </td>
                        <td>
                          {v.receptorRazonSocial}
                          <div className="tenue">{rut(v.receptorRut)}</div>
                        </td>
                        <td className="sin-corte">{fecha(v.fechaEmision)}</td>
                        <td className="num">{pesos(v.montoTotal)}</td>
                        <td>{v.estado}</td>
                      </tr>
                    ))
                  : datos.soloPropio.compras.map((c) => (
                      <tr key={c.id}>
                        <td className="sin-corte">
                          {TIPO_CORTO[c.tipoDte] ?? c.tipoDte} {c.folio}
                        </td>
                        <td>
                          {c.razonSocialEmisor}
                          <div className="tenue">{rut(c.rutEmisor)}</div>
                        </td>
                        <td className="sin-corte">
                          {fecha(c.fechaEmision)}
                          <div className="tenue">recibido {fechaHora(c.recibidoEn)}</div>
                        </td>
                        <td className="num">{pesos(c.montoTotal)}</td>
                        <td>{c.estado}</td>
                      </tr>
                    ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

function TablaDocumentos({
  periodo,
  operacion,
  estado,
}: {
  periodo: string;
  operacion: OperacionRcv;
  estado: EstadoRcv;
}) {
  const { emisor } = useEmisor();
  const { tiene } = useSesion();
  const [q, setQ] = useState('');
  const [cuadratura, setCuadratura] = useState<CuadraturaRcv | ''>('');
  const [cursor, setCursor] = useState<string | null>(null);
  const qDiferido = useDiferido(q);
  const p = new URLSearchParams({ emisorId: emisor.id, operacion, estado, limit: '100' });
  if (qDiferido.trim()) p.set('q', qDiferido.trim());
  if (cuadratura) p.set('cuadratura', cuadratura);
  if (cursor) p.set('cursor', cursor);
  const consulta = p.toString();
  const lista = useCarga(
    () => get<Pagina<RcvDocumento>>(`/registro/${periodo}/documentos?${consulta}`),
    [periodo, consulta],
  );
  const compras = operacion === 'compras';
  return (
    <div className="pila">
      <div className="filtros">
        <input
          type="search"
          value={q}
          placeholder={compras ? 'Proveedor, RUT o folio' : 'Cliente, RUT o folio'}
          onChange={(e) => {
            setQ(e.target.value);
            setCursor(null);
          }}
        />
        <select
          value={cuadratura}
          aria-label="Cuadratura"
          onChange={(e) => {
            setCuadratura(e.target.value as CuadraturaRcv | '');
            setCursor(null);
          }}
        >
          <option value="">Toda la cuadratura</option>
          {(Object.keys(CUADRATURA) as CuadraturaRcv[]).map((c) => (
            <option key={c} value={c}>
              {CUADRATURA[c].texto}
            </option>
          ))}
        </select>
        {operacion === 'ventas' && cuadratura === 'solo_sii' && (
          <Link to="/importar-historial" className="tenue">
            Cargar los folios que faltan como documentos sin XML →
          </Link>
        )}
        {compras && cuadratura === 'solo_sii' && (
          <span className="tenue">
            No están en la bandeja: llegan por la casilla de intercambio o{' '}
            {tiene('administracion:modificar', 'finanzas:sensible') ? (
              <Link to="/traer-sii">se traen del SII →</Link>
            ) : (
              'un administrador los trae del SII'
            )}{' '}
            · <Link to="/recibidos">Recibidos</Link>
          </span>
        )}
      </div>
      {lista.cargando && !lista.datos && <Cargando />}
      <Aviso>{lista.error}</Aviso>
      {lista.datos && lista.datos.data.length === 0 && (
        <p className="tenue">Sin documentos con este filtro.</p>
      )}
      {lista.datos && lista.datos.data.length > 0 && (
        <div className="tabla-desplazable">
          <table>
            <thead>
              <tr>
                <th>Documento</th>
                <th>{compras ? 'Proveedor' : 'Cliente'}</th>
                <th>Emisión</th>
                {compras && <th>Recepción SII</th>}
                <th>Tipo</th>
                <th className="num">Neto</th>
                <th className="num">Exento</th>
                <th className="num">{compras ? 'IVA recup.' : 'IVA'}</th>
                {compras && <th className="num">Otro IVA</th>}
                <th className="num">Total</th>
                <th>Cuadratura</th>
              </tr>
            </thead>
            <tbody>
              {lista.datos.data.map((r) => {
                const c = CUADRATURA[r.cuadratura];
                const otroIva = r.ivaNoRecuperable + r.ivaUsoComun + r.ivaActivoFijo;
                const enlace = r.dteId
                  ? `/documentos/${r.dteId}`
                  : r.dteSinXmlId
                    ? '/documentos/sin-xml'
                    : r.dteRecibidoId
                      ? `/recibidos?q=${r.folio}`
                      : null;
                return (
                  <tr key={r.id}>
                    <td className="sin-corte">
                      {enlace ? (
                        <Link to={enlace}>
                          {TIPO_CORTO[r.tipoDte] ?? r.tipoDte}{' '}
                          <span className="mono">{r.folio}</span>
                        </Link>
                      ) : (
                        <>
                          {TIPO_CORTO[r.tipoDte] ?? r.tipoDte}{' '}
                          <span className="mono">{r.folio}</span>
                        </>
                      )}
                      {r.refTipo && (
                        <div className="tenue">
                          ref. {r.refTipo} {r.refFolio}
                        </div>
                      )}
                    </td>
                    <td>
                      {r.razonSocial}
                      <div className="tenue">{rut(r.rutContraparte)}</div>
                    </td>
                    <td className="sin-corte">{fecha(r.fechaEmision)}</td>
                    {compras && (
                      <td className="sin-corte">
                        {fechaHora(r.fechaRecepcionSii)}
                        {r.fechaAcuse && <div className="tenue">acuse {fecha(r.fechaAcuse)}</div>}
                        {r.fechaReclamo && (
                          <div className="tenue">reclamo {fecha(r.fechaReclamo)}</div>
                        )}
                      </td>
                    )}
                    <td>{r.tipoTransaccion}</td>
                    <td className="num">{pesos(r.montoNeto)}</td>
                    <td className="num">{pesos(r.montoExento)}</td>
                    <td className="num">{pesos(r.iva)}</td>
                    {compras && (
                      <td
                        className="num"
                        title={`No recuperable ${pesos(r.ivaNoRecuperable)}${r.codigoIvaNoRecuperable ? ` (código ${r.codigoIvaNoRecuperable})` : ''} · uso común ${pesos(r.ivaUsoComun)} · activo fijo ${pesos(r.ivaActivoFijo)}`}
                      >
                        {otroIva ? pesos(otroIva) : ''}
                      </td>
                    )}
                    <td className="num">{pesos(r.montoTotal)}</td>
                    <td>
                      <span
                        className={`insignia ${c.clase}`}
                        title={
                          r.diferencias
                            ? Object.entries(r.diferencias)
                                .map(
                                  ([k, v]) =>
                                    `${k}: SII ${pesos(v.sii)} / propio ${pesos(v.propio)}`,
                                )
                                .join(' · ')
                            : c.ayuda
                        }
                      >
                        {c.texto}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {lista.datos?.next_cursor && (
        <div>
          <button onClick={() => setCursor(lista.datos!.next_cursor)}>Más</button>
        </div>
      )}
    </div>
  );
}

function Linea({
  texto,
  monto,
  fuerte,
  nota,
}: {
  texto: string;
  monto: number;
  fuerte?: boolean;
  nota?: string;
}) {
  return (
    <>
      <dt className={fuerte ? 'total' : undefined}>
        {texto}
        {nota && <div className="tenue">{nota}</div>}
      </dt>
      <dd className={fuerte ? 'total' : undefined}>{pesos(monto)}</dd>
    </>
  );
}

function PestanaIva({
  periodo,
  datos,
  alCambiar,
}: {
  periodo: string;
  datos: RcvPeriodo;
  alCambiar: () => void;
}) {
  const { emisor } = useEmisor();
  const { tiene } = useSesion();
  const calculo = useCarga(
    () => get<CalculoIva>(`/registro/${periodo}/iva?emisorId=${emisor.id}`),
    [periodo, emisor.id, datos],
  );
  const c = calculo.datos;
  const p = datos.f29?.propuestaSii ?? null;
  const dif = c && p?.total != null ? c.totalAPagar - p.total : null;
  return (
    <div className="pila">
      {calculo.cargando && !c && <Cargando texto="Calculando…" />}
      <Aviso>{calculo.error}</Aviso>
      {c && (
        <>
          <section className="tarjeta pila">
            <h2>{c.texto}</h2>
            <p className="tenue">
              Estimación a partir del registro (ventas: {c.fuentes.ventas}; compras:{' '}
              {c.fuentes.compras}). La declaración se hace en sii.cl y puede diferir de la propuesta
              del SII.
            </p>
            {p?.total != null && dif !== null && (
              <Aviso tipo={dif === 0 ? 'ok' : 'alerta'}>
                {dif === 0
                  ? `Coincide con la propuesta de F29 del SII (${pesos(p.total)}).`
                  : `La propuesta de F29 del SII dice ${pesos(p.total)}: diferencia de ${pesos(dif)} respecto de la estimación.`}
              </Aviso>
            )}
            <dl className="totales">
              {c.debito.lineas.map((l) => (
                <Linea
                  key={`d${l.tipoDte}`}
                  texto={`Débito: ${TIPO_CORTO[l.tipoDte] ?? `tipo ${l.tipoDte}`} (${l.documentos})${l.signo === -1 ? ', resta' : l.signo === 0 ? ', sin IVA' : ''}`}
                  monto={l.monto}
                />
              ))}
              <Linea texto="Débito fiscal" monto={c.debito.total} fuerte />
              {c.credito.lineas.map((l) => (
                <Linea
                  key={`c${l.tipoDte}`}
                  texto={`Crédito: ${TIPO_CORTO[l.tipoDte] ?? `tipo ${l.tipoDte}`} (${l.documentos})${l.signo === -1 ? ', resta' : l.signo === 0 ? ', sin IVA' : ''}`}
                  monto={l.monto}
                />
              ))}
              <Linea
                texto="Crédito fiscal"
                monto={c.credito.total}
                fuerte
                nota={`no recuperable excluido: ${pesos(c.credito.ivaNoRecuperable)} · uso común aparte: ${pesos(c.credito.ivaUsoComun)}`}
              />
              <Linea
                texto="Remanente del mes anterior"
                monto={c.remanenteAnterior.monto}
                nota={ORIGEN_REMANENTE[c.remanenteAnterior.origen]}
              />
              <Linea
                texto={
                  c.ivaDeterminado >= 0 ? 'IVA determinado' : 'Remanente para el mes siguiente'
                }
                monto={Math.abs(c.ivaDeterminado)}
                fuerte
              />
              {c.ppm && (
                <Linea
                  texto={`PPM ${c.ppm.tasa} % sobre ${pesos(c.ppm.base)}`}
                  monto={c.ppm.monto}
                />
              )}
              <Linea
                texto={`Total estimado a pagar el ${fecha(c.fechaPago)}`}
                monto={c.totalAPagar}
                fuerte
              />
            </dl>
            {(c.porDecidir.documentos > 0 || c.porDecidir.enBandeja > 0) && (
              <Aviso tipo="alerta">
                Compras por decidir: {c.porDecidir.documentos} pendientes de acuse en el SII (
                {pesos(c.porDecidir.iva)} de IVA)
                {c.porDecidir.enBandeja > 0 &&
                  ` y ${c.porDecidir.enBandeja} en la bandeja de Recibidos sin aceptar ni reclamar (${pesos(c.porDecidir.ivaBandeja)})`}
                . El crédito depende de que queden en registro.
              </Aviso>
            )}
            <details>
              <summary>{c.avisos.length} aviso(s) del cálculo</summary>
              <ul className="tenue">
                {c.avisos.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </details>
          </section>
          {tiene('finanzas:modificar') && (
            <FormularioF29 periodo={periodo} f29={datos.f29} alGuardar={alCambiar} />
          )}
          {tiene('finanzas:modificar') && (
            <FormularioConfig config={datos.config} alGuardar={alCambiar} />
          )}
        </>
      )}
    </div>
  );
}

const entero = (v: string): number | null =>
  v.trim() === '' ? null : Number(v.replace(/\./g, ''));
const texto = (v: number | null | undefined): string =>
  v === null || v === undefined ? '' : String(v);

function FormularioF29({
  periodo,
  f29,
  alGuardar,
}: {
  periodo: string;
  f29: F29Periodo | null;
  alGuardar: () => void;
}) {
  const { emisor } = useEmisor();
  const [propuesta, setPropuesta] = useState({
    debito: texto(f29?.propuestaSii?.debito),
    credito: texto(f29?.propuestaSii?.credito),
    remanenteAnterior: texto(f29?.propuestaSii?.remanenteAnterior),
    total: texto(f29?.propuestaSii?.total),
  });
  const [declarado, setDeclarado] = useState({
    total: texto(f29?.declarado?.total),
    remanenteSiguiente: texto(f29?.declarado?.remanenteSiguiente),
    fecha: f29?.declarado?.fecha ?? '',
  });
  const [nota, setNota] = useState(f29?.nota ?? '');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const guardar = async () => {
    setError(null);
    setOk(null);
    try {
      await api('PUT', `/registro/${periodo}/f29`, {
        emisorId: emisor.id,
        propuestaSii: {
          debito: entero(propuesta.debito),
          credito: entero(propuesta.credito),
          remanenteAnterior: entero(propuesta.remanenteAnterior),
          total: entero(propuesta.total),
        },
        declarado: {
          total: entero(declarado.total),
          remanenteSiguiente: entero(declarado.remanenteSiguiente),
          fecha: declarado.fecha || null,
        },
        nota: nota.trim() || null,
      });
      setOk('Guardado.');
      alGuardar();
    } catch (e) {
      setError(mensajeDeError(e));
    }
  };
  const campo = (
    etiqueta: string,
    valor: string,
    poner: (v: string) => void,
    tipo: 'numero' | 'fecha' = 'numero',
  ) => (
    <Campo etiqueta={etiqueta} ancho="corto">
      {tipo === 'fecha' ? (
        <input type="date" value={valor} onChange={(e) => poner(e.target.value)} />
      ) : (
        <input
          inputMode="numeric"
          value={valor}
          onChange={(e) => poner(e.target.value.replace(/[^\d-]/g, ''))}
        />
      )}
    </Campo>
  );
  return (
    <section className="tarjeta pila">
      <h2>Propuesta del SII y declaración de {nombreMes(periodo)}</h2>
      <p className="tenue">
        Anote lo que muestra la propuesta de F29 en sii.cl para comparar con la estimación y, cuando
        declare, el total pagado y el remanente que quedó: el remanente declarado es con el que
        parte el cálculo del mes siguiente.
      </p>
      <div className="fila arriba">
        {campo('Propuesta: débito fiscal', propuesta.debito, (v) =>
          setPropuesta((p) => ({ ...p, debito: v })),
        )}
        {campo('Propuesta: crédito fiscal', propuesta.credito, (v) =>
          setPropuesta((p) => ({ ...p, credito: v })),
        )}
        {campo('Propuesta: remanente anterior', propuesta.remanenteAnterior, (v) =>
          setPropuesta((p) => ({ ...p, remanenteAnterior: v })),
        )}
        {campo('Propuesta: total a pagar', propuesta.total, (v) =>
          setPropuesta((p) => ({ ...p, total: v })),
        )}
      </div>
      <div className="fila arriba">
        {campo('Declarado: total pagado', declarado.total, (v) =>
          setDeclarado((d) => ({ ...d, total: v })),
        )}
        {campo('Declarado: remanente para el mes siguiente', declarado.remanenteSiguiente, (v) =>
          setDeclarado((d) => ({ ...d, remanenteSiguiente: v })),
        )}
        {campo(
          'Fecha de la declaración',
          declarado.fecha,
          (v) => setDeclarado((d) => ({ ...d, fecha: v })),
          'fecha',
        )}
      </div>
      <Campo etiqueta="Nota" ancho="largo">
        <input value={nota} maxLength={500} onChange={(e) => setNota(e.target.value)} />
      </Campo>
      <div className="acciones">
        <button className="primario" onClick={() => void guardar()}>
          Guardar
        </button>
      </div>
      <Aviso tipo="ok">{ok}</Aviso>
      <Aviso>{error}</Aviso>
    </section>
  );
}

function FormularioConfig({ config, alGuardar }: { config: ConfigIva; alGuardar: () => void }) {
  const { emisor } = useEmisor();
  const [diaPago, setDiaPago] = useState<12 | 20>(config.diaPago);
  const [ppm, setPpm] = useState(config.ppmTasa === null ? '' : String(config.ppmTasa));
  const [remanente, setRemanente] = useState({
    periodo: config.remanenteInicial?.periodo ?? '',
    monto: texto(config.remanenteInicial?.monto),
  });
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const guardar = async () => {
    setError(null);
    setOk(null);
    try {
      await api('PUT', '/registro/config', {
        emisorId: emisor.id,
        diaPago,
        ppmTasa: ppm.trim() === '' ? null : Number(ppm.replace(',', '.')),
        remanenteInicial:
          remanente.periodo && remanente.monto.trim() !== ''
            ? { periodo: remanente.periodo, monto: Number(remanente.monto) }
            : null,
      });
      setOk('Configuración guardada.');
      alGuardar();
    } catch (e) {
      setError(mensajeDeError(e));
    }
  };
  return (
    <section className="tarjeta pila">
      <h2>Configuración del IVA</h2>
      <div className="fila arriba">
        <Campo
          etiqueta="Día de pago del F29"
          ancho="corto"
          ayuda="20 si se declara por internet y se paga en línea (consta en la cartola tributaria); si no, 12"
        >
          <select value={diaPago} onChange={(e) => setDiaPago(Number(e.target.value) as 12 | 20)}>
            <option value={12}>12 del mes siguiente</option>
            <option value={20}>20 del mes siguiente</option>
          </select>
        </Campo>
        <Campo etiqueta="PPM (% de los ingresos brutos)" ancho="corto" ayuda="Vacío: no se calcula">
          <input inputMode="decimal" value={ppm} onChange={(e) => setPpm(e.target.value)} />
        </Campo>
        <Campo
          etiqueta="Remanente inicial: mes del que viene"
          ancho="corto"
          ayuda="El remanente que quedó de ese mes para el siguiente; sirve mientras no haya declaraciones anotadas"
        >
          <input
            type="month"
            value={remanente.periodo}
            onChange={(e) => setRemanente((r) => ({ ...r, periodo: e.target.value }))}
          />
        </Campo>
        <Campo etiqueta="Remanente inicial: monto" ancho="corto">
          <input
            inputMode="numeric"
            value={remanente.monto}
            onChange={(e) =>
              setRemanente((r) => ({ ...r, monto: e.target.value.replace(/\D/g, '') }))
            }
          />
        </Campo>
      </div>
      <div className="acciones">
        <button onClick={() => void guardar()}>Guardar configuración</button>
      </div>
      <Aviso tipo="ok">{ok}</Aviso>
      <Aviso>{error}</Aviso>
    </section>
  );
}
