/**
 * CV-49 · el "ajá" del primer ingreso: la persona le escribe al agente como
 * si fuera un cliente y lo ve contestar con lo que acaba de cargar (sus
 * servicios, sus horarios, su página). Usa la misma prueba que el
 * Laboratorio de Pipo (no manda nada a nadie ni guarda la charla).
 */
import { useRef, useState } from 'react';
import { Loader2, SendHorizontal } from '@/components/iconos';
import { toast } from 'sonner';
import { ajustesApi, type EstadoPrueba } from '@/lib/crm-api';
import { cn } from '@/lib/utils';
import { TextoIA } from '@/crm/components/texto-ia';

type Rubro = 'turnos' | 'clases' | 'mesas' | 'ventas' | 'inmobiliaria';

/** Lo que escribiría un cliente de verdad, según el rubro. */
const EJEMPLOS: Record<Rubro, string[]> = {
  turnos: ['Hola! ¿Tienen turno para mañana a la tarde?', '¿Cuánto sale?', '¿Dónde están?'],
  clases: ['Hola! ¿Qué clases tienen mañana?', '¿Cuánto sale el mes?', 'Quiero probar una clase'],
  mesas: ['¿Tienen mesa para 4 hoy a la noche?', '¿Hasta qué hora abren?', 'Quiero reservar para el sábado'],
  ventas: ['Hola, quería saber precios', '¿Cómo trabajan?', 'Necesito un presupuesto'],
  inmobiliaria: ['Busco un depto de 2 ambientes para alquilar', '¿Tienen casas en venta?', 'Quiero tasar mi casa'],
};

type Linea = { rol: 'cliente' | 'bot'; texto: string };

export function ProbarAgente({ negocio, rubro }: { negocio: string; rubro: Rubro }) {
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [texto, setTexto] = useState('');
  const [pensando, setPensando] = useState(false);
  const estado = useRef<EstadoPrueba | null>(null);
  const fin = useRef<HTMLDivElement>(null);

  async function mandar(mensaje: string) {
    const t = mensaje.trim();
    if (!t || pensando) return;
    const nuevas = [...lineas, { rol: 'cliente' as const, texto: t }];
    setLineas(nuevas);
    setTexto('');
    setPensando(true);
    try {
      const r = await ajustesApi.probarBot(nuevas, null, undefined, estado.current);
      estado.current = r.estado ?? null;
      setLineas((xs) => [...xs, { rol: 'bot', texto: r.respuesta || '(no contestó)' }]);
      requestAnimationFrame(() => fin.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
    } catch (err) {
      toast.error((err as Error).message);
      setLineas((xs) => xs.slice(0, -1));
      setTexto(t);
    } finally {
      setPensando(false);
    }
  }

  return (
    <>
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl leading-[1.15] font-semibold tracking-[-0.025em] text-balance">Probá tu agente</h1>
        <p className="max-w-prose text-base text-ink-soft">
          Escribile como si fueras un cliente de {negocio}. Contesta con lo que cargaste recién: tus horarios{rubro === 'turnos' || rubro === 'clases' ? ', tus servicios y tu página' : ''}. Nada de esto le llega a nadie.
        </p>
      </div>

      <div className="flex flex-col overflow-hidden rounded-xl border border-line-soft bg-sheet" data-probar-agente>
        <div className="flex max-h-[46dvh] min-h-48 flex-col gap-2 overflow-y-auto p-4" aria-live="polite">
          {lineas.length === 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-2sm text-ink-soft">Tocá una para empezar, o escribí lo tuyo:</p>
              <div className="flex flex-wrap gap-1.5">
                {EJEMPLOS[rubro].map((e) => (
                  <button
                    key={e}
                    type="button"
                    onClick={() => mandar(e)}
                    className="toque-44 rounded-full bg-paper-2 px-3 py-1.5 text-left text-2sm text-ink transition-colors hover:bg-paper-3"
                    data-ejemplo-agente
                  >
                    {e}
                  </button>
                ))}
              </div>
            </div>
          )}
          {lineas.map((l, i) => (
            <div key={i} className={cn('flex flex-col gap-0.5', l.rol === 'cliente' ? 'items-end' : 'items-start')}>
              {l.rol === 'bot' && <span className="px-1 text-2xs text-ink-soft">Tu agente</span>}
              <div
                className={cn(
                  'max-w-[85%] rounded-2xl px-3.5 py-2 text-base leading-snug',
                  l.rol === 'cliente' ? 'rounded-br-md bg-paper-3/80 text-ink' : 'rounded-bl-md border border-line-soft bg-sheet text-ink',
                )}
                data-linea-agente={l.rol}
              >
                {l.rol === 'bot' ? <TextoIA texto={l.texto} /> : l.texto}
              </div>
            </div>
          ))}
          {pensando && (
            <div className="flex items-center gap-2 px-1 text-2sm text-ink-soft" data-agente-pensando>
              <Loader2 className="size-4 animate-spin" /> Escribiendo…
            </div>
          )}
          <div ref={fin} />
        </div>
        <form
          className="flex items-end gap-2 border-t border-line-soft p-3"
          onSubmit={(e) => {
            e.preventDefault();
            mandar(texto);
          }}
        >
          <input
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Escribí como un cliente…"
            aria-label="Mensaje de prueba para el agente"
            maxLength={500}
            className="h-10 min-w-0 flex-1 rounded-md border border-line bg-paper px-3.5 text-base placeholder:text-ink-faint focus:border-line-strong focus:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30"
          />
          <button
            type="submit"
            disabled={!texto.trim() || pensando}
            aria-label="Mandar"
            className="flex size-10 shrink-0 items-center justify-center rounded-full bg-acento text-white transition-[transform,opacity] active:scale-[0.96] disabled:opacity-40"
          >
            <SendHorizontal className="size-[18px]" />
          </button>
        </form>
      </div>
      {lineas.some((l) => l.rol === 'bot') && (
        <p className="text-2sm text-ink-soft">
          ¿Querés cambiar cómo contesta? Lo ajustás cuando quieras en Configuración → Laboratorio de Pipo. Ahora, conectá tu WhatsApp para que conteste a tus clientes de verdad.
        </p>
      )}
    </>
  );
}
