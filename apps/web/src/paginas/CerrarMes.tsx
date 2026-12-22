import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  CircleDashed,
  CircleDot,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { get } from '../api';
import { Aviso, Cargando } from '../componentes';
import { pesos } from '../formato';
import { useCarga, useEmisor } from '../hooks';
import type { CierreMes, EstadoPasoCierre } from '../tipos';
import { Boton } from '../ui/boton';
import { CabeceraPagina } from '../ui/cabecera';
import { cn } from '../ui/cn';
import { Insignia, type TonoInsignia } from '../ui/insignia';
import {
  Tarjeta,
  TarjetaCabecera,
  TarjetaContenido,
  TarjetaDescripcion,
  TarjetaTitulo,
} from '../ui/tarjeta';

const ESTADO: Record<EstadoPasoCierre, { texto: string; tono: TonoInsignia; icono: LucideIcon }> = {
  listo: { texto: 'Listo', tono: 'exito', icono: CheckCircle2 },
  pendiente: { texto: 'Pendiente', tono: 'alerta', icono: CircleDot },
  sin_datos: { texto: 'Sin datos', tono: 'neutro', icono: CircleDashed },
  aviso: { texto: 'Revisar', tono: 'info', icono: AlertTriangle },
};

/** «AAAA-MM» del mes anterior al de hoy: el que normalmente se cierra. */
function mesAnterior(): string {
  const hoy = new Date();
  const d = new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function nombreMes(periodo: string): string {
  const [a, m] = periodo.split('-').map(Number) as [number, number];
  return new Date(a, m - 1, 1).toLocaleDateString('es-CL', { month: 'long', year: 'numeric' });
}

/**
 * Asistente «Cerrar mes»: el estado de cada paso del cierre de un período, de las ventas al F29
 * declarado. No guarda nada: cada paso queda listo cuando se resuelve en su pantalla.
 */
export function CerrarMes() {
  const { emisor } = useEmisor();
  const [params, setParams] = useSearchParams();
  const [periodo, setPeriodo] = useState(params.get('periodo') || mesAnterior());
  const cierre = useCarga(
    () => get<CierreMes>(`/registro/${periodo}/cierre?emisorId=${emisor.id}`),
    [periodo, emisor.id],
  );
  const c = cierre.datos;
  const listos = c?.pasos.filter((p) => p.estado === 'listo' || p.estado === 'aviso').length ?? 0;

  return (
    <div className="ui mx-auto grid w-full max-w-4xl gap-6">
      <CabeceraPagina
        titulo="Cerrar mes"
        descripcion="Lo que falta para dejar el mes cuadrado con el SII y el F29 declarado. Considera sólo los documentos de producción."
        acciones={
          <input
            type="month"
            aria-label="Mes"
            className="h-9 rounded-md border border-input bg-card px-3 text-sm"
            value={periodo}
            onChange={(e) => {
              if (!e.target.value) return;
              setPeriodo(e.target.value);
              setParams({ periodo: e.target.value }, { replace: true });
            }}
          />
        }
      />
      {cierre.error && <Aviso>{cierre.error}</Aviso>}
      {cierre.cargando && !c && <Cargando />}
      {c && (
        <Tarjeta>
          <TarjetaCabecera>
            <TarjetaTitulo className="first-letter:uppercase">{nombreMes(c.periodo)}</TarjetaTitulo>
            <TarjetaDescripcion>
              {c.listo
                ? 'El mes está cerrado: todo cuadra y el F29 quedó anotado.'
                : `${listos} de ${c.pasos.length} pasos listos.`}
              {c.totalAPagar !== null &&
                c.fechaPago &&
                ` IVA estimado a pagar: ${pesos(c.totalAPagar)}, hasta el ${c.fechaPago}.`}
            </TarjetaDescripcion>
          </TarjetaCabecera>
          <TarjetaContenido>
            <ol className="grid divide-y">
              {c.pasos.map((p, i) => {
                const e = ESTADO[p.estado];
                const Icono = e.icono;
                return (
                  <li key={p.clave} className="flex items-start gap-3 py-4">
                    <Icono
                      aria-hidden
                      className={cn(
                        'mt-0.5 size-5 shrink-0',
                        p.estado === 'listo' && 'text-success',
                        p.estado === 'pendiente' && 'text-warning',
                        p.estado === 'sin_datos' && 'text-muted-foreground',
                        p.estado === 'aviso' && 'text-primary',
                      )}
                    />
                    <div className="grid min-w-0 flex-1 gap-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">
                          {i + 1}. {p.titulo}
                        </span>
                        <Insignia tono={e.tono}>{e.texto}</Insignia>
                      </div>
                      <p className="text-sm text-muted-foreground">{p.resumen}</p>
                      {p.detalle.length > 0 && (
                        <ul className="list-disc pl-5 text-sm text-muted-foreground">
                          {p.detalle.map((d) => (
                            <li key={d}>{d}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                    {p.estado !== 'listo' && (
                      <Boton asChild variante="fantasma" tamano="chico">
                        <Link to={p.enlace}>
                          Revisar
                          <ChevronRight aria-hidden />
                        </Link>
                      </Boton>
                    )}
                  </li>
                );
              })}
            </ol>
          </TarjetaContenido>
        </Tarjeta>
      )}
    </div>
  );
}
