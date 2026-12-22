import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Circle,
  FilePlus2,
  PartyPopper,
  Rocket,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { get } from '../api';
import { Aviso, Cargando } from '../componentes';
import { TIPO_CORTO, fecha, numero, pesos, rut } from '../formato';
import { useCarga, useEmisor, useSesion } from '../hooks';
import type { AlertaInicio, ResumenInicio } from '../tipos';
import { Boton } from '../ui/boton';
import { CabeceraPagina } from '../ui/cabecera';
import { cn } from '../ui/cn';
import { Insignia } from '../ui/insignia';
import {
  Tarjeta,
  TarjetaCabecera,
  TarjetaContenido,
  TarjetaDescripcion,
  TarjetaTitulo,
} from '../ui/tarjeta';
import { EstadoVacio } from '../ui/vacio';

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

/** «2026-12» → «diciembre de 2026». */
export function nombreMes(mes: string): string {
  const [anio, m] = mes.split('-').map(Number);
  return `${MESES[(m ?? 1) - 1] ?? mes} de ${anio}`;
}

const TONO_ALERTA: Record<AlertaInicio['nivel'], 'info' | 'alerta' | 'peligro'> = {
  1: 'info',
  2: 'alerta',
  3: 'peligro',
};

/**
 * Inicio orientado a tareas: lo que hay que resolver hoy, las
 * alertas de folios y F29, los números del mes y los últimos clientes de la empresa elegida.
 */
export function Inicio() {
  const { emisor } = useEmisor();
  const { tiene } = useSesion();
  const datos = useCarga(() => get<ResumenInicio>(`/inicio?emisorId=${emisor.id}`), [emisor.id]);
  const d = datos.datos;
  const puedeEmitir = tiene('ventas:crear');

  return (
    <div className="ui mx-auto grid w-full max-w-6xl gap-6">
      <CabeceraPagina
        titulo="Inicio"
        descripcion={`Lo que hay que atender hoy en ${emisor.razonSocial}.`}
        acciones={
          puedeEmitir && (
            <Boton asChild variante="primario">
              <Link to="/emitir">
                <FilePlus2 aria-hidden />
                Emitir documento
              </Link>
            </Boton>
          )
        }
      />
      {datos.cargando && !d && <Cargando />}
      {datos.error && <Aviso tipo="error">{datos.error}</Aviso>}
      {d && (
        <>
          {d.puestaEnMarcha && <PuestaEnMarcha estado={d.puestaEnMarcha} />}
          {d.alertas.length > 0 && (
            <section aria-label="Alertas" className="grid gap-2">
              {d.alertas.map((a) => (
                <Link
                  key={a.clave}
                  to={a.enlace}
                  className={cn(
                    'flex items-start gap-3 rounded-lg border p-3 no-underline transition-colors hover:bg-muted',
                    a.nivel === 3 && 'border-destructive/40 bg-destructive-soft',
                    a.nivel === 2 && 'border-warning/40 bg-warning-soft',
                  )}
                >
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <span className="grid gap-0.5 text-sm text-foreground">
                    <span className="font-medium">{a.titulo}</span>
                    <span className="text-muted-foreground">{a.texto}</span>
                  </span>
                  <Insignia tono={TONO_ALERTA[a.nivel]} className="ml-auto">
                    {a.nivel === 3 ? 'Urgente' : a.nivel === 2 ? 'Pronto' : 'Aviso'}
                  </Insignia>
                </Link>
              ))}
            </section>
          )}
          <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <Tarjeta>
              <TarjetaCabecera>
                <TarjetaTitulo>Pendientes</TarjetaTitulo>
                <TarjetaDescripcion>
                  Cada uno lleva a la lista donde se resuelve.
                </TarjetaDescripcion>
              </TarjetaCabecera>
              <TarjetaContenido>
                {d.pendientes.length === 0 ? (
                  <EstadoVacio
                    icono={PartyPopper}
                    titulo="Nada pendiente"
                    descripcion="No hay envíos trabados, rechazos ni borradores por revisar."
                  />
                ) : (
                  <ul className="grid divide-y">
                    {d.pendientes.map((p) => (
                      <li key={p.clave}>
                        <Link
                          to={p.enlace}
                          className="flex items-center gap-3 py-3 text-foreground no-underline hover:text-primary"
                        >
                          <span
                            className={cn(
                              'flex min-w-9 justify-center rounded-md px-2 py-1 text-sm font-semibold tabular-nums',
                              p.urgencia === 'alta'
                                ? 'bg-destructive-soft text-destructive'
                                : 'bg-muted',
                            )}
                          >
                            {numero(p.cantidad)}
                          </span>
                          <span className="text-sm">{p.texto}</span>
                          <ChevronRight
                            className="ml-auto size-4 text-muted-foreground"
                            aria-hidden
                          />
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </TarjetaContenido>
            </Tarjeta>
            <div className="grid content-start gap-6">
              <Indicadores resumen={d} />
              {d.ultimosClientes && (
                <Tarjeta>
                  <TarjetaCabecera>
                    <TarjetaTitulo>Últimos clientes</TarjetaTitulo>
                  </TarjetaCabecera>
                  <TarjetaContenido>
                    {d.ultimosClientes.length === 0 ? (
                      <p className="text-sm text-muted-foreground">Aún no hay facturas emitidas.</p>
                    ) : (
                      <ul className="grid divide-y">
                        {d.ultimosClientes.map((c) => (
                          <li key={c.empresaId} className="flex items-center gap-3 py-2.5">
                            <span className="grid min-w-0 gap-0.5">
                              <Link
                                to={`/clientes/${c.empresaId}`}
                                className="truncate text-sm text-primary hover:underline"
                              >
                                {c.razonSocial}
                              </Link>
                              <span className="text-xs text-muted-foreground">
                                {rut(c.rut)} · {fecha(c.fecha)}
                              </span>
                            </span>
                            <Link
                              to={`/documentos/${c.ultimoDteId}`}
                              className="ml-auto text-right text-sm tabular-nums hover:underline"
                              title="Ver el último documento"
                            >
                              {TIPO_CORTO[c.tipoDte] ?? c.tipoDte} {pesos(c.montoTotal)}
                            </Link>
                            {puedeEmitir && (
                              <Boton asChild variante="fantasma" tamano="chico">
                                <Link to={`/emitir?receptor=${c.empresaId}`}>Facturar</Link>
                              </Boton>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </TarjetaContenido>
                </Tarjeta>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function Indicadores({ resumen }: { resumen: ResumenInicio }) {
  const { mes, ventas, iva } = resumen.indicadores;
  if (!ventas && !iva) return null;
  return (
    <Tarjeta>
      <TarjetaCabecera>
        <TarjetaTitulo>Este mes</TarjetaTitulo>
        <TarjetaDescripcion>{nombreMes(mes)}, solo producción.</TarjetaDescripcion>
      </TarjetaCabecera>
      <TarjetaContenido className="grid grid-cols-2 gap-4">
        {ventas && (
          <div className="grid gap-1">
            <span className="text-xs text-muted-foreground">Venta neta</span>
            <span className="text-xl font-semibold tabular-nums">{pesos(ventas.neto)}</span>
            <span className="text-xs text-muted-foreground">
              {numero(ventas.documentos)} documentos
            </span>
          </div>
        )}
        {iva && (
          <div className="grid gap-1">
            <span className="text-xs text-muted-foreground">IVA estimado a pagar</span>
            <span className="text-xl font-semibold tabular-nums">{pesos(iva.estimado)}</span>
            <span className="text-xs text-muted-foreground">
              F29 vence el {fecha(iva.fechaPago)}
            </span>
          </div>
        )}
      </TarjetaContenido>
    </Tarjeta>
  );
}

function PuestaEnMarcha({ estado }: { estado: NonNullable<ResumenInicio['puestaEnMarcha']> }) {
  const pasos = [
    { listo: estado.certificado, texto: 'Subir el certificado digital' },
    { listo: estado.caf, texto: 'Cargar folios (CAF) del SII' },
    { listo: estado.plantilla, texto: 'Elegir la plantilla del PDF' },
  ];
  return (
    <Tarjeta className="border-primary/30">
      <TarjetaCabecera className="flex flex-wrap items-center gap-3">
        <Rocket className="size-5 text-primary" aria-hidden />
        <div className="grid gap-1">
          <TarjetaTitulo>Falta poco para emitir</TarjetaTitulo>
          <TarjetaDescripcion>
            Complete estos pasos para empezar a emitir documentos.
          </TarjetaDescripcion>
        </div>
        <Boton asChild variante="secundario" className="ml-auto">
          <Link to="/puesta-en-marcha">Continuar</Link>
        </Boton>
      </TarjetaCabecera>
      <TarjetaContenido>
        <ul className="grid gap-2 sm:grid-cols-3">
          {pasos.map((p) => (
            <li key={p.texto} className="flex items-center gap-2 text-sm">
              {p.listo ? (
                <CheckCircle2 className="size-4 text-success" aria-label="Listo" />
              ) : (
                <Circle className="size-4 text-muted-foreground" aria-label="Pendiente" />
              )}
              <span className={cn(p.listo && 'text-muted-foreground line-through')}>{p.texto}</span>
            </li>
          ))}
        </ul>
      </TarjetaContenido>
    </Tarjeta>
  );
}
