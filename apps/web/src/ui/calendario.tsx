import * as Popover from '@radix-ui/react-popover';
import { CalendarDays } from 'lucide-react';
import { useState } from 'react';
import { DayPicker, type DayPickerProps } from 'react-day-picker';
import { es } from 'react-day-picker/locale';
import 'react-day-picker/style.css';
import { variantesBoton } from './boton';
import { cn } from './cn';

/** Calendario en español con los colores del tema (react-day-picker). */
export function Calendario({ className, ...props }: DayPickerProps) {
  return (
    <DayPicker
      locale={es}
      className={cn('calendario-emite p-2 text-sm', className)}
      style={
        {
          '--rdp-accent-color': 'var(--primary)',
          '--rdp-accent-background-color': 'var(--accent)',
          '--rdp-today-color': 'var(--primary)',
          '--rdp-day-height': '2.25rem',
          '--rdp-day-width': '2.25rem',
          '--rdp-day_button-height': '2.1rem',
          '--rdp-day_button-width': '2.1rem',
        } as React.CSSProperties
      }
      {...props}
    />
  );
}

/** «AAAA-MM-DD» de una fecha local (sin pasar por UTC). */
export function aIso(fecha: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${fecha.getFullYear()}-${p(fecha.getMonth() + 1)}-${p(fecha.getDate())}`;
}

/** Fecha local de un «AAAA-MM-DD», o undefined si no es una fecha válida. */
export function deIso(valor: string | null | undefined): Date | undefined {
  const m = valor ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor) : null;
  if (!m) return undefined;
  const fecha = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return aIso(fecha) === valor ? fecha : undefined;
}

/** Botón que abre el calendario y entrega la fecha como «AAAA-MM-DD». */
export function SelectorFecha({
  valor,
  alCambiar,
  id,
  placeholder = 'Elegir fecha',
  className,
}: {
  valor: string | null;
  alCambiar: (valor: string | null) => void;
  id?: string;
  placeholder?: string;
  className?: string;
}) {
  const [abierto, setAbierto] = useState(false);
  const fecha = deIso(valor);
  return (
    <Popover.Root open={abierto} onOpenChange={setAbierto}>
      <Popover.Trigger
        id={id}
        className={cn(
          variantesBoton({ variante: 'contorno' }),
          'w-full justify-start font-normal',
          !fecha && 'text-muted-foreground',
          className,
        )}
      >
        <CalendarDays />
        {fecha
          ? fecha.toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric' })
          : placeholder}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={4}
          className="ui z-50 rounded-md border bg-popover text-popover-foreground shadow-md"
        >
          <Calendario
            mode="single"
            selected={fecha}
            defaultMonth={fecha}
            onSelect={(d) => {
              alCambiar(d ? aIso(d) : null);
              setAbierto(false);
            }}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
