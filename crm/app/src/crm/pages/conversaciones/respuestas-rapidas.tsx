// Respuestas rápidas (FB-G10): se manejan desde Chats, con el mismo botón
// del rayito del redactor (y /atajo en el mensaje). Antes estaban en
// Configuración; los links viejos llevan a Chats con este diálogo abierto.
import { useEffect, useState } from 'react';
import { preguntar } from '@/lib/preguntar';
import { Pencil, Plus, Trash2 } from '@/components/iconos';
import { toast } from 'sonner';
import { snippetsApi, type ApiSnippet } from '@/lib/crm-api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

function Formulario({
  inicial,
  onListo,
  onCancelar,
}: {
  inicial?: ApiSnippet;
  onListo: (s: ApiSnippet) => void;
  onCancelar: () => void;
}) {
  const [label, setLabel] = useState(inicial?.label ?? '');
  const [atajo, setAtajo] = useState(inicial?.shortcut ?? '');
  const [cuerpo, setCuerpo] = useState(inicial?.body ?? '');
  const [guardando, setGuardando] = useState(false);
  return (
    <form
      className="flex flex-col gap-3 rounded-xl bg-paper-2 p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setGuardando(true);
        try {
          const datos = {
            label: label.trim(),
            shortcut: (atajo.trim() || label.trim())
              .toLowerCase()
              .replace(/[^a-z0-9áéíóúñ]+/gi, '-')
              .slice(0, 40),
            body: cuerpo.trim(),
          };
          const s = inicial
            ? await snippetsApi.update(inicial.id, datos)
            : await snippetsApi.create(datos);
          onListo(s);
        } catch (err) {
          toast.error((err as Error).message);
        } finally {
          setGuardando(false);
        }
      }}
    >
      <div className="grid gap-2 sm:grid-cols-[1fr_180px]">
        <Input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Nombre. Ej: Saludo inicial"
          aria-label="Nombre"
        />
        <Input
          value={atajo}
          onChange={(e) => setAtajo(e.target.value)}
          placeholder="Atajo. Ej: saludo"
          aria-label="Atajo (se usa con /)"
        />
      </div>
      <Textarea
        rows={4}
        value={cuerpo}
        onChange={(e) => setCuerpo(e.target.value)}
        placeholder="¡Hola {nombre}! Gracias por escribirnos…"
        aria-label="Texto"
      />
      <p className="text-2xs text-ink-soft">
        Escribí {'{nombre}'} y se reemplaza por el nombre del contacto.
      </p>
      <div className="flex gap-2">
        <Button
          type="submit"
          disabled={guardando || !label.trim() || !cuerpo.trim()}
        >
          Guardar
        </Button>
        <Button type="button" variant="ghost" onClick={onCancelar}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}

/** Diálogo para crear, editar y borrar respuestas rápidas. `onCambio`: para refrescar el redactor. */
export function AdministrarRespuestas({ open, onOpenChange, onCambio }: { open: boolean; onOpenChange: (v: boolean) => void; onCambio?: () => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-lg">Respuestas rápidas</DialogTitle>
          <DialogDescription className="text-2sm text-ink-soft">
            Textos que usás seguido. En una charla, escribí <span className="font-medium text-ink">/</span> y el atajo, o tocá el rayito.
          </DialogDescription>
        </DialogHeader>
        {open && <Respuestas onCambio={onCambio} />}
      </DialogContent>
    </Dialog>
  );
}

function Respuestas({ onCambio }: { onCambio?: () => void }) {
  const [lista, setLista] = useState<ApiSnippet[] | null>(null);
  const [editando, setEditando] = useState<ApiSnippet | 'nueva' | null>(null);

  useEffect(() => {
    snippetsApi
      .list()
      .then(setLista)
      .catch((e) => {
        toast.error((e as Error).message);
        setLista([]);
      });
  }, []);

  // Cada cambio refresca la lista del redactor
  useEffect(() => {
    if (lista) onCambio?.();
  }, [lista, onCambio]);

  return (
    <div className="flex flex-col gap-3">
      {editando === null && (
        <Button size="sm" variant="outline" className="self-start" onClick={() => setEditando('nueva')}>
          <Plus /> Nueva respuesta
        </Button>
      )}
      {editando === 'nueva' && (
        <Formulario
          onCancelar={() => setEditando(null)}
          onListo={(s) => {
            setLista((xs) => [...(xs ?? []), s]);
            setEditando(null);
            toast.success('Respuesta guardada');
          }}
        />
      )}
      {lista === null ? (
        <Skeleton className="h-20 w-full" />
      ) : !lista.length && editando !== 'nueva' ? (
        <p className="text-2sm text-ink-soft">
          Todavía no hay respuestas rápidas.
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-line-soft">
          {lista.map((s) =>
            editando !== 'nueva' && editando?.id === s.id ? (
              <li key={s.id} className="py-3">
                <Formulario
                  inicial={s}
                  onCancelar={() => setEditando(null)}
                  onListo={(n) => {
                    setLista(
                      (xs) => xs?.map((x) => (x.id === n.id ? n : x)) ?? xs,
                    );
                    setEditando(null);
                    toast.success('Respuesta guardada');
                  }}
                />
              </li>
            ) : (
              <li key={s.id} className="flex items-start gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">
                    {s.label}{' '}
                    <span className="font-normal text-ink-soft">
                      · /{s.shortcut}
                    </span>
                  </p>
                  <p className="line-clamp-2 text-2sm text-ink-soft">
                    {s.body}
                  </p>
                </div>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Editar ${s.label}`}
                  onClick={() => setEditando(s)}
                >
                  <Pencil className="size-4" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Borrar ${s.label}`}
                  onClick={async () => {
                    if (!await preguntar(`¿Borrar "${s.label}"?`)) return;
                    await snippetsApi.remove(s.id);
                    setLista((xs) => xs?.filter((x) => x.id !== s.id) ?? xs);
                  }}
                >
                  <Trash2 className="size-4" />
                </Button>
              </li>
            ),
          )}
        </ul>
      )}
    </div>
  );
}
