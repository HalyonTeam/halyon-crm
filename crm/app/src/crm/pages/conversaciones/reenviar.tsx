/**
 * Reenviar uno o varios mensajes a otra charla (P19). Usa los mismos envíos
 * que el chat, así respeta las reglas de cada canal (ventana de 24 h de
 * WhatsApp, casilla de mail). Los archivos se vuelven a mandar tal cual.
 */
import { nombreCanal } from '@/crm/lib/canales';
import { useEffect, useState } from 'react';
import { Forward, Search } from '@/components/iconos';
import { toast } from 'sonner';
import { conversacionesApi, type Conversacion, type Mensaje } from '@/lib/crm-api';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Avatar } from '@/crm/layout/components/user-menu';
import { nombreCharla } from './util';

const CON_ARCHIVO = new Set(['image', 'video', 'audio', 'document', 'sticker']);

/** Texto con el que se reenvía un mensaje que no es archivo. */
export function textoParaReenviar(m: Mensaje): string | null {
  if (m.type === 'location' && m.ubicacion) return `Ubicación: ${m.ubicacion.name ?? m.ubicacion.address ?? ''} https://maps.google.com/?q=${m.ubicacion.latitude},${m.ubicacion.longitude}`.trim();
  return m.body?.trim() || m.transcripcion?.trim() || null;
}

async function reenviarUno(destino: string, m: Mensaje) {
  if (CON_ARCHIVO.has(m.type) && m.media_url) {
    const r = await fetch(m.media_url);
    if (!r.ok) throw new Error('No se pudo bajar el archivo para reenviarlo');
    const blob = await r.blob();
    await conversacionesApi.archivo(destino, blob, m.media_nombre || `archivo.${(m.media_mime_type || 'application/octet-stream').split('/')[1] ?? 'bin'}`, { texto: m.body ?? undefined });
    return;
  }
  const texto = textoParaReenviar(m);
  if (!texto) return;
  await conversacionesApi.enviar(destino, texto);
}

export function ReenviarDialog({
  mensajes,
  desde,
  open,
  onOpenChange,
  onListo,
}: {
  mensajes: Mensaje[];
  desde: string;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onListo: (destino: string) => void;
}) {
  const [q, setQ] = useState('');
  const [charlas, setCharlas] = useState<Conversacion[]>([]);
  const [mandando, setMandando] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      conversacionesApi
        .list('abiertas', q.trim())
        .then((l) => setCharlas(l.filter((c) => c.id !== desde)))
        .catch(() => setCharlas([]));
    }, 200);
    return () => clearTimeout(t);
  }, [open, q, desde]);

  async function mandarA(c: Conversacion) {
    setMandando(c.id);
    let enviados = 0;
    try {
      for (const m of mensajes) {
        await reenviarUno(c.id, m);
        enviados++;
      }
      toast.success(`${enviados === 1 ? 'Mensaje reenviado' : `${enviados} mensajes reenviados`} a ${nombreCharla(c)}`);
      onListo(c.id);
    } catch (err) {
      toast.error(`${enviados ? `Se reenviaron ${enviados}. ` : ''}${(err as Error).message}`);
    } finally {
      setMandando(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg">
            Reenviar {mensajes.length === 1 ? 'el mensaje' : `${mensajes.length} mensajes`}
          </DialogTitle>
        </DialogHeader>
        <label className="relative block">
          <span className="sr-only">Buscar charla</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-faint" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="¿A quién? Nombre o número"
            className="h-9 w-full rounded-full border border-transparent bg-caja-2 transition-colors hover:bg-presionado/70 focus:bg-panel px-9 text-sm lg:h-8 placeholder:text-ink-faint focus:border-borde-fuerte focus:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30"
          />
        </label>
        <ul className="-mx-2 flex max-h-80 flex-col overflow-y-auto">
          {charlas.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                disabled={!!mandando}
                onClick={() => mandarA(c)}
                className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-paper-2 disabled:opacity-60"
              >
                <Avatar nombre={nombreCharla(c)} className="size-9" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{nombreCharla(c)}</span>
                  <span className="block truncate text-2xs text-ink-soft">
                    {nombreCanal(c.canal)}
                    {c.canal === 'whatsapp' && !c.ventana_abierta ? ' · ventana de 24 h cerrada' : ''}
                  </span>
                </span>
                {mandando === c.id ? <span className="text-2xs text-ink-soft">Mandando…</span> : <Forward className="size-4 text-ink-soft" />}
              </button>
            </li>
          ))}
          {!charlas.length && <li className="px-2 py-6 text-center text-2sm text-ink-soft">No hay charlas con eso.</li>}
        </ul>
        <div className="flex justify-end">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
