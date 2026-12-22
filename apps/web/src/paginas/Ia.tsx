import { useEffect, useState } from 'react';
import { api, get, mensajeDeError, post } from '../api';
import { Aviso, Campo, Cargando, Interruptor } from '../componentes';
import { dolares, fechaHora, numero } from '../formato';
import { BarrasDias } from '../graficos';
import { useCarga, useEmisor } from '../hooks';
import type {
  ClaveIa,
  ConsumoIa,
  EstadoIa,
  LimiteIa,
  Pagina,
  ProveedorIa,
  UsoIa,
  VerificacionIa,
} from '../tipos';
import { useConfirmar } from '../ui/confirmacion';

const GLOBAL = '*';

const RESULTADOS: Record<UsoIa['resultado'], { texto: string; clase: string }> = {
  ok: { texto: 'Con datos', clase: 'verde' },
  sin_datos: { texto: 'Sin datos', clase: 'gris' },
  error: { texto: 'Error', clase: 'rojo' },
};

function mesActual(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** «2026-10» → «octubre de 2026». */
function nombreMes(mes: string): string {
  const [a, m] = mes.split('-').map(Number);
  return new Date(a!, (m ?? 1) - 1, 1).toLocaleDateString('es-CL', {
    month: 'long',
    year: 'numeric',
  });
}

/**
 * Inteligencia artificial (ADR-029): claves de los proveedores, límites de gasto, funciones que
 * la usan y el consumo del mes con cada llamada.
 */
export function Ia() {
  const [version, setVersion] = useState(0);
  const recargar = () => setVersion((v) => v + 1);
  const estado = useCarga(() => get<EstadoIa>('/ia'), [version]);
  const e = estado.datos;

  return (
    <div className="pila ancha">
      <div className="titulo">
        <h1>Inteligencia artificial</h1>
      </div>
      <p className="tenue">
        Qué funciones usan IA, con qué clave, cuánto gastan y hasta dónde pueden gastar. Las claves
        se guardan cifradas en la base y nunca se vuelven a mostrar; cada llamada queda registrada
        con sus tokens y su costo estimado según la lista de precios del proveedor.
      </p>
      {estado.cargando && !e && <Cargando />}
      <Aviso>{estado.error}</Aviso>
      {e && (
        <>
          <Cifras e={e} />
          {e.avisos.map((a) => (
            <Aviso key={a} tipo="alerta">
              {a}
            </Aviso>
          ))}
          <Funciones e={e} />
          <div className="columnas">
            {e.claves.map((c) => (
              <Proveedor key={c.proveedor} clave={c} alCambiar={recargar} />
            ))}
          </div>
          <Limites e={e} alGuardar={recargar} />
          <Consumo version={version} />
        </>
      )}
    </div>
  );
}

function Cifras({ e }: { e: EstadoIa }) {
  const presupuesto = e.limites[GLOBAL]?.presupuestoMensualUsd ?? null;
  const pct = presupuesto ? Math.min(100, Math.round((e.mes.costoUsd / presupuesto) * 100)) : null;
  const medio = e.mes.usos > 0 ? e.mes.costoUsd / e.mes.usos : 0;
  return (
    <div className="cifras">
      <div className="cifra">
        <span>Gasto de {nombreMes(e.mes.mes)}</span>
        <strong>{dolares(e.mes.costoUsd)}</strong>
        {presupuesto !== null ? (
          <>
            <div className={`progreso${pct !== null && pct >= 100 ? ' alerta' : ''}`}>
              <i style={{ width: `${pct ?? 0}%` }} />
            </div>
            <small>
              {pct} % del presupuesto de {dolares(presupuesto)}
            </small>
          </>
        ) : (
          <small>Sin presupuesto mensual</small>
        )}
      </div>
      <div className="cifra">
        <span>Llamadas del mes</span>
        <strong>{numero(e.mes.usos)}</strong>
        <small>{e.mes.usos > 0 ? `${dolares(medio)} por llamada` : 'Ninguna todavía'}</small>
      </div>
      <div className="cifra">
        <span>Funciones disponibles</span>
        <strong>
          {e.funciones.filter((f) => f.disponible).length} de {e.funciones.length}
        </strong>
        <small>
          {e.claves.filter((c) => c.origen).length} proveedor
          {e.claves.filter((c) => c.origen).length === 1 ? '' : 'es'} con clave
        </small>
      </div>
    </div>
  );
}

function Funciones({ e }: { e: EstadoIa }) {
  const nombreProveedor = (p: ProveedorIa) => e.claves.find((c) => c.proveedor === p)?.nombre ?? p;
  const nombreModelo = (m: string) => e.precios.modelos[m]?.nombre ?? m;
  return (
    <div className="tarjeta">
      <h2>Funciones que usan IA</h2>
      <div className="tabla-desplazable">
        <table>
          <thead>
            <tr>
              <th>Función</th>
              <th>Proveedor y modelos</th>
              <th className="num">Costo típico</th>
              <th className="num">Este mes</th>
              <th>Estado</th>
            </tr>
          </thead>
          <tbody>
            {e.funciones.map((f) => (
              <tr key={f.funcion}>
                <td>
                  <strong>{f.nombre}</strong>
                  <div className="tenue">{f.descripcion}</div>
                </td>
                <td>
                  {nombreProveedor(f.proveedor)}
                  <div className="tenue">{f.modelos.map(nombreModelo).join(', ')}</div>
                </td>
                <td className="num">{dolares(f.costoTipicoUsd)}</td>
                <td className="num">
                  {dolares(f.gastoMesUsd)}
                  <div className="tenue">{numero(f.usosMes)} llamadas</div>
                </td>
                <td>
                  {f.disponible ? (
                    <span className="insignia verde">Disponible</span>
                  ) : (
                    <>
                      <span className="insignia rojo">Detenida</span>
                      <div className="tenue">{f.motivo}</div>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Proveedor({ clave, alCambiar }: { clave: ClaveIa; alCambiar: () => void }) {
  const confirmar = useConfirmar();
  const [editando, setEditando] = useState(false);
  const [valor, setValor] = useState('');
  const [workspace, setWorkspace] = useState(clave.workspaceId ?? '');
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);

  const ejecutar = async (fn: () => Promise<string | null>) => {
    setOcupado(true);
    setError(null);
    setMensaje(null);
    try {
      setMensaje(await fn());
    } catch (err) {
      setError(mensajeDeError(err));
    } finally {
      setOcupado(false);
    }
  };

  const guardar = () =>
    ejecutar(async () => {
      const r = await api<{ clave: ClaveIa; verificacion: VerificacionIa | null }>(
        'PUT',
        `/ia/claves/${clave.proveedor}`,
        {
          clave: valor.trim(),
          ...(clave.proveedor === 'anthropic' ? { workspaceId: workspace.trim() || null } : {}),
          verificar: true,
        },
      );
      setEditando(false);
      setValor('');
      alCambiar();
      return r.verificacion?.mensaje ?? 'Clave guardada.';
    });

  const verificar = () =>
    ejecutar(async () => {
      const v = await post<VerificacionIa>(`/ia/claves/${clave.proveedor}/verificar`);
      alCambiar();
      return `${v.ok ? '' : 'Rechazada: '}${v.mensaje}${v.modelos.length ? ` (${v.modelos.slice(0, 4).join(', ')}…)` : ''}`;
    });

  const quitar = async () => {
    if (
      !(await confirmar({
        titulo: `¿Quitar la clave de ${clave.nombre}?`,
        descripcion: 'Las funciones que la usan dejarán de funcionar hasta guardar otra.',
        confirmar: 'Quitar clave',
        peligro: true,
      }))
    ) {
      return;
    }
    void ejecutar(async () => {
      await api('DELETE', `/ia/claves/${clave.proveedor}`);
      alCambiar();
      return 'Clave quitada.';
    });
  };

  return (
    <div className="tarjeta">
      <div className="titulo">
        <h2>{clave.nombre}</h2>
        {clave.origen === 'base' && <span className="insignia verde">Clave guardada</span>}
        {clave.origen === 'entorno' && (
          <span className="insignia amarillo" title="ANTHROPIC_API_KEY del .env">
            Clave del entorno
          </span>
        )}
        {!clave.origen && <span className="insignia gris">Sin clave</span>}
      </div>
      {clave.origen ? (
        <div className="tenue">
          <code>{clave.prefijo}</code>
          {clave.workspaceId && <> · workspace {clave.workspaceId}</>}
          <div>
            {clave.verificadaEn
              ? `Verificada el ${fechaHora(clave.verificadaEn)}`
              : 'Sin verificar todavía'}
            {clave.ultimoUsoEn && <> · último uso {fechaHora(clave.ultimoUsoEn)}</>}
          </div>
        </div>
      ) : (
        <p className="tenue">
          Se crea en{' '}
          <a href={clave.consola} target="_blank" rel="noreferrer">
            la consola del proveedor
          </a>{' '}
          (<code>{clave.ejemplo}</code>). Sin clave, las funciones de este proveedor no corren.
        </p>
      )}
      {editando ? (
        <div className="pila">
          <Campo
            etiqueta={clave.origen ? 'Nueva clave (reemplaza la actual)' : 'Clave'}
            ayuda="Se prueba con el proveedor antes de guardarla y se cifra en reposo."
          >
            <input
              type="password"
              autoComplete="off"
              value={valor}
              onChange={(ev) => setValor(ev.target.value)}
              placeholder={clave.ejemplo}
            />
          </Campo>
          {clave.proveedor === 'anthropic' && (
            <Campo
              etiqueta="Workspace (opcional)"
              ayuda="Sólo con una key de usuario (sk-ant-usr-…): el workspace al que se cobra."
            >
              <input value={workspace} onChange={(ev) => setWorkspace(ev.target.value)} />
            </Campo>
          )}
          <div className="acciones">
            <button onClick={() => setEditando(false)} disabled={ocupado}>
              Cancelar
            </button>
            <button
              className="primario"
              disabled={ocupado || valor.trim().length < 20}
              onClick={() => void guardar()}
            >
              {ocupado ? 'Probando…' : 'Probar y guardar'}
            </button>
          </div>
        </div>
      ) : (
        <div className="acciones">
          {clave.origen && (
            <button onClick={() => void verificar()} disabled={ocupado}>
              Verificar
            </button>
          )}
          {clave.origen === 'base' && (
            <button onClick={quitar} disabled={ocupado}>
              Quitar
            </button>
          )}
          <button className="primario" onClick={() => setEditando(true)} disabled={ocupado}>
            {clave.origen ? 'Reemplazar clave' : 'Guardar clave'}
          </button>
        </div>
      )}
      <Aviso>{error}</Aviso>
      <Aviso tipo="ok">{mensaje}</Aviso>
    </div>
  );
}

type LimiteEditable = Omit<LimiteIa, 'funcion'>;

function Limites({ e, alGuardar }: { e: EstadoIa; alGuardar: () => void }) {
  const [valores, setValores] = useState<Record<string, LimiteEditable>>({});
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listo, setListo] = useState(false);
  useEffect(() => {
    setValores(
      Object.fromEntries(
        Object.entries(e.limites).map(([k, { funcion: _f, ...resto }]) => [k, resto]),
      ),
    );
  }, [e.limites]);

  const cambiar = (funcion: string, parte: Partial<LimiteEditable>) =>
    setValores((v) => ({ ...v, [funcion]: { ...v[funcion]!, ...parte } }));

  const guardar = async () => {
    setOcupado(true);
    setError(null);
    setListo(false);
    try {
      await api('PUT', '/ia/limites', valores);
      setListo(true);
      alGuardar();
    } catch (err) {
      setError(mensajeDeError(err));
    } finally {
      setOcupado(false);
    }
  };

  const nombreDe = (funcion: string) =>
    funcion === GLOBAL
      ? 'Toda la instalación'
      : (e.funciones.find((f) => f.funcion === funcion)?.nombre ?? funcion);

  return (
    <div className="tarjeta">
      <h2>Límites de gasto</h2>
      <p className="tenue">
        Los topes en dólares son del mes calendario y del día en Chile. Se comprueba primero el de
        toda la instalación y después el de cada función; con el presupuesto agotado la función se
        detiene hasta el mes siguiente (o hasta subir el tope). Apagar una función la detiene aunque
        tenga clave.
      </p>
      {Object.entries(valores).map(([funcion, l]) => (
        <fieldset key={funcion}>
          <legend>{nombreDe(funcion)}</legend>
          <div className="rejilla-limites">
            <Interruptor
              etiqueta={funcion === GLOBAL ? 'Toda la IA' : 'Esta función'}
              encendido={l.activo}
              alCambiar={(v) => cambiar(funcion, { activo: v })}
            />
            <NumeroOpcional
              etiqueta="Presupuesto mensual (US$)"
              valor={l.presupuestoMensualUsd}
              paso={0.5}
              alCambiar={(v) => cambiar(funcion, { presupuestoMensualUsd: v })}
            />
            <NumeroOpcional
              etiqueta="Límite diario (US$)"
              valor={l.limiteDiarioUsd}
              paso={0.1}
              alCambiar={(v) => cambiar(funcion, { limiteDiarioUsd: v })}
            />
            <NumeroOpcional
              etiqueta="Máximo de llamadas al día"
              valor={l.maxUsosDia}
              paso={1}
              alCambiar={(v) => cambiar(funcion, { maxUsosDia: v })}
            />
            <Campo etiqueta="Avisar desde (% del mes)" ayuda="Aviso en pantalla y en el log">
              <input
                type="number"
                min={1}
                max={100}
                value={l.avisoPorcentaje}
                onChange={(ev) =>
                  cambiar(funcion, { avisoPorcentaje: Number(ev.target.value) || 80 })
                }
              />
            </Campo>
          </div>
        </fieldset>
      ))}
      <Aviso>{error}</Aviso>
      <Aviso tipo="ok">{listo ? 'Límites guardados.' : null}</Aviso>
      <div className="acciones">
        <button className="primario" disabled={ocupado} onClick={() => void guardar()}>
          Guardar límites
        </button>
      </div>
    </div>
  );
}

function NumeroOpcional({
  etiqueta,
  valor,
  paso,
  alCambiar,
}: {
  etiqueta: string;
  valor: number | null;
  paso: number;
  alCambiar: (v: number | null) => void;
}) {
  return (
    <Campo etiqueta={etiqueta} ayuda="Vacío: sin tope">
      <input
        type="number"
        min={0}
        step={paso}
        value={valor ?? ''}
        onChange={(ev) => alCambiar(ev.target.value === '' ? null : Number(ev.target.value))}
      />
    </Campo>
  );
}

function Consumo({ version }: { version: number }) {
  const { emisores } = useEmisor();
  const [mes, setMes] = useState(mesActual);
  const consumo = useCarga(() => get<ConsumoIa>(`/ia/consumo?mes=${mes}`), [mes, version]);
  const usos = useCarga(() => get<Pagina<UsoIa>>(`/ia/usos?mes=${mes}&limit=100`), [mes, version]);
  const c = consumo.datos;
  const nombreEmisor = (id: string | null) =>
    id ? (emisores.find((x) => x.id === id)?.razonSocial ?? id) : 'Sin emisor';

  return (
    <div className="pila">
      <div className="titulo">
        <h2>Consumo</h2>
        <div className="filtros">
          <label>
            Mes{' '}
            <input
              type="month"
              value={mes}
              max={mesActual()}
              onChange={(ev) => ev.target.value && setMes(ev.target.value)}
            />
          </label>
        </div>
      </div>
      {consumo.cargando && !c && <Cargando />}
      <Aviso>{consumo.error ?? usos.error}</Aviso>
      {c && (
        <>
          <div className="cifras">
            <div className="cifra">
              <span>Gasto de {nombreMes(c.mes)}</span>
              <strong>{dolares(c.total.costoUsd)}</strong>
              <small>{numero(c.total.usos)} llamadas</small>
            </div>
            <div className="cifra">
              <span>Tokens</span>
              <strong>{numero(c.total.tokensEntrada + c.total.tokensSalida)}</strong>
              <small>
                {numero(c.total.tokensEntrada)} de entrada · {numero(c.total.tokensSalida)} de
                salida
              </small>
            </div>
            <div className="cifra">
              <span>Búsquedas web</span>
              <strong>{numero(c.total.busquedas)}</strong>
              <small>
                {c.porResultado.ok} con datos · {c.porResultado.sin_datos} sin datos ·{' '}
                {c.porResultado.error} con error
              </small>
            </div>
          </div>
          <BarrasDias
            titulo="Gasto por día"
            formato={dolares}
            puntos={c.porDia.map((d) => ({
              dia: d.dia,
              valor: d.costoUsd,
              detalle: d.usos ? `${d.usos} llamada${d.usos === 1 ? '' : 's'}` : undefined,
            }))}
          />
          <div className="columnas">
            <TablaTotales
              titulo="Por función"
              filas={c.porFuncion.map((f) => ({ nombre: f.funcion, ...f }))}
            />
            <TablaTotales
              titulo="Por modelo"
              filas={c.porModelo.map((m) => ({ nombre: m.modelo, ...m }))}
            />
            {c.porEmisor.length > 1 && (
              <TablaTotales
                titulo="Por emisor"
                filas={c.porEmisor.map((x) => ({ nombre: nombreEmisor(x.emisorId), ...x }))}
              />
            )}
          </div>
        </>
      )}
      <div className="tarjeta">
        <h2>Llamadas del mes</h2>
        <div className="tabla-desplazable">
          <table>
            <thead>
              <tr>
                <th>Cuándo</th>
                <th>Función</th>
                <th>Modelo</th>
                <th>Referencia</th>
                <th className="num">Tokens</th>
                <th className="num">Búsquedas</th>
                <th className="num">Costo</th>
                <th className="num">Tiempo</th>
                <th>Resultado</th>
              </tr>
            </thead>
            <tbody>
              {(usos.datos?.data ?? []).map((u) => (
                <tr key={u.id}>
                  <td className="sin-corte">{fechaHora(u.createdAt)}</td>
                  <td>{u.funcion}</td>
                  <td className="mono">{u.modelo}</td>
                  <td>{u.referencia}</td>
                  <td className="num" title="entrada + caché / salida">
                    {numero(u.tokensEntrada + u.tokensCacheLectura + u.tokensCacheEscritura)} /{' '}
                    {numero(u.tokensSalida)}
                  </td>
                  <td className="num">{u.busquedas}</td>
                  <td className="num">{dolares(u.costoUsd)}</td>
                  <td className="num">{numero(Math.round(u.ms / 100) / 10)} s</td>
                  <td>
                    <span
                      className={`insignia ${RESULTADOS[u.resultado].clase}`}
                      title={u.error ?? undefined}
                    >
                      {RESULTADOS[u.resultado].texto}
                    </span>
                  </td>
                </tr>
              ))}
              {usos.datos?.data.length === 0 && (
                <tr>
                  <td colSpan={9} className="tenue">
                    Sin llamadas en {nombreMes(mes)}.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {usos.datos?.next_cursor && (
          <span className="tenue">Se muestran las 100 más recientes del mes.</span>
        )}
      </div>
    </div>
  );
}

function TablaTotales({
  titulo,
  filas,
}: {
  titulo: string;
  filas: Array<{ nombre: string; usos: number; costoUsd: number; busquedas: number }>;
}) {
  return (
    <div className="tarjeta">
      <h2>{titulo}</h2>
      <div className="tabla-desplazable">
        <table>
          <thead>
            <tr>
              <th>{titulo.replace('Por ', '')}</th>
              <th className="num">Llamadas</th>
              <th className="num">Búsquedas</th>
              <th className="num">Costo</th>
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f.nombre}>
                <td>{f.nombre}</td>
                <td className="num">{numero(f.usos)}</td>
                <td className="num">{numero(f.busquedas)}</td>
                <td className="num">{dolares(f.costoUsd)}</td>
              </tr>
            ))}
            {filas.length === 0 && (
              <tr>
                <td colSpan={4} className="tenue">
                  Sin datos.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
