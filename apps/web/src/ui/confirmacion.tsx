import * as Alerta from '@radix-ui/react-alert-dialog';
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { variantesBoton } from './boton';
import { cn } from './cn';

export interface Pregunta {
  titulo: string;
  descripcion?: ReactNode;
  /** Texto del botón que confirma («Borrar», «Reabrir»…). Por omisión, «Confirmar». */
  confirmar?: string;
  cancelar?: string;
  /** Acción que no se deshace: botón rojo. */
  peligro?: boolean;
}

type Confirmar = (pregunta: Pregunta) => Promise<boolean>;

const Contexto = createContext<Confirmar | null>(null);

/**
 * Confirmación en lugar de `window.confirm()`: `if (!(await confirmar({ titulo: '¿Borrar?' })))
 * return;`. El foco empieza en «Cancelar» y Esc cancela.
 */
export function useConfirmar(): Confirmar {
  const confirmar = useContext(Contexto);
  if (!confirmar) throw new Error('useConfirmar fuera de ProveedorConfirmacion');
  return confirmar;
}

export function ProveedorConfirmacion({ children }: { children: ReactNode }) {
  const [pregunta, setPregunta] = useState<Pregunta | null>(null);
  const resolver = useRef<((si: boolean) => void) | null>(null);

  const confirmar = useCallback<Confirmar>(
    (p) =>
      new Promise<boolean>((resolve) => {
        resolver.current?.(false);
        resolver.current = resolve;
        setPregunta(p);
      }),
    [],
  );
  const responder = (si: boolean) => {
    resolver.current?.(si);
    resolver.current = null;
    setPregunta(null);
  };

  return (
    <Contexto.Provider value={confirmar}>
      {children}
      <Alerta.Root
        open={pregunta !== null}
        onOpenChange={(abierta) => !abierta && responder(false)}
      >
        <Alerta.Portal>
          <Alerta.Overlay className="fixed inset-0 z-50 bg-black/50" />
          <Alerta.Content className="ui fixed top-1/2 left-1/2 z-50 grid w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 gap-4 rounded-lg border bg-card p-6 text-card-foreground shadow-lg outline-none">
            <div className="grid gap-1.5">
              <Alerta.Title className="text-lg leading-tight font-semibold">
                {pregunta?.titulo}
              </Alerta.Title>
              <Alerta.Description className="text-sm text-muted-foreground">
                {pregunta?.descripcion ?? ' '}
              </Alerta.Description>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Alerta.Cancel className={variantesBoton({ variante: 'contorno' })}>
                {pregunta?.cancelar ?? 'Cancelar'}
              </Alerta.Cancel>
              <Alerta.Action
                className={cn(
                  variantesBoton({ variante: pregunta?.peligro ? 'peligro' : 'primario' }),
                )}
                onClick={() => responder(true)}
              >
                {pregunta?.confirmar ?? 'Confirmar'}
              </Alerta.Action>
            </div>
          </Alerta.Content>
        </Alerta.Portal>
      </Alerta.Root>
    </Contexto.Provider>
  );
}
