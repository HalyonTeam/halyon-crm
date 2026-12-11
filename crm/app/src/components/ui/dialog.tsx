'use client';

import * as React from 'react';
import { cva, VariantProps } from 'class-variance-authority';
import { X } from '@/components/iconos';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { cn } from '@/lib/utils';

const dialogContentVariants = cva(
  'flex flex-col fixed outline-0 z-50 border border-borde bg-ventana backdrop-blur-xl p-6 shadow-ventana rounded-3xl ease-out data-[state=open]:duration-200 data-[state=closed]:duration-150 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95',
  {
    variants: {
      variant: {
        default:
          // T9 (auditoría): en la compu, centrado; en el celular, hoja desde abajo (con el teclado abierto no queda apretado) y medido con dvh
          'left-[50%] top-[50%] max-w-lg max-h-[calc(100dvh-80px)] translate-x-[-50%] translate-y-[-50%] w-[calc(100%-2rem)] overflow-y-auto max-sm:inset-x-0 max-sm:top-auto max-sm:bottom-0 max-sm:left-0 max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:max-h-[90dvh] max-sm:rounded-b-none max-sm:rounded-t-3xl max-sm:border-b-0 max-sm:pb-[calc(1.5rem+env(safe-area-inset-bottom))] max-sm:data-[state=open]:zoom-in-100 max-sm:data-[state=closed]:zoom-out-100 max-sm:data-[state=open]:slide-in-from-bottom-8 max-sm:data-[state=closed]:slide-out-to-bottom-8',
        fullscreen: 'inset-5',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

function Dialog({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />;
}

function DialogTrigger({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogPortal({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

function DialogClose({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        'fixed inset-0 z-50 bg-(--velo) lg:[backdrop-filter:blur(2px)] ease-out data-[state=open]:duration-200 data-[state=closed]:duration-150 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
        className,
      )}
      {...props}
    />
  );
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  overlay = true,
  variant,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> &
  VariantProps<typeof dialogContentVariants> & {
    showCloseButton?: boolean;
    overlay?: boolean;
  }) {
  // Los títulos y descripciones explícitos usan los IDs del contexto de Radix.
  // Sólo se agrega texto de respaldo si el caller no los incluyó directamente.
  const autoTitleId = React.useId();
  const autoDescId = React.useId();
  const directos = React.Children.toArray(children);
  const tieneTitulo = directos.some((c) => React.isValidElement(c) && c.type === DialogTitle);
  const tieneDescripcion = directos.some((c) => React.isValidElement(c) && c.type === DialogDescription);
  const needsAutoTitle = props['aria-labelledby'] === undefined && !tieneTitulo;
  const needsAutoDesc = props['aria-describedby'] === undefined && !tieneDescripcion;
  return (
    <DialogPortal>
      {overlay && <DialogOverlay />}
      <DialogPrimitive.Content
        data-slot="dialog-content"
        className={cn(dialogContentVariants({ variant }), className)}
        {...props}
      >
        {needsAutoTitle && (
          <DialogPrimitive.Title id={autoTitleId} className="sr-only">
            Diálogo
          </DialogPrimitive.Title>
        )}
        {children}
        {needsAutoDesc && (
          <DialogPrimitive.Description id={autoDescId} className="sr-only">
            Diálogo
          </DialogPrimitive.Description>
        )}
        {showCloseButton && (
          <DialogClose className="cursor-pointer outline-0 absolute end-4 top-4 flex size-8 items-center justify-center rounded-full text-tinta-2 transition-[background-color,color] duration-(--dur-toque) hover:bg-caja-2 hover:text-tinta focus-visible:ring-[3px] focus-visible:ring-tinta/20 disabled:pointer-events-none">
            <X className="size-4" />
            <span className="sr-only">Cerrar</span>
          </DialogClose>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  );
}

export default DialogContent;

const DialogHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    data-slot="dialog-header"
    className={cn(
      // 12/10: el título deja lugar para la X de arriba (en el celular se pisaban); solo en esta cabecera
      'flex flex-col space-y-1 text-center sm:text-start mb-5 [&>[data-slot=dialog-title]]:px-7 sm:[&>[data-slot=dialog-title]]:ps-0 sm:[&>[data-slot=dialog-title]]:pe-8',
      className,
    )}
    {...props}
  />
);

const DialogFooter = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    data-slot="dialog-footer"
    className={cn(
      'flex flex-col-reverse sm:flex-row sm:justify-end pt-5 sm:space-x-2.5',
      className,
    )}
    {...props}
  />
);

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn(
        'font-titulo text-xl font-bold leading-tight tracking-[-0.015em]',
        className,
      )}
      {...props}
    />
  );
}

const DialogBody = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div data-slot="dialog-body" className={cn('grow', className)} {...props} />
);

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn('text-sm text-muted-foreground', className)}
      {...props}
    />
  );
}

export {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
};
