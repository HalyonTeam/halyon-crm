import { useState } from 'react';
import { Mail, MessageCircle, MessageSquareHeart } from '@/components/iconos';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { useFeedbackBeta } from '@/lib/feedback-beta';
import { MARCA } from '@/lib/marca';
import { cn } from '@/lib/utils';

/** CV-102: discreto, sin apertura automática ni contenido del cliente adjunto. */
export function FeedbackBeta({ compacto = false, className }: { compacto?: boolean; className?: string }) {
  const { activo } = useFeedbackBeta();
  return activo ? <BotonFeedback compacto={compacto} className={className} /> : null;
}

function BotonFeedback({ compacto, className }: { compacto: boolean; className?: string }) {
  const [abierto, setAbierto] = useState(false);
  const texto = `Hola, estoy probando la beta de ${MARCA.nombre} y quiero compartir un comentario:\n\n`;
  return (
    <Dialog open={abierto} onOpenChange={setAbierto}>
      <DialogTrigger asChild>
        <button type="button" aria-label="Enviar feedback de la beta" title="Enviar feedback de la beta"
          className={cn('inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-md px-3 text-2sm text-ink-soft transition-colors hover:bg-paper-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violeta', className)}>
          <MessageSquareHeart className="size-[18px]" aria-hidden="true" />
          <span className={compacto ? 'sr-only' : 'hidden sm:inline'}>Feedback</span>
        </button>
      </DialogTrigger>
      <DialogContent className="max-w-md gap-4">
        <span className="w-fit rounded-full bg-violeta/10 px-2.5 py-1 text-2xs font-medium text-violet-ink">Estamos en beta</span>
        <DialogTitle>Tu experiencia nos ayuda a mejorar</DialogTitle>
        <DialogDescription className="text-2sm leading-relaxed">
          Durante la beta, usás {MARCA.nombre} gratis. A cambio, te pedimos un compromiso: contanos qué falla, qué te cuesta o qué mejorarías. Cada comentario nos ayuda a construir una herramienta mejor para vos.
        </DialogDescription>
        <p className="text-2sm text-ink-soft">Si encontraste un problema, contanos en qué pantalla pasó y qué estabas intentando hacer. Una captura también ayuda.</p>
        <div className="flex flex-col gap-2">
          <Button asChild size="lg" variant="primary" className="h-auto justify-start gap-3 py-3">
            <a href={`mailto:${MARCA.soporte}?subject=${encodeURIComponent(`Feedback de la beta de ${MARCA.nombre}`)}&body=${encodeURIComponent(texto)}`}>
              <Mail className="size-4 shrink-0" aria-hidden="true" />
              <span className="text-left"><span className="block">Enviar por mail</span><span className="block text-xs font-normal opacity-80">{MARCA.soporte}</span></span>
            </a>
          </Button>
          {MARCA.whatsappVentas && (
            <Button asChild size="lg" variant="outline" className="h-11 justify-start gap-3">
              <a href={`https://wa.me/${MARCA.whatsappVentas}?text=${encodeURIComponent(texto)}`} target="_blank" rel="noopener noreferrer">
                <MessageCircle className="size-4" aria-hidden="true" /> Escribir por WhatsApp
              </a>
            </Button>
          )}
        </div>
        <p className="text-xs text-ink-soft">Gracias por ser parte desde el comienzo.</p>
      </DialogContent>
    </Dialog>
  );
}
