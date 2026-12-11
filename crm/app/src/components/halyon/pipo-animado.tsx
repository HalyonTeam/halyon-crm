/**
 * Pipo con movimiento (CV-75, CV-151): el Pipo oficial del kit web (con
 * bracitos) saludando, en loop de 8 s, como video transparente, liviano y
 * diferido.
 *
 * - Primero se ve la imagen quieta (es el primer cuadro del video, así que el
 *   cambio no se nota). El video se pide recién cuando la página terminó de
 *   cargar y el navegador está libre: no le roba nada a la carga.
 * - Safari y el iPhone muestran la transparencia solo en HEVC (.mov); Chrome,
 *   Edge y Firefox, en WebM VP9 (Chrome en la Mac reproduce HEVC, pero sin
 *   transparencia: por eso no alcanza con poner los <source> en orden).
 * - Se pausa cuando no está a la vista o la pestaña está oculta, así no suma
 *   trabajo en segundo plano. Con "reducir movimiento", "ahorro de datos" o
 *   en compus y celulares con poca memoria o pocos núcleos, solo la imagen
 *   quieta.
 *
 * Archivos en public/pipo/ (salen de crm/dev/pipo-kit.sh):
 *   grande: pipo-512.{webp,webm,mov} · chico: pipo-192.{webp,webm,mov}
 *
 * CV-109: los gestos (saluda, señala, se señala, da el OK) salen de los videos
 * del kit, recortados desde que Pipo está parado (así el loop no se nota), de
 * 320 px: public/pipo/gesto-<gesto>.{webm,mov}.
 */
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

export type VariantePipo = 'grande' | 'chico';
const LADO: Record<VariantePipo, number> = { grande: 512, chico: 192 };

export type FormatoPipo = 'mov' | 'webm';

export type GestoPipo = 'saluda' | 'senala' | 'se-senala' | 'da-el-ok';

/**
 * Qué video puede mostrar este navegador con el fondo transparente, o null
 * (entonces queda la imagen quieta). `vendor` es navigator.vendor: "Apple…"
 * en Safari y en todos los navegadores del iPhone (todos usan WebKit).
 */
export function elegirFormatoPipo(vendor: string, puede: (tipo: string) => string, { iphone = false }: { iphone?: boolean } = {}): FormatoPipo | null {
  // 12/10 (Maxi, en producción): en el iPhone y el iPad el video con transparencia se ve con un
  // recuadro blanco alrededor de Pipo. Ahí queda la imagen quieta (transparente de verdad).
  if (iphone) return null;
  if (/apple/i.test(vendor)) return puede('video/mp4; codecs="hvc1"') ? 'mov' : null;
  return puede('video/webm; codecs="vp9"') ? 'webm' : null;
}

/**
 * CV-151: un equipo con poca memoria (menos de 4 GB) o pocos núcleos (menos
 * de 4) no reproduce videos de Pipo. Solo se mira donde el navegador da la
 * memoria (Chrome, Edge, Android): Safari y Firefox no la dan y achican el
 * número de núcleos por privacidad, así que ahí cuenta como que alcanza.
 */
export function equipoLimitado(memoriaGB: number | undefined, nucleos: number | undefined) {
  if (memoriaGB === undefined) return false;
  return memoriaGB < 4 || (nucleos !== undefined && nucleos > 0 && nucleos < 4);
}

/** iPhone, iPad o iPod (el iPad nuevo dice que es una Mac, pero tiene pantalla táctil). */
export function esIphoneOIpad(ua = navigator.userAgent ?? '', plataforma = navigator.platform ?? '', toques = navigator.maxTouchPoints ?? 0) {
  return /iPhone|iPad|iPod/.test(ua) || (plataforma === 'MacIntel' && toques > 1);
}

/** Si conviene dejar a Pipo quieto: menos movimiento, ahorro de datos o un equipo limitado. */
function mejorQuieto() {
  try {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return true;
    const nav = navigator as Navigator & { connection?: { saveData?: boolean }; deviceMemory?: number };
    if (equipoLimitado(nav.deviceMemory, nav.hardwareConcurrency)) return true;
    return !!nav.connection?.saveData;
  } catch {
    return false;
  }
}

/** Corre `fn` cuando la página ya cargó y el navegador está libre. Devuelve cómo cancelarlo. */
function cuandoEsteLibre(fn: () => void, demora: number) {
  let idle: number | null = null;
  let reloj: number | null = null;
  const pedir = () => {
    reloj = window.setTimeout(() => {
      if ('requestIdleCallback' in window) idle = window.requestIdleCallback(fn, { timeout: 2000 });
      else fn();
    }, demora);
  };
  if (document.readyState === 'complete') pedir();
  else window.addEventListener('load', pedir, { once: true });
  return () => {
    window.removeEventListener('load', pedir);
    if (reloj !== null) window.clearTimeout(reloj);
    if (idle !== null && 'cancelIdleCallback' in window) window.cancelIdleCallback(idle);
  };
}

export function PipoAnimado({
  variante = 'grande',
  animar = true,
  demora = 0,
  gesto,
  className,
}: {
  variante?: VariantePipo;
  /** false: solo la imagen quieta (por ejemplo, en lugares chicos que se ven siempre). */
  animar?: boolean;
  /** Milisegundos extra antes de pedir el video, después de la carga. */
  demora?: number;
  /** CV-109: un gesto en vez de la animación de siempre (la imagen quieta es la misma). */
  gesto?: GestoPipo;
  className?: string;
}) {
  const lado = LADO[variante];
  const caja = useRef<HTMLSpanElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [andando, setAndando] = useState(false);

  // Elegir el formato y pedir el video sin demorar la carga, y recién cuando
  // Pipo está a la vista (si está oculto, por ejemplo el del celular en la
  // compu, el video no se baja nunca)
  useEffect(() => {
    const c = caja.current;
    if (!animar || !c || mejorQuieto() || typeof IntersectionObserver === 'undefined') return;
    const prueba = document.createElement('video');
    const formato = elegirFormatoPipo(navigator.vendor ?? '', (t) => prueba.canPlayType(t), { iphone: esIphoneOIpad() });
    if (!formato) return;
    const pendiente: { cancelar?: () => void } = {};
    const io = new IntersectionObserver(([e]) => {
      if (!e?.isIntersecting) return;
      io.disconnect();
      pendiente.cancelar = cuandoEsteLibre(() => setSrc(gesto ? `/pipo/gesto-${gesto}.${formato}` : `/pipo/pipo-${lado}.${formato}`), demora);
    });
    io.observe(c);
    return () => {
      io.disconnect();
      pendiente.cancelar?.();
    };
  }, [animar, lado, demora, gesto]);

  // Si la persona activa "reducir movimiento" con la pantalla abierta, se queda quieto
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    const cambio = () => {
      if (mq.matches) {
        setSrc(null);
        setAndando(false);
      }
    };
    mq.addEventListener?.('change', cambio);
    return () => mq.removeEventListener?.('change', cambio);
  }, []);

  // Solo se reproduce a la vista y con la pestaña visible
  useEffect(() => {
    const v = video.current;
    const c = caja.current;
    if (!src || !v || !c || typeof IntersectionObserver === 'undefined') return;
    // Sin sonido de verdad (la propiedad, no solo el atributo): si no, Safari no lo deja arrancar solo
    v.muted = true;
    let aLaVista = false;
    const actualizar = () => {
      if (aLaVista && document.visibilityState === 'visible') v.play().catch(() => {});
      else v.pause();
    };
    const io = new IntersectionObserver(([e]) => {
      aLaVista = !!e?.isIntersecting;
      actualizar();
    });
    io.observe(c);
    document.addEventListener('visibilitychange', actualizar);
    return () => {
      io.disconnect();
      document.removeEventListener('visibilitychange', actualizar);
      v.pause();
    };
  }, [src]);

  return (
    <span ref={caja} aria-hidden="true" data-pipo-animado={variante} className={cn('relative inline-block shrink-0 select-none', className)}>
      <img
        src={`/pipo/pipo-${lado}.webp`}
        alt=""
        width={lado}
        height={lado}
        loading="lazy"
        decoding="async"
        draggable={false}
        className={cn('block size-full transition-opacity duration-200 ease-out', andando && 'opacity-0')}
      />
      {src && (
        <video
          ref={video}
          src={src}
          muted
          loop
          playsInline
          preload="auto"
          disablePictureInPicture
          disableRemotePlayback
          tabIndex={-1}
          onPlaying={() => setAndando(true)}
          // Maxi (11/10): si el video se frena o se queda esperando, vuelve la imagen quieta (antes podía quedar vacío)
          onPause={() => setAndando(false)}
          onWaiting={() => setAndando(false)}
          onEmptied={() => setAndando(false)}
          className={cn('pointer-events-none absolute inset-0 size-full opacity-0 transition-opacity duration-200 ease-out', andando && 'opacity-100')}
        />
      )}
    </span>
  );
}
