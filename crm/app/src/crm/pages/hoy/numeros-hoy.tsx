/**
 * CV-144 (referencia HeyBrisa, 11/10): las cuatro tarjetas de arriba de Hoy,
 * siempre las mismas según el rubro, con el número grande. Cada una lleva a
 * su lista.
 */
import { Link } from 'react-router-dom';
import { CalendarClock, CalendarDays, CircleCheck, Funnel, MessagesSquare, TriangleAlert } from '@/components/iconos';
import { cn } from '@/lib/utils';
import type { NumeroDeHoy } from './numeros';

const ICONO: Record<string, React.ComponentType<{ className?: string }>> = {
  esperan: MessagesSquare,
  vencidas: TriangleAlert,
  'para-hoy': CalendarClock,
  seguimiento: Funnel,
  hoy: CalendarDays,
  confirmar: CircleCheck,
};

const COLOR = { rojo: 'text-rojo', ambar: 'text-ambar', gris: 'text-ink-soft' } as const;

export function NumerosDeHoy({ numeros }: { numeros: NumeroDeHoy[] }) {
  return (
    <section aria-label="Lo que espera hoy" className="grid grid-cols-2 overflow-hidden rounded-2xl bg-panel shadow-apoyado ring-1 ring-borde-suave lg:grid-cols-4" data-numeros-hoy>
      {numeros.map((x, i) => {
        const Icono = ICONO[x.id] ?? CalendarDays;
        return (
          <Link
            key={x.id}
            to={x.link}
            data-numero={x.id}
            data-tono={x.tono}
            className={cn(
              'group flex flex-col gap-1 px-4 py-3.5 transition-colors hover:bg-paper-2/60 sm:px-5 sm:py-4',
              // Las rayas entre tarjetas: en el celular es una grilla de 2 × 2
              i % 2 === 1 && 'border-s border-line-soft',
              i >= 2 && 'border-t border-line-soft lg:border-t-0',
              i === 2 && 'lg:border-s',
            )}
          >
            <span className="flex items-center gap-1.5 text-2sm text-ink-soft">
              <Icono className={cn('size-4', COLOR[x.tono])} />
              {x.titulo}
            </span>
            <span className={cn('text-3xl leading-tight font-semibold tabular-nums', x.tono === 'gris' ? 'text-ink' : COLOR[x.tono])}>{x.valor}</span>
            <span className="truncate text-2xs text-ink-soft group-hover:text-ink">{x.nota}</span>
          </Link>
        );
      })}
    </section>
  );
}
