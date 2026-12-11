/**
 * Tanda 16 · "Te asignaron": lo que otra persona le pasó a quien mira (una
 * tarea, una oportunidad o un proyecto) en los últimos días y sigue pendiente.
 * Va en el Hoy de todos los rubros, arriba, y solo aparece si hay algo. Es
 * siempre lo suyo, aunque esté mirando "Todo el equipo".
 */
import { CircleCheck, FolderKanban, Target } from '@/components/iconos';
import { Link } from 'react-router-dom';
import type { TeAsignaron as Item } from '@/lib/crm-api';
import { hace } from '@/lib/formato';
import { mayuscula, useTextos } from '@/crm/lib/rubro';
import { cn } from '@/lib/utils';
import { TituloBloque } from './comun';

const ICONO = { tarea: CircleCheck, oportunidad: Target, proyecto: FolderKanban } as const;

/** Lo que se muestra de cada uno: "Tarea", "Consulta", "Propiedad"… */
export function queEs(tipo: Item['tipo'], textos: { oportunidad: string; proyecto: string }): string {
  if (tipo === 'tarea') return 'Tarea';
  return mayuscula(tipo === 'oportunidad' ? textos.oportunidad : textos.proyecto);
}

export function TeAsignaron({ items, className }: { items: Item[] | undefined; className?: string }) {
  const textos = useTextos();
  if (!items?.length) return null;
  return (
    <section className={cn('flex flex-col gap-2', className)} aria-label="Te asignaron" data-te-asignaron>
      <TituloBloque titulo="Te asignaron" detalle="Lo que te pasaron estos días y sigue pendiente." />
      <ul className="divide-y divide-line-soft rounded-2xl border border-borde-suave bg-panel shadow-apoyado px-4">
        {items.slice(0, 5).map((x) => {
          const Icono = ICONO[x.tipo];
          return (
            <li key={`${x.tipo}:${x.id}`}>
              <Link to={x.link} className="group flex items-center gap-3 py-3 text-2sm" data-asignado={x.tipo}>
                <Icono className="size-5 shrink-0 text-violeta" aria-hidden="true" />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate font-semibold group-hover:underline group-hover:underline-offset-2">{x.titulo}</span>
                  <span className="truncate text-ink-soft">
                    {queEs(x.tipo, textos)}
                    {x.detalle && (
                      <>
                        {' · '}
                        <span className={cn(x.vencida && 'text-rojo')}>{x.detalle}</span>
                      </>
                    )}
                    <span className="sm:hidden"> · de {x.por}</span>
                  </span>
                </span>
                <span className="hidden shrink-0 text-right text-2xs text-ink-soft sm:block">
                  De {x.por}
                  <span className="block">{hace(x.at)}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
