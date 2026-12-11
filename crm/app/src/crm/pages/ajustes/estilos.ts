import { cn } from '@/lib/utils';

/**
 * Pastilla para elegir una opción (duración, cupo, días, número…), igual que
 * los filtros rápidos (docs/diseno/reglas-de-piezas.md): 32 px en el celular,
 * 28 en la compu, la elegida en violeta suave y las otras en gris.
 */
export const pastilla = (elegida: boolean, className?: string | false) =>
  cn(
    'inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-full px-3 text-2sm font-medium transition-colors lg:h-7',
    elegida ? 'pastilla-elegida' : 'bg-paper-2 text-ink-soft hover:text-ink',
    className,
  );

/** Lista desplegable nativa con la forma de un campo (alto y radio de <Input>). */
export const selectNativo = 'h-9 rounded-md border border-line-strong bg-sheet px-2.5 text-2sm text-ink lg:h-8';
