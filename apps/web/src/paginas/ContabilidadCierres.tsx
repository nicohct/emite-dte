import { Lock, LockOpen, Scale } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { get, mensajeDeError, post } from '../api';
import { Aviso, Cargando } from '../componentes';
import { fecha, hoyChile, pesos } from '../formato';
import { useCarga, useEmisor, useSesion } from '../hooks';
import type { CierresContables, ResultadoCierreAnual } from '../tipos';
import { Boton } from '../ui/boton';
import { CampoFormulario, Entrada, Selector } from '../ui/campo';
import { Insignia } from '../ui/insignia';
import { Tarjeta, TarjetaContenido, TarjetaDescripcion, TarjetaTitulo } from '../ui/tarjeta';
import { Ventana } from '../ui/ventana';

/** Último día del mes anterior: la fecha que se suele cerrar. */
function finDelMesAnterior(): string {
  const hoy = hoyChile();
  const d = new Date(`${hoy.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCDate(0);
  return d.toISOString().slice(0, 10);
}

/**
 * Cierres de periodo, cierre anual y saldos de apertura. Cerrar, reabrir y el
 * cierre anual piden el permiso sensible de contabilidad.
 */
export function Cierres({
  apertura,
}: {
  /** Formulario de saldos de apertura; lo arma la página para reusar el asiento manual. */
  apertura: (alCerrar: (creado?: boolean) => void) => ReactNode;
}) {
  const { emisor } = useEmisor();
  const sesion = useSesion();
  const sensible = sesion.tiene('contabilidad:sensible');
  const estado = useCarga(
    () => get<CierresContables>(`/contabilidad/cierres?emisorId=${emisor.id}`),
    [emisor.id],
  );
  const [hasta, setHasta] = useState(finDelMesAnterior());
  const anioActual = Number(hoyChile().slice(0, 4));
  const [anio, setAnio] = useState(anioActual - 1);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [confirmarReabrir, setConfirmarReabrir] = useState(false);
  const [cargandoApertura, setCargandoApertura] = useState(false);

  const accion = async (hacer: () => Promise<string>) => {
    setOcupado(true);
    setError(null);
    setAviso(null);
    try {
      setAviso(await hacer());
      estado.recargar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(false);
    }
  };
  const cerrar = () =>
    accion(async () => {
      await post('/contabilidad/cierres', { emisorId: emisor.id, hasta });
      return `La contabilidad quedó cerrada hasta el ${fecha(hasta)}.`;
    });
  const cierreAnual = () =>
    accion(async () => {
      const r = await post<ResultadoCierreAnual>('/contabilidad/cierres/anual', {
        emisorId: emisor.id,
        anio,
      });
      const resultado =
        r.resultado > 0
          ? `utilidad de ${pesos(r.resultado)}`
          : r.resultado < 0
            ? `pérdida de ${pesos(-r.resultado)}`
            : 'sin resultado';
      return `Año ${r.anio} cerrado con ${resultado}. Asiento de cierre N° ${r.asientoCierre}${
        r.asientoApertura ? ` y apertura de ${r.anio + 1} N° ${r.asientoApertura}` : ''
      }.`;
    });
  const reabrir = () =>
    accion(async () => {
      setConfirmarReabrir(false);
      const r = await post<{
        reabiertoDesde: string;
        cerradoHasta: string | null;
        asientosAnulados: number;
      }>('/contabilidad/cierres/reabrir', { emisorId: emisor.id });
      return `Se reabrió el cierre al ${fecha(r.reabiertoDesde)}${
        r.cerradoHasta ? `; queda cerrado hasta el ${fecha(r.cerradoHasta)}` : ''
      }${r.asientosAnulados ? `. Se anularon ${r.asientosAnulados} asientos del cierre anual` : ''}.`;
    });

  if (estado.error) return <Aviso>{estado.error}</Aviso>;
  if (!estado.datos) return <Cargando />;
  const d = estado.datos;
  const cerrado = d.cerradoHasta;
  const aniosCerrados = new Set(d.aniosCerrados.map((a) => a.anio));
  const aniosElegibles = Array.from({ length: 6 }, (_, i) => anioActual - 1 - i).filter(
    (a) => !aniosCerrados.has(a) && (!cerrado || `${a}-12-31` > cerrado),
  );

  return (
    <div className="grid gap-4">
      <Aviso>{error}</Aviso>
      <Aviso tipo="ok">{aviso}</Aviso>
      <Tarjeta>
        <TarjetaContenido className="flex flex-wrap items-center gap-3 p-4">
          {cerrado ? <Lock aria-hidden /> : <LockOpen aria-hidden />}
          <div className="grid">
            <span className="font-medium">
              {cerrado ? `Cerrada hasta el ${fecha(cerrado)}` : 'Sin periodos cerrados'}
            </span>
            <span className="text-sm text-muted-foreground">
              {cerrado
                ? 'Lo anterior a esa fecha no se contabiliza de nuevo, no recibe asientos manuales y no se anula.'
                : 'Al cerrar un periodo, nada anterior a esa fecha se puede cambiar sin reabrirlo.'}
            </span>
          </div>
          {d.aniosCerrados.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {d.aniosCerrados.map((a) => (
                <Insignia key={a.anio} tono="exito">
                  {a.anio} cerrado
                </Insignia>
              ))}
            </div>
          )}
          {sensible && cerrado && (
            <Boton
              className="ml-auto"
              variante="contorno"
              disabled={ocupado}
              onClick={() => setConfirmarReabrir(true)}
            >
              <LockOpen aria-hidden />
              Reabrir el último cierre
            </Boton>
          )}
        </TarjetaContenido>
      </Tarjeta>

      {sensible ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Tarjeta>
            <TarjetaContenido className="grid gap-3 p-4">
              <TarjetaTitulo>Cerrar un periodo</TarjetaTitulo>
              <TarjetaDescripcion>
                Antes de cerrar se contabiliza lo pendiente. Si algún movimiento no se puede
                asentar, no se cierra y se indica cuál.
              </TarjetaDescripcion>
              <div className="flex flex-wrap items-end gap-3">
                <CampoFormulario etiqueta="Cerrar hasta">
                  {(p) => (
                    <Entrada
                      {...p}
                      type="date"
                      value={hasta}
                      max={hoyChile()}
                      onChange={(e) => setHasta(e.target.value)}
                    />
                  )}
                </CampoFormulario>
                <Boton
                  variante="primario"
                  disabled={ocupado || !hasta || (!!cerrado && hasta <= cerrado)}
                  onClick={() => void cerrar()}
                >
                  <Lock aria-hidden />
                  Cerrar
                </Boton>
              </div>
            </TarjetaContenido>
          </Tarjeta>
          <Tarjeta>
            <TarjetaContenido className="grid gap-3 p-4">
              <TarjetaTitulo>Cierre anual</TarjetaTitulo>
              <TarjetaDescripcion>
                Lleva los ingresos y gastos del año a «Resultado del ejercicio», abre el año
                siguiente con los saldos de balance y cierra el periodo hasta el 31 de diciembre.
              </TarjetaDescripcion>
              {aniosElegibles.length ? (
                <div className="flex flex-wrap items-end gap-3">
                  <CampoFormulario etiqueta="Año">
                    {(p) => (
                      <Selector
                        {...p}
                        value={anio}
                        onChange={(e) => setAnio(Number(e.target.value))}
                      >
                        {aniosElegibles.map((a) => (
                          <option key={a} value={a}>
                            {a}
                          </option>
                        ))}
                      </Selector>
                    )}
                  </CampoFormulario>
                  <Boton
                    variante="primario"
                    disabled={ocupado || !aniosElegibles.includes(anio)}
                    onClick={() => void cierreAnual()}
                  >
                    <Scale aria-hidden />
                    Cerrar el año
                  </Boton>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">No hay años terminados por cerrar.</p>
              )}
            </TarjetaContenido>
          </Tarjeta>
        </div>
      ) : (
        <Aviso tipo="info">
          Cerrar y reabrir periodos requiere el permiso sensible de contabilidad.
        </Aviso>
      )}

      <Tarjeta>
        <TarjetaContenido className="flex flex-wrap items-center gap-3 p-4">
          <div className="grid flex-1 gap-1">
            <TarjetaTitulo>Saldos de apertura</TarjetaTitulo>
            <TarjetaDescripcion>
              Si la empresa empieza a llevar la contabilidad aquí con el año en curso, ingrese el
              saldo de cada cuenta al día de partida. Queda como un asiento de apertura que los
              informes cuentan desde esa fecha.
            </TarjetaDescripcion>
          </div>
          {sensible && (
            <Boton variante="contorno" onClick={() => setCargandoApertura(true)}>
              Ingresar saldos de apertura
            </Boton>
          )}
        </TarjetaContenido>
      </Tarjeta>

      {cargandoApertura &&
        apertura((creado) => {
          setCargandoApertura(false);
          if (creado) setAviso('Se guardaron los saldos de apertura.');
        })}

      <Ventana
        abierta={confirmarReabrir}
        alCambiar={setConfirmarReabrir}
        titulo="¿Reabrir el último cierre?"
        descripcion={
          cerrado
            ? `El periodo hasta el ${fecha(cerrado)} vuelve a quedar abierto. Si era un cierre anual, se anulan su asiento de cierre y la apertura del año siguiente; al cerrar el año de nuevo se vuelven a crear.`
            : ''
        }
        pie={
          <>
            <Boton onClick={() => setConfirmarReabrir(false)}>Cancelar</Boton>
            <Boton variante="peligro" disabled={ocupado} onClick={() => void reabrir()}>
              Reabrir
            </Boton>
          </>
        }
      />
    </div>
  );
}
