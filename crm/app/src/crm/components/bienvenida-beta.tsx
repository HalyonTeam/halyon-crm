/**
 * CV-108 · La bienvenida a la beta (pedido de Maxi del 08/10). Una ventana
 * que el dueño ve una sola vez (por persona, lo guarda la API), la primera
 * vez que entra al CRM con todo listo y mientras la beta esté abierta. La API
 * decide si le toca (workspace.bienvenida_beta): dueño, plan Beta, beta y
 * feedback prendidos, sin demos ni Halyon como soporte.
 *
 * El texto no promete nada que no esté asegurado: ni fechas, ni precios, ni
 * funciones. El beneficio al contratar no va: todavía no está decidido.
 */
import { useState } from 'react';
import { Mail, MessageSquareHeart } from '@/components/iconos';
import { bienvenidaBetaApi } from '@/lib/crm-api';
import { MARCA } from '@/lib/marca';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { PipoAnimado } from '@/components/halyon/pipo-animado';

/** El texto, en un solo lugar (lo usa la ventana y la prueba). */
export const TEXTO_BIENVENIDA_BETA = {
  etiqueta: 'Estás en la beta',
  titulo: `Gracias por sumarte a la beta de ${MARCA.nombre}`,
  parrafos: [
    `Sos de las primeras personas en usar ${MARCA.nombre}, y eso para nosotros vale mucho.`,
    'Mientras dure la beta tenés todo abierto y gratis, sin tarjeta.',
    'Como es una beta, puede haber cosas que cambien o que no anden como esperás. Si algo falla, te cuesta o se te ocurre una mejora, contanos con el botón Feedback de arriba: cada comentario nos ayuda a mejorar.',
  ],
  ayuda: `Y si necesitás una mano, escribinos a ${MARCA.soporte}. Estamos para ayudarte.`,
  boton: 'Empezar',
} as const;

export function BienvenidaBeta({ onCerrada, vistaPrevia = false }: { onCerrada?: () => void; vistaPrevia?: boolean }) {
  const [abierta, setAbierta] = useState(true);
  const t = TEXTO_BIENVENIDA_BETA;

  function cerrar() {
    setAbierta(false);
    // Una sola vez: se marca al cerrarla (si falla, la próxima vez vuelve a salir, no pasa nada)
    if (!vistaPrevia) void bienvenidaBetaApi.vista().catch(() => {});
    onCerrada?.();
  }

  return (
    <Dialog open={abierta} onOpenChange={(v) => !v && cerrar()}>
      <DialogContent className="max-w-[460px] gap-0 p-0 sm:p-0" data-bienvenida-beta>
        <div className="flex flex-col gap-5 px-6 pt-7 pb-6 sm:px-8 sm:pt-8">
          <div className="listo-entra flex items-center gap-3">
            <PipoAnimado variante="chico" className="-ms-1 size-14 shrink-0" />
            <span className="rounded-full bg-acento-suave px-2.5 py-1 text-2xs font-medium text-violet-ink">{t.etiqueta}</span>
          </div>
          <div className="listo-entra flex flex-col gap-3" style={{ '--retraso': '60ms' } as React.CSSProperties}>
            <DialogTitle className="text-xl leading-[1.2] font-semibold tracking-[-0.02em] text-balance">{t.titulo}</DialogTitle>
            <DialogDescription asChild>
              <div className="flex flex-col gap-3 text-base leading-relaxed text-ink-soft">
                {t.parrafos.map((p) => (
                  <p key={p}>{p}</p>
                ))}
              </div>
            </DialogDescription>
          </div>
          <ul className="listo-entra flex flex-col gap-2.5 border-t border-line-soft pt-4 text-2sm text-ink-soft" style={{ '--retraso': '120ms' } as React.CSSProperties}>
            <li className="flex items-start gap-2.5">
              <MessageSquareHeart className="mt-0.5 size-4 shrink-0 text-violeta" aria-hidden="true" />
              <span>El botón Feedback está arriba a la derecha: te deja escribirnos por mail o por WhatsApp.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <Mail className="mt-0.5 size-4 shrink-0 text-violeta" aria-hidden="true" />
              <span>{t.ayuda}</span>
            </li>
          </ul>
          <Button size="lg" onClick={cerrar} className="listo-entra mt-1 w-full sm:w-auto sm:self-end" style={{ '--retraso': '160ms' } as React.CSSProperties} data-bienvenida-beta-cerrar>
            {t.boton}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
