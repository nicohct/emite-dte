import * as Dialogo from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { cn } from './cn';

/**
 * Panel que se desliza desde un costado (Radix Dialog): atrapa el foco, se cierra con Esc o al
 * tocar fuera y devuelve el foco al botón que lo abrió.
 */
export function PanelLateral({
  abierto,
  alCambiar,
  lado = 'izquierda',
  titulo,
  descripcion,
  className,
  children,
}: {
  abierto: boolean;
  alCambiar: (abierto: boolean) => void;
  lado?: 'izquierda' | 'derecha';
  titulo: string;
  /** Para lectores de pantalla; si no se da, el título basta. */
  descripcion?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Dialogo.Root open={abierto} onOpenChange={alCambiar}>
      <Dialogo.Portal>
        <Dialogo.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialogo.Content
          className={cn(
            'ui fixed inset-y-0 z-50 flex w-72 max-w-[85vw] flex-col bg-card shadow-lg outline-none',
            lado === 'izquierda' ? 'left-0 border-r' : 'right-0 border-l',
            className,
          )}
        >
          <Dialogo.Title className="sr-only">{titulo}</Dialogo.Title>
          <Dialogo.Description className="sr-only">{descripcion ?? titulo}</Dialogo.Description>
          {children}
          <Dialogo.Close
            className="absolute top-3 right-3 rounded-sm p-1 opacity-70 hover:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            aria-label="Cerrar"
          >
            <X className="size-4" />
          </Dialogo.Close>
        </Dialogo.Content>
      </Dialogo.Portal>
    </Dialogo.Root>
  );
}

export type PropsPanelLateral = ComponentPropsWithoutRef<typeof PanelLateral>;
