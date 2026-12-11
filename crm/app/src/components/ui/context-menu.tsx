'use client';

/**
 * Menú de clic derecho (en el celular se abre manteniendo apretado).
 * Mismo estilo que el menú desplegable.
 */
import * as React from 'react';
import { ChevronRight } from '@/components/iconos';
import { ContextMenu as ContextMenuPrimitive } from 'radix-ui';
import { cn } from '@/lib/utils';

const ContextMenu = ContextMenuPrimitive.Root;
const ContextMenuTrigger = ContextMenuPrimitive.Trigger;
const ContextMenuSub = ContextMenuPrimitive.Sub;

const clasesItem =
  'text-foreground relative flex cursor-default select-none items-center gap-2 rounded-md px-2 py-2 text-sm outline-hidden transition-colors data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg:not([class*=text-])]:opacity-60 [&_svg:not([class*=size-])]:size-4 [&_svg]:shrink-0 focus:bg-accent focus:text-foreground';

function ContextMenuContent({ className, ...props }: React.ComponentProps<typeof ContextMenuPrimitive.Content>) {
  return (
    <ContextMenuPrimitive.Portal>
      <ContextMenuPrimitive.Content
        className={cn(
          'z-50 min-w-[12rem] space-y-0.5 overflow-hidden rounded-xl border border-borde-suave bg-popover p-1.5 text-popover-foreground shadow-flotante origin-(--radix-context-menu-content-transform-origin) ease-out data-[state=open]:duration-(--dur-rapida) data-[state=closed]:duration-(--dur-cierre) data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95',
          className,
        )}
        {...props}
      />
    </ContextMenuPrimitive.Portal>
  );
}

function ContextMenuItem({
  className,
  variant,
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.Item> & { variant?: 'destructive' }) {
  return (
    <ContextMenuPrimitive.Item
      className={cn(clasesItem, variant === 'destructive' && 'text-destructive focus:bg-destructive/5 focus:text-destructive', className)}
      {...props}
    />
  );
}

function ContextMenuSeparator({ className, ...props }: React.ComponentProps<typeof ContextMenuPrimitive.Separator>) {
  return <ContextMenuPrimitive.Separator className={cn('-mx-1.5 my-1 h-px bg-line-soft', className)} {...props} />;
}

function ContextMenuLabel({ className, ...props }: React.ComponentProps<typeof ContextMenuPrimitive.Label>) {
  return <ContextMenuPrimitive.Label className={cn('px-2 py-1 text-2xs font-medium text-ink-soft', className)} {...props} />;
}

function ContextMenuSubTrigger({ className, children, ...props }: React.ComponentProps<typeof ContextMenuPrimitive.SubTrigger>) {
  return (
    <ContextMenuPrimitive.SubTrigger className={cn(clasesItem, 'data-[state=open]:bg-accent', className)} {...props}>
      {children}
      <ChevronRight className="ms-auto size-3.5" />
    </ContextMenuPrimitive.SubTrigger>
  );
}

function ContextMenuSubContent({ className, ...props }: React.ComponentProps<typeof ContextMenuPrimitive.SubContent>) {
  return (
    <ContextMenuPrimitive.Portal>
      <ContextMenuPrimitive.SubContent
        className={cn('z-50 min-w-[11rem] space-y-0.5 overflow-hidden rounded-xl border border-borde-suave bg-popover p-1.5 shadow-flotante', className)}
        {...props}
      />
    </ContextMenuPrimitive.Portal>
  );
}

export {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
};
