import { FileUp, Landmark, Trash2, Undo2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, base64DesdeArchivo, ErrorApi, get, mensajeDeError, post } from '../api';
import { Aviso, Cargando } from '../componentes';
import { fecha, fechaHora, pesos } from '../formato';
import { useCarga, useDiferido, useEmisor, useSesion } from '../hooks';
import type {
  MapeoCartola,
  VistaPreviaCartola,
  CartolaBancaria,
  CuentaTesoreria,
  EstadoMovimientoBancario,
  MovimientoBancario,
  PaginaMovimientosBancarios,
  ResultadoCartola,
} from '../tipos';
import { Boton } from '../ui/boton';
import { CabeceraPagina } from '../ui/cabecera';
import { CampoFormulario, Entrada, Selector } from '../ui/campo';
import { cn } from '../ui/cn';
import { Insignia, type TonoInsignia } from '../ui/insignia';
import { TablaDatos, type ColumnaTabla } from '../ui/tabla-datos';
import { EstadoVacio } from '../ui/vacio';
import { Ventana } from '../ui/ventana';
import { ElegirColumnas } from './BancosColumnas';
import { Conciliar } from './BancosConciliar';

export const ESTADOS_MOVIMIENTO: Record<
  EstadoMovimientoBancario,
  { texto: string; tono: TonoInsignia }
> = {
  pendiente: { texto: 'Pendiente', tono: 'alerta' },
  conciliado: { texto: 'Conciliado', tono: 'exito' },
  ignorado: { texto: 'Ignorado', tono: 'neutro' },
};

type Vista = 'conciliar' | 'movimientos' | 'cartolas';

const FORMATOS: Record<ResultadoCartola['formato'], string> = {
  mt940: 'MT940',
  tabla: 'tabla',
  santander: 'Santander',
  columnas: 'columnas elegidas',
};

/**
 * Bancos: cartolas importadas por cuenta y sus movimientos, para cruzarlos con lo
 * registrado. La conciliación trabaja sobre los pendientes.
 */
export function Bancos() {
  const { emisor } = useEmisor();
  const sesion = useSesion();
  const importa = sesion.tiene('finanzas:crear');
  const [params, setParams] = useSearchParams();
  const vista = (params.get('vista') as Vista) || 'conciliar';
  const [importando, setImportando] = useState(false);
  const cuentas = useCarga(
    () => get<CuentaTesoreria[]>(`/tesoreria/cuentas?emisorId=${emisor.id}`),
    [emisor.id],
  );
  const [version, setVersion] = useState(0);
  const fuentes = useCarga(() => get<{ fintoc: { habilitado: boolean } }>('/bancos/fuentes'), []);
  const bancarias = (cuentas.datos ?? []).filter((c) => c.activa);

  return (
    <div className="ui mx-auto grid w-full max-w-6xl gap-4">
      <CabeceraPagina
        titulo="Bancos"
        descripcion="Suba la cartola de cada cuenta tal como la descarga del banco (Excel, CSV o MT940). Los movimientos quedan pendientes para cruzarlos con cobros, pagos y gastos; un movimiento que ya llegó en otra cartola no se repite."
        acciones={
          <>
            <Boton asChild>
              <Link to="/tesoreria">Cuentas</Link>
            </Boton>
            {importa && (
              <Boton
                variante="primario"
                disabled={bancarias.length === 0}
                onClick={() => setImportando(true)}
              >
                <Upload aria-hidden />
                Subir cartola
              </Boton>
            )}
          </>
        }
      />
      {fuentes.datos?.fintoc.habilitado && bancarias.length > 0 && (
        <Fintoc
          cuentas={bancarias}
          alCambiar={() => {
            cuentas.recargar();
            setVersion((v) => v + 1);
          }}
        />
      )}
      {cuentas.datos && bancarias.length === 0 && (
        <Aviso tipo="info">
          Primero cree la cuenta en <Link to="/tesoreria">Cuentas</Link>, con su saldo inicial.
        </Aviso>
      )}
      <div role="tablist" className="flex gap-1 border-b">
        {(
          [
            ['conciliar', 'Conciliar'],
            ['movimientos', 'Movimientos'],
            ['cartolas', 'Cartolas'],
          ] as const
        ).map(([v, texto]) => (
          <button
            key={v}
            role="tab"
            aria-selected={vista === v}
            onClick={() => setParams({ vista: v }, { replace: true })}
            className={cn(
              '-mb-px border-0 border-b-2 bg-transparent px-3 py-2 text-sm font-medium',
              vista === v
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {texto}
          </button>
        ))}
      </div>
      {vista === 'cartolas' ? (
        <Cartolas key={version} />
      ) : vista === 'conciliar' ? (
        <Conciliar key={version} cuentas={bancarias} />
      ) : (
        <Movimientos key={version} cuentas={cuentas.datos ?? []} />
      )}
      {importando && (
        <ImportarCartola
          cuentas={bancarias}
          alCerrar={(importada) => {
            setImportando(false);
            if (importada) setVersion((v) => v + 1);
          }}
        />
      )}
    </div>
  );
}

function Movimientos({ cuentas }: { cuentas: CuentaTesoreria[] }) {
  const { emisor } = useEmisor();
  const deshace = useSesion().tiene('finanzas:sensible');
  const [errorDeshacer, setErrorDeshacer] = useState<string | null>(null);
  const deshacer = async (m: MovimientoBancario) => {
    setErrorDeshacer(null);
    try {
      await post(`/bancos/movimientos/${m.id}/deshacer`, {});
      lista.recargar();
    } catch (e) {
      setErrorDeshacer(mensajeDeError(e));
    }
  };
  const [cuentaId, setCuentaId] = useState('');
  const [estado, setEstado] = useState<EstadoMovimientoBancario | ''>('pendiente');
  const [q, setQ] = useState('');
  const qDiferido = useDiferido(q);
  const [mas, setMas] = useState<MovimientoBancario[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const filtros = new URLSearchParams({ emisorId: emisor.id, limit: '100' });
  if (cuentaId) filtros.set('cuentaId', cuentaId);
  if (estado) filtros.set('estado', estado);
  if (qDiferido.trim()) filtros.set('q', qDiferido.trim());
  const consulta = filtros.toString();
  const lista = useCarga(async () => {
    const p = await get<PaginaMovimientosBancarios>(`/bancos/movimientos?${consulta}`);
    setMas([]);
    setCursor(p.next_cursor);
    return p;
  }, [consulta]);
  const filas = [...(lista.datos?.data ?? []), ...mas];
  const cargarMas = async () => {
    if (!cursor) return;
    const p = await get<PaginaMovimientosBancarios>(
      `/bancos/movimientos?${consulta}&cursor=${cursor}`,
    );
    setMas((m) => [...m, ...p.data]);
    setCursor(p.next_cursor);
  };
  const t = lista.datos?.totales;

  const columnas: ColumnaTabla<MovimientoBancario>[] = [
    {
      clave: 'fecha',
      titulo: 'Fecha',
      fija: true,
      celda: (m) => <span className="whitespace-nowrap">{fecha(m.fecha)}</span>,
    },
    {
      clave: 'glosa',
      titulo: 'Glosa',
      principal: true,
      celda: (m) => (
        <div className="grid">
          <span>{m.glosa}</span>
          <span className="text-xs text-muted-foreground">
            {[m.cuenta?.nombre, m.documento ? `Doc. ${m.documento}` : null, m.nota]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </div>
      ),
    },
    {
      clave: 'monto',
      titulo: 'Monto',
      numero: true,
      celda: (m) => (
        <span className={m.monto > 0 ? 'text-success' : undefined}>{pesos(m.monto)}</span>
      ),
    },
    {
      clave: 'saldo',
      titulo: 'Saldo banco',
      numero: true,
      oculta: true,
      celda: (m) => (m.saldo === null ? '' : pesos(m.saldo)),
    },
    {
      clave: 'estado',
      titulo: 'Estado',
      celda: (m) => (
        <Insignia tono={ESTADOS_MOVIMIENTO[m.estado].tono}>
          {ESTADOS_MOVIMIENTO[m.estado].texto}
        </Insignia>
      ),
    },
  ];

  return (
    <div className="grid gap-4">
      {t && (
        <div className="flex flex-wrap gap-x-6 gap-y-1 rounded-lg border bg-card px-4 py-2 text-sm">
          {(Object.keys(ESTADOS_MOVIMIENTO) as EstadoMovimientoBancario[]).map((e) => (
            <span key={e}>
              {ESTADOS_MOVIMIENTO[e].texto}: <strong>{t[e].movimientos}</strong>
            </span>
          ))}
        </div>
      )}
      <Aviso>{lista.error}</Aviso>
      <Aviso>{errorDeshacer}</Aviso>
      {lista.cargando && !lista.datos && <Cargando />}
      <TablaDatos
        clave="bancos-movimientos"
        columnas={columnas}
        filas={filas}
        idDe={(m) => m.id}
        etiquetaDe={(m) => m.glosa}
        accionesFila={(m) =>
          deshace && m.estado !== 'pendiente'
            ? [
                {
                  texto: m.creadoAlConciliar ? 'Deshacer (anula o borra lo creado)' : 'Deshacer',
                  icono: Undo2,
                  alElegir: () => void deshacer(m),
                },
              ]
            : []
        }
        cargando={lista.cargando}
        filtros={
          <>
            <Entrada
              type="search"
              aria-label="Buscar"
              placeholder="Buscar en la glosa o el documento"
              className="w-64"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <Selector
              aria-label="Cuenta"
              className="w-auto"
              value={cuentaId}
              onChange={(e) => setCuentaId(e.target.value)}
            >
              <option value="">Toda cuenta</option>
              {cuentas.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </Selector>
            <Selector
              aria-label="Estado"
              className="w-auto"
              value={estado}
              onChange={(e) => setEstado(e.target.value as EstadoMovimientoBancario | '')}
            >
              <option value="">Todo estado</option>
              {(Object.keys(ESTADOS_MOVIMIENTO) as EstadoMovimientoBancario[]).map((e) => (
                <option key={e} value={e}>
                  {ESTADOS_MOVIMIENTO[e].texto}
                </option>
              ))}
            </Selector>
          </>
        }
        vacio={
          lista.datos && (
            <EstadoVacio
              icono={Landmark}
              titulo="No hay movimientos con estos filtros"
              descripcion="Suba una cartola para ver aquí sus movimientos."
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
    </div>
  );
}

function Cartolas() {
  const { emisor } = useEmisor();
  const modifica = useSesion().tiene('finanzas:modificar');
  const lista = useCarga(
    () => get<CartolaBancaria[]>(`/bancos/cartolas?emisorId=${emisor.id}`),
    [emisor.id],
  );
  const [borrando, setBorrando] = useState<CartolaBancaria | null>(null);
  const [error, setError] = useState<string | null>(null);
  const columnas: ColumnaTabla<CartolaBancaria>[] = [
    {
      clave: 'archivo',
      titulo: 'Archivo',
      principal: true,
      celda: (c) => (
        <div className="grid">
          <span>{c.archivoNombre}</span>
          <span className="text-xs text-muted-foreground">
            {c.cuenta.nombre} · subida {fechaHora(c.createdAt)}
          </span>
        </div>
      ),
    },
    {
      clave: 'periodo',
      titulo: 'Periodo',
      celda: (c) => (
        <span className="whitespace-nowrap">
          {fecha(c.desde)} al {fecha(c.hasta)}
        </span>
      ),
    },
    {
      clave: 'movimientos',
      titulo: 'Movimientos',
      numero: true,
      celda: (c) => (
        <div className="grid">
          <span>{c.nuevos} nuevos</span>
          {c.duplicados > 0 && (
            <span className="text-xs text-muted-foreground">{c.duplicados} ya estaban</span>
          )}
        </div>
      ),
    },
    {
      clave: 'pendientes',
      titulo: 'Pendientes',
      numero: true,
      celda: (c) =>
        c.pendientes ? (
          <Insignia tono="alerta">{c.pendientes}</Insignia>
        ) : (
          <Insignia tono="exito">0</Insignia>
        ),
    },
    {
      clave: 'saldo',
      titulo: 'Saldo final banco',
      numero: true,
      celda: (c) => (c.saldoFinal === null ? '' : pesos(c.saldoFinal)),
    },
  ];
  const borrar = async () => {
    if (!borrando) return;
    setError(null);
    try {
      await api('DELETE', `/bancos/cartolas/${borrando.id}`);
      setBorrando(null);
      lista.recargar();
    } catch (e) {
      setError(mensajeDeError(e));
    }
  };
  return (
    <div className="grid gap-4">
      <Aviso>{lista.error}</Aviso>
      {lista.cargando && !lista.datos && <Cargando />}
      <TablaDatos
        clave="bancos-cartolas"
        columnas={columnas}
        filas={lista.datos ?? []}
        idDe={(c) => c.id}
        etiquetaDe={(c) => c.archivoNombre}
        accionesFila={(c) =>
          modifica
            ? [{ texto: 'Borrar', icono: Trash2, peligro: true, alElegir: () => setBorrando(c) }]
            : []
        }
        cargando={lista.cargando}
        vacio={
          lista.datos && (
            <EstadoVacio
              icono={FileUp}
              titulo="Aún no hay cartolas"
              descripcion="Descargue la cartola desde el sitio de su banco y súbala aquí."
            />
          )
        }
      />
      {borrando && (
        <Ventana
          abierta
          alCambiar={(a) => !a && setBorrando(null)}
          titulo="¿Borrar esta cartola?"
          descripcion={`${borrando.archivoNombre} · ${borrando.nuevos} movimientos`}
          pie={
            <>
              <Boton onClick={() => setBorrando(null)}>Cancelar</Boton>
              <Boton variante="peligro" onClick={() => void borrar()}>
                Borrar
              </Boton>
            </>
          }
        >
          <p className="text-sm text-muted-foreground">
            Se borran sus movimientos. Si alguno ya está conciliado, primero hay que deshacer esa
            conciliación.
          </p>
          <Aviso>{error}</Aviso>
        </Ventana>
      )}
    </div>
  );
}

function ImportarCartola({
  cuentas,
  alCerrar,
}: {
  cuentas: CuentaTesoreria[];
  alCerrar: (importada?: boolean) => void;
}) {
  const { emisor } = useEmisor();
  const [cuentaId, setCuentaId] = useState(cuentas[0]?.id ?? '');
  const [archivo, setArchivo] = useState<File | null>(null);
  const [vista, setVista] = useState<ResultadoCartola | null>(null);
  const [listo, setListo] = useState<ResultadoCartola | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  // Columnas elegidas a mano para un banco sin lector propio.
  const [mapeo, setMapeo] = useState<MapeoCartola | null>(null);
  const [previa, setPrevia] = useState<VistaPreviaCartola | null>(null);
  const [eligiendo, setEligiendo] = useState(false);
  const [olvidadas, setOlvidadas] = useState<string[]>([]);
  // Clave de un Excel protegido: sólo en esta ventana; el servidor la guarda cifrada.
  const [pideClave, setPideClave] = useState(false);
  const [clave, setClave] = useState('');
  const [recordarClave, setRecordarClave] = useState(true);
  const [clavesOlvidadas, setClavesOlvidadas] = useState<string[]>([]);
  const entrada = useRef<HTMLInputElement>(null);
  const cuenta = cuentas.find((c) => c.id === cuentaId);
  const conColumnasGuardadas = !!cuenta?.columnasCartola && !olvidadas.includes(cuentaId);
  const conClaveGuardada = !!cuenta?.claveCartola && !clavesOlvidadas.includes(cuentaId);
  const conClave = () => (pideClave && clave ? { clave, recordarClave } : {});

  const reiniciar = () => {
    setVista(null);
    setMapeo(null);
    setPrevia(null);
    setEligiendo(false);
    setError(null);
    setPideClave(false);
    setClave('');
  };

  const abrirColumnas = async () => {
    if (!archivo || !cuentaId) return;
    setOcupado(true);
    setError(null);
    try {
      const r = await post<VistaPreviaCartola>('/bancos/cartolas/vista-previa', {
        emisorId: emisor.id,
        cuentaId,
        nombre: archivo.name,
        archivoBase64: await base64DesdeArchivo(archivo),
        ...conClave(),
      });
      if (r.lectorPropio) {
        setError(
          `Esta cartola se lee con el lector de ${r.lectorPropio === 'mt940' ? 'MT940' : 'Santander'}: no hace falta elegir columnas.`,
        );
      } else {
        setPrevia(r);
        setEligiendo(true);
      }
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(false);
    }
  };

  const enviar = async (simular: boolean, conMapeo: MapeoCartola | null = mapeo) => {
    if (!archivo || !cuentaId) return;
    setOcupado(true);
    setError(null);
    try {
      const r = await post<ResultadoCartola>('/bancos/cartolas', {
        emisorId: emisor.id,
        cuentaId,
        nombre: archivo.name,
        archivoBase64: await base64DesdeArchivo(archivo),
        simular,
        ...(conMapeo ? { mapeo: conMapeo } : {}),
        ...conClave(),
      });
      if (simular) {
        setVista(r);
        setEligiendo(false);
      } else setListo(r);
    } catch (e) {
      if (e instanceof ErrorApi && e.codigo === 'CARTOLA_CON_CLAVE') {
        setPideClave(true);
        setVista(null);
      }
      if (e instanceof ErrorApi && e.codigo === 'CARTOLA_SIN_COLUMNAS' && !conMapeo) {
        setOcupado(false);
        await abrirColumnas();
        return;
      }
      setError(mensajeDeError(e));
    } finally {
      setOcupado(false);
    }
  };

  const olvidarClave = async () => {
    setOcupado(true);
    setError(null);
    try {
      await api('DELETE', `/bancos/cuentas/${cuentaId}/clave-cartola?emisorId=${emisor.id}`);
      setClavesOlvidadas((o) => [...o, cuentaId]);
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(false);
    }
  };

  const olvidarColumnas = async () => {
    setOcupado(true);
    setError(null);
    try {
      await api('DELETE', `/bancos/cuentas/${cuentaId}/columnas?emisorId=${emisor.id}`);
      setOlvidadas((o) => [...o, cuentaId]);
      reiniciar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(false);
    }
  };

  return (
    <Ventana
      abierta
      alCambiar={(a) => !a && alCerrar(!!listo)}
      titulo={eligiendo ? 'Elegir columnas de la cartola' : 'Subir cartola'}
      ancho={eligiendo ? 'xl' : 'lg'}
      pie={
        eligiendo ? undefined : listo ? (
          <Boton variante="primario" onClick={() => alCerrar(true)}>
            Listo
          </Boton>
        ) : (
          <>
            <Boton onClick={() => alCerrar()} disabled={ocupado}>
              Cancelar
            </Boton>
            {!vista ? (
              <Boton
                variante="primario"
                disabled={!archivo || !cuentaId || ocupado}
                onClick={() => void enviar(true)}
              >
                {ocupado ? 'Leyendo…' : 'Revisar'}
              </Boton>
            ) : (
              <Boton
                variante="primario"
                disabled={ocupado || vista.nuevos === 0}
                onClick={() => void enviar(false)}
              >
                {ocupado ? 'Importando…' : `Importar ${vista.nuevos} movimientos`}
              </Boton>
            )}
          </>
        )
      }
    >
      {listo ? (
        <Aviso tipo="ok">
          Quedaron {listo.nuevos} movimientos pendientes en {cuenta?.nombre}
          {listo.duplicados ? `; ${listo.duplicados} ya estaban en otra cartola` : ''}.
          {mapeo && ' Las columnas quedaron guardadas para las próximas cartolas de esta cuenta.'}
        </Aviso>
      ) : eligiendo && previa ? (
        <div className="grid gap-3">
          <ElegirColumnas
            filas={previa.filas}
            inicial={mapeo ?? previa.sugerido}
            ocupado={ocupado}
            alProbar={(m) => {
              setMapeo(m);
              void enviar(true, m);
            }}
            alVolver={() => setEligiendo(false)}
          />
          <Aviso>{error}</Aviso>
        </div>
      ) : (
        <div className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <CampoFormulario etiqueta="Cuenta">
              {(p) => (
                <Selector
                  {...p}
                  value={cuentaId}
                  onChange={(e) => {
                    setCuentaId(e.target.value);
                    reiniciar();
                  }}
                >
                  {cuentas.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                    </option>
                  ))}
                </Selector>
              )}
            </CampoFormulario>
            <CampoFormulario etiqueta="Archivo" ayuda="Excel, CSV o MT940, hasta 5 MB">
              {(p) => (
                <input
                  {...p}
                  ref={entrada}
                  type="file"
                  accept=".xlsx,.xls,.csv,.txt,.sta,.mt940,.ca4"
                  className="text-sm"
                  onChange={(e) => {
                    setArchivo(e.target.files?.[0] ?? null);
                    reiniciar();
                  }}
                />
              )}
            </CampoFormulario>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            {conColumnasGuardadas && (
              <>
                <span>Esta cuenta lee sus cartolas con columnas elegidas a mano.</span>
                <Boton
                  tamano="chico"
                  variante="fantasma"
                  disabled={ocupado}
                  onClick={() => void olvidarColumnas()}
                >
                  Olvidarlas
                </Boton>
              </>
            )}
            {conClaveGuardada && (
              <>
                <span>Tiene guardada la clave de sus cartolas.</span>
                <Boton
                  tamano="chico"
                  variante="fantasma"
                  disabled={ocupado}
                  onClick={() => void olvidarClave()}
                >
                  Olvidar la clave
                </Boton>
              </>
            )}
            {archivo && (
              <Boton
                tamano="chico"
                variante="fantasma"
                className="ml-auto"
                disabled={ocupado}
                onClick={() => void abrirColumnas()}
              >
                Elegir columnas a mano
              </Boton>
            )}
          </div>
          {pideClave && (
            <div className="grid gap-2 rounded-md border p-3">
              <CampoFormulario
                etiqueta="Clave del archivo"
                ayuda="La que pide el banco para abrir la cartola, no la de su cuenta. Suelen ser dígitos del RUT."
              >
                {(p) => (
                  <Entrada
                    {...p}
                    type="password"
                    autoComplete="off"
                    value={clave}
                    onChange={(e) => setClave(e.target.value)}
                  />
                )}
              </CampoFormulario>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={recordarClave}
                  onChange={(e) => setRecordarClave(e.target.checked)}
                />
                Recordar la clave en esta cuenta (queda cifrada y no se vuelve a mostrar)
              </label>
            </div>
          )}
          {vista && (
            <div className="grid gap-2 rounded-md border p-3 text-sm">
              <p>
                <strong>{vista.movimientos}</strong> movimientos del {fecha(vista.desde)} al{' '}
                {fecha(vista.hasta)} ({FORMATOS[vista.formato]}): {vista.nuevos} nuevos
                {vista.duplicados ? `, ${vista.duplicados} ya estaban` : ''}. Abonos{' '}
                {pesos(vista.abonos)}, cargos {pesos(vista.cargos)}.
              </p>
              {vista.saldoFinal !== null && (
                <p>
                  Saldo según el banco:{' '}
                  {vista.saldoInicial !== null && `${pesos(vista.saldoInicial)} al inicio, `}
                  {pesos(vista.saldoFinal)} al final.
                </p>
              )}
              {vista.avisos.map((a) => (
                <Aviso key={a} tipo="alerta">
                  {a}
                </Aviso>
              ))}
              <table className="w-full text-xs">
                <tbody>
                  {vista.muestra.map((m, i) => (
                    <tr key={i} className="border-t">
                      <td className="py-0.5 pr-2 whitespace-nowrap">{fecha(m.fecha)}</td>
                      <td className="pr-2">{m.glosa}</td>
                      <td className="text-right tabular-nums">{pesos(m.monto)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {vista.movimientos > vista.muestra.length && (
                <p className="text-xs text-muted-foreground">
                  Se muestran los primeros {vista.muestra.length}.
                </p>
              )}
            </div>
          )}
          <Aviso>{error}</Aviso>
        </div>
      )}
    </Ventana>
  );
}

/**
 * Conector opcional con Fintoc: sólo aparece si la instalación tiene
 * FINTOC_SECRET_KEY. Cada cuenta se conecta con su id y link token de Fintoc, y se sincroniza a mano.
 */
function Fintoc({ cuentas, alCambiar }: { cuentas: CuentaTesoreria[]; alCambiar: () => void }) {
  const { emisor } = useEmisor();
  const sesion = useSesion();
  const conecta = sesion.tiene('finanzas:sensible');
  const trae = sesion.tiene('finanzas:crear');
  const [conectando, setConectando] = useState<CuentaTesoreria | null>(null);
  const [accountId, setAccountId] = useState('');
  const [linkToken, setLinkToken] = useState('');
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);

  const sincronizar = async (c: CuentaTesoreria) => {
    setOcupado(c.id);
    setError(null);
    setMensaje(null);
    try {
      const r = await post<ResultadoCartola>(`/bancos/cuentas/${c.id}/fintoc/sincronizar`, {
        emisorId: emisor.id,
      });
      setMensaje(
        `${c.nombre}: ${r.nuevos} movimiento(s) nuevo(s) del ${fecha(r.desde)} al ${fecha(r.hasta)}${r.avisos.length ? `. ${r.avisos.join(' ')}` : '.'}`,
      );
      alCambiar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(null);
    }
  };
  const conectar = async () => {
    if (!conectando) return;
    setOcupado('conectar');
    setError(null);
    try {
      await api('PUT', `/bancos/cuentas/${conectando.id}/fintoc`, {
        emisorId: emisor.id,
        accountId: accountId.trim(),
        linkToken: linkToken.trim(),
      });
      setConectando(null);
      setAccountId('');
      setLinkToken('');
      alCambiar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(null);
    }
  };
  const desconectar = async (c: CuentaTesoreria) => {
    setError(null);
    try {
      await api('DELETE', `/bancos/cuentas/${c.id}/fintoc?emisorId=${emisor.id}`);
      alCambiar();
    } catch (e) {
      setError(mensajeDeError(e));
    }
  };

  return (
    <div className="grid gap-2 rounded-lg border bg-card px-4 py-3 text-sm">
      <div className="font-medium">Conexión automática con Fintoc</div>
      <ul className="grid gap-1">
        {cuentas.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-2">
            <span className="flex-1">
              {c.nombre}
              <span className="text-xs text-muted-foreground">
                {c.fintocConectada
                  ? ` · conectada${c.fintocSincronizadoEn ? `, última vez ${fechaHora(c.fintocSincronizadoEn)}` : ''}`
                  : ' · sin conectar'}
              </span>
            </span>
            {c.fintocConectada && trae && (
              <Boton tamano="chico" disabled={ocupado === c.id} onClick={() => void sincronizar(c)}>
                {ocupado === c.id ? 'Trayendo…' : 'Traer movimientos'}
              </Boton>
            )}
            {conecta &&
              (c.fintocConectada ? (
                <Boton tamano="chico" variante="fantasma" onClick={() => void desconectar(c)}>
                  Desconectar
                </Boton>
              ) : (
                <Boton tamano="chico" onClick={() => setConectando(c)}>
                  Conectar
                </Boton>
              ))}
          </li>
        ))}
      </ul>
      <Aviso tipo="ok">{mensaje}</Aviso>
      <Aviso>{error}</Aviso>
      {conectando && (
        <Ventana
          abierta
          alCambiar={(a) => !a && setConectando(null)}
          titulo={`Conectar ${conectando.nombre} con Fintoc`}
          descripcion="Use el id de la cuenta y el link token que entrega Fintoc al conectar su banco. El token se guarda cifrado y no se vuelve a mostrar."
          pie={
            <>
              <Boton onClick={() => setConectando(null)}>Cancelar</Boton>
              <Boton
                variante="primario"
                disabled={
                  !accountId.trim() || linkToken.trim().length < 8 || ocupado === 'conectar'
                }
                onClick={() => void conectar()}
              >
                Conectar
              </Boton>
            </>
          }
        >
          <div className="grid gap-3">
            <CampoFormulario etiqueta="Id de la cuenta en Fintoc">
              {(p) => (
                <Entrada {...p} value={accountId} onChange={(e) => setAccountId(e.target.value)} />
              )}
            </CampoFormulario>
            <CampoFormulario etiqueta="Link token">
              {(p) => (
                <Entrada
                  {...p}
                  type="password"
                  autoComplete="off"
                  value={linkToken}
                  onChange={(e) => setLinkToken(e.target.value)}
                />
              )}
            </CampoFormulario>
          </div>
        </Ventana>
      )}
    </div>
  );
}
