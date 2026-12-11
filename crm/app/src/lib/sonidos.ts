/**
 * Maxi (12/10): que se escuche cuando llega un pedido, con un sonido propio,
 * y en la cocina otro para la comanda. Se arman con el navegador (sin
 * archivos): suenan iguales en todos lados. En el celular el navegador solo
 * deja sonar después de que la persona tocó algo en la pantalla.
 *
 * Cada aparato elige si suena (se guarda en ese navegador).
 */
export type Sonido = 'pedido' | 'comanda';

const CLAVE: Record<Sonido, string> = { pedido: 'halyon:sonido-pedidos', comanda: 'cocina:sonido' };

let ctx: AudioContext | null = null;
function audio() {
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  ctx ??= new Ctx();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

/** Una nota con ataque corto y caída suave (como una campanita). */
function nota(c: AudioContext, frecuencia: number, desde: number, dura: number, volumen: number, tipo: OscillatorType = 'sine') {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = tipo;
  o.frequency.setValueAtTime(frecuencia, c.currentTime + desde);
  g.gain.setValueAtTime(0.0001, c.currentTime + desde);
  g.gain.exponentialRampToValueAtTime(volumen, c.currentTime + desde + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + desde + dura);
  o.connect(g).connect(c.destination);
  o.start(c.currentTime + desde);
  o.stop(c.currentTime + desde + dura + 0.05);
}

/** ¿Este aparato tiene el sonido prendido? (prendido si nunca se tocó) */
export function sonidoPrendido(s: Sonido): boolean {
  try {
    return localStorage.getItem(CLAVE[s]) !== '0';
  } catch {
    return true;
  }
}

export function prenderSonido(s: Sonido, v: boolean) {
  try {
    localStorage.setItem(CLAVE[s], v ? '1' : '0');
  } catch {
    /* sin guardar: queda como estaba */
  }
}

/**
 * Suena (si está prendido, o siempre con `aunqueEsteApagado`, para "Probar").
 * - pedido: cuatro notas que suben (do, mi, sol, do), dos veces: "llegó algo
 *   bueno". CV-204: más fuerte y más largo (casi 2 s) para que se note en un
 *   local con ruido.
 * - comanda: tres golpes de campana de mostrador, con su brillo.
 */
export function sonar(s: Sonido, { aunqueEsteApagado = false } = {}) {
  if (!aunqueEsteApagado && !sonidoPrendido(s)) return;
  try {
    const c = audio();
    if (!c) return;
    if (s === 'pedido') {
      for (const vuelta of [0, 0.85]) {
        [1046.5, 1318.5, 1568, 2093].forEach((f, i) => {
          nota(c, f, vuelta + i * 0.12, 0.7, 0.32, 'triangle');
          // Una octava abajo, suave: le da cuerpo y se escucha mejor en parlantes chicos
          nota(c, f / 2, vuelta + i * 0.12, 0.5, 0.12, 'sine');
        });
      }
    } else {
      for (const t of [0, 0.38, 0.76]) {
        nota(c, 2093, t, 1.3, 0.28);
        nota(c, 3140, t, 0.7, 0.09);
        nota(c, 5274, t, 0.3, 0.04);
      }
    }
  } catch {
    /* sin sonido */
  }
}
