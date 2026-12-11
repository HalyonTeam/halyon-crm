/**
 * Bloque 16 bis · El agente de un número (Laboratorio de Pipo → Cómo responde el
 * bot → elegir el número). Aparece solo con dos o más WhatsApp. Todo arranca
 * "igual que la general" y se cambia de a una cosa: la tarea, las
 * instrucciones, el saludo y el cierre, cuándo responde, qué herramientas usa
 * y a quién le pasa la charla.
 */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { RotateCcw } from '@/components/iconos';
import { toast } from 'sonner';
import { ajustesApi, type AjustesBot, type BotDeNumero, type CambioBotNumero, type HerramientaBot, type HorarioBot, type TareaBot } from '@/lib/crm-api';
import { DIAS, herramientasDeTareas, loPropio, tareasParaGuardar, textoHorario } from '@/crm/lib/bot-numero';
import { cn } from '@/lib/utils';
import { pastilla, selectNativo } from './estilos';
import { ElegirHora } from '@/components/halyon/fecha';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Bloque } from './piezas';

type Borrador = {
  tareas: TareaBot[] | null; // null = todo (igual que la general)
  prompt: string | null; // null = las generales
  saludo: string;
  cierre: string;
  horario: HorarioBot;
  herramientas: HerramientaBot[] | null; // null = todas las de sus tareas
  derivar: Partial<Record<TareaBot, string>>;
};

function desde(n: BotDeNumero): Borrador {
  const b = n.bot;
  return {
    tareas: b.tareas && !b.tareas.includes('todo') ? (b.tareas as TareaBot[]) : null,
    prompt: b.prompt ?? null,
    saludo: b.saludo ?? '',
    cierre: b.cierre ?? '',
    horario: b.horario ?? { modo: 'siempre' },
    herramientas: b.herramientas ?? null,
    derivar: b.derivar_a ?? {},
  };
}

function Opcion({ elegida, onElegir, children, ...resto }: { elegida: boolean; onElegir: () => void; children: React.ReactNode } & Record<`data-${string}`, string>) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={elegida}
      onClick={onElegir}
      className={pastilla(elegida)}
      {...resto}
    >
      {children}
    </button>
  );
}

function Parte({ titulo, ayuda, children }: { titulo: string; ayuda?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 border-t border-line-soft pt-4">
      <div>
        <p className="text-sm font-medium">{titulo}</p>
        {ayuda && <p className="text-2sm text-ink-soft">{ayuda}</p>}
      </div>
      {children}
    </div>
  );
}

/**
 * "Cuándo responde" (Bloque 16 bis, y desde el Bloque 17 también en la
 * configuración general): siempre, en o fuera del horario del negocio, o días
 * y horas propios. Fuera de hora el agente no contesta y la charla queda para el equipo.
 */
export function EditorHorarioBot({ valor, hayHorarioNegocio, onCambio, marca = 'numero' }: { valor: HorarioBot; hayHorarioNegocio: boolean; onCambio: (h: HorarioBot) => void; marca?: 'numero' | 'general' }) {
  return (
    <>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Cuándo responde">
        {(
          [
            ['siempre', 'Siempre'],
            ...(hayHorarioNegocio
              ? ([
                  ['fuera', 'Fuera del horario del negocio'],
                  ['dentro', 'En el horario del negocio'],
                ] as const)
              : []),
            ['propio', 'Elegir días y horas'],
          ] as const
        ).map(([m, n]) => (
          <Opcion key={m} elegida={valor.modo === m} onElegir={() => onCambio(m === 'propio' ? { modo: 'propio', dias: valor.dias ?? [1, 2, 3, 4, 5], desde: valor.desde ?? '09:00', hasta: valor.hasta ?? '18:00' } : { modo: m })} {...{ [`data-horario-${marca}`]: m }}>
            {n}
          </Opcion>
        ))}
      </div>
      {valor.modo === 'propio' && (
        <div className="flex flex-wrap items-center gap-2">
          {DIAS.map((d, i) => {
            const si = valor.dias?.includes(i) ?? false;
            return (
              <button
                key={d}
                type="button"
                aria-pressed={si}
                aria-label={d}
                onClick={() => onCambio({ ...valor, dias: si ? (valor.dias ?? []).filter((y) => y !== i) : [...(valor.dias ?? []), i].sort() })}
                className={pastilla(si, 'min-w-10')}
              >
                {d.slice(0, 2)}
              </button>
            );
          })}
          <span className="flex items-center gap-1.5 text-2sm text-ink-soft">
            de
            <ElegirHora value={valor.desde ?? '09:00'} onChange={(h) => onCambio({ ...valor, desde: h })} desde="00:00" hasta="23:30" className="w-28" aria-label="Desde" />
            a
            <ElegirHora value={valor.hasta ?? '18:00'} onChange={(h) => onCambio({ ...valor, hasta: h })} desde="00:30" hasta="23:30" className="w-28" aria-label="Hasta" />
          </span>
        </div>
      )}
    </>
  );
}

/** "Derivar a…": a quién se le asigna la charla cuando el agente la pasa a una persona, por tarea. */
export function EditorDerivar({
  equipo,
  tareas,
  nombreTarea,
  valor,
  onCambio,
  marca = 'numero',
}: {
  equipo: { id: string; nombre: string }[];
  tareas: TareaBot[];
  nombreTarea: (t: TareaBot) => string;
  valor: Partial<Record<TareaBot, string>>;
  onCambio: (v: Partial<Record<TareaBot, string>>) => void;
  marca?: 'numero' | 'general';
}) {
  if (equipo.length < 2) {
    return (
      <p className="text-2sm text-ink-soft">
        Cuando sumes gente al equipo, vas a poder elegir a quién le llega. <Link to="/crm/ajustes?seccion=equipo" className="font-medium text-ink underline underline-offset-2">Equipo y permisos</Link>
      </p>
    );
  }
  return (
    <div className="grid min-w-0 gap-3 sm:grid-cols-2">
      {tareas.map((t) => (
        <label key={t} className="flex min-w-0 flex-col gap-1.5 text-2sm font-medium">
          {tareas.length > 1 ? `Si es de ${nombreTarea(t).toLowerCase()}` : 'Se la asigna a'}
          <select
            value={valor[t] ?? ''}
            onChange={(e) => onCambio({ ...valor, [t]: e.target.value || undefined })}
            className={cn(selectNativo, 'w-full max-w-full min-w-0 font-normal')}
            {...{ [`data-derivar-${marca}`]: t }}
          >
            <option value="">Nadie en particular (como hasta ahora)</option>
            {equipo.map((m) => (
              <option key={m.id} value={m.id}>
                {m.nombre}
              </option>
            ))}
          </select>
        </label>
      ))}
    </div>
  );
}

export function BotDelNumero({ bot, numero, promptGeneral, onGuardado }: { bot: AjustesBot; numero: BotDeNumero; promptGeneral: string; onGuardado: (b: AjustesBot) => void }) {
  const [b, setB] = useState<Borrador>(() => desde(numero));
  const [guardando, setGuardando] = useState(false);
  useEffect(() => setB(desde(numero)), [numero]);

  const disponibles = bot.tareas_disponibles.map((t) => t.id);
  const nombreTarea = (t: TareaBot) => bot.tareas_disponibles.find((x) => x.id === t)?.nombre ?? t;
  const accion = disponibles.filter((t) => t !== 'atencion');
  const tareas: TareaBot[] = b.tareas ?? (accion.length ? accion : ['atencion']);
  const herramientas = herramientasDeTareas(bot.herramientas_disponibles, tareas.includes('atencion') && tareas.length === 1 ? [] : tareas);
  const prendidas = new Set(b.herramientas ?? herramientas.map((h) => h.id));
  const original = JSON.stringify(desde(numero));
  const cambio = JSON.stringify(b) !== original;
  const propio = loPropio(numero.bot, nombreTarea);

  function elegirTarea(t: TareaBot) {
    const actuales = new Set(tareas);
    if (actuales.has(t)) actuales.delete(t);
    else actuales.add(t);
    const lista = disponibles.filter((x) => actuales.has(x));
    if (!lista.length) return;
    const guardar = tareasParaGuardar(lista, disponibles);
    setB((x) => ({ ...x, tareas: guardar[0] === 'todo' ? null : (guardar as TareaBot[]) }));
  }

  async function guardar(todoGeneral = false) {
    setGuardando(true);
    try {
      const cambios: CambioBotNumero = todoGeneral
        ? { tareas: null, prompt: null, saludo: null, cierre: null, horario: null, herramientas: null, derivar_a: null }
        : {
            tareas: b.tareas,
            prompt: b.prompt?.trim() ? b.prompt : null,
            saludo: b.saludo.trim() || null,
            cierre: b.cierre.trim() || null,
            horario: b.horario.modo === 'siempre' ? null : b.horario,
            herramientas: b.herramientas,
            derivar_a: Object.values(b.derivar).some(Boolean) ? Object.fromEntries(Object.entries(b.derivar).filter(([t, v]) => v && tareas.includes(t as TareaBot))) : null,
          };
      const r = await ajustesApi.guardarBotNumero(numero.id, cambios);
      onGuardado(r);
      toast.success(todoGeneral ? `${numero.nombre} vuelve a ser igual que la general` : `Guardado el agente de ${numero.nombre}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Bloque
      titulo={`El agente de ${numero.nombre}`}
      ayuda={
        propio.length
          ? `Lo propio de este número: ${propio.join(' · ')}. Lo demás es igual que la general.`
          : 'Por ahora es igual que la general. Cambiá solo lo que este número haga distinto.'
      }
    >
      <div className="flex flex-col gap-4" data-bot-numero={numero.id}>
        <Parte titulo="Qué hace este número" ayuda="Con más de una tarea, el agente se da cuenta de qué habla cada persona y atiende un tema por vez.">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Qué hace este número">
            {bot.tareas_disponibles.map((t) => (
              <Opcion key={t.id} elegida={tareas.includes(t.id)} onElegir={() => elegirTarea(t.id)} data-tarea-numero={t.id}>
                {t.nombre}
              </Opcion>
            ))}
          </div>
          {tareas.length === 1 && tareas[0] === 'atencion' && disponibles.includes('turnos') && (
            <p className="text-2sm text-ink-soft">Responde consultas y, si le piden un turno, pasa el link para sacarlo solo: no saca turnos.</p>
          )}
        </Parte>

        <Parte titulo="Instrucciones">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Instrucciones de este número">
            <Opcion elegida={b.prompt === null} onElegir={() => setB((x) => ({ ...x, prompt: null }))} data-instrucciones-numero="general">
              Las mismas que la general
            </Opcion>
            <Opcion elegida={b.prompt !== null} onElegir={() => setB((x) => ({ ...x, prompt: x.prompt ?? promptGeneral }))} data-instrucciones-numero="propias">
              Propias de este número
            </Opcion>
          </div>
          {b.prompt !== null && (
            <Textarea value={b.prompt} onChange={(e) => setB((x) => ({ ...x, prompt: e.target.value }))} rows={10} className="font-[inherit] text-sm leading-relaxed" aria-label={`Instrucciones de ${numero.nombre}`} />
          )}
        </Parte>

        <Parte titulo="Saludo y cierre" ayuda="Vacío: el mismo que la general.">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-2sm font-medium">
              Saludo
              <Input value={b.saludo} onChange={(e) => setB((x) => ({ ...x, saludo: e.target.value }))} maxLength={300} placeholder={bot.opciones.saludo || 'El de la general'} className="font-normal" data-saludo-numero />
            </label>
            <label className="flex flex-col gap-1.5 text-2sm font-medium">
              Cierre
              <Input value={b.cierre} onChange={(e) => setB((x) => ({ ...x, cierre: e.target.value }))} maxLength={300} placeholder={bot.opciones.cierre || 'El de la general'} className="font-normal" />
            </label>
          </div>
        </Parte>

        <Parte titulo="Cuándo responde" ayuda={b.horario.modo === 'siempre' ? undefined : `Fuera de este horario el agente no contesta: la charla queda para el equipo. Ahora: ${textoHorario(b.horario).toLowerCase()}.`}>
          <EditorHorarioBot valor={b.horario} hayHorarioNegocio={bot.hay_horario_negocio} onCambio={(horario) => setB((x) => ({ ...x, horario }))} />
        </Parte>

        <Parte titulo="Qué puede hacer" ayuda="Lo destildado no lo hace: si se lo piden, deriva o pasa el link.">
          <div className="flex flex-col gap-1.5">
            {herramientas.map((h) => (
              <label key={h.id} className="flex items-center gap-2.5 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--ink)]"
                  checked={prendidas.has(h.id)}
                  onChange={(e) => {
                    const nuevas = new Set(prendidas);
                    if (e.target.checked) nuevas.add(h.id);
                    else nuevas.delete(h.id);
                    const todas = herramientas.every((x) => nuevas.has(x.id));
                    setB((x) => ({ ...x, herramientas: todas ? null : herramientas.map((y) => y.id).filter((y) => nuevas.has(y)) }));
                  }}
                  data-herramienta-numero={h.id}
                />
                {h.nombre}
              </label>
            ))}
            <label className="flex items-center gap-2.5 text-sm text-ink-soft">
              <input type="checkbox" className="size-4" checked disabled />
              Pasar la charla a una persona (siempre: es la red de seguridad)
            </label>
          </div>
        </Parte>

        <Parte titulo="Derivar a…" ayuda="Cuando el agente pasa la charla a una persona, se la asigna a quien elijas (si nadie la tenía).">
          <EditorDerivar equipo={bot.equipo} tareas={tareas} nombreTarea={nombreTarea} valor={b.derivar} onCambio={(derivar) => setB((x) => ({ ...x, derivar }))} />
        </Parte>

        <div className="flex flex-wrap items-center gap-2 border-t border-line-soft pt-4">
          <Button disabled={!cambio || guardando} onClick={() => guardar()} data-guardar-numero>
            Guardar el agente de {numero.nombre}
          </Button>
          {cambio && (
            <Button variant="ghost" onClick={() => setB(desde(numero))}>
              Descartar cambios
            </Button>
          )}
          {propio.length > 0 && !cambio && (
            <Button variant="ghost" disabled={guardando} onClick={() => guardar(true)} data-numero-general>
              <RotateCcw /> Volver a ser igual que la general
            </Button>
          )}
        </div>
      </div>
    </Bloque>
  );
}
