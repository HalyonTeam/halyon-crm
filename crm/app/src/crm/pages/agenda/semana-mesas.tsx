/**
 * M1: la Semana de Reservas (restaurante). Antes leía la tabla de turnos y
 * salía vacía aunque hubiera reservas. Ahora es una lista por día y por
 * servicio ("Martes · Noche · 9 reservas, 31 personas"), con los días
 * cerrados. Tocar un día lo abre en detalle (el salón de ese día).
 */
import { useCallback, useEffect, useState } from 'react';
import { ChevronRight } from '@/components/iconos';
import { Link } from 'react-router-dom';
import { Skeleton } from '@/components/ui/skeleton';
import { salonApi, type DiaDelSalon } from '@/lib/crm-api';
import { diaRelativo, plural } from '@/lib/formato';
import { useAlCambiar } from '@/lib/tiempo-real';
import { cn } from '@/lib/utils';

const dfLargo = new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', month: 'long' });
const diaISO = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const aFecha = (iso: string) => new Date(`${iso}T12:00:00`);

/** Lo que dice cada servicio: "Noche · 2 reservas, 7 personas". */
export function textoDelServicio(s: { nombre: string; reservas: number; personas: number }): string {
  return `${s.nombre} · ${plural(s.reservas, 'reserva', 'reservas')}, ${plural(s.personas, 'persona', 'personas')}`;
}

export function SemanaMesas({ desde, dias }: { desde: Date; dias: number }) {
  const [semana, setSemana] = useState<DiaDelSalon[] | null>(null);
  const [fallo, setFallo] = useState(false);
  const desdeIso = diaISO(desde);

  const cargar = useCallback(() => {
    salonApi
      .semana(desdeIso, dias)
      .then((d) => {
        setSemana(d);
        setFallo(false);
      })
      .catch(() => setFallo(true));
  }, [desdeIso, dias]);

  useEffect(() => {
    setSemana(null);
    cargar();
  }, [cargar]);
  useAlCambiar(['turnos'], () => cargar());

  if (fallo && !semana) return <p className="text-2sm text-ink-soft">No pudimos traer las reservas. Probá de nuevo en un momento.</p>;
  if (!semana) return <Skeleton className="h-[50vh] w-full rounded-xl" />;

  return (
    <ul className="flex flex-col divide-y divide-line-soft overflow-hidden rounded-2xl border border-borde-suave bg-panel shadow-apoyado" data-semana-mesas>
      {semana.map((d) => {
        const rel = diaRelativo(aFecha(d.dia));
        const nombre = rel === 'hoy' || rel === 'mañana' ? `${rel}, ${dfLargo.format(aFecha(d.dia))}` : dfLargo.format(aFecha(d.dia));
        return (
          <li key={d.dia} data-dia-mesas={d.dia} data-dia-cerrado={d.cerrado && !d.reservas ? 'si' : undefined}>
            <Link to={`/crm/turnos?dia=${d.dia}`} className={cn('flex items-start gap-3 px-4 py-3 hover:bg-paper-2', d.cerrado && !d.reservas && 'bg-paper-2/60')}>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-sm font-semibold first-letter:uppercase">{nombre}</span>
                {d.reservas > 0 ? (
                  d.servicios.map((s) => (
                    <span key={s.nombre} className="text-2sm text-ink-soft tabular-nums">
                      {textoDelServicio(s)}
                    </span>
                  ))
                ) : (
                  <span className="text-2sm text-ink-faint">{d.cerrado ? `Cerrado · ${d.cerrado}` : 'Sin reservas'}</span>
                )}
              </span>
              <ChevronRight className="mt-0.5 size-4 shrink-0 text-ink-faint" aria-hidden="true" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
