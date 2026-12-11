import { useState } from 'react';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { refrescarAlertas } from '@/crm/lib/alertas-store';
import { toast } from 'sonner';
import { tasksApi } from '@/lib/crm-api';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const CUANDO: [string, number][] = [
  ['Hoy', 0],
  ['Mañana', 1],
  ['En 3 días', 3],
  ['En una semana', 7],
];

/** Tarea en una línea: qué hacer y para cuándo (queda asignada a quien la crea). */
export function NuevaTareaRapida({
  onListo,
  className,
}: {
  onListo: (creada: boolean) => void;
  className?: string;
}) {
  const { me } = useWorkspace();
  const [titulo, setTitulo] = useState('');
  const [dias, setDias] = useState(0);
  const [guardando, setGuardando] = useState(false);
  return (
    <form
      className={cn(
        'flex flex-col gap-2.5 rounded-xl border border-line bg-sheet p-3',
        className,
      )}
      onSubmit={async (e) => {
        e.preventDefault();
        if (!titulo.trim()) return;
        setGuardando(true);
        try {
          const d = new Date();
          d.setDate(d.getDate() + dias);
          d.setHours(dias === 0 ? Math.min(d.getHours() + 2, 20) : 10, 0, 0, 0);
          await tasksApi.create({
            title: titulo.trim(),
            due_date: d.toISOString(),
            status: 'pendiente',
            priority: 'media',
            assigned_to: me?.id ?? null,
          });
          refrescarAlertas();
          toast.success('Tarea creada');
          onListo(true);
        } catch (err) {
          toast.error(`No se pudo crear: ${(err as Error).message}`);
        } finally {
          setGuardando(false);
        }
      }}
    >
      <Input
        autoFocus
        value={titulo}
        onChange={(e) => setTitulo(e.target.value)}
        placeholder="Qué hay que hacer"
        aria-label="Tarea"
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="flex flex-wrap gap-1.5"
          role="group"
          aria-label="Para cuándo"
        >
          {CUANDO.map(([n, v]) => (
            <button
              key={n}
              type="button"
              onClick={() => setDias(v)}
              className={cn(
                'inline-flex h-8 items-center rounded-full px-3 text-2sm font-medium transition-colors lg:h-7',
                dias === v
                  ? 'pastilla-elegida'
                  : 'bg-paper-2 text-ink-soft hover:text-ink',
              )}
            >
              {n}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onListo(false)}
          >
            Cancelar
          </Button>
          <Button
            type="submit"
            size="sm"
            disabled={guardando || !titulo.trim()}
          >
            Crear
          </Button>
        </div>
      </div>
    </form>
  );
}
