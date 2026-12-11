import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { ChevronDown, LucideIcon } from '@/components/iconos';
import { Slot as SlotPrimitive } from 'radix-ui';
import { cn } from '@/lib/utils';

/*
 * Los botones del CRM. CV-110 (09/10, estilo nuevo tipo Manus): en píldora.
 *   primary   · el principal: píldora negra (blanca en oscuro). Uno por zona.
 *   outline   · el secundario: píldora blanca con un borde finito (el "Manage" de Manus).
 *   secondary · secundario lleno, gris, para lo que va sobre blanco.
 *   ghost     · de texto: sin fondo, gris; fondo gris solo al pasar el mouse.
 *   pipo      · lo que hace Pipo o la IA: violeta suave.
 *   destructive · borrar o dar de baja (rojo), solo en confirmaciones.
 * Alturas en la compu: 28 (sm), 36 (md) y 44 (lg); en el celular un poco más.
 * Al apretar, scale(0.97). Los que hacen de campo (mode input) van con la esquina de campo.
 */
const buttonVariants = cva(
  'cursor-pointer group whitespace-nowrap focus-visible:outline-hidden inline-flex items-center justify-center has-data-[arrow=true]:justify-between text-sm font-medium transition-[color,background-color,border-color,box-shadow,scale] duration-(--dur-toque) ease-out active:scale-[0.97] disabled:pointer-events-none disabled:opacity-60 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primary:
          // F2: deshabilitado (por ejemplo "Guardar" sin cambios) se ve gris, no negro lavado
          'bg-primario text-primario-texto hover:bg-primario-hover data-[state=open]:bg-primario-hover disabled:bg-caja-2 disabled:text-tinta-3 disabled:opacity-100',
        outline:
          'bg-panel text-tinta shadow-[0_0_0_1px_var(--borde-fuerte),0_1px_2px_rgb(20_20_15/0.05)] hover:bg-caja data-[state=open]:bg-caja [&_svg:not([role=img]):not([class*=text-])]:text-tinta-2',
        secondary:
          'bg-caja-2 text-tinta hover:bg-presionado data-[state=open]:bg-presionado [&_svg:not([role=img]):not([class*=text-])]:text-tinta-2',
        ghost:
          'text-tinta-2 hover:bg-caja-2 hover:text-tinta data-[state=open]:bg-caja-2 data-[state=open]:text-tinta',
        pipo: 'bg-acento-suave text-violeta hover:bg-acento/15 data-[state=open]:bg-acento/15',
        destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/90 data-[state=open]:bg-destructive/90',
        // Compatibilidad: los nombres viejos caen en uno de los niveles
        mono: 'bg-primario text-primario-texto hover:bg-primario-hover',
        dashed: 'text-tinta-2 border border-dashed border-borde-fuerte bg-transparent hover:bg-caja-2 hover:text-tinta',
        dim: 'text-tinta-2 hover:text-tinta data-[state=open]:text-tinta',
        foreground: '',
        inverse: '',
      },
      appearance: {
        default: '',
        ghost: '',
      },
      underline: {
        solid: '',
        dashed: '',
      },
      underlined: {
        solid: '',
        dashed: '',
      },
      // CV-110: píldoras, con más aire que las del 04/10; en el celular, más altos para el dedo
      size: {
        lg: 'h-11 rounded-full px-5 text-[15px] font-semibold gap-2 [&_svg:not([class*=size-])]:size-[18px]',
        md: 'h-10 lg:h-9 rounded-full px-4 gap-1.5 text-sm [&_svg:not([class*=size-])]:size-4',
        sm: 'h-8 lg:h-7 rounded-full px-3 gap-1 text-2sm [&_svg:not([class*=size-])]:size-3.5',
        icon: 'size-10 lg:size-9 rounded-full [&_svg:not([class*=size-])]:size-[18px] shrink-0',
      },
      autoHeight: {
        true: '',
        false: '',
      },
      shape: {
        default: '',
        circle: 'rounded-full',
      },
      mode: {
        default: 'focus-visible:ring-[3px] focus-visible:ring-tinta/20',
        icon: 'focus-visible:ring-[3px] focus-visible:ring-tinta/20 shrink-0',
        link: 'text-violeta h-auto p-0 bg-transparent rounded-none hover:bg-transparent data-[state=open]:bg-transparent active:scale-100',
        input: `
          active:scale-100 justify-start font-normal hover:bg-background data-[state=open]:bg-background
          focus-visible:border-tinta focus-visible:outline-hidden focus-visible:ring-4 focus-visible:ring-black/[.06] dark:focus-visible:ring-white/10
          [[data-state=open]>&]:border-tinta [[data-state=open]>&]:ring-4 [[data-state=open]>&]:ring-black/[.06]
          aria-invalid:border-destructive/60 aria-invalid:ring-destructive/10
        `,
      },
      placeholder: {
        true: 'text-muted-foreground',
        false: '',
      },
    },
    compoundVariants: [
      // Ícono solo: nivel "de texto", gris
      { variant: 'ghost', mode: 'icon', className: 'text-tinta-2' },

      // Link
      { variant: 'primary', mode: 'link', underline: 'solid', className: 'font-medium text-violeta hover:underline hover:underline-offset-4' },
      { variant: 'primary', mode: 'link', underline: 'dashed', className: 'font-medium text-violeta hover:underline hover:underline-offset-4 hover:decoration-dashed' },
      { variant: 'primary', mode: 'link', underlined: 'solid', className: 'font-medium text-violeta underline underline-offset-4' },
      { variant: 'primary', mode: 'link', underlined: 'dashed', className: 'font-medium text-violeta underline underline-offset-4 decoration-dashed' },
      { variant: 'inverse', mode: 'link', className: 'font-medium text-inherit hover:underline hover:underline-offset-4' },
      { variant: 'foreground', mode: 'link', className: 'font-medium text-foreground hover:underline hover:underline-offset-4' },

      // Ghost con color
      { variant: 'primary', appearance: 'ghost', className: 'bg-transparent text-violeta hover:bg-acento-suave data-[state=open]:bg-acento-suave' },
      { variant: 'destructive', appearance: 'ghost', className: 'bg-transparent text-rojo hover:bg-rojo-bg data-[state=open]:bg-rojo-bg' },

      // Tamaños de los íconos solos
      { size: 'sm', mode: 'icon', className: 'size-8 lg:size-7 p-0' },
      { size: 'md', mode: 'icon', className: 'size-9 lg:size-8 p-0' },
      { size: 'lg', mode: 'icon', className: 'size-11 p-0' },

      // Alto automático
      { size: 'md', autoHeight: true, className: 'h-auto min-h-8 lg:h-auto' },
      { size: 'sm', autoHeight: true, className: 'h-auto min-h-7 lg:h-auto' },
      { size: 'lg', autoHeight: true, className: 'h-auto min-h-10 lg:h-auto' },

      // Modo campo: con la esquina de campo (va al final para ganarle a la píldora) y sin la sombra del secundario
      { mode: 'input', className: 'rounded-md border border-borde-fuerte shadow-none' },
      { mode: 'input', placeholder: true, variant: 'outline', className: 'font-normal text-muted-foreground' },
    ],
    defaultVariants: {
      variant: 'primary',
      mode: 'default',
      size: 'md',
      shape: 'default',
      appearance: 'default',
    },
  },
);

function Button({
  className,
  selected,
  variant,
  shape,
  appearance,
  mode,
  size,
  autoHeight,
  underlined,
  underline,
  asChild = false,
  placeholder = false,
  ...props
}: React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    selected?: boolean;
    asChild?: boolean;
  }) {
  const Comp = asChild ? SlotPrimitive.Slot : 'button';
  return (
    <Comp
      data-slot="button"
      className={cn(
        buttonVariants({
          variant,
          size,
          shape,
          appearance,
          mode,
          autoHeight,
          placeholder,
          underlined,
          underline,
          className,
        }),
        asChild && props.disabled && 'pointer-events-none opacity-50',
      )}
      {...(selected && { 'data-state': 'open' })}
      {...props}
    />
  );
}

interface ButtonArrowProps extends React.SVGProps<SVGSVGElement> {
  icon?: LucideIcon; // Allows passing any Lucide icon
}

function ButtonArrow({ icon: Icon = ChevronDown, className, ...props }: ButtonArrowProps) {
  return <Icon data-slot="button-arrow" className={cn('ms-auto -me-1', className)} {...props} />;
}

export { Button, ButtonArrow, buttonVariants };
