import type { ReactNode } from 'react';
import { cn } from './cn';

/** Cabecera de página: título, una línea que explica y, a la derecha, las acciones. */
export function CabeceraPagina({
  titulo,
  descripcion,
  acciones,
  className,
}: {
  titulo: ReactNode;
  descripcion?: ReactNode;
  acciones?: ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cn('ui flex flex-wrap items-end justify-between gap-x-6 gap-y-3 pb-4', className)}
    >
      <div className="grid min-w-0 gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{titulo}</h1>
        {descripcion && <p className="text-sm text-muted-foreground">{descripcion}</p>}
      </div>
      {acciones && <div className="flex flex-wrap items-center gap-2">{acciones}</div>}
    </header>
  );
}
