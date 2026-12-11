import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { contactsApi, type GrupoDuplicados } from '@/lib/crm-api';
import { diaRelativo, telefono } from '@/lib/formato';
import { cn } from '@/lib/utils';

/** Contactos repetidos: elegir cuál queda y unir el resto en ese. */
export function DuplicadosDialog({
  open,
  onOpenChange,
  grupos,
  onListo,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  grupos: GrupoDuplicados[];
  onListo: () => void;
}) {
  const [elegido, setElegido] = useState<Record<number, string>>({});
  const [uniendo, setUniendo] = useState<number | null>(null);

  async function unir(i: number, g: GrupoDuplicados) {
    const queda = elegido[i] ?? g.contactos[0]!.id;
    setUniendo(i);
    try {
      for (const c of g.contactos) {
        if (c.id !== queda) await contactsApi.fusionar(queda, c.id);
      }
      toast.success('Contactos unidos');
      onListo();
    } catch (err) {
      toast.error(`No se pudo unir: ${(err as Error).message}`);
    } finally {
      setUniendo(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="text-lg">Contactos repetidos</DialogTitle>
          <DialogDescription className="text-2sm text-ink-soft">
            Elegí cuál queda. Las oportunidades, tareas, notas y charlas del otro pasan a ese, y se completan los datos que falten.
          </DialogDescription>
        </DialogHeader>
        <div className="flex max-h-[60vh] flex-col gap-4 overflow-y-auto">
          {grupos.length === 0 && <p className="text-sm text-ink-soft">No hay contactos repetidos.</p>}
          {grupos.map((g, i) => (
            <div key={g.contactos.map((c) => c.id).join()} className="rounded-xl border border-line p-3">
              <p className="mb-2 text-2xs text-ink-soft">{g.motivo}</p>
              <div className="flex flex-col gap-1.5" role="radiogroup" aria-label="Cuál queda">
                {g.contactos.map((c) => {
                  const activo = (elegido[i] ?? g.contactos[0]!.id) === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      role="radio"
                      aria-checked={activo}
                      onClick={() => setElegido((e) => ({ ...e, [i]: c.id }))}
                      className={cn(
                        'flex items-center gap-3 rounded-md border px-3 py-2 text-start transition-colors',
                        activo ? 'opcion-elegida' : 'border-line-soft hover:bg-paper-2',
                      )}
                    >
                      <span className={cn('size-4 shrink-0 rounded-full border-2', activo ? 'border-primario bg-primario' : 'border-line-strong')} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{c.name}</span>
                        <span className="block truncate text-2xs text-ink-soft">
                          {[c.company, telefono(c.phone), c.email].filter(Boolean).join(', ')}
                        </span>
                      </span>
                      <span className="shrink-0 text-2xs text-ink-soft">desde {diaRelativo(c.created_at)}</span>
                    </button>
                  );
                })}
              </div>
              <div className="mt-2 flex justify-end">
                <Button size="sm" onClick={() => unir(i, g)} disabled={uniendo !== null}>
                  {uniendo === i ? 'Uniendo…' : 'Unir en el elegido'}
                </Button>
              </div>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
