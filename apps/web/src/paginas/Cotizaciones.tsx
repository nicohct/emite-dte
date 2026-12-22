import { Copy, Download, FilePlus2, FileText, Mail, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { get, mensajeDeError, post } from '../api';
import { Aviso, Cargando } from '../componentes';
import { ESTADOS_COTIZACION, fecha, pesos, rut } from '../formato';
import { useCarga, useDiferido, useEmisor, useSesion } from '../hooks';
import type { Cotizacion, CotizacionListado, EstadoCotizacion, Pagina } from '../tipos';
import { Boton } from '../ui/boton';
import { CabeceraPagina } from '../ui/cabecera';
import { Entrada } from '../ui/campo';
import { Insignia, tonoDeClase } from '../ui/insignia';
import { TablaDatos, type ColumnaTabla } from '../ui/tabla-datos';
import { EstadoVacio } from '../ui/vacio';
import { EnviarCorreo } from './EnviarCorreo';

const FACTURABLES: EstadoCotizacion[] = ['borrador', 'enviada', 'aceptada', 'vencida'];

type Orden = 'fecha' | 'numero' | 'total' | 'cliente' | 'vigencia';

const GRUPOS: Record<string, { texto: string; estados: string }> = {
  '': { texto: 'Todas (menos anuladas)', estados: '' },
  abiertas: { texto: 'Abiertas', estados: 'borrador,enviada,aceptada' },
  borrador: { texto: 'Borradores', estados: 'borrador' },
  enviada: { texto: 'Enviadas', estados: 'enviada' },
  aceptada: { texto: 'Aceptadas', estados: 'aceptada' },
  facturada: { texto: 'Facturadas', estados: 'facturada' },
  rechazada: { texto: 'Rechazadas o vencidas', estados: 'rechazada,vencida' },
  anulada: { texto: 'Anuladas', estados: 'anulada' },
};

export function EstadoCot({ estado }: { estado: EstadoCotizacion }) {
  const e = ESTADOS_COTIZACION[estado] ?? { texto: estado, clase: 'gris' };
  return <Insignia tono={tonoDeClase(e.clase)}>{e.texto}</Insignia>;
}

export function Cotizaciones() {
  const { emisor } = useEmisor();
  const sesion = useSesion();
  const emite = sesion.tiene('ventas:crear');
  const modifica = sesion.tiene('ventas:modificar');
  const factura = sesion.tiene('ventas:sensible');
  const [correoDe, setCorreoDe] = useState<CotizacionListado | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const duplicar = async (c: CotizacionListado) => {
    setError(null);
    try {
      const copia = await post<Cotizacion>(`/cotizaciones/${c.id}/duplicar`);
      navegar(`/cotizaciones/${copia.id}`);
    } catch (e) {
      setError(mensajeDeError(e));
    }
  };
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
  const orden = (filtro('orden') || 'fecha') as Orden;
  const direccion = filtro('direccion') || 'desc';
  const [mas, setMas] = useState<CotizacionListado[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);

  const estados = GRUPOS[filtro('estado')]?.estados ?? '';
  const ruta =
    `/cotizaciones?emisorId=${emisor.id}&limit=50&orden=${orden}&direccion=${direccion}` +
    (estados ? `&estado=${estados}` : '') +
    (diferido ? `&q=${encodeURIComponent(diferido)}` : '') +
    (filtro('desde') ? `&desde=${filtro('desde')}` : '') +
    (filtro('hasta') ? `&hasta=${filtro('hasta')}` : '');
  const lista = useCarga(async () => {
    const p = await get<Pagina<CotizacionListado>>(ruta);
    setMas([]);
    setCursor(p.next_cursor);
    return p.data;
  }, [ruta]);
  const filas = [...(lista.datos ?? []), ...mas];

  const cargarMas = async () => {
    if (!cursor) return;
    const p = await get<Pagina<CotizacionListado>>(`${ruta}&cursor=${cursor}`);
    setMas((m) => [...m, ...p.data]);
    setCursor(p.next_cursor);
  };

  const ordenarPor = (columna: string) => {
    const n = new URLSearchParams(params);
    if (orden === columna) n.set('direccion', direccion === 'asc' ? 'desc' : 'asc');
    else {
      n.set('orden', columna);
      n.set('direccion', columna === 'cliente' ? 'asc' : 'desc');
    }
    setParams(n, { replace: true });
  };

  const columnas: ColumnaTabla<CotizacionListado>[] = [
    {
      clave: 'numero',
      titulo: 'N°',
      orden: 'numero',
      numero: true,
      fija: true,
      celda: (c) => c.numeroExterno ?? c.numero,
    },
    { clave: 'fecha', titulo: 'Fecha', orden: 'fecha', celda: (c) => fecha(c.fechaEmision) },
    {
      clave: 'cliente',
      titulo: 'Cliente',
      orden: 'cliente',
      principal: true,
      celda: (c) => (
        <div className="grid">
          <span>{c.receptorSnapshot.razonSocial}</span>
          <span className="text-xs text-muted-foreground">{rut(c.receptorSnapshot.rut)}</span>
        </div>
      ),
    },
    {
      clave: 'total',
      titulo: 'Total',
      orden: 'total',
      numero: true,
      celda: (c) => pesos(c.montoTotal),
    },
    {
      clave: 'vigencia',
      titulo: 'Válida hasta',
      orden: 'vigencia',
      celda: (c) => (c.vigenteHasta ? fecha(c.vigenteHasta) : ''),
    },
    {
      clave: 'estado',
      titulo: 'Estado',
      fija: true,
      celda: (c) => (
        <div className="flex flex-wrap gap-1">
          <EstadoCot estado={c.estado} />
          {c.origen === 'externa' && <Insignia>{c.origenNombre ?? 'externa'}</Insignia>}
        </div>
      ),
    },
    {
      clave: 'documentos',
      titulo: 'Docs.',
      numero: true,
      celda: (c) => c.documentos || '',
    },
  ];

  return (
    <div className="ui mx-auto grid w-full gap-4">
      <CabeceraPagina
        titulo="Cotizaciones"
        descripcion="Lo que se ofreció a cada cliente, con su vigencia y lo que ya se facturó."
        acciones={
          <>
            <Boton asChild>
              <a
                href={`/api/v1${ruta.replace('/cotizaciones?', '/cotizaciones/exportar?').replace('&limit=50', '')}`}
                download="cotizaciones.csv"
              >
                <Download aria-hidden />
                Exportar CSV
              </a>
            </Boton>
            {emite && (
              <Boton asChild variante="primario">
                <Link to="/cotizaciones/nueva">
                  <Plus aria-hidden />
                  Nueva cotización
                </Link>
              </Boton>
            )}
          </>
        }
      />
      <Aviso tipo="ok">{aviso}</Aviso>
      <Aviso>{error ?? lista.error}</Aviso>
      {lista.cargando && !lista.datos && <Cargando />}
      <TablaDatos
        clave="cotizaciones"
        columnas={columnas}
        filas={filas}
        idDe={(c) => c.id}
        etiquetaDe={(c) => `cotización ${c.numeroExterno ?? c.numero}`}
        orden={orden}
        direccion={direccion as 'asc' | 'desc'}
        alOrdenar={ordenarPor}
        alAbrirFila={(c) => navegar(`/cotizaciones/${c.id}`)}
        accionesFila={(c) =>
          modifica
            ? [
                ...(c.estado !== 'anulada'
                  ? [{ texto: 'Enviar por correo', icono: Mail, alElegir: () => setCorreoDe(c) }]
                  : []),
                { texto: 'Duplicar', icono: Copy, alElegir: () => void duplicar(c) },
                ...(factura && FACTURABLES.includes(c.estado)
                  ? [
                      {
                        texto: 'Facturar',
                        icono: FilePlus2,
                        alElegir: () => navegar(`/cotizaciones/${c.id}?facturar=1`),
                      },
                    ]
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
              placeholder="Número, cliente o RUT…"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                poner('q', e.target.value);
              }}
            />
            <select
              aria-label="Estado"
              className="h-9 rounded-md border border-input bg-background px-2 text-sm"
              value={filtro('estado')}
              onChange={(e) => poner('estado', e.target.value)}
            >
              {Object.entries(GRUPOS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.texto}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-2 text-sm">
              Desde
              <Entrada
                type="date"
                className="w-auto"
                value={filtro('desde')}
                onChange={(e) => poner('desde', e.target.value)}
              />
            </label>
            <label className="flex items-center gap-2 text-sm">
              Hasta
              <Entrada
                type="date"
                className="w-auto"
                value={filtro('hasta')}
                onChange={(e) => poner('hasta', e.target.value)}
              />
            </label>
          </>
        }
        vacio={
          lista.datos && (
            <EstadoVacio
              icono={FileText}
              titulo={q ? 'Sin cotizaciones que coincidan' : 'Aún no hay cotizaciones'}
              descripcion={
                q
                  ? 'Pruebe con otro número, cliente o RUT.'
                  : 'Cree la primera con «Nueva cotización».'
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
      {correoDe && (
        <EnviarCorreo
          dte={correoDe}
          ruta={`/cotizaciones/${correoDe.id}/enviar-correo`}
          titulo={`Enviar la cotización ${correoDe.numeroExterno ?? `N° ${correoDe.numero}`} por correo`}
          descripcion={`Se envía el PDF a ${correoDe.receptorSnapshot.razonSocial}.`}
          alCerrar={(encolado) => {
            setCorreoDe(null);
            if (encolado) {
              setAviso('Correo encolado: se envía en unos segundos.');
              lista.recargar();
            }
          }}
        />
      )}
    </div>
  );
}
