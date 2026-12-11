/**
 * Escribir un mail nuevo a cualquier dirección (P15), con el asistente para
 * mejorar la redacción. Sale por la casilla de la empresa y queda en su charla.
 */
import { useEffect, useState } from 'react';
import { Send, Wand2 } from '@/components/iconos';
import { toast } from 'sonner';
import { conversacionesApi } from '@/lib/crm-api';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { CampoDestinatarios, esMail } from './destinatarios';
import { Textarea } from '@/components/ui/textarea';

export function NuevoMailDialog({
  open,
  onOpenChange,
  conIA,
  onEnviado,
  inicial,
  titulo = 'Nuevo mail',
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  conIA: boolean;
  onEnviado: (conversacion: string) => void;
  /** Para reenviar: asunto y texto ya cargados (y a quién, si se sabe). */
  inicial?: { para?: string; asunto?: string; texto?: string } | null;
  titulo?: string;
}) {
  // 14/10 (Maxi): Para con los contactos sugeridos, y con copia y copia oculta
  const [para, setPara] = useState<string[]>([]);
  const [cc, setCc] = useState<string[]>([]);
  const [cco, setCco] = useState<string[]>([]);
  const [conCopias, setConCopias] = useState(false);
  const [asunto, setAsunto] = useState('');
  const [texto, setTexto] = useState('');
  useEffect(() => {
    if (!open || !inicial) return;
    setPara(inicial.para && esMail(inicial.para) ? [inicial.para.trim().toLowerCase()] : []);
    setAsunto(inicial.asunto ?? '');
    setTexto(inicial.texto ?? '');
  }, [open, inicial]);
  const [mandando, setMandando] = useState(false);
  const [mejorando, setMejorando] = useState(false);
  const valido = para.length === 1 && asunto.trim() && texto.trim();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-lg">{titulo}</DialogTitle>
        </DialogHeader>
        <form
          className="flex flex-col gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!valido) return;
            setMandando(true);
            try {
              const id = await conversacionesApi.nuevoMail({ para: para[0]!, asunto: asunto.trim(), texto: texto.trim(), cc, cco });
              toast.success('Mail enviado');
              setPara([]);
              setCc([]);
              setCco([]);
              setConCopias(false);
              setAsunto('');
              setTexto('');
              onEnviado(id);
            } catch (err) {
              toast.error((err as Error).message);
            } finally {
              setMandando(false);
            }
          }}
        >
          <div className="relative">
            <CampoDestinatarios rotulo="Para" valor={para} onCambio={setPara} maximo={1} autoFocus placeholder="Nombre o mail" />
            {!conCopias && (
              <button type="button" onClick={() => setConCopias(true)} className="absolute top-2 right-0 rounded-full px-2 py-0.5 text-2xs font-medium text-ink-soft hover:bg-paper-2 hover:text-ink" data-con-copia>
                CC / CCO
              </button>
            )}
          </div>
          {conCopias && (
            <>
              <CampoDestinatarios rotulo="CC" valor={cc} onCambio={setCc} placeholder="Con copia: nombre o mail" />
              <CampoDestinatarios rotulo="CCO" valor={cco} onCambio={setCco} placeholder="Copia oculta" />
            </>
          )}
          <Input value={asunto} onChange={(e) => setAsunto(e.target.value)} placeholder="Asunto" aria-label="Asunto" />
          <Textarea value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Escribí el mail…" aria-label="Mail" rows={9} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            {conIA ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={mejorando || texto.trim().length < 4}
                onClick={async () => {
                  setMejorando(true);
                  try {
                    setTexto(await conversacionesApi.redactar(texto, 'email'));
                  } catch (err) {
                    toast.error((err as Error).message);
                  } finally {
                    setMejorando(false);
                  }
                }}
                title="La IA mejora lo que escribiste: más claro y amable, sin inventar nada."
              >
                <Wand2 /> {mejorando ? 'Mejorando…' : 'Mejorar con IA'}
              </Button>
            ) : (
              <span />
            )}
            <Button type="submit" disabled={!valido || mandando}>
              <Send /> {mandando ? 'Mandando…' : 'Mandar'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
