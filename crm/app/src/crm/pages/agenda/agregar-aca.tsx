/**
 * A1 (Bloque 14): el menú del botón derecho (o de tocar y mantener) sobre un
 * lugar de la Agenda, y la tarea nueva con su fecha y hora ya puestas.
 */
import { useEffect, useState } from 'react';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { refrescarAlertas } from '@/crm/lib/alertas-store';
import { mayuscula, useTextos } from '@/crm/lib/rubro';
import { CalendarClock, CalendarPlus, CheckSquare, Circle, SquareCheck } from '@/components/iconos';
import { toast } from 'sonner';
import { tasksApi, type TipoNegocio } from '@/lib/crm-api';
import { aTextoFecha } from '@/lib/fechas';
import { hora } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { ContextMenuContent, ContextMenuItem, ContextMenuLabel, ContextMenuSeparator } from '@/components/ui/context-menu';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { ElegirFechaHora } from '@/components/halyon/fecha';
import type { Evento, TareaAgenda } from './eventos';
import { horaTexto, loQueHay, nombreTurno, yaPaso, type QueAgregar } from './lugar';

/** El lugar elegido: el día, la hora para agregar (null si ya pasó) y si se eligió con hora (semana) o solo el día (lista). */
export interface Lugar {
  dia: Date;
  inicio: Date | null;
  conHora: boolean;
}

const dfDia = new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', month: 'long' });
const MAX = 4;

export function MenuLugar({
  lugar,
  eventos,
  tareas,
  puede,
  tipo,
  onEvento,
  onTarea,
  onAgregar,
}: {
  lugar: Lugar | null;
  eventos: Evento[];
  tareas: TareaAgenda[];
  puede: QueAgregar[];
  tipo: TipoNegocio;
  onEvento: (e: Evento) => void;
  onTarea: (t: TareaAgenda) => void;
  onAgregar: (que: QueAgregar, inicio: Date) => void;
}) {
  const t = useTextos();
  if (!lugar) return <ContextMenuContent className="hidden" />;
  const referencia = lugar.inicio ?? lugar.dia;
  const hay = loQueHay(eventos, tareas, referencia, lugar.conHora && !!lugar.inicio);
  const mostrados = hay.eventos.slice(0, MAX);
  const resto = hay.totalDelDia - mostrados.length - Math.min(hay.tareas.length, 2);
  const pasado = !lugar.inicio || yaPaso(lugar.inicio);
  const titulo = `${mayuscula(dfDia.format(lugar.dia))}${lugar.conHora && lugar.inicio ? ` · ${horaTexto(lugar.inicio)}` : ''}`;
  const nombres: Record<QueAgregar, { texto: string; icono: typeof CalendarPlus }> = {
    reunion: { texto: mayuscula(t.reunion), icono: CalendarPlus },
    tarea: { texto: 'Tarea', icono: CheckSquare },
    turno: { texto: nombreTurno(tipo), icono: CalendarClock },
  };
  return (
    <ContextMenuContent className="w-72" data-menu-lugar>
      <ContextMenuLabel className="text-2sm font-semibold text-ink">{titulo}</ContextMenuLabel>
      <ContextMenuLabel className="pt-0">{lugar.conHora ? 'A esa hora' : 'Ese día'}</ContextMenuLabel>
      {mostrados.length === 0 && hay.tareas.length === 0 && (
        <ContextMenuItem disabled data-lugar-libre>
          <Circle className="size-3.5 text-verde" /> Libre
        </ContextMenuItem>
      )}
      {mostrados.map((e) => (
        <ContextMenuItem key={e.id} onSelect={() => onEvento(e)} data-lugar-evento>
          <span className="w-10 shrink-0 text-2xs text-ink-soft tabular-nums">{hora(e.inicio)}</span>
          <span className="min-w-0 flex-1 truncate">{e.titulo}</span>
        </ContextMenuItem>
      ))}
      {hay.tareas.slice(0, 2).map((x) => (
        <ContextMenuItem key={x.id} onSelect={() => onTarea(x)} data-lugar-tarea>
          <SquareCheck className={cn('size-4', x.status === 'hecho' ? 'text-verde' : 'text-ink-soft')} />
          <span className={cn('min-w-0 flex-1 truncate', x.status === 'hecho' && 'text-ink-faint line-through')}>{x.title}</span>
        </ContextMenuItem>
      ))}
      {resto > 0 && <ContextMenuLabel className="font-normal">y {resto === 1 ? 'una cosa más' : `${resto} cosas más`} ese día</ContextMenuLabel>}
      {puede.length > 0 && (
        <>
          <ContextMenuSeparator />
          {pasado ? (
            <ContextMenuLabel className="font-normal">{lugar.inicio ? 'Ese horario ya pasó.' : 'Ese día ya pasó.'}</ContextMenuLabel>
          ) : (
            <>
              <ContextMenuLabel>Agregar a las {horaTexto(lugar.inicio!)}</ContextMenuLabel>
              {puede.map((q) => {
                const { texto, icono: Icono } = nombres[q];
                return (
                  <ContextMenuItem key={q} onSelect={() => onAgregar(q, lugar.inicio!)} data-agregar={q}>
                    <Icono className="size-4" /> {texto}
                  </ContextMenuItem>
                );
              })}
            </>
          )}
        </>
      )}
    </ContextMenuContent>
  );
}

/** Tarea nueva con su fecha y hora ya puestas (desde la Agenda). */
export function NuevaTareaEn({ inicio, onCerrar, onCreada }: { inicio: Date | null; onCerrar: () => void; onCreada: () => void }) {
  const { me } = useWorkspace();
  const [titulo, setTitulo] = useState('');
  const [cuando, setCuando] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (!inicio) return;
    setTitulo('');
    setCuando(`${aTextoFecha(inicio)}T${horaTexto(inicio)}`);
  }, [inicio]);

  return (
    <Dialog open={!!inicio} onOpenChange={(v) => !v && onCerrar()}>
      <DialogContent className="max-w-md">
        <form
          className="flex flex-col gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const d = new Date(cuando);
            if (!titulo.trim() || Number.isNaN(d.getTime())) return;
            setGuardando(true);
            try {
              await tasksApi.create({ title: titulo.trim(), due_date: d.toISOString(), status: 'pendiente', priority: 'media', assigned_to: me?.id ?? null });
              refrescarAlertas();
              toast.success('Tarea creada');
              onCreada();
              onCerrar();
            } catch (err) {
              toast.error(`No se pudo crear: ${(err as Error).message}`);
            } finally {
              setGuardando(false);
            }
          }}
          data-nueva-tarea-agenda
        >
          <DialogHeader>
            <DialogTitle className="text-lg">Nueva tarea</DialogTitle>
            <DialogDescription className="text-2sm text-ink-soft">Queda a tu nombre, para el día y la hora que elegiste.</DialogDescription>
          </DialogHeader>
          <Input autoFocus value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Qué hay que hacer" aria-label="Tarea" />
          <ElegirFechaHora value={cuando} onChange={setCuando} aria-label="Para cuándo" />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onCerrar}>
              Cancelar
            </Button>
            <Button type="submit" disabled={guardando || !titulo.trim()}>
              Crear tarea
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
