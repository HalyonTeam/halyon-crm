/**
 * Mandar un producto desde Productos (PR1): se elige la charla y el mensaje
 * (nombre, precio, descripción y el link de su página) sale por el mismo
 * camino que en el chat. En WhatsApp, pasadas 24 h desde su último mensaje,
 * no se puede escribir libre: se abre la charla con el texto listo para que
 * primero vaya una plantilla.
 */
import { useEffect, useState } from 'react';
import { Search, SendHorizontal, MessageSquare } from '@/components/iconos';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { conversacionesApi, productsApi, type ApiProduct, type Conversacion } from '@/lib/crm-api';
import { charlasParaMandar, comoMandar } from '@/crm/lib/productos';
import { iconoCanal, nombreCanal } from '@/crm/lib/canales';
import { horaLista, nombreCharla, prepararBorrador } from '@/crm/pages/conversaciones/util';
import { LinkVisible } from '@/components/halyon/link-visible';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

export function MandarProducto({ producto, onOpenChange }: { producto: ApiProduct | null; onOpenChange: (v: boolean) => void }) {
  const navigate = useNavigate();
  const [texto, setTexto] = useState('');
  const [link, setLink] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [charlas, setCharlas] = useState<Conversacion[] | null>(null);
  const [elegida, setElegida] = useState<Conversacion | null>(null);
  const [mandando, setMandando] = useState(false);

  // El texto del producto: el mismo que arma el chat
  useEffect(() => {
    if (!producto) return;
    setTexto('');
    setLink(null);
    setElegida(null);
    setQ('');
    productsApi
      .paraElChat(producto.id)
      .then((r) => {
        setTexto(r.texto);
        setLink(r.link);
      })
      .catch((e) => toast.error((e as Error).message));
  }, [producto]);

  // Las charlas, buscando mientras escribe
  useEffect(() => {
    if (!producto) return;
    let vale = true;
    const t = setTimeout(() => {
      conversacionesApi
        .list('abiertas', q.trim())
        .then((l) => vale && setCharlas(charlasParaMandar(l).slice(0, 30)))
        .catch(() => vale && setCharlas([]));
    }, q ? 300 : 0);
    return () => {
      vale = false;
      clearTimeout(t);
    };
  }, [producto, q]);

  if (!producto) return null;
  const como = elegida ? comoMandar(elegida) : null;

  function abrirLaCharla(c: Conversacion) {
    prepararBorrador(c.id, texto);
    onOpenChange(false);
    navigate(`/crm/chats?charla=${c.id}`);
  }

  async function mandar() {
    if (!elegida || !texto.trim()) return;
    if (como === 'plantilla') return abrirLaCharla(elegida);
    setMandando(true);
    try {
      await conversacionesApi.enviar(elegida.id, texto.trim());
      toast.success(`Le mandaste ${producto!.name} a ${nombreCharla(elegida)}`);
      onOpenChange(false);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setMandando(false);
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92dvh] max-w-lg flex-col gap-4 overflow-y-auto" data-mandar-producto>
        <DialogHeader>
          <DialogTitle className="text-lg">Mandar {producto.name}</DialogTitle>
          <DialogDescription className="text-2sm text-ink-soft">Elegí a quién. Sale por su charla, igual que desde el chat.</DialogDescription>
        </DialogHeader>

        {link && (
          <div className="flex flex-col gap-1">
            <span className="text-2xs text-ink-soft">Link de la página del producto</span>
            <LinkVisible link={link} />
          </div>
        )}

        <div className="flex flex-col gap-2">
          <span className="text-2sm font-medium">A quién</span>
          <label className="relative block">
            <span className="sr-only">Buscar charla</span>
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-faint" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre, número o mensaje" className="rounded-full border-transparent bg-caja-2 hover:bg-presionado/70 focus:bg-panel ps-9" data-buscar-charla />
          </label>
          <ul className="flex max-h-56 flex-col overflow-y-auto rounded-md border border-line-soft" role="listbox" aria-label="Charlas">
            {charlas === null ? (
              <li className="px-3 py-3 text-2sm text-ink-soft">Cargando…</li>
            ) : !charlas.length ? (
              <li className="px-3 py-3 text-2sm text-ink-soft">{q ? 'No hay charlas con eso.' : 'Todavía no hay charlas abiertas.'}</li>
            ) : (
              charlas.map((c) => {
                const Icono = iconoCanal(c.canal);
                const activa = elegida?.id === c.id;
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={activa}
                      onClick={() => setElegida(c)}
                      data-charla-para-mandar={c.id}
                      className={cn('flex w-full items-center gap-2.5 px-3 py-2 text-left', activa ? 'bg-paper-3' : 'hover:bg-paper-2')}
                    >
                      <Icono className="size-4 shrink-0 text-ink-soft" aria-label={nombreCanal(c.canal)} />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate text-2sm font-medium">{nombreCharla(c)}</span>
                        {comoMandar(c) === 'plantilla' && <span className="text-2xs text-ambar">Pasaron 24 h: primero va una plantilla</span>}
                      </span>
                      <span className="shrink-0 text-2xs text-ink-faint">{horaLista(c.ultimo_mensaje_at)}</span>
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="text-2sm font-medium">Mensaje</span>
          <Textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={5} placeholder="Armando el mensaje…" data-mensaje-producto />
        </label>

        {como === 'plantilla' && (
          <p className="rounded-md bg-ambar/10 px-3 py-2 text-2sm">
            Con {nombreCharla(elegida!)} pasaron más de 24 horas: WhatsApp solo deja escribirle con una plantilla. Abrimos la charla con el mensaje listo para mandarlo cuando conteste.
          </p>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          {elegida && como === 'directo' && (
            <Button type="button" variant="ghost" onClick={() => abrirLaCharla(elegida)}>
              <MessageSquare /> Abrir en la charla
            </Button>
          )}
          <Button type="button" onClick={mandar} disabled={!elegida || !texto.trim() || mandando} data-confirmar-mandar>
            {como === 'plantilla' ? (
              <>
                <MessageSquare /> Abrir la charla
              </>
            ) : (
              <>
                <SendHorizontal /> {mandando ? 'Mandando…' : 'Mandar'}
              </>
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
