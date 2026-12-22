import * as Popover from '@radix-ui/react-popover';
import { Command } from 'cmdk';
import { Check, ChevronsUpDown } from 'lucide-react';
import { useState } from 'react';
import { variantesBoton } from './boton';
import { cn } from './cn';

export interface OpcionCombobox {
  valor: string;
  etiqueta: string;
  /** Segunda línea (RUT, código…); también se busca en ella. */
  detalle?: string;
}

/** Selector con búsqueda para listas largas (clientes, productos): teclado y lector de pantalla. */
export function Combobox({
  opciones,
  valor,
  alCambiar,
  id,
  placeholder = 'Elegir…',
  buscar = 'Buscar…',
  vacio = 'Sin resultados',
  className,
}: {
  opciones: OpcionCombobox[];
  valor: string | null;
  alCambiar: (valor: string | null) => void;
  id?: string;
  placeholder?: string;
  buscar?: string;
  vacio?: string;
  className?: string;
}) {
  const [abierto, setAbierto] = useState(false);
  const elegida = opciones.find((o) => o.valor === valor);
  return (
    <Popover.Root open={abierto} onOpenChange={setAbierto}>
      <Popover.Trigger
        id={id}
        role="combobox"
        aria-expanded={abierto}
        className={cn(
          variantesBoton({ variante: 'contorno' }),
          'w-full justify-between font-normal',
          !elegida && 'text-muted-foreground',
          className,
        )}
      >
        <span className="truncate">{elegida?.etiqueta ?? placeholder}</span>
        <ChevronsUpDown className="opacity-50" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={4}
          className="ui z-50 w-[var(--radix-popover-trigger-width)] min-w-64 rounded-md border bg-popover p-0 text-popover-foreground shadow-md"
        >
          <Command
            filter={(item, busqueda, claves) =>
              [item, ...(claves ?? [])].join(' ').toLowerCase().includes(busqueda.toLowerCase())
                ? 1
                : 0
            }
          >
            <Command.Input
              placeholder={buscar}
              className="h-9 w-full border-b bg-transparent px-3 text-sm outline-none placeholder:text-muted-foreground"
            />
            <Command.List className="max-h-64 overflow-y-auto p-1">
              <Command.Empty className="py-6 text-center text-sm text-muted-foreground">
                {vacio}
              </Command.Empty>
              {opciones.map((o) => (
                <Command.Item
                  key={o.valor}
                  value={o.valor}
                  keywords={[o.etiqueta, o.detalle ?? '']}
                  onSelect={() => {
                    alCambiar(o.valor === valor ? null : o.valor);
                    setAbierto(false);
                  }}
                  className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm data-[selected=true]:bg-muted"
                >
                  <Check
                    className={cn('size-4', o.valor === valor ? 'opacity-100' : 'opacity-0')}
                  />
                  <span className="grid min-w-0">
                    <span className="truncate">{o.etiqueta}</span>
                    {o.detalle && (
                      <span className="truncate text-xs text-muted-foreground">{o.detalle}</span>
                    )}
                  </span>
                </Command.Item>
              ))}
            </Command.List>
          </Command>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
