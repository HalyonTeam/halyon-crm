/**
 * ON4 (Bloque 18 A): cómo activar los avisos en el iPhone. Apple solo manda
 * avisos a las web apps agregadas a la pantalla de inicio (iOS 16.4 o más),
 * y eso se hace desde Safari. La guía muestra los pasos con los mismos
 * íconos que ve la persona en su iPhone; si abrió la página en otro
 * navegador, primero le pide pasar a Safari (con el link para copiar).
 */
import { useState } from 'react';
import { BellRing, Check, Copy, Compass, Share, SquarePlus, Smartphone } from '@/components/iconos';
import { toast } from 'sonner';
import { MARCA } from '@/lib/marca';
import { navegadorDe, versionIOS } from '@/lib/web-app';
import { Button } from '@/components/ui/button';

const UA = typeof navigator !== 'undefined' ? navigator.userAgent : '';

export interface PasoGuia {
  icono: typeof Share;
  titulo: string;
  texto: string;
}

/** Los pasos para el iPhone (se pueden probar sin navegador). */
export function pasosGuiaIphone(ua: string, nombre = MARCA.nombreCorto): PasoGuia[] {
  const enSafari = navegadorDe(ua) === 'safari';
  return [
    ...(enSafari ? [] : [{ icono: Compass, titulo: 'Abrí esta página en Safari', texto: 'En el iPhone, la app se agrega a la pantalla de inicio desde Safari. Copiá el link y pegalo en Safari.' }]),
    { icono: Share, titulo: 'Tocá Compartir', texto: 'Es el cuadrado con la flecha para arriba, en la barra de abajo de Safari (o arriba, según el iPhone).' },
    { icono: SquarePlus, titulo: 'Elegí "Agregar a inicio"', texto: 'Bajá en la lista hasta encontrarlo y tocá "Agregar".' },
    { icono: Smartphone, titulo: `Abrí ${nombre} desde el ícono nuevo`, texto: 'Queda en tu pantalla de inicio como una app más. Entrá con tu cuenta, como siempre.' },
    { icono: BellRing, titulo: 'Tocá "Activar avisos" y después "Permitir"', texto: 'Está en Configuración → Notificaciones. Listo: te llegan aunque la app esté cerrada.' },
  ];
}

export function GuiaAvisosIphone({ avisosListos = true, compacta = false }: { avisosListos?: boolean; compacta?: boolean }) {
  const [copiado, setCopiado] = useState(false);
  const pasos = pasosGuiaIphone(UA);
  const v = versionIOS(UA);
  return (
    <div className="flex flex-col gap-3" data-guia-iphone>
      {!compacta && (
        <p className="text-2sm text-ink-soft">
          Apple solo manda avisos a las apps que están en la pantalla de inicio{v ? ` (tu iPhone tiene iOS ${v[0]}.${v[1]})` : ''}. Son pocos pasos:
        </p>
      )}
      <ol className="flex flex-col divide-y divide-line-soft rounded-xl border border-line-soft bg-sheet">
        {pasos.map((p, i) => (
          <li key={p.titulo} className="flex items-start gap-3 px-3.5 py-3" data-paso-guia={i + 1}>
            <span className="relative flex size-9 shrink-0 items-center justify-center rounded-md bg-paper-2 text-ink">
              <p.icono className="size-[18px]" strokeWidth={1.9} />
              <span className="absolute -top-1.5 -left-1.5 flex size-4.5 items-center justify-center rounded-full bg-ink text-[10px] font-semibold text-paper tabular-nums">{i + 1}</span>
            </span>
            <span className="min-w-0">
              <span className="block text-[14px] leading-5 font-medium">{p.titulo}</span>
              <span className="block text-2sm text-ink-soft">{p.texto}</span>
            </span>
          </li>
        ))}
      </ol>
      {navegadorDe(UA) !== 'safari' && (
        <Button
          variant="outline"
          className="self-start"
          onClick={() => {
            navigator.clipboard
              ?.writeText(window.location.href)
              .then(() => {
                setCopiado(true);
                toast.success('Link copiado: pegalo en Safari');
              })
              .catch(() => toast.error('No se pudo copiar. Copiá la dirección de arriba.'));
          }}
        >
          {copiado ? <Check className="size-4" /> : <Copy className="size-4" />} {copiado ? 'Copiado' : 'Copiar el link para Safari'}
        </Button>
      )}
      {!avisosListos && (
        <p className="rounded-md bg-paper-2 px-3 py-2.5 text-2sm text-ink-soft" data-avisos-sin-activar>
          Los avisos al celular todavía no están activos en {MARCA.nombreCorto}. Podés agregar la app igual: cuando se activen, vas a ver el botón "Activar avisos" en Notificaciones.
        </p>
      )}
    </div>
  );
}
