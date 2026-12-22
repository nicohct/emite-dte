import { CheckCheck, Scale, Sparkles, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api, get, mensajeDeError, post } from '../api';
import { Aviso, Cargando } from '../componentes';
import { TIPO_CORTO, fecha, pesos } from '../formato';
import { useCarga, useDiferido, useEmisor, useSesion } from '../hooks';
import type {
  CuadraturaCuenta,
  CuentaTesoreria,
  ListadoPorPagar,
  MovimientoBancario,
  ReglaConciliacion,
  SugerenciaConciliacion,
  SugerenciasConciliacion,
} from '../tipos';
import { Boton } from '../ui/boton';
import { CampoFormulario, Entrada, Selector } from '../ui/campo';
import { Insignia } from '../ui/insignia';
import { EstadoVacio } from '../ui/vacio';
import { Ventana } from '../ui/ventana';

const describir = (s: SugerenciaConciliacion): string => {
  if (s.tipo === 'pago' && s.pago) {
    return `${s.pago.sentido === 'cobro' ? 'Cobro' : 'Pago'} ya registrado del ${fecha(s.pago.fecha)}${s.pago.contraparte ? ` · ${s.pago.contraparte}` : ''}`;
  }
  if (s.tipo === 'regla' && s.regla) {
    const r = s.regla;
    return r.accion === 'gasto'
      ? `Gasto${r.categoria ? ` en ${r.categoria}` : ''} (regla)`
      : r.accion === 'traspaso'
        ? 'Traspaso entre cuentas (regla)'
        : 'Ignorar (regla)';
  }
  const docs = (s.documentos ?? [])
    .map((d) => `${TIPO_CORTO[d.tipoDte] ?? d.tipoDte} ${d.folio}`)
    .join(', ');
  return `${s.contraparte ?? ''} · ${docs}`;
};

/**
 * Bandeja de conciliación: cada movimiento pendiente con sus sugerencias. Aceptar
 * crea el cobro o pago, enlaza uno ya registrado o aplica la regla; para lo demás, gasto, traspaso,
 * ignorar o elegir los documentos a mano.
 */
export function Conciliar({ cuentas }: { cuentas: CuentaTesoreria[] }) {
  const { emisor } = useEmisor();
  const sesion = useSesion();
  const registraPagos = sesion.tiene('finanzas:sensible');
  const clasifica = sesion.tiene('finanzas:sensible');
  const [cuentaId, setCuentaId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [otra, setOtra] = useState<MovimientoBancario | null>(null);
  const [verReglas, setVerReglas] = useState(false);
  const bandeja = useCarga(
    () =>
      get<SugerenciasConciliacion>(
        `/bancos/sugerencias?emisorId=${emisor.id}${cuentaId ? `&cuentaId=${cuentaId}` : ''}`,
      ),
    [emisor.id, cuentaId],
  );
  const cuadratura = useCarga(
    () =>
      cuentaId
        ? get<CuadraturaCuenta>(`/bancos/cuadratura?emisorId=${emisor.id}&cuentaId=${cuentaId}`)
        : Promise.resolve(null),
    [emisor.id, cuentaId, bandeja.datos],
  );

  const aceptar = async (m: MovimientoBancario, s: SugerenciaConciliacion) => {
    setOcupado(m.id);
    setError(null);
    setAviso(null);
    try {
      if (s.tipo === 'pago') {
        await post(`/bancos/movimientos/${m.id}/conciliar`, { tipo: 'pago', pagoId: s.pagoId });
      } else if (s.tipo === 'documentos') {
        await post(`/bancos/movimientos/${m.id}/conciliar`, {
          tipo: 'documentos',
          asignaciones: (s.documentos ?? []).map((d) => ({
            [m.monto > 0 ? 'dteId' : 'recibidoId']: d.id,
            monto: d.monto,
          })),
        });
      } else if (s.regla) {
        const r = s.regla;
        await post(
          `/bancos/movimientos/${m.id}/clasificar`,
          r.accion === 'gasto'
            ? {
                tipo: 'gasto',
                ...(r.descripcion ? { descripcion: r.descripcion } : {}),
                ...(r.categoria ? { categoria: r.categoria } : {}),
              }
            : r.accion === 'traspaso' && r.cuentaDestinoId
              ? { tipo: 'traspaso', cuentaId: r.cuentaDestinoId }
              : { tipo: 'ignorar', nota: 'Regla aprendida' },
        );
      }
      bandeja.recargar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(null);
    }
  };

  const aplicarReglas = async () => {
    setOcupado('reglas');
    setError(null);
    try {
      const r = await post<{ aplicados: number; errores: string[] }>('/bancos/reglas/aplicar', {
        emisorId: emisor.id,
        ...(cuentaId ? { cuentaId } : {}),
      });
      setAviso(
        `${r.aplicados} movimiento(s) clasificado(s) con reglas.${r.errores.length ? ` ${r.errores.length} no se pudieron: ${r.errores.slice(0, 3).join('; ')}` : ''}`,
      );
      bandeja.recargar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(null);
    }
  };

  const puedeAceptar = (s: SugerenciaConciliacion) =>
    s.tipo === 'regla' ? clasifica : registraPagos;
  const c = cuadratura.datos;

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Selector
          aria-label="Cuenta"
          className="w-auto"
          value={cuentaId}
          onChange={(e) => setCuentaId(e.target.value)}
        >
          <option value="">Todas las cuentas</option>
          {cuentas.map((x) => (
            <option key={x.id} value={x.id}>
              {x.nombre}
            </option>
          ))}
        </Selector>
        {clasifica && (
          <Boton disabled={ocupado === 'reglas'} onClick={() => void aplicarReglas()}>
            <Sparkles aria-hidden />
            Aplicar reglas
          </Boton>
        )}
        <Boton variante="fantasma" onClick={() => setVerReglas(true)}>
          Reglas aprendidas
        </Boton>
      </div>
      {c && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1 rounded-lg border bg-card px-4 py-2 text-sm">
          <span>
            En la aplicación: <strong>{pesos(c.saldoAplicacion)}</strong>
          </span>
          {c.banco ? (
            <span>
              Según el banco al {fecha(c.banco.fecha)}: <strong>{pesos(c.banco.saldo)}</strong>
            </span>
          ) : (
            <span className="text-muted-foreground">La cartola no trae saldo</span>
          )}
          {c.diferencia !== null &&
            (c.diferencia === 0 ? (
              <Insignia tono="exito">Cuadra</Insignia>
            ) : (
              <Insignia tono="alerta">Diferencia {pesos(c.diferencia)}</Insignia>
            ))}
          {c.pendientes.movimientos > 0 && (
            <span className="text-muted-foreground">
              {c.pendientes.movimientos} pendiente(s) por {pesos(c.pendientes.monto)}
            </span>
          )}
        </div>
      )}
      <Aviso tipo="ok">{aviso}</Aviso>
      <Aviso>{error}</Aviso>
      <Aviso>{bandeja.error}</Aviso>
      {bandeja.cargando && !bandeja.datos && <Cargando />}
      {bandeja.datos && bandeja.datos.data.length === 0 && (
        <EstadoVacio
          icono={CheckCheck}
          titulo="Nada pendiente"
          descripcion="Todos los movimientos de las cartolas están conciliados o ignorados."
        />
      )}
      <ul className="grid gap-2">
        {(bandeja.datos?.data ?? []).map(({ movimiento: m, sugerencias }) => (
          <li key={m.id} className="grid gap-2 rounded-lg border bg-card p-3">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="text-sm text-muted-foreground">{fecha(m.fecha)}</span>
              <span className="flex-1 font-medium">{m.glosa}</span>
              <span className={`tabular-nums font-semibold ${m.monto > 0 ? 'text-success' : ''}`}>
                {pesos(m.monto)}
              </span>
            </div>
            <div className="text-xs text-muted-foreground">
              {[m.cuenta?.nombre, m.documento ? `Doc. ${m.documento}` : null, m.nota]
                .filter(Boolean)
                .join(' · ')}
            </div>
            {sugerencias.length === 0 ? (
              <p className="text-sm text-muted-foreground">Sin sugerencias.</p>
            ) : (
              <ul className="grid gap-1">
                {sugerencias.map((s, i) => (
                  <li key={i} className="flex flex-wrap items-center gap-2 text-sm">
                    <Insignia
                      tono={s.puntaje >= 70 ? 'exito' : s.puntaje >= 45 ? 'info' : 'neutro'}
                    >
                      {s.puntaje}
                    </Insignia>
                    <span className="flex-1">
                      {describir(s)}
                      <span className="text-xs text-muted-foreground">
                        {' '}
                        · {s.motivos.join(', ')}
                      </span>
                    </span>
                    {puedeAceptar(s) && (
                      <Boton
                        tamano="chico"
                        variante={i === 0 ? 'primario' : 'contorno'}
                        disabled={ocupado === m.id}
                        onClick={() => void aceptar(m, s)}
                      >
                        Aceptar
                      </Boton>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {(clasifica || registraPagos) && (
              <div>
                <Boton tamano="chico" variante="fantasma" onClick={() => setOtra(m)}>
                  Otra acción
                </Boton>
              </div>
            )}
          </li>
        ))}
      </ul>
      {otra && (
        <OtraAccion
          movimiento={otra}
          cuentas={cuentas}
          registraPagos={registraPagos}
          clasifica={clasifica}
          alCerrar={(hecho) => {
            setOtra(null);
            if (hecho) bandeja.recargar();
          }}
        />
      )}
      {verReglas && <Reglas cuentas={cuentas} alCerrar={() => setVerReglas(false)} />}
    </div>
  );
}

type Accion = 'documentos' | 'gasto' | 'traspaso' | 'ignorar';

function OtraAccion({
  movimiento: m,
  cuentas,
  registraPagos,
  clasifica,
  alCerrar,
}: {
  movimiento: MovimientoBancario;
  cuentas: CuentaTesoreria[];
  registraPagos: boolean;
  clasifica: boolean;
  alCerrar: (hecho?: boolean) => void;
}) {
  const { emisor } = useEmisor();
  const cargo = m.monto < 0;
  const monto = Math.abs(m.monto);
  const opciones: Array<[Accion, string]> = [
    ...(registraPagos
      ? [
          ['documentos', cargo ? 'Pagar facturas recibidas' : 'Cobrar facturas emitidas'] as [
            Accion,
            string,
          ],
        ]
      : []),
    ...(clasifica && cargo ? [['gasto', 'Gasto sin factura'] as [Accion, string]] : []),
    ...(clasifica ? [['traspaso', 'Traspaso entre mis cuentas'] as [Accion, string]] : []),
    ...(clasifica ? [['ignorar', 'Ignorar'] as [Accion, string]] : []),
  ];
  const [accion, setAccion] = useState<Accion>(opciones[0]?.[0] ?? 'ignorar');
  const [descripcion, setDescripcion] = useState(m.glosa.slice(0, 200));
  const [categoria, setCategoria] = useState('');
  const [otraCuenta, setOtraCuenta] = useState(cuentas.find((c) => c.id !== m.cuentaId)?.id ?? '');
  const [nota, setNota] = useState('');
  const [recordar, setRecordar] = useState(false);
  const [q, setQ] = useState('');
  const qDiferido = useDiferido(q);
  const [elegidos, setElegidos] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const documentos = useCarga(
    () =>
      accion === 'documentos'
        ? get<ListadoPorPagar>(
            `/pagos/documentos?emisorId=${emisor.id}&sentido=${cargo ? 'pago' : 'cobro'}&estado=abiertos${qDiferido ? `&q=${encodeURIComponent(qDiferido)}` : ''}`,
          )
        : Promise.resolve(null),
    [emisor.id, accion, qDiferido],
  );
  const asignado = Object.values(elegidos).reduce((s, v) => s + v, 0);
  const alternar = (id: string, saldo: number) => {
    setElegidos((e) => {
      const n = { ...e };
      if (n[id] !== undefined) delete n[id];
      else n[id] = Math.min(saldo, Math.max(0, monto - asignado));
      return n;
    });
  };

  const guardar = async () => {
    setOcupado(true);
    setError(null);
    try {
      if (accion === 'documentos') {
        await post(`/bancos/movimientos/${m.id}/conciliar`, {
          tipo: 'documentos',
          asignaciones: Object.entries(elegidos)
            .filter(([, v]) => v > 0)
            .map(([id, v]) => ({ [cargo ? 'recibidoId' : 'dteId']: id, monto: v })),
        });
      } else {
        await post(
          `/bancos/movimientos/${m.id}/clasificar`,
          accion === 'gasto'
            ? {
                tipo: 'gasto',
                descripcion: descripcion.trim() || undefined,
                ...(categoria.trim() ? { categoria: categoria.trim() } : {}),
                recordar,
              }
            : accion === 'traspaso'
              ? { tipo: 'traspaso', cuentaId: otraCuenta, recordar }
              : { tipo: 'ignorar', ...(nota.trim() ? { nota: nota.trim() } : {}), recordar },
        );
      }
      alCerrar(true);
    } catch (e) {
      setError(mensajeDeError(e));
      setOcupado(false);
    }
  };

  const valido =
    accion === 'documentos'
      ? asignado > 0 && asignado <= monto
      : accion === 'traspaso'
        ? !!otraCuenta
        : true;

  return (
    <Ventana
      abierta
      alCambiar={(a) => !a && alCerrar()}
      titulo={`${fecha(m.fecha)} · ${pesos(m.monto)}`}
      descripcion={m.glosa}
      ancho="lg"
      pie={
        <>
          <Boton onClick={() => alCerrar()} disabled={ocupado}>
            Cancelar
          </Boton>
          <Boton variante="primario" disabled={!valido || ocupado} onClick={() => void guardar()}>
            {ocupado ? 'Guardando…' : 'Confirmar'}
          </Boton>
        </>
      }
    >
      <div className="grid gap-3">
        <div role="radiogroup" className="flex flex-wrap gap-1">
          {opciones.map(([v, texto]) => (
            <Boton
              key={v}
              role="radio"
              aria-checked={accion === v}
              tamano="chico"
              variante={accion === v ? 'secundario' : 'fantasma'}
              onClick={() => setAccion(v)}
            >
              {texto}
            </Boton>
          ))}
        </div>
        {accion === 'documentos' && (
          <>
            <Entrada
              type="search"
              placeholder="Buscar por RUT o razón social"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            {documentos.cargando && !documentos.datos && <Cargando />}
            <ul className="grid max-h-72 gap-1 overflow-y-auto text-sm">
              {(documentos.datos?.data ?? []).map((d) => (
                <li key={d.id} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={elegidos[d.id] !== undefined}
                    onChange={() => alternar(d.id, d.saldo)}
                  />
                  <span className="flex-1">
                    {TIPO_CORTO[d.tipoDte] ?? d.tipoDte} {d.folio} · {d.contraparte.razonSocial}
                    <span className="text-xs text-muted-foreground">
                      {' '}
                      · vence {fecha(d.vencimiento)} · saldo {pesos(d.saldo)}
                    </span>
                  </span>
                  {elegidos[d.id] !== undefined && (
                    <Entrada
                      aria-label="Monto a asignar"
                      inputMode="numeric"
                      className="w-28 text-right tabular-nums"
                      value={String(elegidos[d.id])}
                      onChange={(e) =>
                        setElegidos((x) => ({
                          ...x,
                          [d.id]: Number(e.target.value.replace(/\D/g, '')) || 0,
                        }))
                      }
                    />
                  )}
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">
              Asignado {pesos(asignado)} de {pesos(monto)}
              {asignado < monto && asignado > 0
                ? '; el resto queda como anticipo en el pago.'
                : '.'}
            </p>
          </>
        )}
        {accion === 'gasto' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <CampoFormulario etiqueta="Descripción" className="sm:col-span-2">
              {(p) => (
                <Entrada
                  {...p}
                  value={descripcion}
                  maxLength={200}
                  onChange={(e) => setDescripcion(e.target.value)}
                />
              )}
            </CampoFormulario>
            <CampoFormulario etiqueta="Categoría">
              {(p) => (
                <Entrada
                  {...p}
                  value={categoria}
                  maxLength={60}
                  placeholder="Comisiones bancarias"
                  onChange={(e) => setCategoria(e.target.value)}
                />
              )}
            </CampoFormulario>
          </div>
        )}
        {accion === 'traspaso' && (
          <CampoFormulario
            etiqueta={m.monto < 0 ? 'La plata fue a' : 'La plata vino de'}
            ayuda="Si la cartola de esa cuenta ya está, su movimiento queda conciliado también"
          >
            {(p) => (
              <Selector {...p} value={otraCuenta} onChange={(e) => setOtraCuenta(e.target.value)}>
                {cuentas
                  .filter((c) => c.id !== m.cuentaId)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                    </option>
                  ))}
              </Selector>
            )}
          </CampoFormulario>
        )}
        {accion === 'ignorar' && (
          <CampoFormulario etiqueta="Nota" ayuda="Por qué no se concilia">
            {(p) => (
              <Entrada
                {...p}
                value={nota}
                maxLength={300}
                onChange={(e) => setNota(e.target.value)}
              />
            )}
          </CampoFormulario>
        )}
        {accion !== 'documentos' && (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={recordar}
              onChange={(e) => setRecordar(e.target.checked)}
            />
            Recordar para los movimientos con una glosa parecida
          </label>
        )}
        <Aviso>{error}</Aviso>
      </div>
    </Ventana>
  );
}

function Reglas({ cuentas, alCerrar }: { cuentas: CuentaTesoreria[]; alCerrar: () => void }) {
  const { emisor } = useEmisor();
  const borra = useSesion().tiene('finanzas:modificar');
  const lista = useCarga(
    () => get<ReglaConciliacion[]>(`/bancos/reglas?emisorId=${emisor.id}`),
    [emisor.id],
  );
  const [error, setError] = useState<string | null>(null);
  const borrar = async (id: string) => {
    setError(null);
    try {
      await api('DELETE', `/bancos/reglas/${id}`);
      lista.recargar();
    } catch (e) {
      setError(mensajeDeError(e));
    }
  };
  const nombreCuenta = (id: string | null) =>
    cuentas.find((c) => c.id === id)?.nombre ?? 'otra cuenta';
  return (
    <Ventana
      abierta
      alCambiar={(a) => !a && alCerrar()}
      titulo="Reglas aprendidas"
      descripcion="Se crean al clasificar un movimiento con «Recordar». Una glosa que contiene el texto recibe la misma acción."
      ancho="lg"
      pie={<Boton onClick={alCerrar}>Cerrar</Boton>}
    >
      {lista.cargando && !lista.datos && <Cargando />}
      {lista.datos?.length === 0 && <EstadoVacio icono={Scale} titulo="Aún no hay reglas" />}
      <ul className="grid gap-1 text-sm">
        {(lista.datos ?? []).map((r) => (
          <li key={r.id} className="flex items-center gap-2 border-b py-1 last:border-0">
            <span className="flex-1">
              <code>{r.patron}</code> ({r.sentido}) →{' '}
              {r.accion === 'gasto'
                ? `gasto${r.categoria ? ` en ${r.categoria}` : ''}`
                : r.accion === 'traspaso'
                  ? `traspaso con ${nombreCuenta(r.cuentaDestinoId)}`
                  : 'ignorar'}
              <span className="text-xs text-muted-foreground"> · usada {r.usos} vez/veces</span>
            </span>
            {borra && (
              <Boton
                tamano="icono"
                variante="fantasma"
                aria-label="Borrar regla"
                onClick={() => void borrar(r.id)}
              >
                <Trash2 aria-hidden />
              </Boton>
            )}
          </li>
        ))}
      </ul>
      <Aviso>{error}</Aviso>
    </Ventana>
  );
}
