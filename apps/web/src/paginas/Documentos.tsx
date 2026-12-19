import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { get } from '../api';
import { Aviso, Cargando, Estado } from '../componentes';
import {
  EN_PROCESO,
  ESTADOS,
  TIPO_CORTO,
  fecha,
  fechaHora,
  hoyChile,
  pesos,
  rut,
  sumarDias,
} from '../formato';
import { useCarga, useDiferido, useEmisor, useIntervalo, useSesion } from '../hooks';
import {
  BarraTotales,
  SelectorColumnas,
  Th,
  mesActual,
  useColumnas,
  type Columna,
} from '../listados';
import type { DteListado, Pagina } from '../tipos';
import { EnviarCorreo, EnviarVarios, enviable } from './EnviarCorreo';

const GRUPOS_ESTADO: Record<string, { texto: string; estados: string }> = {
  '': { texto: 'Todos', estados: '' },
  proceso: { texto: 'En proceso', estados: 'emitido,enviado_sii' },
  aceptados: { texto: 'Aceptados', estados: 'aceptado,aceptado_reparos' },
  rechazados: { texto: 'Rechazados', estados: 'rechazado' },
  borradores: { texto: 'Borradores', estados: 'borrador' },
  importados: {
    texto: 'Importados (otro sistema y sistema gratuito del SII)',
    estados: 'importado',
  },
  descartados: { texto: 'Borradores descartados', estados: 'descartado' },
};

const FORMAS_PAGO: Record<number, string> = { 1: 'Contado', 2: 'Crédito', 3: 'Sin costo' };

const COLUMNAS: Columna[] = [
  { clave: 'fecha', titulo: 'Fecha', orden: 'fecha' },
  { clave: 'documento', titulo: 'Documento', orden: 'tipo' },
  { clave: 'folio', titulo: 'Folio', orden: 'folio', num: true },
  { clave: 'receptor', titulo: 'Receptor', orden: 'receptor' },
  { clave: 'neto', titulo: 'Neto', num: true },
  { clave: 'iva', titulo: 'IVA', num: true },
  { clave: 'total', titulo: 'Total', orden: 'total', num: true },
  { clave: 'estado', titulo: 'Estado SII', orden: 'estado' },
  { clave: 'seguimiento', titulo: 'Seguimiento' },
  { clave: 'correo', titulo: 'Correo' },
  { clave: 'vencimiento', titulo: 'Vencimiento', orden: 'vencimiento' },
  { clave: 'pago', titulo: 'Pago' },
  { clave: 'creado', titulo: 'Creado', orden: 'creado' },
  { clave: 'origen', titulo: 'Origen' },
];
const POR_OMISION = ['fecha', 'documento', 'folio', 'receptor', 'total', 'estado', 'seguimiento'];

/** Parámetros del filtro que viajan en la URL y van tal cual a la API. */
const PARAMETROS = [
  'tipo',
  'desde',
  'hasta',
  'periodo',
  'folio',
  'monto_min',
  'monto_max',
  'producto',
  'correo',
  'forma_pago',
  'vence_desde',
  'vence_hasta',
  'ref_tipo',
  'ref_folio',
  'origen',
  'orden',
  'direccion',
] as const;

/** Vistas guardadas: un conjunto de filtros con nombre. */
const VISTAS: Array<{ nombre: string; params: Record<string, string> }> = [
  { nombre: 'Este mes', params: { periodo: mesActual() } },
  { nombre: 'Sin correo', params: { estado: 'aceptados', correo: 'no' } },
  {
    nombre: 'Por vencer',
    params: {
      estado: 'aceptados',
      forma_pago: '2',
      vence_desde: hoyChile(),
      vence_hasta: sumarDias(hoyChile(), 30),
      orden: 'vencimiento',
      direccion: 'asc',
    },
  },
  { nombre: 'Borradores', params: { estado: 'borradores' } },
];

export function Documentos() {
  const { emisor } = useEmisor();
  const emite = useSesion().puede('dte:emitir');
  const navegar = useNavigate();
  const [params, setParams] = useSearchParams();
  const filtro = (clave: string) => params.get(clave) ?? '';
  const poner = (clave: string, valor: string) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (valor) n.set(clave, valor);
        else n.delete(clave);
        return n;
      },
      { replace: true },
    );
  const [q, setQ] = useState(filtro('q'));
  const qDiferido = useDiferido(q);
  const [masFiltros, setMasFiltros] = useState(
    () =>
      !!(
        filtro('monto_min') ||
        filtro('monto_max') ||
        filtro('producto') ||
        filtro('correo') ||
        filtro('forma_pago') ||
        filtro('vence_desde') ||
        filtro('ref_tipo') ||
        filtro('periodo') ||
        filtro('origen')
      ),
  );
  const orden = filtro('orden') || 'fecha';
  const direccion = (filtro('direccion') || 'desc') as 'asc' | 'desc';
  const { columnas, visibles, alternar, restablecer } = useColumnas(
    'documentos.2',
    COLUMNAS,
    POR_OMISION,
  );

  const consulta = new URLSearchParams({ emisorId: emisor.id });
  for (const p of PARAMETROS) if (filtro(p)) consulta.set(p, filtro(p));
  const grupo = GRUPOS_ESTADO[filtro('estado')];
  if (grupo?.estados) consulta.set('estado', grupo.estados);
  if (qDiferido.trim()) consulta.set('q', qDiferido.trim());
  const base = consulta.toString();
  const ruta = `/dtes?${base}&limit=50`;

  const [mas, setMas] = useState<DteListado[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const lista = useCarga(async () => {
    const p = await get<Pagina<DteListado>>(ruta);
    setMas([]);
    setCursor(p.next_cursor);
    return p.data;
  }, [ruta]);
  const filas = [...(lista.datos ?? []), ...mas];
  const [correoDe, setCorreoDe] = useState<DteListado | null>(null);
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [enviandoVarios, setEnviandoVarios] = useState(false);
  const enviables = filas.filter(enviable);
  const seleccion = enviables.filter((d) => marcados.has(d.id));
  const alternarMarca = (id: string) =>
    setMarcados((m) => {
      const n = new Set(m);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  // Mientras haya documentos esperando al SII, se refresca solo.
  useIntervalo(
    lista.recargar,
    8000,
    filas.some((d) => EN_PROCESO.includes(d.estado)),
  );

  const cargarMas = async () => {
    if (!cursor) return;
    const p = await get<Pagina<DteListado>>(`${ruta}&cursor=${cursor}`);
    setMas((m) => [...m, ...p.data]);
    setCursor(p.next_cursor);
  };

  const ordenarPor = (columna: string) => {
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        if ((n.get('orden') || 'fecha') === columna) {
          n.set('direccion', (n.get('direccion') || 'desc') === 'asc' ? 'desc' : 'asc');
        } else {
          n.set('orden', columna);
          n.set('direccion', columna === 'receptor' || columna === 'vencimiento' ? 'asc' : 'desc');
        }
        return n;
      },
      { replace: true },
    );
  };
  const aplicarVista = (vista: Record<string, string>) => {
    setQ('');
    setParams(new URLSearchParams(vista), { replace: true });
  };
  const limpiar = () => {
    setQ('');
    setParams(new URLSearchParams(), { replace: true });
  };
  const hayFiltros = [...params.keys()].length > 0 || q !== '';

  const celda = (c: Columna, d: DteListado) => {
    switch (c.clave) {
      case 'fecha':
        return fecha(d.fechaEmision);
      case 'documento':
        return TIPO_CORTO[d.tipoDte] ?? d.tipoDte;
      case 'folio':
        return <span className="mono">{d.folio ?? '—'}</span>;
      case 'receptor':
        return (
          <>
            {d.receptorSnapshot.razonSocial}
            <div className="tenue">{rut(d.receptorSnapshot.rut)}</div>
          </>
        );
      case 'neto':
        return pesos(d.montoNeto);
      case 'iva':
        return pesos(d.iva);
      case 'total':
        return pesos(d.montoTotal);
      case 'estado':
        return <Estado estado={d.estado} detalle={d.estadoSiiDetalle} />;
      case 'seguimiento':
        return <Seguimiento dte={d} />;
      case 'correo':
        return (
          <span className="tenue" title={d.enviadoReceptorEn ? fechaHora(d.enviadoReceptorEn) : ''}>
            {d.enviadoReceptorEn ? 'Enviado' : ''}
          </span>
        );
      case 'vencimiento':
        return <span className="tenue">{d.fechaVencimiento ? fecha(d.fechaVencimiento) : ''}</span>;
      case 'pago':
        return <span className="tenue">{FORMAS_PAGO[d.formaPago] ?? d.formaPago}</span>;
      case 'creado':
        return <span className="tenue">{fechaHora(d.createdAt)}</span>;
      case 'origen':
        return <span className="tenue">{d.origen === 'propio' ? '' : d.origen}</span>;
      default:
        return null;
    }
  };

  return (
    <div className="pila ancha">
      <div className="titulo">
        <h1>Documentos</h1>
        <div className="acciones">
          <a className="boton" href={`/api/v1/dtes/exportar?${base}`} download="documentos.csv">
            Exportar CSV
          </a>
          <SelectorColumnas
            todas={COLUMNAS}
            visibles={visibles}
            alternar={alternar}
            restablecer={restablecer}
          />
          <Link to="/documentos/sin-xml" className="boton">
            Sin XML
          </Link>
          {emite && (
            <Link to="/emitir" className="boton primario">
              + Emitir documento
            </Link>
          )}
        </div>
      </div>
      <div className="vistas">
        <span className="tenue">Vistas:</span>
        {VISTAS.map((v) => (
          <button key={v.nombre} className="enlace" onClick={() => aplicarVista(v.params)}>
            {v.nombre}
          </button>
        ))}
        {hayFiltros && (
          <button className="enlace" onClick={limpiar}>
            Limpiar filtros
          </button>
        )}
      </div>
      <div className="filtros">
        <input
          type="search"
          placeholder="Cliente o RUT…"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            poner('q', e.target.value);
          }}
        />
        <select
          value={filtro('tipo')}
          onChange={(e) => poner('tipo', e.target.value)}
          aria-label="Tipo"
        >
          <option value="">Todos los tipos</option>
          {[33, 34, 52, 56, 61, 39, 41].map((t) => (
            <option key={t} value={t}>
              {TIPO_CORTO[t] ?? t}
            </option>
          ))}
        </select>
        <select
          value={filtro('estado')}
          onChange={(e) => poner('estado', e.target.value)}
          aria-label="Estado"
        >
          {Object.entries(GRUPOS_ESTADO).map(([k, v]) => (
            <option key={k} value={k}>
              {v.texto}
            </option>
          ))}
        </select>
        <label>
          Desde{' '}
          <input
            type="date"
            value={filtro('desde')}
            onChange={(e) => poner('desde', e.target.value)}
          />
        </label>
        <label>
          Hasta{' '}
          <input
            type="date"
            value={filtro('hasta')}
            onChange={(e) => poner('hasta', e.target.value)}
          />
        </label>
        <input
          className="corto"
          inputMode="numeric"
          placeholder="Folio"
          value={filtro('folio')}
          onChange={(e) => poner('folio', e.target.value.replace(/\D/g, ''))}
        />
        <button className="enlace" onClick={() => setMasFiltros((m) => !m)}>
          {masFiltros ? 'Menos filtros' : 'Más filtros'}
        </button>
      </div>
      {masFiltros && (
        <div className="filtros">
          <label>
            Mes{' '}
            <input
              type="month"
              value={filtro('periodo')}
              onChange={(e) => poner('periodo', e.target.value)}
            />
          </label>
          <input
            className="corto"
            inputMode="numeric"
            placeholder="Total desde"
            value={filtro('monto_min')}
            onChange={(e) => poner('monto_min', e.target.value.replace(/\D/g, ''))}
          />
          <input
            className="corto"
            inputMode="numeric"
            placeholder="Total hasta"
            value={filtro('monto_max')}
            onChange={(e) => poner('monto_max', e.target.value.replace(/\D/g, ''))}
          />
          <input
            type="search"
            placeholder="Producto (código o nombre)…"
            value={filtro('producto')}
            onChange={(e) => poner('producto', e.target.value)}
          />
          <select
            value={filtro('correo')}
            onChange={(e) => poner('correo', e.target.value)}
            aria-label="Correo"
          >
            <option value="">Correo: todos</option>
            <option value="si">Enviados por correo</option>
            <option value="no">Sin enviar por correo</option>
          </select>
          <select
            value={filtro('forma_pago')}
            onChange={(e) => poner('forma_pago', e.target.value)}
            aria-label="Forma de pago"
          >
            <option value="">Pago: todos</option>
            <option value="1">Contado</option>
            <option value="2">Crédito</option>
            <option value="3">Sin costo</option>
          </select>
          <label>
            Vence desde{' '}
            <input
              type="date"
              value={filtro('vence_desde')}
              onChange={(e) => poner('vence_desde', e.target.value)}
            />
          </label>
          <label>
            Vence hasta{' '}
            <input
              type="date"
              value={filtro('vence_hasta')}
              onChange={(e) => poner('vence_hasta', e.target.value)}
            />
          </label>
          <input
            className="corto"
            placeholder="Ref. tipo (801, COT)"
            value={filtro('ref_tipo')}
            maxLength={3}
            onChange={(e) => poner('ref_tipo', e.target.value.toUpperCase())}
          />
          <input
            className="corto"
            placeholder="Ref. folio"
            value={filtro('ref_folio')}
            onChange={(e) => poner('ref_folio', e.target.value)}
          />
          <select
            value={filtro('origen')}
            onChange={(e) => poner('origen', e.target.value)}
            aria-label="Origen"
          >
            <option value="">Origen: todos</option>
            <option value="propio">Emitidos aquí</option>
            <option value="SISTEMA_ANTERIOR">Importados de otro sistema</option>
            <option value="SII_GRATUITO">Del sistema gratuito del SII</option>
          </select>
        </div>
      )}
      <BarraTotales ruta={`/dtes/resumen?${base}`} />
      <Aviso>{lista.error}</Aviso>
      {emite && seleccion.length > 0 && (
        <div className="acciones">
          <span className="tenue">{seleccion.length} seleccionado(s)</span>
          <button onClick={() => setMarcados(new Set())}>Quitar selección</button>
          <button className="primario" onClick={() => setEnviandoVarios(true)}>
            ✉ Enviar por correo
          </button>
        </div>
      )}
      {lista.cargando && !lista.datos && <Cargando />}
      <div className="tabla-desplazable">
        <table>
          <thead>
            <tr>
              {emite && (
                <th>
                  <input
                    type="checkbox"
                    aria-label="Seleccionar los aceptados visibles"
                    title="Seleccionar los aceptados visibles, para reenviarlos por correo"
                    checked={enviables.length > 0 && seleccion.length === enviables.length}
                    onChange={(e) =>
                      setMarcados(
                        e.target.checked ? new Set(enviables.map((d) => d.id)) : new Set(),
                      )
                    }
                  />
                </th>
              )}
              {columnas.map((c) => (
                <Th
                  key={c.clave}
                  columna={c}
                  orden={orden}
                  direccion={direccion}
                  alOrdenar={ordenarPor}
                />
              ))}
              {emite && <th />}
            </tr>
          </thead>
          <tbody>
            {filas.map((d) => (
              <tr key={d.id} className="clicable" onClick={() => navegar(`/documentos/${d.id}`)}>
                {emite && (
                  <td onClick={(e) => e.stopPropagation()}>
                    {enviable(d) && (
                      <input
                        type="checkbox"
                        aria-label={`Seleccionar folio ${d.folio}`}
                        checked={marcados.has(d.id)}
                        onChange={() => alternarMarca(d.id)}
                      />
                    )}
                  </td>
                )}
                {columnas.map((c) => (
                  <td key={c.clave} className={c.num ? 'num' : undefined}>
                    {celda(c, d)}
                  </td>
                ))}
                {emite && (
                  <td onClick={(e) => e.stopPropagation()}>
                    {enviable(d) && (
                      <button
                        className="boton-icono"
                        title="Enviar por correo"
                        aria-label={`Enviar folio ${d.folio} por correo`}
                        onClick={() => setCorreoDe(d)}
                      >
                        ✉
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
            {lista.datos && filas.length === 0 && (
              <tr>
                <td colSpan={columnas.length + (emite ? 2 : 0)} className="tenue">
                  No hay documentos con estos filtros.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {cursor && <button onClick={() => void cargarMas()}>Cargar más</button>}
      {correoDe && (
        <EnviarCorreo
          dte={correoDe}
          alCerrar={(encolado) => {
            setCorreoDe(null);
            if (encolado) setTimeout(lista.recargar, 4000);
          }}
        />
      )}
      {enviandoVarios && (
        <EnviarVarios
          dtes={seleccion}
          alCerrar={(enviados) => {
            setEnviandoVarios(false);
            if (enviados > 0) {
              setMarcados(new Set());
              setTimeout(lista.recargar, 4000);
            }
          }}
        />
      )}
    </div>
  );
}

type Paso = { clase: string; signo: string; titulo: string };

/**
 * Los tres pasos de un documento, de un vistazo: el SII lo aceptó, se envió por correo al cliente
 * y el cliente dio acuse de recibo (o lo reclamó). Gris es «todavía no»; el detalle va al pasar el
 * cursor.
 */
function Seguimiento({ dte: d }: { dte: DteListado }) {
  if (d.estado === 'borrador' || d.estado === 'descartado') return null;
  const sii: Paso =
    d.estado === 'aceptado'
      ? { clase: 'ok', signo: '✓', titulo: 'Aceptado por el SII' }
      : d.estado === 'aceptado_reparos'
        ? { clase: 'alerta', signo: '✓', titulo: 'Aceptado con reparos por el SII' }
        : d.estado === 'rechazado'
          ? { clase: 'error', signo: '✕', titulo: 'Rechazado por el SII' }
          : d.estado === 'importado'
            ? { clase: 'ok', signo: '✓', titulo: 'Importado: lo envió al SII otro sistema' }
            : EN_PROCESO.includes(d.estado)
              ? { clase: 'proceso', signo: '…', titulo: 'Esperando la respuesta del SII' }
              : { clase: '', signo: '–', titulo: ESTADOS[d.estado]?.texto ?? d.estado };
  const correo: Paso = d.enviadoReceptorEn
    ? {
        clase: 'ok',
        signo: '✉',
        titulo: `Enviado al cliente por correo el ${fechaHora(d.enviadoReceptorEn)}`,
      }
    : { clase: '', signo: '✉', titulo: 'Sin enviar al cliente por correo' };
  const cliente: Paso = d.reclamadoEn
    ? { clase: 'error', signo: '✕', titulo: `Reclamado por el cliente el ${fecha(d.reclamadoEn)}` }
    : d.acuseReciboEn
      ? {
          clase: 'ok',
          signo: '✓',
          titulo: `El cliente dio acuse de recibo el ${fecha(d.acuseReciboEn)}`,
        }
      : {
          clase: '',
          signo: '✓',
          titulo: 'Sin acuse de recibo del cliente en el Registro de Ventas del SII',
        };
  const pasos = [
    { nombre: 'SII', ...sii },
    { nombre: 'Correo', ...correo },
    { nombre: 'Cliente', ...cliente },
  ];
  return (
    <span className="seguimiento">
      {pasos.map((p) => (
        <span
          key={p.nombre}
          className={`paso ${p.clase}`}
          title={p.titulo}
          role="img"
          aria-label={p.titulo}
        >
          <span aria-hidden="true">{p.signo}</span>
          {p.nombre}
        </span>
      ))}
    </span>
  );
}
