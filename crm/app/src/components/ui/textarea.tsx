'use client';

import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

// Define input size variants
const textareaVariants = cva(
  `
    w-full bg-panel border border-borde-fuerte text-foreground transition-[color,box-shadow,border-color] duration-(--dur-toque)
    placeholder:text-tinta-3 focus-visible:border-tinta focus-visible:outline-none focus-visible:ring-4
    focus-visible:ring-black/[.06] dark:focus-visible:ring-white/10 disabled:cursor-not-allowed disabled:opacity-50 [&[readonly]]:opacity-70 aria-invalid:border-destructive
    aria-invalid:border-destructive/60 aria-invalid:ring-destructive/10 dark:aria-invalid:border-destructive dark:aria-invalid:ring-destructive/20
  `,
  {
    variants: {
      variant: {
        sm: 'px-2.5 py-2 text-2sm rounded-md',
        md: 'px-3.5 py-2.5 text-sm leading-relaxed rounded-lg',
        lg: 'px-4 py-3 text-base rounded-lg',
      },
    },
    defaultVariants: {
      variant: 'md',
    },
  },
);

function Textarea({
  className,
  variant,
  ...props
}: React.ComponentProps<'textarea'> & VariantProps<typeof textareaVariants>) {
  // Fix a11y: id/name/aria-label automáticos si el caller no los pasó.
  const autoId = React.useId();
  const hasIdOrName = !!props.id || !!props.name;
  const hasAriaLabel = !!props['aria-label'] || !!props['aria-labelledby'];
  const fallbackId = hasIdOrName ? undefined : autoId;
  const fallbackAria =
    !hasAriaLabel && props.placeholder ? props.placeholder : undefined;
  return (
    <textarea
      data-slot="textarea"
      className={cn(textareaVariants({ variant }), className)}
      {...(fallbackId ? { id: fallbackId, name: fallbackId } : {})}
      {...(fallbackAria ? { 'aria-label': fallbackAria } : {})}
      {...props}
    />
  );
}

export { Textarea, textareaVariants };
