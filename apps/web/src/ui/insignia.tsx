import { cva, type VariantProps } from 'class-variance-authority';
import type { HTMLAttributes } from 'react';
import { ESTADOS } from '../formato';
import type { EstadoDte } from '../tipos';
import { cn } from './cn';

export const variantesInsignia = cva(
  'inline-flex w-fit shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap [&_svg]:size-3',
  {
    variants: {
      tono: {
        neutro: 'bg-muted text-muted-foreground',
        info: 'bg-accent text-accent-foreground',
        exito: 'bg-success-soft text-success',
        alerta: 'bg-warning-soft text-warning',
        peligro: 'bg-destructive-soft text-destructive',
      },
    },
    defaultVariants: { tono: 'neutro' },
  },
);

export type TonoInsignia = NonNullable<VariantProps<typeof variantesInsignia>['tono']>;

export function Insignia({
  className,
  tono,
  ...props
}: HTMLAttributes<HTMLSpanElement> & VariantProps<typeof variantesInsignia>) {
  return <span className={cn(variantesInsignia({ tono }), className)} {...props} />;
}

/** Color de cada estado de `formato.ts` en la paleta nueva. */
const TONO_DE_CLASE: Record<string, TonoInsignia> = {
  gris: 'neutro',
  azul: 'info',
  verde: 'exito',
  amarillo: 'alerta',
  rojo: 'peligro',
};

/** Tono de una clase de color antigua (`gris`, `azul`, `verde`, `amarillo`, `rojo`). */
export function tonoDeClase(clase: string | undefined): TonoInsignia {
  return TONO_DE_CLASE[clase ?? 'gris'] ?? 'neutro';
}

export function tonoEstadoSii(estado: EstadoDte): TonoInsignia {
  return TONO_DE_CLASE[ESTADOS[estado]?.clase ?? 'gris'] ?? 'neutro';
}

/** Estado de un DTE ante el SII, con el texto de siempre y el detalle al pasar el puntero. */
export function EstadoSii({
  estado,
  detalle,
  className,
}: {
  estado: EstadoDte;
  detalle?: string | null;
  className?: string;
}) {
  return (
    <Insignia tono={tonoEstadoSii(estado)} title={detalle ?? undefined} className={className}>
      {ESTADOS[estado]?.texto ?? estado}
    </Insignia>
  );
}
