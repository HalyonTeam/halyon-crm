/**
 * CV-138 (referencia HeyBrisa, 11/10): la primera vez que alguien entra, una
 * tarjetita que va marcando cada parte del menú y explica para qué sirve. Se
 * puede saltar y no vuelve (una vez por persona y por dispositivo). En el
 * celular no se muestra: el menú es otro y la barra de abajo ya se explica sola.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { ArrowRight, Sparkles, X } from '@/components/iconos';
import { Button } from '@/components/ui/button';
import { PIPO } from '@/components/halyon/pipo';
import { useTextos } from '@/crm/lib/rubro';
import { useTipoNegocio } from '@/crm/lib/turnos-tipo';

interface Paso {
  /** Lo que se marca en la pantalla. */
  selector: string;
  titulo: string;
  texto: string;
}

const clave = (persona: string) => `halyon:recorrido-visto:${persona}`;
const visto = (persona: string) => {
  try {
    return localStorage.getItem(clave(persona)) === '1';
  } catch {
    return true;
  }
};

const MENU = 'aside[aria-label="Menú principal"]';
const EVENTO = 'halyon:ver-recorrido';

/** Desde el menú de la persona: vuelve a mostrar el recorrido. */
export function verRecorridoDeNuevo() {
  window.dispatchEvent(new Event(EVENTO));
}

export function Recorrido({ persona }: { persona: string }) {
  const t = useTextos();
  const { textos: deTurnos } = useTipoNegocio();
  const [paso, setPaso] = useState<number | null>(null);
  const [caja, setCaja] = useState<DOMRect | null>(null);

  // Los pasos que existen en esta empresa (según el rubro y los permisos, el menú cambia)
  const pasos = useMemo<Paso[]>(
    () => [
      { selector: `${MENU} nav a[href="/crm/hoy"]`, titulo: 'Hoy', texto: 'Arrancás el día acá: lo que espera respuesta, lo que vence y lo que te sugiere Pipo.' },
      { selector: `${MENU} nav a[href="/crm/chats"]`, titulo: 'Chats', texto: 'Todos los mensajes de WhatsApp, Instagram y Facebook en un solo lugar, con la ficha del cliente al lado.' },
      { selector: `${MENU} nav a[href="/crm/turnos"]`, titulo: deTurnos.seccion, texto: `Tus ${deTurnos.varios} del día y de la semana. Los que entran por tu página o por el agente aparecen solos.` },
      { selector: `${MENU} nav a[href="/crm/embudo"]`, titulo: 'Embudo', texto: `Cada ${t.oportunidad} en su etapa, de la primera consulta al cierre. La movés arrastrándola.` },
      { selector: `${MENU} nav a[href="/crm/contactos"]`, titulo: t.contactos, texto: `Cada ${t.contacto} con sus datos, sus charlas y su historia.` },
      { selector: `${MENU} button:has(kbd)`, titulo: 'Buscar', texto: 'Encontrá cualquier persona, charla o mail, o creá algo nuevo sin moverte. También con ⌘K.' },
      { selector: '[data-pipo-flotante]', titulo: PIPO, texto: `Preguntale lo que necesites: ${PIPO} conoce tu negocio, te resume las charlas y te propone qué contestar.` },
      { selector: `${MENU} a[href="/crm/ajustes"]`, titulo: 'Configuración', texto: 'Conectá tus canales, cargá tu horario y sumá a tu equipo cuando quieras.' },
    ],
    [deTurnos, t],
  );
  const [disponibles, setDisponibles] = useState<Paso[]>([]);

  // A pedido (menú de la persona): arranca aunque ya lo haya visto
  useEffect(() => {
    const alPedir = () => {
      // Espera a que se cierre el menú que lo pidió
      window.setTimeout(() => {
        const hay = pasos.filter((p) => document.querySelector(p.selector));
        if (hay.length < 2) return;
        setDisponibles(hay);
        setPaso(0);
      }, 250);
    };
    window.addEventListener(EVENTO, alPedir);
    return () => window.removeEventListener(EVENTO, alPedir);
  }, [pasos]);

  // Arranca solo la primera vez, en la compu, cuando no hay otra ventana abierta
  useEffect(() => {
    if (!persona || visto(persona) || window.matchMedia('(max-width: 1023px)').matches) return;
    const timer = window.setTimeout(() => {
      if (document.querySelector('[role="dialog"]')) return;
      const hay = pasos.filter((p) => document.querySelector(p.selector));
      if (hay.length < 2) return;
      setDisponibles(hay);
      setPaso(0);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [persona, pasos]);

  const actual = paso !== null ? disponibles[paso] : null;

  // Dónde está lo que se marca (y si se mueve la ventana, se vuelve a medir)
  const medir = useCallback(() => {
    if (!actual) return;
    const el = document.querySelector(actual.selector);
    setCaja(el ? el.getBoundingClientRect() : null);
  }, [actual]);
  useLayoutEffect(() => {
    medir();
    window.addEventListener('resize', medir);
    return () => window.removeEventListener('resize', medir);
  }, [medir]);

  const terminar = useCallback(() => {
    try {
      localStorage.setItem(clave(persona), '1');
    } catch {
      /* sin almacenamiento: no vuelve por ahora */
    }
    setPaso(null);
  }, [persona]);

  useEffect(() => {
    if (paso === null) return;
    const alTeclado = (e: KeyboardEvent) => e.key === 'Escape' && terminar();
    window.addEventListener('keydown', alTeclado);
    return () => window.removeEventListener('keydown', alTeclado);
  }, [paso, terminar]);

  if (paso === null || !actual || !caja) return null;
  const ultimo = paso === disponibles.length - 1;
  // La tarjeta va a la derecha de lo marcado; si no entra (Pipo, abajo a la derecha), arriba y a la izquierda
  const aLaDerecha = caja.right + 340 < window.innerWidth;
  const arriba = Math.min(Math.max(12, caja.top - 8), window.innerHeight - 200);
  const estilo = aLaDerecha ? { top: arriba, left: caja.right + 14 } : { top: Math.max(12, caja.top - 190), left: Math.max(12, caja.right - 320) };

  return (
    <div data-recorrido aria-live="polite">
      {/* El anillo sobre lo que se explica */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed z-[60] rounded-full ring-2 ring-ink/80 ring-offset-2 ring-offset-lienzo transition-all duration-200"
        style={{ top: caja.top - 2, left: caja.left - 2, width: caja.width + 4, height: caja.height + 4 }}
      />
      <section role="region" aria-label="Recorrido por la app" className="fixed z-[61] w-[310px] rounded-2xl bg-panel p-4 shadow-flotante ring-1 ring-borde-suave" style={estilo}>
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-2xs font-medium text-ink-soft">
            <Sparkles className="size-3.5" /> {paso + 1} / {disponibles.length}
          </span>
          <button type="button" onClick={terminar} aria-label="Cerrar el recorrido" className="flex size-7 items-center justify-center rounded-full text-ink-soft hover:bg-paper-2 hover:text-ink">
            <X className="size-4" />
          </button>
        </div>
        <h2 className="mt-1 text-base font-semibold">{actual.titulo}</h2>
        <p className="mt-1 text-2sm text-ink-soft">{actual.texto}</p>
        <div className="mt-3 flex items-center justify-between gap-2">
          <button type="button" onClick={terminar} className="text-2sm text-ink-soft hover:text-ink" data-saltar-recorrido>
            Saltar recorrido
          </button>
          <Button size="sm" onClick={() => (ultimo ? terminar() : setPaso(paso + 1))} data-siguiente-recorrido>
            {ultimo ? 'Listo' : 'Siguiente'} {!ultimo && <ArrowRight className="size-3.5" />}
          </Button>
        </div>
      </section>
    </div>
  );
}
