/**
 * El celular con una charla de WhatsApp que se reproduce sola (portado del
 * widget "Así atiende el agente" del sitio, crm/sitio/assets/sitio.js): los
 * mensajes del cliente, el agente "escribiendo…", la respuesta y, al costado,
 * lo que hizo el agente y el aviso final. Para la presentación de los demos.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { BatteryFull, Camera, CheckCheck, ChevronLeft, Link2, Mic, Phone, Plus, RotateCcw, Signal, Video, Wifi, Zap } from '@/components/iconos';
import { MARCA } from '@/lib/marca';
import { cn } from '@/lib/utils';

export interface PasoCharla {
  de: 'cliente' | 'negocio' | 'nota';
  t?: string;
  /** Una tarjeta de producto o aviso arriba del texto (link con título y precio). */
  producto?: { titulo: string; detalle: string };
  /** Lo que hizo el agente (va al costado) o, con destacada, el aviso final. */
  nota?: { t: string; s?: string; destacada?: boolean };
}

export interface CharlaDemo {
  nombre: string;
  inicial: string;
  color: string;
  hora: string;
  pasos: PasoCharla[];
}

type Burbuja = { id: number; de: 'cliente' | 'negocio'; t: string; producto?: PasoCharla['producto'] };

const reducir = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function CelularWhatsapp({ charla, className, activo = true }: { charla: CharlaDemo; className?: string; activo?: boolean }) {
  const [burbujas, setBurbujas] = useState<Burbuja[]>([]);
  const [notas, setNotas] = useState<NonNullable<PasoCharla['nota']>[]>([]);
  const [escribiendo, setEscribiendo] = useState(false);
  const [termino, setTermino] = useState(false);
  const corrida = useRef(0);
  const chat = useRef<HTMLDivElement>(null);

  const reproducir = useCallback(async () => {
    const mia = ++corrida.current;
    const vigente = () => mia === corrida.current;
    const esperar = (ms: number) => new Promise((r) => setTimeout(r, reducir() ? 0 : ms));
    setBurbujas([]);
    setNotas([]);
    setTermino(false);
    setEscribiendo(false);
    let n = 0;
    for (const p of charla.pasos) {
      if (!vigente()) return;
      if (p.de === 'cliente') {
        await esperar(900);
        if (!vigente()) return;
        setBurbujas((b) => [...b, { id: n++, de: 'cliente', t: p.t ?? '' }]);
      } else if (p.de === 'negocio') {
        await esperar(450);
        if (!vigente()) return;
        setEscribiendo(true);
        await esperar(Math.min(1800, 700 + (p.t?.length ?? 0) * 12));
        if (!vigente()) return;
        setEscribiendo(false);
        setBurbujas((b) => [...b, { id: n++, de: 'negocio', t: p.t ?? '', producto: p.producto }]);
        if (p.nota) {
          await esperar(300);
          if (vigente()) setNotas((x) => [...x, p.nota!]);
        }
      } else if (p.nota) {
        await esperar(800);
        if (vigente()) setNotas((x) => [...x, p.nota!]);
      }
    }
    if (vigente()) setTermino(true);
  }, [charla]);

  useEffect(() => {
    const vueltas = corrida;
    if (activo) reproducir();
    else vueltas.current++;
    // Al irse (o cambiar de diapositiva), la charla que estaba corriendo se corta
    return () => {
      vueltas.current++;
    };
  }, [activo, reproducir]);

  useEffect(() => {
    chat.current?.scrollTo({ top: chat.current.scrollHeight, behavior: reducir() ? 'auto' : 'smooth' });
  }, [burbujas, escribiendo]);

  const comunes = notas.filter((x) => !x.destacada);
  const aviso = notas.find((x) => x.destacada);
  const [h, m] = charla.hora.split(':').map(Number);
  const horaNota = (i: number) => `${String(h).padStart(2, '0')}:${String((m + 1 + i) % 60).padStart(2, '0')}`;

  return (
    <div className={cn('flex items-center gap-8', className)} data-celular-whatsapp>
      {/* El teléfono */}
      <div className="relative h-[620px] w-[304px] shrink-0 rounded-[48px] bg-[linear-gradient(145deg,#2b2b30,#0c0c0f_60%)] p-[9px] shadow-[0_30px_80px_-20px_rgba(21,18,31,0.45)]">
        <span className="absolute top-[18px] left-1/2 z-10 h-[26px] w-[92px] -translate-x-1/2 rounded-full bg-black" aria-hidden="true" />
        <div className="flex h-full flex-col overflow-hidden rounded-[39px] bg-[#efeae2] text-[#111b21]">
          <div className="flex items-center justify-between bg-[#f6f6f6] px-7 pt-3 pb-1 text-[13px] font-semibold">
            <span>{charla.hora}</span>
            <span className="flex items-center gap-1">
              <Signal className="size-3.5" />
              <Wifi className="size-3.5" />
              <BatteryFull className="size-4" />
            </span>
          </div>
          <div className="flex items-center gap-2 border-b border-black/5 bg-[#f6f6f6] px-3 py-2">
            <ChevronLeft className="size-5 text-[#007aff]" />
            <span className="flex size-8 items-center justify-center rounded-full text-sm font-semibold text-white" style={{ background: charla.color }}>
              {charla.inicial}
            </span>
            <span className="flex min-w-0 flex-1 flex-col leading-tight">
              <b className="truncate text-[14px]">{charla.nombre}</b>
              <small className={cn('text-[11px]', escribiendo ? 'text-[#25d366]' : 'text-[#667781]')}>{escribiendo ? 'escribiendo…' : 'Cuenta de empresa'}</small>
            </span>
            <Video className="size-5 text-[#007aff]" />
            <Phone className="size-4 text-[#007aff]" />
          </div>
          <div ref={chat} className="flex flex-1 flex-col gap-1.5 overflow-y-auto px-3 py-3 text-[13.5px] leading-[1.32]">
            <span className="mx-auto mb-1 rounded-md bg-white/80 px-2 py-0.5 text-[11px] text-[#54656f]">Hoy</span>
            {burbujas.map((b) => (
              <div
                key={b.id}
                className={cn(
                  'max-w-[82%] animar-entrada rounded-lg px-2.5 py-1.5 whitespace-pre-line shadow-[0_1px_0.5px_rgba(11,20,26,0.13)]',
                  b.de === 'cliente' ? 'self-end bg-[#d9fdd3]' : 'self-start bg-white',
                )}
              >
                {b.producto && (
                  <span className="mb-1.5 flex flex-col rounded-md bg-[#f0f2f5] px-2 py-1.5">
                    <span className="flex items-center gap-1 font-semibold">
                      <Link2 className="size-3.5" /> {b.producto.titulo}
                    </span>
                    <span className="text-[11.5px] text-[#54656f]">{b.producto.detalle}</span>
                  </span>
                )}
                {b.t}
                <span className="float-right mt-1 ml-2 flex items-center gap-0.5 text-[10.5px] text-[#667781]">
                  {charla.hora}
                  {b.de === 'cliente' && <CheckCheck className="size-3.5 text-[#53bdeb]" />}
                </span>
              </div>
            ))}
            {escribiendo && (
              <div className="flex gap-1 self-start rounded-lg bg-white px-3 py-2.5 shadow-[0_1px_0.5px_rgba(11,20,26,0.13)]" aria-label="Escribiendo">
                {[0, 1, 2].map((i) => (
                  <span key={i} className="size-1.5 animate-bounce rounded-full bg-[#8696a0]" style={{ animationDelay: `${i * 140}ms` }} />
                ))}
              </div>
            )}
          </div>
          <div className="flex items-center gap-2 bg-[#f6f6f6] px-3 py-2 pb-5 text-[#54656f]">
            <Plus className="size-5 text-[#007aff]" />
            <span className="flex-1 rounded-full border border-black/10 bg-white px-3 py-1 text-[13px] text-[#8696a0]">Mensaje</span>
            <Camera className="size-5 text-[#007aff]" />
            <Mic className="size-5 text-[#007aff]" />
          </div>
        </div>
      </div>

      {/* Lo que hizo el agente, y el aviso que te llega */}
      <ol className="flex w-[300px] flex-col gap-3" aria-live="polite">
        {comunes.map((x, i) => (
          <li key={i} className="flex animar-entrada gap-3 rounded-xl border border-line-soft bg-sheet p-3">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-acento-suave text-acento">
              <Zap className="size-4" />
            </span>
            <span className="flex flex-col text-2sm leading-snug">
              <time className="text-2xs text-ink-faint">{horaNota(i)}</time>
              <b className="font-medium">{x.t}</b>
              {x.s && <small className="text-2xs text-ink-soft">{x.s}</small>}
            </span>
          </li>
        ))}
        {aviso && (
          <li className="flex animar-entrada flex-col gap-1 rounded-2xl bg-ink p-4 text-sheet shadow-lg">
            <span className="flex items-center gap-2 text-2xs opacity-80">
              <img src="/brand/icono-blanco.svg" alt="" className="size-4" />
              {MARCA.nombre}
              <time className="ms-auto">ahora</time>
            </span>
            <b className="text-sm font-semibold">{aviso.t}</b>
            {aviso.s && <span className="text-2sm opacity-80">{aviso.s}</span>}
          </li>
        )}
        {termino && (
          <li>
            <button type="button" onClick={reproducir} className="flex items-center gap-1.5 text-2sm font-medium text-ink-soft underline-offset-4 hover:text-ink hover:underline" data-ver-de-nuevo>
              <RotateCcw className="size-3.5" /> Ver de nuevo
            </button>
          </li>
        )}
      </ol>
    </div>
  );
}
