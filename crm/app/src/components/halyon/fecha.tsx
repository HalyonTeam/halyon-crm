/**
 * El calendario y el selector de fecha y hora de toda la app (A9.1): el mismo
 * en Agenda, Turnos, tareas, reuniones, proyectos y visitas.
 *
 * - Calendario: el mes de lunes a domingo, con hoy marcado y, si se pasan,
 *   puntitos en los días que tienen algo.
 * - ElegirFecha: atajos (Hoy, Mañana, El lunes, En una semana) y el mes.
 * - ElegirHora: se escribe como sale ("930", "21.15") o se elige de la lista.
 * - ElegirFechaHora: las dos cosas juntas.
 * Guardan los mismos textos que los campos del navegador ('2026-09-29',
 * '14:30', '2026-09-29T14:30'): se cambian sin tocar lo que se guarda.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Clock, X } from '@/components/iconos';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { aTextoFecha, atajosDeFecha, DIAS_CORTOS, deTextoFecha, etiquetaFecha, grillaDelMes, horasDelDia, juntarFechaHora, nombreMes, normalizarHora, partirFechaHora } from '@/lib/fechas';
import { cn } from '@/lib/utils';

const CAMPO =
  'inline-flex h-9 lg:h-8 w-full min-w-0 items-center gap-2 rounded-md border border-input bg-sheet px-3 text-left text-sm text-foreground transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-60';

export function Calendario({
  valor,
  onElegir,
  conAlgo,
  desde,
  className,
}: {
  valor: string | null;
  onElegir: (fecha: string) => void;
  /** Días con algo (reuniones, turnos, tareas): muestran un puntito. */
  conAlgo?: Set<string>;
  /** No deja elegir antes de esta fecha ('2026-09-29'). */
  desde?: string;
  className?: string;
}) {
  const base = deTextoFecha(valor) ?? new Date();
  const [mes, setMes] = useState({ anio: base.getFullYear(), mes: base.getMonth() });
  useEffect(() => {
    const d = deTextoFecha(valor);
    if (d) setMes({ anio: d.getFullYear(), mes: d.getMonth() });
  }, [valor]);
  const hoy = aTextoFecha(new Date());
  const semanas = useMemo(() => grillaDelMes(mes.anio, mes.mes), [mes]);
  const mover = (n: number) => setMes((m) => ({ anio: m.anio + Math.floor((m.mes + n) / 12), mes: (((m.mes + n) % 12) + 12) % 12 }));

  return (
    <div className={cn('flex flex-col gap-2', className)} data-calendario>
      <div className="flex items-center justify-between">
        <button type="button" onClick={() => mover(-1)} className="rounded-md p-1.5 text-ink-soft hover:bg-paper-2 hover:text-ink" aria-label="Mes anterior">
          <ChevronLeft className="size-4" />
        </button>
        <span className="text-sm font-semibold first-letter:uppercase">{nombreMes(mes.mes, mes.anio)}</span>
        <button type="button" onClick={() => mover(1)} className="rounded-md p-1.5 text-ink-soft hover:bg-paper-2 hover:text-ink" aria-label="Mes siguiente">
          <ChevronRight className="size-4" />
        </button>
      </div>
      <div role="grid" aria-label={nombreMes(mes.mes, mes.anio)} className="grid grid-cols-7 gap-0.5 text-center">
        {DIAS_CORTOS.map((d, i) => (
          <span key={i} className="py-1 text-2xs font-medium text-ink-faint" aria-hidden>
            {d}
          </span>
        ))}
        {semanas.flat().map((d) => {
          const elegido = d.fecha === valor;
          const esHoy = d.fecha === hoy;
          const bloqueado = !!desde && d.fecha < desde;
          return (
            <button
              key={d.fecha}
              type="button"
              role="gridcell"
              aria-selected={elegido}
              aria-label={etiquetaFecha(d.fecha)}
              disabled={bloqueado}
              onClick={() => onElegir(d.fecha)}
              className={cn(
                'relative flex h-9 items-center justify-center rounded-md text-sm tabular-nums transition-colors',
                !d.delMes && 'text-ink-faint',
                d.delMes && !elegido && 'text-ink hover:bg-paper-2',
                esHoy && !elegido && 'font-semibold ring-1 ring-line-strong ring-inset',
                elegido && 'bg-ink font-semibold text-paper',
                bloqueado && 'cursor-not-allowed opacity-35 hover:bg-transparent',
              )}
            >
              {d.numero}
              {conAlgo?.has(d.fecha) && <span className={cn('absolute bottom-1 size-1 rounded-full', elegido ? 'bg-paper' : 'bg-ink-soft')} aria-hidden />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function ElegirFecha({
  value,
  onChange,
  desde,
  placeholder = 'Elegí un día',
  disabled,
  borrable,
  className,
  id,
  'aria-label': ariaLabel,
}: {
  value: string;
  onChange: (fecha: string) => void;
  desde?: string;
  placeholder?: string;
  disabled?: boolean;
  /** Se puede dejar sin fecha (muestra una ✕). */
  borrable?: boolean;
  className?: string;
  id?: string;
  'aria-label'?: string;
}) {
  const [abierto, setAbierto] = useState(false);
  const elegir = (f: string) => {
    onChange(f);
    setAbierto(false);
  };
  return (
    <Popover open={abierto} onOpenChange={setAbierto}>
      <div className={cn('relative flex min-w-0', className)}>
        <PopoverTrigger asChild disabled={disabled}>
          <button type="button" id={id} className={cn(CAMPO, borrable && value && 'pe-8')} aria-label={ariaLabel ? `${ariaLabel}: ${etiquetaFecha(value) || 'sin elegir'}` : undefined} data-elegir-fecha>
            <CalendarDays className="size-4 shrink-0 text-ink-soft" />
            <span className={cn('truncate first-letter:uppercase', !value && 'text-muted-foreground/80')}>{value ? etiquetaFecha(value) : placeholder}</span>
          </button>
        </PopoverTrigger>
        {borrable && value && !disabled && (
          <button type="button" onClick={() => onChange('')} className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-ink-faint hover:text-ink" aria-label="Sacar la fecha">
            <X className="size-3.5" />
          </button>
        )}
      </div>
      <PopoverContent align="start" className="w-[296px] p-3">
        <div className="mb-3 flex flex-wrap gap-1.5">
          {atajosDeFecha()
            .filter((a) => !desde || a.fecha >= desde)
            .filter((a, i, xs) => xs.findIndex((x) => x.fecha === a.fecha) === i)
            .map((a) => (
              <button
                key={a.nombre}
                type="button"
                onClick={() => elegir(a.fecha)}
                className={cn('rounded-full border px-2.5 py-1 text-2xs font-medium', value === a.fecha ? 'opcion-elegida' : 'border-line-soft text-ink-soft hover:border-line-strong hover:text-ink')}
              >
                {a.nombre}
              </button>
            ))}
        </div>
        <Calendario valor={value || null} onElegir={elegir} desde={desde} />
      </PopoverContent>
    </Popover>
  );
}

export function ElegirHora({
  value,
  onChange,
  paso = 30,
  desde = '07:00',
  hasta = '22:00',
  disabled,
  className,
  id,
  'aria-label': ariaLabel,
}: {
  value: string;
  onChange: (hora: string) => void;
  paso?: number;
  desde?: string;
  hasta?: string;
  disabled?: boolean;
  className?: string;
  id?: string;
  'aria-label'?: string;
}) {
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState(value);
  const lista = useRef<HTMLDivElement>(null);
  useEffect(() => setTexto(value), [value]);
  const horas = useMemo(() => {
    const hs = horasDelDia(paso, desde, hasta);
    return value && !hs.includes(value) ? [...hs, value].sort() : hs;
  }, [paso, desde, hasta, value]);
  useEffect(() => {
    if (!abierto) return;
    const t = window.setTimeout(() => lista.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'center' }), 30);
    return () => window.clearTimeout(t);
  }, [abierto]);
  const confirmar = () => {
    const h = normalizarHora(texto);
    if (h) onChange(h);
    else setTexto(value);
  };
  return (
    <Popover open={abierto} onOpenChange={setAbierto}>
      <PopoverAnchor asChild>
        <div className={cn(CAMPO, 'cursor-text', className)} data-elegir-hora>
          <button type="button" tabIndex={-1} disabled={disabled} onClick={() => setAbierto((v) => !v)} className="shrink-0 text-ink-soft hover:text-ink" aria-label="Ver horarios">
            <Clock className="size-4" />
          </button>
          <input
            id={id}
            value={texto}
            disabled={disabled}
            inputMode="numeric"
            placeholder="--:--"
            aria-label={ariaLabel ?? 'Hora'}
            onChange={(e) => setTexto(e.target.value)}
            onFocus={() => setAbierto(true)}
            onBlur={confirmar}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                confirmar();
                setAbierto(false);
              }
            }}
            className="w-full min-w-0 bg-transparent tabular-nums outline-none placeholder:text-muted-foreground/80"
          />
        </div>
      </PopoverAnchor>
      <PopoverContent
        align="start"
        className="w-40 p-1"
        onOpenAutoFocus={(e) => e.preventDefault()}
        // Tocar el propio campo no lo cierra (se está escribiendo)
        onInteractOutside={(e) => {
          if ((e.target as HTMLElement | null)?.closest?.('[data-elegir-hora]')) e.preventDefault();
        }}
      >
        <div ref={lista} role="listbox" aria-label="Horarios" className="max-h-60 overflow-y-auto">
          {horas.map((h) => (
            <button
              key={h}
              type="button"
              role="option"
              aria-selected={h === value}
              onClick={() => {
                onChange(h);
                setAbierto(false);
              }}
              className={cn('block w-full rounded-md px-3 py-1.5 text-left text-sm tabular-nums', h === value ? 'segmento-elegido' : 'hover:bg-paper-2')}
            >
              {h}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Fecha y hora juntas ('2026-09-29T14:30'). */
export function ElegirFechaHora({
  value,
  onChange,
  desde,
  borrable,
  disabled,
  className,
  'aria-label': ariaLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  desde?: string;
  borrable?: boolean;
  disabled?: boolean;
  className?: string;
  'aria-label'?: string;
}) {
  const { fecha, hora } = partirFechaHora(value);
  return (
    <div className={cn('flex min-w-0 gap-2', className)}>
      <ElegirFecha
        value={fecha}
        desde={desde}
        disabled={disabled}
        borrable={borrable}
        aria-label={ariaLabel}
        className="min-w-0 flex-1"
        onChange={(f) => onChange(f ? juntarFechaHora(f, hora) : '')}
      />
      <ElegirHora value={hora} disabled={disabled || !fecha} className="w-28 shrink-0" aria-label={ariaLabel ? `${ariaLabel} (hora)` : 'Hora'} onChange={(h) => onChange(juntarFechaHora(fecha || aTextoFecha(new Date()), h))} />
    </div>
  );
}
