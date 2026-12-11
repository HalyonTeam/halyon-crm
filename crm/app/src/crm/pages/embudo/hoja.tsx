/**
 * La hoja chica del embudo en el celular (maqueta del 04/10): al tocar una
 * tarjeta sube desde abajo con el título, el cliente y el monto, y "Agendá el
 * próximo paso" con "+ Tarea" (la arma con el próximo paso). La ficha entera
 * queda a un toque.
 */
import { useState } from 'react';
import { CalendarDays, Plus, Trash2 } from '@/components/iconos';
import { toast } from 'sonner';
import { useTextos } from '@/crm/lib/rubro';
import { refrescarAlertas } from '@/crm/lib/alertas-store';
import { tasksApi, type ApiLead } from '@/lib/crm-api';
import { monto } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { fechaDelPaso } from './tarjeta';
import { estadoPaso } from './util';

export function HojaOportunidad({ lead, onCerrar, onFicha, soloLectura, onEliminar }: { lead: ApiLead | null; onCerrar: () => void; onFicha: (id: string) => void; soloLectura: boolean; /** CV-91: solo en las descartadas, para dueños y administradores */ onEliminar?: (l: ApiLead) => void }) {
  const t = useTextos();
  const [creando, setCreando] = useState(false);
  const paso = lead ? estadoPaso(lead) : 'falta';
  const quien = lead ? [lead.contact?.name || lead.company, lead.monto != null ? monto(lead.monto, lead.moneda ?? 'ARS') : null].filter(Boolean).join(' · ') : '';

  async function crearTarea() {
    if (!lead?.proxima_accion) return onFicha(lead!.id);
    setCreando(true);
    try {
      await tasksApi.create({
        title: lead.proxima_accion,
        lead_id: lead.id,
        contact_id: lead.contact_id ?? null,
        due_date: lead.proxima_accion_at ?? null,
        assigned_to: lead.assigned_to ?? null,
        status: 'pendiente',
        priority: 'media',
      });
      refrescarAlertas();
      toast.success('Tarea creada', { description: lead.proxima_accion });
      onCerrar();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setCreando(false);
    }
  }

  return (
    <Sheet open={!!lead} onOpenChange={(v) => !v && onCerrar()}>
      <SheetContent side="bottom" onOpenAutoFocus={(e) => e.preventDefault()} className="gap-0 rounded-t-2xl border-line-soft bg-sheet px-4 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))]" data-hoja-oportunidad>
        {lead && (
          <>
            <div className="pe-8">
              <SheetTitle className="text-lg leading-snug font-semibold">{lead.title}</SheetTitle>
              <SheetDescription className="text-sm text-ink-soft tabular-nums">{quien}</SheetDescription>
            </div>
            <div className="mt-4 flex items-center gap-3">
              <CalendarDays className="size-5 shrink-0 text-ink-soft" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{paso === 'falta' ? 'Agendá el próximo paso' : 'Próximo paso'}</p>
                <p className={cn('truncate text-2sm', paso === 'atrasado' ? 'text-rojo' : 'text-ink-soft')}>
                  {lead.proxima_accion ? [lead.proxima_accion, fechaDelPaso(lead.proxima_accion_at)].filter(Boolean).join(' · ') : `Así esta ${t.oportunidad} no se enfría.`}
                </p>
              </div>
              {!soloLectura && (
                <Button size="sm" onClick={crearTarea} disabled={creando}>
                  <Plus /> {lead.proxima_accion ? 'Tarea' : 'Definir'}
                </Button>
              )}
            </div>
            <Button variant="outline" className="mt-4 w-full" onClick={() => onFicha(lead.id)}>
              Ver la ficha completa
            </Button>
            {onEliminar && (
              <Button variant="ghost" className="mt-2 w-full text-rojo hover:text-rojo" onClick={() => onEliminar(lead)}>
                <Trash2 /> Eliminar
              </Button>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
