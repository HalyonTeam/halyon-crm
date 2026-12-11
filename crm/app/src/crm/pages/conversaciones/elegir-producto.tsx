/**
 * Mandar un producto desde el chat (V1, Bloque 11): se busca en el catálogo
 * y se manda como link (nombre, precio, descripción y su página pública) o
 * como tarjeta (la foto, con el texto para el pie).
 */
import { useEffect, useState } from 'react';
import { ImageIcon, Link2, Package } from '@/components/iconos';
import { toast } from 'sonner';
import { productsApi, type ApiProduct } from '@/lib/crm-api';
import { precioDeProducto } from '@/crm/lib/productos';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';


/** `onFoto` sin pasar: solo el link (donde no se pueden mandar fotos, como el primer mensaje privado de un comentario). */
export function ElegirProducto({ open, onOpenChange, onTexto, onFoto, conversacionId }: { open: boolean; onOpenChange: (v: boolean) => void; onTexto: (t: string) => void; onFoto?: (f: File) => void; /** CV-165: la charla, para saber si abrió el link */ conversacionId?: string | null }) {
  const [lista, setLista] = useState<ApiProduct[] | null>(null);
  const [q, setQ] = useState('');
  const [ocupado, setOcupado] = useState<string | null>(null);
  useEffect(() => {
    if (!open || lista) return;
    productsApi
      .list({ active: true })
      .then(setLista)
      .catch(() => setLista([]));
  }, [open, lista]);
  const filtrados = (lista ?? []).filter((p) => !q.trim() || p.name.toLowerCase().includes(q.trim().toLowerCase()));

  async function mandar(p: ApiProduct, conFoto: boolean) {
    setOcupado(p.id);
    try {
      const r = await productsApi.paraElChat(p.id, conversacionId);
      if (conFoto && r.foto && onFoto) {
        const blob = await fetch(r.foto).then((x) => x.blob());
        onFoto(new File([blob], `${p.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.${blob.type.split('/')[1] || 'jpg'}`, { type: blob.type || 'image/jpeg' }));
      }
      onTexto(r.texto);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(null);
    }
  }

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button type="button" className="flex size-8 items-center justify-center rounded-md text-ink-soft hover:bg-paper-2 hover:text-ink" aria-label="Mandar un producto" title="Mandar un producto del catálogo" data-elegir-producto>
          <Package className="size-[18px]" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="w-80 p-1">
        <div className="p-1">
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar un producto" className="h-9" aria-label="Buscar un producto" autoFocus />
        </div>
        {!lista ? (
          <p className="px-3 py-3 text-2sm text-ink-soft">Cargando…</p>
        ) : !filtrados.length ? (
          <p className="px-3 py-3 text-2sm text-ink-soft">{lista.length ? 'Ningún producto con ese nombre.' : 'Todavía no cargaste productos: se cargan en Productos.'}</p>
        ) : (
          <ul className="max-h-80 overflow-y-auto">
            {filtrados.map((p) => (
              <li key={p.id} className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-paper-2">
                {p.image_url ? <img src={p.image_url} alt="" className="size-9 shrink-0 rounded-md border border-line-soft object-cover" /> : <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-paper-2 text-ink-faint"><Package className="size-4" /></span>}
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-2sm font-medium">{p.name}</span>
                  <span className="text-2xs text-ink-soft">{precioDeProducto(p)}</span>
                </span>
                <button type="button" disabled={ocupado === p.id} onClick={() => mandar(p, false)} className="rounded-md p-1.5 text-ink-soft hover:bg-sheet hover:text-ink" aria-label={`Mandar ${p.name} como link`} title="Como link" data-producto-link>
                  <Link2 className="size-4" />
                </button>
                {p.image_url && onFoto && (
                  <button type="button" disabled={ocupado === p.id} onClick={() => mandar(p, true)} className="rounded-md p-1.5 text-ink-soft hover:bg-sheet hover:text-ink" aria-label={`Mandar ${p.name} con la foto`} title="Con la foto" data-producto-foto>
                    <ImageIcon className="size-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
