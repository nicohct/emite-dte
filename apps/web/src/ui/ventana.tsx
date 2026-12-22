import * as Dialogo from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from './cn';

/**
 * Ventana modal (Radix Dialog): atrapa el foco, se cierra con Esc o con la X y devuelve el foco
 * al botón que la abrió. Reemplaza a `Modal` de componentes.tsx en las pantallas nuevas.
 */
export function Ventana({
  abierta,
  alCambiar,
  titulo,
  descripcion,
  pie,
  ancho = 'md',
  className,
  children,
}: {
  abierta: boolean;
  alCambiar: (abierta: boolean) => void;
  titulo: ReactNode;
  descripcion?: ReactNode;
  /** Botones al pie, alineados a la derecha. */
  pie?: ReactNode;
  ancho?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  children?: ReactNode;
}) {
  return (
    <Dialogo.Root open={abierta} onOpenChange={alCambiar}>
      <Dialogo.Portal>
        <Dialogo.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialogo.Content
          className={cn(
            'ui fixed top-1/2 left-1/2 z-50 grid max-h-[90vh] w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto rounded-lg border bg-card p-6 text-card-foreground shadow-lg outline-none',
            { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' }[ancho],
            className,
          )}
          {...(descripcion ? {} : { 'aria-describedby': undefined })}
        >
          <div className="grid gap-1.5 pr-6">
            <Dialogo.Title className="text-lg leading-tight font-semibold">{titulo}</Dialogo.Title>
            {descripcion && (
              <Dialogo.Description className="text-sm text-muted-foreground">
                {descripcion}
              </Dialogo.Description>
            )}
          </div>
          {children}
          {pie && <div className="flex flex-wrap justify-end gap-2">{pie}</div>}
          <Dialogo.Close
            className="absolute top-4 right-4 rounded-sm p-1 opacity-70 hover:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            aria-label="Cerrar"
          >
            <X className="size-4" />
          </Dialogo.Close>
        </Dialogo.Content>
      </Dialogo.Portal>
    </Dialogo.Root>
  );
}
