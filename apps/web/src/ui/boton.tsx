import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cn } from './cn';

export const variantesBoton = cva(
  'inline-flex shrink-0 border-0 bg-transparent p-0 no-underline cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variante: {
        primario: 'bg-primary text-primary-foreground shadow-sm hover:bg-primary/90',
        secundario: 'bg-secondary text-secondary-foreground hover:bg-secondary/80',
        contorno: 'border border-input bg-card shadow-sm hover:bg-muted',
        fantasma: 'hover:bg-muted',
        peligro: 'bg-destructive text-white shadow-sm hover:bg-destructive/90',
        enlace: 'text-primary underline-offset-4 hover:underline',
      },
      tamano: {
        normal: 'h-9 px-4 py-2',
        chico: 'h-8 px-3 text-xs',
        grande: 'h-10 px-6',
        icono: 'size-9',
      },
    },
    defaultVariants: { variante: 'contorno', tamano: 'normal' },
  },
);

export interface PropsBoton
  extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof variantesBoton> {
  /** Pinta el hijo (un `<Link>`, por ejemplo) con el estilo del botón. */
  asChild?: boolean;
}

/** Botón. `type="button"` por omisión: no envía formularios sin querer. */
export const Boton = forwardRef<HTMLButtonElement, PropsBoton>(
  ({ className, variante, tamano, asChild = false, type, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        ref={ref}
        className={cn(variantesBoton({ variante, tamano }), className)}
        {...(asChild ? {} : { type: type ?? 'button' })}
        {...props}
      />
    );
  },
);
Boton.displayName = 'Boton';
