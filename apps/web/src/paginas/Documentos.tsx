import { Copy, Download, FilePlus2, FileText, Mail } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { get } from '../api';
import { Aviso, Cargando } from '../componentes';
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
import { BarraTotales, mesActual } from '../listados';
import type { DteListado, Pagina } from '../tipos';
import { Boton } from '../ui/boton';
import { CabeceraPagina } from '../ui/cabecera';
import { Entrada } from '../ui/campo';
import { EstadoSii } from '../ui/insignia';
import { TablaDatos, type ColumnaTabla } from '../ui/tabla-datos';
import { EstadoVacio } from '../ui/vacio';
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
  const emite = useSesion().tiene('ventas:crear');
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

  const tenue = 'text-muted-foreground';
  const columnas: ColumnaTabla<DteListado>[] = [
    { clave: 'fecha', titulo: 'Fecha', orden: 'fecha', celda: (d) => fecha(d.fechaEmision) },
    {
      clave: 'documento',
      titulo: 'Documento',
      orden: 'tipo',
      fija: true,
      celda: (d) => TIPO_CORTO[d.tipoDte] ?? d.tipoDte,
    },
    {
      clave: 'folio',
      titulo: 'Folio',
      orden: 'folio',
      numero: true,
      fija: true,
      celda: (d) => <span className="font-mono">{d.folio ?? '—'}</span>,
    },
    {
      clave: 'receptor',
      titulo: 'Receptor',
      orden: 'receptor',
      principal: true,
      celda: (d) => (
        <div className="grid">
          <span>{d.receptorSnapshot.razonSocial}</span>
          <span className={`text-xs ${tenue}`}>{rut(d.receptorSnapshot.rut)}</span>
        </div>
      ),
    },
    { clave: 'neto', titulo: 'Neto', numero: true, oculta: true, celda: (d) => pesos(d.montoNeto) },
    { clave: 'iva', titulo: 'IVA', numero: true, oculta: true, celda: (d) => pesos(d.iva) },
    {
      clave: 'total',
      titulo: 'Total',
      orden: 'total',
      numero: true,
      celda: (d) => pesos(d.montoTotal),
    },
    {
      clave: 'estado',
      titulo: 'Estado SII',
      orden: 'estado',
      celda: (d) => <EstadoSii estado={d.estado} detalle={d.estadoSiiDetalle} />,
    },
    { clave: 'seguimiento', titulo: 'Seguimiento', celda: (d) => <Seguimiento dte={d} /> },
    {
      clave: 'correo',
      titulo: 'Correo',
      oculta: true,
      celda: (d) => (
        <span className={tenue} title={d.enviadoReceptorEn ? fechaHora(d.enviadoReceptorEn) : ''}>
          {d.enviadoReceptorEn ? 'Enviado' : ''}
        </span>
      ),
    },
    {
      clave: 'vencimiento',
      titulo: 'Vencimiento',
      orden: 'vencimiento',
      oculta: true,
      celda: (d) => (d.fechaVencimiento ? fecha(d.fechaVencimiento) : ''),
    },
    {
      clave: 'pago',
      titulo: 'Pago',
      oculta: true,
      celda: (d) => FORMAS_PAGO[d.formaPago] ?? d.formaPago,
    },
    {
      clave: 'creado',
      titulo: 'Creado',
      orden: 'creado',
      oculta: true,
      celda: (d) => fechaHora(d.createdAt),
    },
    {
      clave: 'origen',
      titulo: 'Origen',
      oculta: true,
      celda: (d) => (d.origen === 'propio' ? '' : d.origen),
    },
  ];
  const enviablesIds = new Set(enviables.map((d) => d.id));
  const claseSelect = 'h-9 rounded-md border border-input bg-background px-2 text-sm';
  const fechaEn = (clave: string, texto: string) => (
    <label className="flex items-center gap-2 text-sm">
      {texto}
      <Entrada
        type="date"
        className="w-auto"
        value={filtro(clave)}
        onChange={(e) => poner(clave, e.target.value)}
      />
    </label>
  );

  return (
    <div className="ui mx-auto grid w-full gap-4">
      <CabeceraPagina
        titulo="Documentos"
        descripcion="Lo emitido y su camino: el SII, el correo al cliente y su acuse de recibo."
        acciones={
          <>
            <Boton asChild>
              <a href={`/api/v1/dtes/exportar?${base}`} download="documentos.csv">
                <Download aria-hidden />
                Exportar CSV
              </a>
            </Boton>
            <Boton asChild>
              <Link to="/documentos/sin-xml">Sin XML</Link>
            </Boton>
            {emite && (
              <Boton asChild variante="primario">
                <Link to="/emitir">
                  <FilePlus2 aria-hidden />
                  Emitir documento
                </Link>
              </Boton>
            )}
          </>
        }
      />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span className={tenue}>Vistas:</span>
        {VISTAS.map((v) => (
          <Boton
            key={v.nombre}
            variante="enlace"
            tamano="chico"
            className="px-0"
            onClick={() => aplicarVista(v.params)}
          >
            {v.nombre}
          </Boton>
        ))}
        {hayFiltros && (
          <Boton variante="enlace" tamano="chico" className="px-0" onClick={limpiar}>
            Limpiar filtros
          </Boton>
        )}
      </div>
      <BarraTotales ruta={`/dtes/resumen?${base}`} />
      <Aviso>{lista.error}</Aviso>
      {lista.cargando && !lista.datos && <Cargando />}
      <TablaDatos
        clave="documentos"
        columnas={columnas}
        filas={filas}
        idDe={(d) => d.id}
        etiquetaDe={(d) => `${TIPO_CORTO[d.tipoDte] ?? d.tipoDte} ${d.folio ?? 'borrador'}`}
        orden={orden}
        direccion={direccion}
        alOrdenar={ordenarPor}
        alAbrirFila={(d) => navegar(`/documentos/${d.id}`)}
        {...(emite
          ? {
              // Sólo los aceptados se reenvían por correo: el resto no se marca.
              seleccion: marcados,
              alSeleccionar: (n: Set<string>) =>
                setMarcados(new Set([...n].filter((id) => enviablesIds.has(id)))),
              accionesSeleccion: () => (
                <Boton variante="primario" tamano="chico" onClick={() => setEnviandoVarios(true)}>
                  <Mail aria-hidden />
                  Enviar {seleccion.length} por correo
                </Boton>
              ),
            }
          : {})}
        accionesFila={(d) =>
          emite
            ? [
                {
                  texto: 'Duplicar',
                  icono: Copy,
                  alElegir: () => navegar(`/emitir?duplicar=${d.id}`),
                },
                ...(enviable(d)
                  ? [{ texto: 'Enviar por correo', icono: Mail, alElegir: () => setCorreoDe(d) }]
                  : []),
              ]
            : []
        }
        cargando={lista.cargando}
        filtros={
          <>
            <Entrada
              type="search"
              className="max-w-xs"
              aria-label="Buscar"
              placeholder="Cliente o RUT…"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                poner('q', e.target.value);
              }}
            />
            <select
              aria-label="Tipo"
              className={claseSelect}
              value={filtro('tipo')}
              onChange={(e) => poner('tipo', e.target.value)}
            >
              <option value="">Todos los tipos</option>
              {[33, 34, 52, 56, 61, 39, 41].map((t) => (
                <option key={t} value={t}>
                  {TIPO_CORTO[t] ?? t}
                </option>
              ))}
            </select>
            <select
              aria-label="Estado"
              className={claseSelect}
              value={filtro('estado')}
              onChange={(e) => poner('estado', e.target.value)}
            >
              {Object.entries(GRUPOS_ESTADO).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.texto}
                </option>
              ))}
            </select>
            {fechaEn('desde', 'Desde')}
            {fechaEn('hasta', 'Hasta')}
            <Entrada
              className="w-24"
              inputMode="numeric"
              aria-label="Folio"
              placeholder="Folio"
              value={filtro('folio')}
              onChange={(e) => poner('folio', e.target.value.replace(/\D/g, ''))}
            />
            <Boton variante="enlace" tamano="chico" onClick={() => setMasFiltros((m) => !m)}>
              {masFiltros ? 'Menos filtros' : 'Más filtros'}
            </Boton>
            {masFiltros && (
              <div className="flex w-full flex-wrap items-center gap-2">
                <label className="flex items-center gap-2 text-sm">
                  Mes
                  <Entrada
                    type="month"
                    className="w-auto"
                    value={filtro('periodo')}
                    onChange={(e) => poner('periodo', e.target.value)}
                  />
                </label>
                <Entrada
                  className="w-32"
                  inputMode="numeric"
                  aria-label="Total desde"
                  placeholder="Total desde"
                  value={filtro('monto_min')}
                  onChange={(e) => poner('monto_min', e.target.value.replace(/\D/g, ''))}
                />
                <Entrada
                  className="w-32"
                  inputMode="numeric"
                  aria-label="Total hasta"
                  placeholder="Total hasta"
                  value={filtro('monto_max')}
                  onChange={(e) => poner('monto_max', e.target.value.replace(/\D/g, ''))}
                />
                <Entrada
                  type="search"
                  className="max-w-xs"
                  aria-label="Producto"
                  placeholder="Producto (código o nombre)…"
                  value={filtro('producto')}
                  onChange={(e) => poner('producto', e.target.value)}
                />
                <select
                  aria-label="Correo"
                  className={claseSelect}
                  value={filtro('correo')}
                  onChange={(e) => poner('correo', e.target.value)}
                >
                  <option value="">Correo: todos</option>
                  <option value="si">Enviados por correo</option>
                  <option value="no">Sin enviar por correo</option>
                </select>
                <select
                  aria-label="Forma de pago"
                  className={claseSelect}
                  value={filtro('forma_pago')}
                  onChange={(e) => poner('forma_pago', e.target.value)}
                >
                  <option value="">Pago: todos</option>
                  <option value="1">Contado</option>
                  <option value="2">Crédito</option>
                  <option value="3">Sin costo</option>
                </select>
                {fechaEn('vence_desde', 'Vence desde')}
                {fechaEn('vence_hasta', 'Vence hasta')}
                <Entrada
                  className="w-40"
                  aria-label="Referencia, tipo"
                  placeholder="Ref. tipo (801, COT)"
                  value={filtro('ref_tipo')}
                  maxLength={3}
                  onChange={(e) => poner('ref_tipo', e.target.value.toUpperCase())}
                />
                <Entrada
                  className="w-32"
                  aria-label="Referencia, folio"
                  placeholder="Ref. folio"
                  value={filtro('ref_folio')}
                  onChange={(e) => poner('ref_folio', e.target.value)}
                />
                <select
                  aria-label="Origen"
                  className={claseSelect}
                  value={filtro('origen')}
                  onChange={(e) => poner('origen', e.target.value)}
                >
                  <option value="">Origen: todos</option>
                  <option value="propio">Emitidos aquí</option>
                  <option value="SISTEMA_ANTERIOR">Importados de otro sistema</option>
                  <option value="SII_GRATUITO">Del sistema gratuito del SII</option>
                </select>
              </div>
            )}
          </>
        }
        vacio={
          lista.datos && (
            <EstadoVacio
              icono={FileText}
              titulo="No hay documentos con estos filtros"
              descripcion={hayFiltros ? 'Pruebe con otros filtros o límpielos.' : undefined}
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
