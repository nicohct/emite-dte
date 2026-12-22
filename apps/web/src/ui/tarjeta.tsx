import type { HTMLAttributes } from 'react';
import { cn } from './cn';

type Props = HTMLAttributes<HTMLDivElement>;

export function Tarjeta({ className, ...props }: Props) {
  return (
    <div
      className={cn(
        'ui flex flex-col gap-4 rounded-lg border bg-card py-5 text-card-foreground shadow-xs',
        className,
      )}
      {...props}
    />
  );
}

export function TarjetaCabecera({ className, ...props }: Props) {
  return <div className={cn('grid gap-1 px-5', className)} {...props} />;
}

export function TarjetaTitulo({ className, ...props }: HTMLAttributes<HTMLHeadingElement>) {
  return <h3 className={cn('text-base leading-tight font-semibold', className)} {...props} />;
}

export function TarjetaDescripcion({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn('text-sm text-muted-foreground', className)} {...props} />;
}

export function TarjetaContenido({ className, ...props }: Props) {
  return <div className={cn('px-5', className)} {...props} />;
}

export function TarjetaPie({ className, ...props }: Props) {
  return <div className={cn('flex items-center gap-2 px-5', className)} {...props} />;
}
