/**
 * La semana de Turnos, Clases y Reservas: el día elegido va en la dirección
 * (?dia=AAAA-MM-DD), con las flechas para cambiar de semana, "Hoy", el
 * calendario de siempre (A9.1) y la tira de los siete días.
 */
import { useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from '@/components/iconos';
import { Link, useSearchParams } from 'react-router-dom';
import { Calendario } from '@/components/halyon/fecha';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { plural } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { deDiaISO, diaISO, esDiaISO, sumarDias } from './util';

const dfCorto = new Intl.DateTimeFormat('es-AR', { weekday: 'short' });

export function lunesDe(d: Date) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}

/** El día elegido (de la dirección) y cómo cambiarlo. */
export function useDiaElegido() {
  const [params, setParams] = useSearchParams();
  const diaTxt = esDiaISO(params.get('dia')) ? params.get('dia')! : diaISO(new Date());
  const dia = useMemo(() => deDiaISO(diaTxt), [diaTxt]);
  const lunes = useMemo(() => lunesDe(dia), [dia]);
  function ir(cambio: Record<string, string | null>, reemplazar = true) {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(cambio)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    setParams(p, { replace: reemplazar });
  }
  return { params, diaTxt, dia, lunes, ir, esHoy: diaTxt === diaISO(new Date()) };
}

/** Flechas de semana, "Hoy" y el calendario. conAlgo: los días que tienen algo (puntito en el calendario). */
export function MoverSemana({ dia, lunes, esHoy, conAlgo, onDia }: { dia: Date; lunes: Date; esHoy: boolean; conAlgo?: Set<string>; onDia: (iso: string | null) => void }) {
  const [irA, setIrA] = useState(false);
  return (
    <div className="flex items-center gap-1">
      <Button variant="ghost" size="icon" onClick={() => onDia(diaISO(sumarDias(lunes, -7)))} aria-label="Semana anterior">
        <ChevronLeft />
      </Button>
      <Button variant="outline" onClick={() => onDia(null)} disabled={esHoy}>
        Hoy
      </Button>
      <Button variant="ghost" size="icon" onClick={() => onDia(diaISO(sumarDias(lunes, 7)))} aria-label="Semana siguiente">
        <ChevronRight />
      </Button>
      <Popover open={irA} onOpenChange={setIrA}>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="Ir a otra fecha" data-ir-a-fecha>
            <CalendarDays />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[296px] p-3">
          <Calendario
            valor={diaISO(dia)}
            conAlgo={conAlgo}
            onElegir={(f) => {
              onDia(f);
              setIrA(false);
            }}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}

/** Los siete días de la semana, con cuánto hay en cada uno. */
export function TiraDeDias({ lunes, diaTxt, cuenta, cerrado, uno, varios, onDia }: { lunes: Date; diaTxt: string; cuenta: (iso: string) => number | null; cerrado: (d: Date) => boolean; uno: string; varios: string; onDia: (iso: string) => void }) {
  return (
    <div className="grid grid-cols-7 gap-1 sm:gap-1.5" role="tablist" aria-label="Días de la semana">
      {Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i)).map((d) => {
        const iso = diaISO(d);
        const n = cuenta(iso);
        const elegido = iso === diaTxt;
        const sinAtencion = cerrado(d);
        return (
          <button
            key={iso}
            type="button"
            role="tab"
            aria-selected={elegido}
            onClick={() => onDia(iso)}
            className={cn(
              // CV-110 (Tours): píldoras de día; la elegida, negra
              'flex flex-col items-center rounded-2xl border px-1 py-2.5 transition-[background-color,border-color,color] duration-(--dur-toque)',
              elegido ? 'border-primario bg-primario text-primario-texto shadow-apoyado' : 'border-borde-suave bg-panel shadow-apoyado hover:border-borde-fuerte',
              sinAtencion && !elegido && 'bg-caja text-tinta-3 shadow-none',
            )}
          >
            <span className={cn('text-2xs capitalize', elegido ? 'text-primario-texto/70' : 'text-tinta-3')}>{dfCorto.format(d).replace('.', '')}</span>
            <span className="text-lg leading-6 font-semibold tabular-nums">{d.getDate()}</span>
            <span className={cn('h-4 text-2xs tabular-nums', elegido ? 'text-primario-texto/70' : 'text-tinta-3')}>
              {n === null ? (
                ''
              ) : n ? (
                <>
                  <span className="sm:hidden">{n}</span>
                  <span className="hidden sm:inline">{plural(n, uno, varios)}</span>
                </>
              ) : sinAtencion ? (
                'cerrado'
              ) : (
                ''
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * CV-06: "Semana" al lado de Configurar, en Turnos, Clases y Reservas. En un
 * negocio que solo da turnos, Agenda no está en el menú: su semana es esta.
 */
export function BotonSemana() {
  return (
    <Button variant="outline" asChild>
      <Link to="/crm/turnos/semana" data-ver-semana>
        <CalendarDays /> Semana
      </Link>
    </Button>
  );
}
