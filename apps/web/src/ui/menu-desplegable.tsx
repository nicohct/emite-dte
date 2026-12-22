import * as Menu from '@radix-ui/react-dropdown-menu';
import { Check, ChevronRight, Circle } from 'lucide-react';
import { forwardRef, type ComponentPropsWithoutRef, type ElementRef } from 'react';
import { cn } from './cn';

/** Menú desplegable (Radix): foco, teclado y cierre con Esc resueltos. */
export const MenuDesplegable = Menu.Root;
export const MenuDesplegableDisparador = Menu.Trigger;
export const MenuDesplegableGrupo = Menu.Group;
export const MenuDesplegableSub = Menu.Sub;
export const MenuDesplegableRadios = Menu.RadioGroup;

const superficie =
  'ui z-50 min-w-48 overflow-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-md';

export const MenuDesplegableContenido = forwardRef<
  ElementRef<typeof Menu.Content>,
  ComponentPropsWithoutRef<typeof Menu.Content>
>(({ className, sideOffset = 4, ...props }, ref) => (
  <Menu.Portal>
    <Menu.Content
      ref={ref}
      sideOffset={sideOffset}
      className={cn(superficie, className)}
      {...props}
    />
  </Menu.Portal>
));
MenuDesplegableContenido.displayName = 'MenuDesplegableContenido';

const item =
  'relative flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-muted [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground';

export const MenuDesplegableItem = forwardRef<
  ElementRef<typeof Menu.Item>,
  ComponentPropsWithoutRef<typeof Menu.Item> & { peligro?: boolean }
>(({ className, peligro, ...props }, ref) => (
  <Menu.Item
    ref={ref}
    className={cn(item, peligro && 'text-destructive [&_svg]:text-destructive', className)}
    {...props}
  />
));
MenuDesplegableItem.displayName = 'MenuDesplegableItem';

export const MenuDesplegableRadio = forwardRef<
  ElementRef<typeof Menu.RadioItem>,
  ComponentPropsWithoutRef<typeof Menu.RadioItem>
>(({ className, children, ...props }, ref) => (
  <Menu.RadioItem ref={ref} className={cn(item, 'pl-8', className)} {...props}>
    <span className="absolute left-2 flex size-4 items-center justify-center">
      <Menu.ItemIndicator>
        <Circle className="size-2 fill-current" />
      </Menu.ItemIndicator>
    </span>
    {children}
  </Menu.RadioItem>
));
MenuDesplegableRadio.displayName = 'MenuDesplegableRadio';

export const MenuDesplegableMarca = forwardRef<
  ElementRef<typeof Menu.CheckboxItem>,
  ComponentPropsWithoutRef<typeof Menu.CheckboxItem>
>(({ className, children, ...props }, ref) => (
  <Menu.CheckboxItem ref={ref} className={cn(item, 'pl-8', className)} {...props}>
    <span className="absolute left-2 flex size-4 items-center justify-center">
      <Menu.ItemIndicator>
        <Check />
      </Menu.ItemIndicator>
    </span>
    {children}
  </Menu.CheckboxItem>
));
MenuDesplegableMarca.displayName = 'MenuDesplegableMarca';

export const MenuDesplegableSubDisparador = forwardRef<
  ElementRef<typeof Menu.SubTrigger>,
  ComponentPropsWithoutRef<typeof Menu.SubTrigger>
>(({ className, children, ...props }, ref) => (
  <Menu.SubTrigger
    ref={ref}
    className={cn(item, 'data-[state=open]:bg-muted', className)}
    {...props}
  >
    {children}
    <ChevronRight className="ml-auto" />
  </Menu.SubTrigger>
));
MenuDesplegableSubDisparador.displayName = 'MenuDesplegableSubDisparador';

export const MenuDesplegableSubContenido = forwardRef<
  ElementRef<typeof Menu.SubContent>,
  ComponentPropsWithoutRef<typeof Menu.SubContent>
>(({ className, ...props }, ref) => (
  <Menu.Portal>
    <Menu.SubContent ref={ref} className={cn(superficie, className)} {...props} />
  </Menu.Portal>
));
MenuDesplegableSubContenido.displayName = 'MenuDesplegableSubContenido';

export function MenuDesplegableTitulo({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof Menu.Label>) {
  return (
    <Menu.Label
      className={cn('px-2 py-1.5 text-xs font-medium text-muted-foreground', className)}
      {...props}
    />
  );
}

export function MenuDesplegableSeparador({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof Menu.Separator>) {
  return <Menu.Separator className={cn('-mx-1 my-1 h-px bg-border', className)} {...props} />;
}
