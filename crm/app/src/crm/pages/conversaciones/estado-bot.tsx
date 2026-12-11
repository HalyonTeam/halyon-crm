/**
 * CV-09: arriba de los mensajes, una línea corta con lo que pasa con el agente en
 * esta charla (lo calcula la API con las mismas reglas que usa el agente, sin
 * gastar IA). Con el botón que corresponda, solo si quien mira tiene permiso:
 * "Prenderlo" (dueño o administrador), "Que vuelva a responder" o "Que vuelva
 * a responder ya" (quien puede escribir en la charla).
 *
 * Se pide al abrir la charla, cuando llega o sale un mensaje, cuando cambia la
 * pausa o la derivación y cuando se cumple la hora de "Callado hasta…".
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { conversacionesApi, type AccionBot, type EstadoBot } from '@/lib/crm-api';
import { cn } from '@/lib/utils';
import { admite } from '@/crm/lib/canales';
import { Switch } from '@/components/ui/switch';

/** Cómo se ve cada estado: bien (responde), aviso (callado, fuera de horario, derivada) o apagado. */
export function tonoEstadoBot(estado: EstadoBot['estado']): 'bien' | 'aviso' | 'apagado' {
  if (estado === 'responde') return 'bien';
  if (estado === 'callado' || estado === 'fuera_de_horario' || estado === 'derivada') return 'aviso';
  return 'apagado';
}

/**
 * ¿Hay que avisar antes de responder como el negocio? Sí, si el agente iba a
 * contestar en esta charla (o ya estaba callado por otra respuesta): lo que
 * manda el negocio lo calla 30 minutos.
 */
export function avisarAntesDeResponder(bot: EstadoBot | null): boolean {
  return !!bot?.prendido && (bot.estado === 'responde' || bot.estado === 'fuera_de_horario' || bot.estado === 'callado');
}

/**
 * A18: el agente se dice con un solo estado, el de la API. El interruptor de la
 * charla (en la cabecera y en el panel) solo aparece si el agente está prendido
 * en el número; si no, la línea de estado dice que está apagado y ofrece prenderlo.
 */
export function conInterruptorDeAgente(canal: string | null | undefined, bot: EstadoBot | null): boolean {
  // 05/10: también Instagram y Facebook (los canales donde atiende el agente)
  return admite(canal, 'bot') && !!bot?.prendido;
}

/** A18: si el agente responde en esta charla: la pausa o pasarla al equipo lo frenan (el mismo valor en la cabecera y en el panel). */
export function agenteEnLaCharla(conv: { bot_pausado?: boolean | null; derivada?: boolean | null }): boolean {
  return !(conv.bot_pausado || conv.derivada);
}

/** Lo que se guarda al mover el interruptor: prenderlo también destraba una charla pasada al equipo. */
export function cambioDeAgente(prender: boolean): { bot_pausado: boolean; derivada?: boolean } {
  return prender ? { bot_pausado: false, derivada: false } : { bot_pausado: true };
}

export const AVISO_RESPONDER_NEGOCIO = 'Esto lo manda el negocio: el agente se va a quedar callado 30 minutos en esta charla. ¿Mandarlo igual?';

/** El estado del agente de una charla. `clave` cambia cuando hay que volver a pedirlo. */
export function useEstadoBot(convId: string, clave: string) {
  const [bot, setBot] = useState<EstadoBot | null>(null);
  const actual = useRef(convId);
  const cargar = useCallback(async () => {
    const id = convId;
    try {
      const b = await conversacionesApi.estadoBot(id);
      if (actual.current === id) setBot(b);
    } catch {
      /* si falla, la línea no se muestra; se reintenta con el próximo mensaje */
    }
  }, [convId]);

  useEffect(() => {
    actual.current = convId;
    setBot(null);
  }, [convId]);

  useEffect(() => {
    void cargar();
  }, [cargar, clave]);

  // "Callado hasta las 15:40" o "vuelve a las 9": a esa hora se vuelve a pedir
  useEffect(() => {
    if (!bot?.hasta) return;
    const falta = new Date(bot.hasta).getTime() - Date.now() + 1500;
    if (falta <= 0 || falta > 6 * 3_600_000) return;
    const t = setTimeout(() => void cargar(), falta);
    return () => clearTimeout(t);
  }, [bot?.hasta, cargar]);

  const hacer = useCallback(
    async (accion: AccionBot) => {
      const id = convId;
      const b = await conversacionesApi.accionBot(id, accion);
      if (actual.current === id) setBot(b);
      return b;
    },
    [convId],
  );

  return { bot, recargar: cargar, hacer };
}

const MENSAJE_OK: Record<AccionBot, string> = {
  prender: 'Listo: el agente quedó prendido en este número',
  reanudar: 'El agente vuelve a responder en esta charla',
  reanudar_ya: 'El agente vuelve a responder ya: contesta el próximo mensaje del cliente',
};

/**
 * CV-86 (Maxi, 04/10: "dos franjas que repiten lo mismo"): una sola línea corta
 * debajo de la cabecera con por dónde entró (si hay varios números del mismo
 * canal), qué pasa con el agente y un solo control: la acción que corresponda
 * ("Prenderlo", "Que vuelva a responder"…) o, si no hay ninguna, el interruptor
 * del agente en esta charla (antes estaba en la cabecera y en el panel).
 */
export function LineaCharla({
  porDonde,
  bot,
  onAccion,
  interruptor,
}: {
  porDonde: { numero: string; tema: string | null } | null;
  bot: EstadoBot | null;
  onAccion: (a: AccionBot) => Promise<unknown>;
  /** El agente en esta charla (solo si está prendido en el número y quien mira puede cambiarlo). */
  interruptor?: { activo: boolean; onCambiar: (v: boolean) => void } | null;
}) {
  const [ocupado, setOcupado] = useState(false);
  // La charla pasada al equipo se avisa aparte (con "La tomo yo")
  const conBot = bot && bot.estado !== 'derivada' ? bot : null;
  if (!porDonde && !conBot) return null;
  const tono = conBot ? tonoEstadoBot(conBot.estado) : null;
  async function tocar() {
    if (!conBot?.accion || ocupado) return;
    setOcupado(true);
    try {
      await onAccion(conBot.accion.id);
      toast.success(MENSAJE_OK[conBot.accion.id]);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setOcupado(false);
    }
  }
  return (
    <div className="flex min-h-9 min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line-soft bg-sheet px-3 py-1.5 text-2sm text-ink-soft sm:px-4" data-linea-charla>
      <p className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5">
        {porDonde && (
          <span className="inline-flex min-w-0 items-center gap-1" data-por-donde>
            <span className="truncate">
              Entró por <span className="font-medium text-ink">{porDonde.numero}</span>
              {porDonde.tema && <span data-por-donde-tema> · {porDonde.tema}</span>}
            </span>
          </span>
        )}
        {conBot && (
          <span data-bot-estado={conBot.estado} role="status" className={cn('inline-flex min-w-0 items-center gap-1.5', tono === 'aviso' && 'text-ambar')}>
            <span aria-hidden="true" className={cn('size-1.5 shrink-0 rounded-full', tono === 'bien' ? 'bg-verde' : tono === 'aviso' ? 'bg-ambar' : 'bg-ink-faint')} />
            {conBot.texto}
          </span>
        )}
      </p>
      {conBot?.accion ? (
        <button
          type="button"
          onClick={tocar}
          disabled={ocupado}
          data-bot-accion={conBot.accion.id}
          className="shrink-0 text-2sm font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink disabled:opacity-60"
        >
          {ocupado ? 'Un momento…' : conBot.accion.texto}
        </button>
      ) : (
        interruptor && (
          <label className="inline-flex shrink-0 cursor-pointer items-center gap-2 text-2sm font-medium text-ink">
            Agente
            <Switch checked={interruptor.activo} onCheckedChange={interruptor.onCambiar} aria-label="El agente responde en esta charla" data-agente-charla />
          </label>
        )
      )}
    </div>
  );
}
