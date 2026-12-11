/**
 * Pipo dentro del Super Admin (CV-74): Maxi le pregunta en lenguaje natural
 * cómo viene Halyon ("¿Cómo venimos este mes?", "¿Qué problemas hay?",
 * "¿Cuánto gastamos en IA y quién?") y Pipo contesta con números concretos.
 * Es de solo lectura: mira, no cambia nada. Cuando nombra una empresa, la
 * respuesta trae su link a /super/empresas/:id.
 *
 * Uso: <PreguntarleAPipo /> pone el botón (la pastilla de Pipo) y abre la
 * hoja lateral. Se puede abrir desde afuera con `abierto` y `onAbiertoChange`.
 * La charla queda mientras la pestaña esté abierta (al cerrar y abrir la hoja).
 */
import { Fragment, useEffect, useRef, useState } from 'react';
import { Building2, RotateCcw, SendHorizontal, X } from '@/components/iconos';
import { Link } from 'react-router-dom';
import { ApiError, apiFetch } from '@/lib/crm-api';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { CLASE_PASTILLA_PIPO, PIPO, PipoCara } from '@/components/halyon/pipo';
import { Chip } from '@/components/halyon/piezas';
import { MARCA } from '@/lib/marca';

// ─── Tipos de la API (POST /api/super/preguntar) ─────────────────────────────

export interface EmpresaNombrada {
  id: string;
  nombre: string;
  link: string;
}

export interface RespuestaPipoSuper {
  ok: boolean;
  texto: string;
  /** Las empresas que nombra la respuesta, con su id (para los links). */
  empresas: EmpresaNombrada[];
  /** Qué consultas hizo (resumen_general, gasto_ia…). */
  consultas: string[];
  simulado?: boolean;
}

export interface MensajePipoSuper {
  rol: 'usuario' | 'pipo';
  texto: string;
  empresas?: EmpresaNombrada[];
  error?: boolean;
}

export const preguntarAPipoSuperApi = (pregunta: string, historial: { rol: 'usuario' | 'pipo'; texto: string }[]) =>
  apiFetch<RespuestaPipoSuper>('/api/super/preguntar', { method: 'POST', body: JSON.stringify({ pregunta, historial }) });

export const SUGERENCIAS_PIPO_SUPER = ['¿Cómo venimos este mes?', '¿Qué problemas hay?', '¿Cuánto gastamos en IA y quién?', '¿Qué altas esperan?', '¿Anda todo bien con el sistema?'];

// La charla queda en memoria mientras la pestaña esté abierta
let memoria: MensajePipoSuper[] = [];

// ─── Texto de Pipo: negritas, viñetas y links (sin HTML) ─────────────────────

const PARTES = /(\*\*[^*]+\*\*|\[[^\]]+\]\((?:\/|https:\/\/)[^)\s]+\))/g;

function Linea({ texto, onIr }: { texto: string; onIr: () => void }) {
  return (
    <>
      {texto.split(PARTES).map((p, i) => {
        if (p.startsWith('**') && p.endsWith('**')) {
          return (
            <strong key={i} className="font-semibold">
              {p.slice(2, -2)}
            </strong>
          );
        }
        const md = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(p);
        if (!md) return <Fragment key={i}>{p}</Fragment>;
        const clase = 'font-medium text-violeta underline decoration-violeta/40 underline-offset-2 hover:decoration-violeta';
        return md[2].startsWith('/') ? (
          <Link key={i} to={md[2]} onClick={onIr} className={clase}>
            {md[1]}
          </Link>
        ) : (
          <a key={i} href={md[2]} target="_blank" rel="noopener noreferrer" className={clase}>
            {md[1]}
          </a>
        );
      })}
    </>
  );
}

function TextoDePipo({ texto, onIr }: { texto: string; onIr: () => void }) {
  const lineas = texto.split('\n').filter((l, i, a) => l.trim() || (i > 0 && a[i - 1].trim()));
  return (
    <div className="space-y-1">
      {lineas.map((l, i) => {
        const vineta = /^\s*[-•]\s+/.exec(l);
        if (vineta) {
          return (
            <p key={i} className="flex gap-2 ps-1">
              <span aria-hidden="true" className="text-ink-faint">
                •
              </span>
              <span className="min-w-0">
                <Linea texto={l.slice(vineta[0].length)} onIr={onIr} />
              </span>
            </p>
          );
        }
        return l.trim() ? (
          <p key={i}>
            <Linea texto={l} onIr={onIr} />
          </p>
        ) : (
          <div key={i} className="h-1" />
        );
      })}
    </div>
  );
}

// ─── El panel ────────────────────────────────────────────────────────────────

export interface PreguntarleAPipoProps {
  /** Texto del botón (por defecto "Preguntale a Pipo"). */
  etiqueta?: string;
  /** Clases extra para el botón. */
  className?: string;
  /** Para abrirlo o cerrarlo desde afuera (opcional). */
  abierto?: boolean;
  onAbiertoChange?: (abierto: boolean) => void;
}

export function PreguntarleAPipo({ etiqueta = `Preguntale a ${PIPO}`, className, abierto: abiertoAfuera, onAbiertoChange }: PreguntarleAPipoProps) {
  const [abiertoPropio, setAbiertoPropio] = useState(false);
  const abierto = abiertoAfuera ?? abiertoPropio;
  const setAbierto = (v: boolean) => {
    setAbiertoPropio(v);
    onAbiertoChange?.(v);
  };
  const [mensajes, setMensajes] = useState<MensajePipoSuper[]>(memoria);
  const [entrada, setEntrada] = useState('');
  const [pensando, setPensando] = useState(false);
  const fin = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    memoria = mensajes;
    fin.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
  }, [mensajes, pensando]);

  // El cuadro crece con el texto (hasta 5 renglones)
  useEffect(() => {
    const a = area.current;
    if (!a) return;
    a.style.height = 'auto';
    a.style.height = `${Math.min(a.scrollHeight, 132)}px`;
  }, [entrada]);

  const preguntar = async (texto: string) => {
    const pregunta = texto.trim();
    if (!pregunta || pensando) return;
    const historial = mensajes.filter((m) => !m.error).map((m) => ({ rol: m.rol, texto: m.texto }));
    setMensajes((ms) => [...ms, { rol: 'usuario', texto: pregunta }]);
    setEntrada('');
    setPensando(true);
    try {
      const r = await preguntarAPipoSuperApi(pregunta, historial);
      setMensajes((ms) => [...ms, { rol: 'pipo', texto: r.texto, empresas: r.empresas }]);
    } catch (err) {
      const motivo = err instanceof ApiError ? err.message : 'No me pude conectar. Probá de nuevo en un momento.';
      setMensajes((ms) => [...ms, { rol: 'pipo', texto: motivo, error: true }]);
    } finally {
      setPensando(false);
    }
  };

  const cerrar = () => setAbierto(false);

  return (
    <>
      <button type="button" onClick={() => setAbierto(true)} className={cn(CLASE_PASTILLA_PIPO, className)} data-pipo-super>
        <PipoCara tamano="sm" />
        {etiqueta}
      </button>

      <Sheet open={abierto} onOpenChange={setAbierto}>
        <SheetContent side="right" close={false} className="flex w-full flex-col gap-0 p-0 sm:max-w-[440px]">
          <SheetTitle className="sr-only">Preguntale a {PIPO}</SheetTitle>
          <SheetDescription className="sr-only">Preguntas sobre cómo viene {MARCA.nombre}: empresas, problemas, altas, gasto de IA y salud del sistema. Solo mira, no cambia nada.</SheetDescription>
          <header className="flex items-center gap-2 border-b border-line-soft px-4 py-3">
            <PipoCara tamano="md" />
            <span className="min-w-0 flex-1">
              <span className="block text-base font-semibold">{PIPO}</span>
              <span className="block text-2xs text-ink-soft">Cómo viene {MARCA.nombre} · solo mira, no cambia nada</span>
            </span>
            <Button variant="ghost" size="icon" onClick={cerrar} aria-label="Cerrar">
              <X className="size-5" />
            </Button>
          </header>

          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto bg-paper px-4 py-4" aria-live="polite">
            {!mensajes.length && (
              <div className="flex flex-1 flex-col justify-end gap-3 pb-2">
                <p className="text-base font-medium">¿Qué querés saber?</p>
                <p className="text-2sm text-ink-soft">Te contesto con los números de hoy: empresas, gente, problemas, altas, gasto de IA y cómo anda el sistema.</p>
                <div className="flex flex-wrap gap-2">
                  {SUGERENCIAS_PIPO_SUPER.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => preguntar(s)}
                      disabled={pensando}
                      className="rounded-full bg-paper-2 px-3 py-1.5 text-left text-2sm font-medium text-ink-soft transition-colors hover:text-ink disabled:opacity-50"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {mensajes.map((m, i) => {
              const sueltas = (m.empresas ?? []).filter((e) => !m.texto.includes(e.link));
              return (
                <div key={i} className={cn('flex animar-entrada', m.rol === 'usuario' ? 'justify-end' : 'justify-start')}>
                  <div
                    className={cn(
                      'max-w-[90%] rounded-2xl px-3.5 py-2 text-sm leading-relaxed',
                      m.rol === 'usuario' ? 'rounded-br-md bg-paper-3/80 text-ink' : 'rounded-bl-md border border-line-soft bg-sheet',
                      m.error && 'border-rojo/30 text-rojo',
                    )}
                  >
                    {m.rol === 'usuario' ? <p className="whitespace-pre-wrap">{m.texto}</p> : <TextoDePipo texto={m.texto} onIr={cerrar} />}
                    {sueltas.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {sueltas.map((e) => (
                          <Link key={e.id} to={e.link} onClick={cerrar} className="rounded-full focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none">
                            <Chip tono="violeta" className="hover:underline">
                              <Building2 className="size-3" /> {e.nombre}
                            </Chip>
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            {pensando && (
              <div className="flex items-center gap-1.5 px-1 text-2sm text-ink-soft">
                <PipoCara tamano="sm" className="animate-pulse" /> {PIPO} está mirando los números…
              </div>
            )}
            <div ref={fin} />
          </div>

          {mensajes.length > 0 && (
            <div className="flex items-center gap-3 bg-paper px-4 pb-2">
              <button type="button" onClick={() => setMensajes([])} disabled={pensando} className="inline-flex items-center gap-1 text-2xs text-ink-soft hover:text-ink disabled:opacity-50">
                <RotateCcw className="size-3" /> Empezar de nuevo
              </button>
            </div>
          )}

          <form
            className="flex items-end gap-2 border-t border-line-soft bg-sheet px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
            onSubmit={(e) => {
              e.preventDefault();
              preguntar(entrada);
            }}
          >
            <textarea
              ref={area}
              rows={1}
              value={entrada}
              maxLength={2000}
              onChange={(e) => setEntrada(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia('(hover: hover)').matches) {
                  e.preventDefault();
                  preguntar(entrada);
                }
              }}
              placeholder={`Preguntale a ${PIPO} cómo venimos`}
              aria-label={`Preguntale a ${PIPO}`}
              className="block min-h-11 min-w-0 flex-1 resize-none rounded-md border border-line bg-paper px-4 py-2.5 text-base placeholder:text-ink-faint focus:border-line-strong focus:bg-sheet focus:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30"
            />
            <button type="submit" disabled={!entrada.trim() || pensando} className="mb-0.5 flex size-10 shrink-0 items-center justify-center rounded-full bg-acento text-white disabled:opacity-40" aria-label="Preguntar">
              <SendHorizontal className="size-[18px]" />
            </button>
          </form>
        </SheetContent>
      </Sheet>
    </>
  );
}
