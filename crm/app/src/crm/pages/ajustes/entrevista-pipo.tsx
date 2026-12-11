/**
 * Laboratorio de Pipo (05/10, pedido de Maxi): dos formas nuevas de armar las
 * instrucciones del agente.
 *  - EntrevistaPipo: Pipo le pregunta al dueño de a una cosa, como en un chat,
 *    y arma las instrucciones (después se prueban arriba y se guardan).
 *  - AprenderDeCharlas: lo que Pipo sacó de cómo responde el equipo en las
 *    charlas reales. Nunca se aplica solo: el dueño lo agrega o lo descarta.
 */
import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Check, Loader2, RotateCcw, Sparkles, X } from '@/components/iconos';
import { toast } from 'sonner';
import { ajustesApi, ApiError, type AprendizajeBot, type MensajeEntrevista, type OpcionesEntrevista } from '@/lib/crm-api';
import { cn } from '@/lib/utils';
import { PipoCara } from '@/components/halyon/pipo';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';

const PRIMERA = '¡Hola! Te hago unas preguntas cortas para armar cómo responde tu agente. Arrancamos: ¿a qué se dedica tu negocio y a quién le vendés?';

export function EntrevistaPipo({ onListo }: { onListo: (instrucciones: string, opciones: OpcionesEntrevista | null) => void }) {
  const [charla, setCharla] = useState<MensajeEntrevista[]>([{ rol: 'pipo', texto: PRIMERA }]);
  const [texto, setTexto] = useState('');
  const [pensando, setPensando] = useState(false);
  const [armadas, setArmadas] = useState<{ instrucciones: string; resumen: string | null; opciones: OpcionesEntrevista | null } | null>(null);
  const fin = useRef<HTMLDivElement>(null);
  // 10/10: baja solo la caja de la charla (antes, scrollIntoView bajaba toda la página al abrir el Laboratorio)
  useEffect(() => {
    const caja = fin.current?.parentElement;
    if (caja) caja.scrollTop = caja.scrollHeight;
  }, [charla, pensando, armadas]);

  async function mandar(respuesta: string) {
    const r = respuesta.trim();
    if (!r || pensando) return;
    const nueva = [...charla, { rol: 'dueno' as const, texto: r }];
    setCharla(nueva);
    setTexto('');
    setPensando(true);
    try {
      const x = await ajustesApi.entrevista(nueva);
      if (x.listo && x.instrucciones) setArmadas({ instrucciones: x.instrucciones, resumen: x.resumen ?? null, opciones: x.opciones ?? null });
      else if (x.pregunta) setCharla([...nueva, { rol: 'pipo', texto: x.pregunta }]);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Pipo no pudo seguir. Probá de nuevo.');
      setCharla(charla);
      setTexto(r);
    } finally {
      setPensando(false);
    }
  }

  const respondidas = charla.filter((m) => m.rol === 'dueno').length;
  return (
    <div className="flex flex-col gap-3" data-entrevista-pipo>
      <div className="flex max-h-[420px] flex-col gap-2.5 overflow-y-auto rounded-xl border border-line-soft bg-paper p-3 sm:p-4">
        {charla.map((m, i) =>
          m.rol === 'pipo' ? (
            <div key={i} className="flex items-end gap-2">
              <PipoCara tamano="md" className="mb-0.5" />
              <p className="max-w-[85%] rounded-2xl rounded-bl-md bg-sheet px-3.5 py-2.5 text-sm leading-relaxed">{m.texto}</p>
            </div>
          ) : (
            <p key={i} className="max-w-[85%] self-end rounded-2xl rounded-br-md bg-[color-mix(in_oklab,var(--violet-ink)_10%,var(--sheet))] px-3.5 py-2.5 text-sm leading-relaxed">
              {m.texto}
            </p>
          ),
        )}
        {pensando && (
          <div className="flex items-end gap-2" aria-live="polite">
            <PipoCara tamano="md" className="mb-0.5" />
            <span className="inline-flex items-center gap-2 rounded-2xl rounded-bl-md bg-sheet px-3.5 py-2.5 text-sm text-ink-soft">
              <Loader2 className="size-4 animate-spin" /> {respondidas >= 3 ? 'Pensando…' : 'Escribiendo…'}
            </span>
          </div>
        )}
        {armadas && (
          <div className="flex flex-col gap-2 rounded-xl border border-line-soft bg-sheet p-3.5" data-instrucciones-armadas>
            <p className="flex items-center gap-2 text-sm font-semibold">
              <Sparkles className="size-4 text-violeta" /> Listo: armé las instrucciones
            </p>
            {armadas.resumen && <p className="text-2sm text-ink-soft">{armadas.resumen}</p>}
            <pre className="max-h-48 overflow-y-auto rounded-md bg-paper-2 px-3 py-2.5 font-[inherit] text-2sm leading-relaxed whitespace-pre-wrap text-ink-soft">{armadas.instrucciones}</pre>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => onListo(armadas.instrucciones, armadas.opciones)} data-usar-instrucciones>
                <Check /> Usar estas instrucciones
              </Button>
              <Button variant="ghost" onClick={() => setArmadas(null)}>
                Seguir contestando
              </Button>
            </div>
          </div>
        )}
        <div ref={fin} />
      </div>
      {!armadas && (
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            mandar(texto);
          }}
        >
          <Textarea
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                mandar(texto);
              }
            }}
            rows={2}
            placeholder="Contestale a Pipo…"
            aria-label="Tu respuesta"
            className="min-h-0 flex-1 resize-none"
            data-respuesta-entrevista
          />
          <Button type="submit" size="icon" disabled={!texto.trim() || pensando} aria-label="Mandar">
            <ArrowUp className="size-4" />
          </Button>
        </form>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 text-2xs text-ink-soft">
        <span>{respondidas >= 3 && !armadas ? 'Cuando quieras, escribí "listo" y armo las instrucciones con lo que tengo.' : 'Respondé como le hablarías a alguien nuevo del equipo.'}</span>
        {respondidas > 0 && (
          <button
            type="button"
            className="inline-flex items-center gap-1 font-medium hover:text-ink"
            onClick={() => {
              setCharla([{ rol: 'pipo', texto: PRIMERA }]);
              setArmadas(null);
            }}
          >
            <RotateCcw className="size-3.5" /> Empezar de nuevo
          </button>
        )}
      </div>
    </div>
  );
}

/** Lo que Pipo aprendió de las charlas del equipo: se agrega o se descarta, una por una. */
export function AprenderDeCharlas({ onAgregar }: { onAgregar: (linea: string) => void }) {
  const [a, setA] = useState<AprendizajeBot | null | undefined>(undefined);
  const [buscando, setBuscando] = useState(false);
  useEffect(() => {
    ajustesApi
      .aprendizaje()
      .then(setA)
      .catch(() => setA(null));
  }, []);
  async function buscar() {
    setBuscando(true);
    try {
      const r = await ajustesApi.aprender();
      setA(r.aprendizaje);
      toast.success(r.nuevas ? `Encontré ${r.nuevas === 1 ? 'una cosa nueva' : `${r.nuevas} cosas nuevas`} en tus charlas` : r.respuestas_leidas ? 'Leí tus charlas: no encontré nada nuevo para sumar' : 'Todavía no hay charlas respondidas por el equipo en el último mes');
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Pipo no pudo leer las charlas. Probá de nuevo.');
    } finally {
      setBuscando(false);
    }
  }
  async function marcar(id: string, estado: 'agregada' | 'descartada', texto: string) {
    try {
      setA(await ajustesApi.marcarSugerencia(id, estado));
      if (estado === 'agregada') {
        onAgregar(texto);
        toast.success('La sumé a las instrucciones de abajo. Falta guardarlas.');
      }
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  const nuevas = (a?.sugerencias ?? []).filter((s) => s.estado === 'nueva');
  return (
    <div className="flex flex-col gap-3" data-aprender-charlas>
      {a === undefined ? null : nuevas.length ? (
        <ul className="flex flex-col">
          {nuevas.map((s, i) => (
            <li key={s.id} className={cn('flex flex-col gap-2 py-3 sm:flex-row sm:items-start', i && 'border-t border-line-soft')}>
              <div className="min-w-0 flex-1">
                <p className="text-sm">{s.texto}</p>
                {s.ejemplo && <p className="mt-0.5 text-2xs text-ink-soft">De una charla: “{s.ejemplo}”</p>}
              </div>
              <div className="flex shrink-0 gap-1.5">
                <Button size="sm" variant="outline" onClick={() => marcar(s.id, 'agregada', s.texto)} data-agregar-sugerencia>
                  <Check /> Agregar
                </Button>
                <Button size="sm" variant="ghost" onClick={() => marcar(s.id, 'descartada', s.texto)} aria-label="Descartar">
                  <X />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-2sm text-ink-soft">
          {a?.cuando ? `No hay nada nuevo para revisar. La última vez leí ${a.respuestas_leidas === 1 ? 'una respuesta' : `${a.respuestas_leidas} respuestas`} del equipo.` : 'Todavía no leí tus charlas.'} Cada semana las leo solo y te aviso en Hoy si encuentro algo.
        </p>
      )}
      <div>
        <Button variant="outline" onClick={buscar} disabled={buscando} data-buscar-aprendizaje>
          {buscando ? <Loader2 className="animate-spin" /> : <Sparkles />} {buscando ? 'Leyendo tus charlas…' : 'Leer mis últimas charlas'}
        </Button>
      </div>
    </div>
  );
}
