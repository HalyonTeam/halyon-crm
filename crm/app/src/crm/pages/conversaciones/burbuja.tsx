import { useEffect, useRef, useState } from 'react';
import { AudioPipo } from './audio-pipo';
import {
  AlertCircle,
  Check,
  CheckCheck,
  Clock,
  Copy,
  CornerUpLeft,
  Download,
  FileText,
  Forward,
  ListChecks,
  MapPin,
  MoreHorizontal,
  Pause,
  Play,
  StickyNote,
  Trash2,
} from '@/components/iconos';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { toast } from 'sonner';
import type { LinkEnviado, Mensaje } from '@/lib/crm-api';
import { cuando, hace, hora } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { tamano } from './util';

// ─── Texto con links ──────────────────────────────────────────────────────────

const URL_RE = /(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g;

function TextoConLinks({ texto }: { texto: string }) {
  const partes = texto.split(URL_RE);
  return (
    <>
      {partes.map((p, i) =>
        i % 2 === 1 ? (
          <a
            key={i}
            href={p}
            target="_blank"
            rel="noopener noreferrer"
            className="break-all text-violeta underline underline-offset-2"
          >
            {p}
          </a>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

// ─── Estado del envío ─────────────────────────────────────────────────────────

function Estado({ m }: { m: Mensaje }) {
  const s = m.status;
  if (s === 'pending')
    return <Clock className="size-3.5" aria-label="Enviando" />;
  if (s === 'failed')
    return (
      <AlertCircle className="size-3.5 text-rojo" aria-label="No se entregó" />
    );
  if (s === 'read')
    return <CheckCheck className="size-4 text-violeta" aria-label="Leído" />;
  if (s === 'delivered')
    return <CheckCheck className="size-4" aria-label="Entregado" />;
  return <Check className="size-3.5" aria-label="Enviado" />;
}

// ─── Audio ────────────────────────────────────────────────────────────────────

function duracion(s: number) {
  if (!Number.isFinite(s) || s <= 0) return '0:00';
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

const VELOCIDADES = [1, 1.5, 2];

export function Audio({ src, saliente }: { src: string; saliente: boolean }) {
  const ref = useRef<HTMLAudioElement>(null);
  const [sonando, setSonando] = useState(false);
  const [total, setTotal] = useState(0);
  const [actual, setActual] = useState(0);
  const [vel, setVel] = useState(1);

  // La duración, sin mover el reproductor (05/10). Las notas de voz de WhatsApp
  // y las grabadas en el navegador muchas veces no la traen (Infinity o NaN): antes
  // se saltaba al final para medirla, y si se tocaba play en el medio el audio
  // volvía a cero o quedaba trabado al final. Ahora, si no la trae, se mide
  // decodificando una copia aparte.
  useEffect(() => {
    const a = ref.current;
    if (!a) return;
    let vivo = true;
    let medida = false;
    setTotal(0);
    setActual(0);
    const conocida = () => Number.isFinite(a.duration) && a.duration > 0;
    const tomar = () => {
      if (conocida()) setTotal(a.duration);
    };
    const medir = async () => {
      if (medida || conocida()) return;
      medida = true;
      try {
        const datos = await (await fetch(src)).arrayBuffer();
        const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new Ctx();
        const d = await ctx.decodeAudioData(datos);
        void ctx.close();
        if (vivo && !conocida() && d.duration > 0) setTotal(d.duration);
      } catch {
        /* sin duración: se ve al terminar de escucharlo */
      }
    };
    const alCargar = () => {
      tomar();
      void medir();
    };
    a.addEventListener('loadedmetadata', alCargar);
    a.addEventListener('durationchange', tomar);
    return () => {
      vivo = false;
      a.removeEventListener('loadedmetadata', alCargar);
      a.removeEventListener('durationchange', tomar);
    };
  }, [src]);

  // Llegó al final: queda listo para volver a escucharlo desde el principio
  const terminar = (a: HTMLAudioElement) => {
    if (!total && a.currentTime > 0) setTotal(a.currentTime);
    a.pause();
    a.currentTime = 0;
    setSonando(false);
    setActual(0);
  };

  const tocar = () => {
    const a = ref.current;
    if (!a) return;
    if (!a.paused) return a.pause();
    if (a.ended || (total > 0 && a.currentTime >= total - 0.25)) a.currentTime = 0;
    a.play().catch(() => setSonando(false));
  };

  const progreso = total ? Math.min(100, (actual / total) * 100) : 0;
  return (
    <div className="flex w-[240px] max-w-full items-center gap-2.5 py-1">
      <audio
        ref={ref}
        src={src}
        preload="metadata"
        onTimeUpdate={(e) => {
          const a = e.currentTarget;
          // Safari, con las que no traen duración, a veces no avisa que terminó y queda "sonando" al final
          if (total > 0 && !a.paused && a.currentTime >= total - 0.05) return terminar(a);
          setActual(a.currentTime);
        }}
        onPlay={() => setSonando(true)}
        onPause={() => setSonando(false)}
        onEnded={(e) => terminar(e.currentTarget)}
        onError={() => setSonando(false)}
      />
      <button
        type="button"
        onClick={tocar}
        aria-label={sonando ? 'Pausar audio' : 'Escuchar audio'}
        className={cn(
          'flex size-9 shrink-0 items-center justify-center rounded-full transition-colors',
          saliente
            ? 'bg-violeta text-white dark:text-paper'
            : 'bg-ink text-paper',
        )}
      >
        {sonando ? (
          <Pause className="size-4" fill="currentColor" />
        ) : (
          <Play className="ms-0.5 size-4" fill="currentColor" />
        )}
      </button>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <input
          type="range"
          min={0}
          max={total || 1}
          step={0.1}
          value={actual}
          onChange={(e) => {
            if (ref.current) ref.current.currentTime = Number(e.target.value);
          }}
          aria-label="Posición del audio"
          className="h-1 w-full cursor-pointer appearance-none rounded-full bg-line-strong accent-violeta"
          style={{
            background: `linear-gradient(to right, var(--violet-ink) ${progreso}%, var(--line-strong) ${progreso}%)`,
          }}
        />
        <span className="flex justify-between text-2xs text-ink-soft tabular-nums">
          <span>{duracion(sonando || actual ? actual : total)}</span>
          <button
            type="button"
            onClick={() => {
              const v =
                VELOCIDADES[
                  (VELOCIDADES.indexOf(vel) + 1) % VELOCIDADES.length
                ]!;
              setVel(v);
              if (ref.current) ref.current.playbackRate = v;
            }}
            className="rounded px-1 font-semibold hover:bg-paper-2"
            aria-label={`Velocidad ${vel}x`}
          >
            {vel}x
          </button>
        </span>
      </div>
    </div>
  );
}

// ─── Contenido según el tipo ──────────────────────────────────────────────────

function Imagen({ m }: { m: Mensaje }) {
  const [grande, setGrande] = useState(false);
  if (!m.media_url) return <SinArchivo />;
  return (
    <>
      <button
        type="button"
        onClick={() => setGrande(true)}
        className="-mx-1 -mt-0.5 mb-1 block overflow-hidden rounded-lg"
        aria-label="Ver foto grande"
      >
        <img
          src={m.media_url}
          alt={m.body || 'Foto'}
          loading="lazy"
          className="max-h-80 w-full max-w-[300px] object-cover"
        />
      </button>
      <Dialog open={grande} onOpenChange={setGrande}>
        <DialogContent
          className="max-w-[min(92vw,1100px)] border-0 bg-transparent p-0 shadow-none"
          aria-labelledby={undefined}
        >
          <DialogTitle className="sr-only">Foto</DialogTitle>
          <img
            src={m.media_url}
            alt={m.body || 'Foto'}
            className="max-h-[85vh] w-auto rounded-lg object-contain"
          />
          <Button asChild size="sm" variant="outline" className="mt-2 self-start">
            <a href={m.media_url} target="_blank" rel="noopener noreferrer">
              <Download /> Descargar
            </a>
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}

function SinArchivo() {
  return (
    <p className="text-2sm text-ink-soft italic">
      No se pudo cargar el archivo.
    </p>
  );
}

function Documento({ m }: { m: Mensaje }) {
  const nombre = m.media_nombre || 'Archivo';
  const ext = nombre.split('.').pop()?.toUpperCase().slice(0, 4);
  return (
    <a
      href={m.media_url ?? undefined}
      target="_blank"
      rel="noopener noreferrer"
      download={nombre}
      className={cn(
        'mb-1 flex w-[260px] max-w-full items-center gap-3 rounded-lg border border-line-soft bg-paper/70 px-3 py-2.5 transition-colors',
        m.media_url
          ? 'hover:border-line-strong'
          : 'pointer-events-none opacity-60',
      )}
    >
      <FileText className="size-7 shrink-0 text-ink-soft" strokeWidth={1.5} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-2sm font-medium">{nombre}</span>
        <span className="text-2xs text-ink-soft">
          {[ext, tamano(m.media_tamano)].filter(Boolean).join(' · ')}
        </span>
      </span>
      <Download className="size-4 shrink-0 text-ink-soft" />
    </a>
  );
}

function Ubicacion({ m }: { m: Mensaje }) {
  const u = m.ubicacion;
  const link = u
    ? `https://www.google.com/maps?q=${u.latitude},${u.longitude}`
    : null;
  return (
    <a
      href={link ?? undefined}
      target="_blank"
      rel="noopener noreferrer"
      className="mb-1 flex w-[260px] max-w-full items-start gap-3 rounded-lg border border-line-soft bg-paper/70 px-3 py-2.5 hover:border-line-strong"
    >
      <MapPin className="mt-0.5 size-5 shrink-0 text-rojo" />
      <span className="flex min-w-0 flex-col">
        <span className="text-2sm font-medium">{u?.name || 'Ubicación'}</span>
        {u?.address && (
          <span className="text-2xs text-ink-soft">{u.address}</span>
        )}
        <span className="mt-1 text-2xs text-violeta">Abrir en el mapa</span>
      </span>
    </a>
  );
}

function Contenido({ m, saliente }: { m: Mensaje; saliente: boolean }) {
  const [verTranscripcion, setVerTranscripcion] = useState(false);
  switch (m.type) {
    case 'image':
      return (
        <>
          <Imagen m={m} />
          {m.body && <TextoConLinks texto={m.body} />}
        </>
      );
    case 'sticker':
      return m.media_url ? (
        <img
          src={m.media_url}
          alt="Sticker"
          className="size-32 object-contain"
        />
      ) : (
        <SinArchivo />
      );
    case 'video':
      return (
        <>
          {m.media_url ? (
            <video
              src={m.media_url}
              controls
              preload="metadata"
              className="-mx-1 mb-1 max-h-80 w-full max-w-[300px] rounded-lg bg-black"
            />
          ) : (
            <SinArchivo />
          )}
          {m.body && <TextoConLinks texto={m.body} />}
        </>
      );
    case 'audio':
      return (
        <>
          {m.media_url ? (
            <Audio src={m.media_url} saliente={saliente} />
          ) : (
            <SinArchivo />
          )}
          {!saliente && !m.id.startsWith('tmp-') && <AudioPipo convId={m.conversacion_id} mensajeId={m.id} />}
          {m.transcripcion && (
            <div className="mt-0.5 max-w-[260px]">
              <button
                type="button"
                onClick={() => setVerTranscripcion((v) => !v)}
                className="text-2xs font-medium text-ink-soft underline-offset-2 hover:underline"
              >
                {verTranscripcion ? 'Ocultar lo que dice' : 'Ver lo que dice'}
              </button>
              {verTranscripcion && (
                <p className="mt-1 text-2sm text-ink-soft italic">
                  “{m.transcripcion}”
                </p>
              )}
            </div>
          )}
        </>
      );
    case 'document':
      return (
        <>
          <Documento m={m} />
          {m.body && <TextoConLinks texto={m.body} />}
        </>
      );
    case 'location':
      return <Ubicacion m={m} />;
    default:
      return m.body ? (
        <TextoConLinks texto={m.body} />
      ) : (
        <span className="text-ink-soft italic">Mensaje sin texto</span>
      );
  }
}

// ─── Burbuja ──────────────────────────────────────────────────────────────────

const TIPO_CITA: Record<string, string> = {
  image: 'Foto',
  video: 'Video',
  audio: 'Nota de voz',
  sticker: 'Sticker',
  location: 'Ubicación',
  template: 'Plantilla',
};

export function textoCita(c: {
  body: string | null;
  type: string;
  nombre?: string | null;
}) {
  if (c.type === 'document')
    return `Archivo: ${c.nombre || c.body || 'documento'}`;
  if (c.body)
    return c.type in TIPO_CITA && c.type !== 'template'
      ? `${TIPO_CITA[c.type]}: ${c.body}`
      : c.body;
  return TIPO_CITA[c.type] ?? 'Mensaje';
}

/** CV-165: el código del link que salió desde la charla (?e=…), si el mensaje lo tiene. */
export function codigoDeLink(texto: string | null | undefined): string | null {
  return /[?&]e=([a-z0-9]{6,16})\b/.exec(texto ?? '')?.[1] ?? null;
}

function AperturaDelLink({ m, links }: { m: Mensaje; links?: LinkEnviado[] }) {
  const codigo = codigoDeLink(m.body);
  const l = codigo ? links?.find((x) => x.codigo === codigo) : null;
  if (!l?.abierto_at) return null;
  return (
    <span className="mt-1 block px-1 text-right text-2xs text-ink-soft" data-link-abierto>
      Abrió el link · {hace(l.ultima_at ?? l.abierto_at)}
      {l.veces > 1 ? ` · ${l.veces} veces` : ''}
    </span>
  );
}

type ItemMenu = React.ComponentType<{ onSelect?: (e: Event) => void; children?: React.ReactNode; variant?: 'destructive'; className?: string; 'aria-label'?: string; title?: string }>;

/** CV-184: las reacciones clásicas, como en WhatsApp. */
export const REACCIONES = ['❤️', '👍', '😂', '😮', '😢', '🙏'] as const;

/** Las opciones de un mensaje: las mismas con el botón derecho (o mantener apretado) y con los tres puntitos. */
function OpcionesMensaje({ m, onResponder, onReenviar, onSeleccionar, onEliminar, onReaccionar, sinReaccion, Item, Separador }: { m: Mensaje; sinReaccion?: string | null; onResponder?: (m: Mensaje) => void; onReenviar?: (m: Mensaje) => void; onSeleccionar?: (m: Mensaje) => void; onEliminar?: (m: Mensaje) => void; onReaccionar?: (m: Mensaje, emoji: string | null) => void; Item: ItemMenu; Separador: React.ComponentType }) {
  const mia = m.reacciones?.find((r) => r.de === 'outbound')?.emoji ?? null;
  return (
    <>
      {/* CV-184: reaccionar con las clásicas (tocar la misma otra vez la saca) */}
      {onReaccionar && m.external_id && m.status !== 'failed' && (
        <>
          <div role="group" aria-label="Reaccionar" className="flex items-center gap-0.5 px-0.5 pb-1" data-reacciones>
            {REACCIONES.map((emoji) => (
              <Item
                key={emoji}
                onSelect={() => onReaccionar(m, mia === emoji ? null : emoji)}
                aria-label={mia === emoji ? `Sacar la reacción ${emoji}` : `Reaccionar con ${emoji}`}
                title={mia === emoji ? 'Sacar la reacción' : undefined}
                className={cn('size-9 justify-center rounded-full p-0 text-lg leading-none', mia === emoji && 'bg-violeta/15')}
              >
                {emoji}
              </Item>
            ))}
          </div>
          <Separador />
        </>
      )}
      {/* Maxi (12/10): si no se puede reaccionar, igual se ven, apagadas, y dice por qué (antes no aparecían y parecía que no andaba) */}
      {!onReaccionar && sinReaccion && m.external_id && m.status !== 'failed' && (
        <>
          <div className="px-2 pb-1" data-reacciones-apagadas>
            <div aria-hidden="true" className="flex items-center gap-0.5 opacity-40">
              {REACCIONES.map((emoji) => (
                <span key={emoji} className="flex size-9 items-center justify-center text-lg leading-none grayscale">
                  {emoji}
                </span>
              ))}
            </div>
            <p className="max-w-[16rem] text-2xs leading-snug text-ink-soft">{sinReaccion}</p>
          </div>
          <Separador />
        </>
      )}
      {onResponder && m.external_id && m.status !== 'failed' && (
        <Item onSelect={() => onResponder(m)}>
          <CornerUpLeft /> Responder
        </Item>
      )}
      {onReenviar && (
        <Item onSelect={() => onReenviar(m)}>
          <Forward /> Reenviar
        </Item>
      )}
      {m.body && (
        <Item onSelect={() => navigator.clipboard.writeText(m.body ?? '').then(() => toast.success('Copiado'))}>
          <Copy /> Copiar el texto
        </Item>
      )}
      {onSeleccionar && (
        <Item onSelect={() => onSeleccionar(m)}>
          <ListChecks /> Seleccionar varios
        </Item>
      )}
      {onEliminar && (
        <>
          <Separador />
          <Item variant="destructive" onSelect={() => onEliminar(m)}>
            <Trash2 /> Eliminar
          </Item>
        </>
      )}
    </>
  );
}

export function Burbuja({
  m,
  agrupado,
  nombreContacto,
  onResponder,
  onReintentar,
  resaltada,
  onReenviar,
  onEliminar,
  onSeleccionar,
  onReaccionar,
  sinReaccion,
  seleccionando = false,
  seleccionada = false,
  links,
}: {
  /** CV-184: reaccionar al mensaje (emoji null saca la reacción). */
  onReaccionar?: (m: Mensaje, emoji: string | null) => void;
  /** Por qué no se puede reaccionar en esta charla (las reacciones se ven apagadas con este texto). */
  sinReaccion?: string | null;
  /** CV-165: los links mandados desde la charla, para decir debajo si los abrió. */
  links?: LinkEnviado[];
  m: Mensaje;
  agrupado: boolean;
  nombreContacto: string;
  onResponder?: (m: Mensaje) => void;
  onReintentar?: (m: Mensaje) => void;
  resaltada?: boolean;
  /** Menú del mensaje (clic derecho o mantener apretado, P17/P19). */
  onReenviar?: (m: Mensaje) => void;
  onEliminar?: (m: Mensaje) => void;
  /** Empieza (o suma a) la selección de varios mensajes. */
  onSeleccionar?: (m: Mensaje) => void;
  seleccionando?: boolean;
  seleccionada?: boolean;
}) {
  const [acciones, setAcciones] = useState(false);
  const saliente = m.direction === 'outbound';
  const esBot = m.sent_by === 'bot';
  const sinBurbuja = m.type === 'sticker';
  const t = m.sent_at ?? m.created_at;
  const real = !m.id.startsWith('tmp-');

  return (
    <div
      id={`m-${m.id}`}
      onClick={seleccionando && real ? () => onSeleccionar?.(m) : undefined}
      className={cn(
        'group flex w-full items-end gap-1.5',
        saliente ? 'flex-row-reverse' : 'flex-row',
        agrupado ? 'mt-0.5' : 'mt-3',
        seleccionando && real && 'cursor-pointer rounded-lg',
        seleccionada && 'bg-violeta/10',
      )}
    >
      {seleccionando && real && (
        <span
          role="checkbox"
          aria-checked={seleccionada}
          aria-label="Seleccionar el mensaje"
          className={cn(
            'mb-2 flex size-5 shrink-0 items-center justify-center rounded-full border-2',
            seleccionada ? 'border-violeta bg-violeta text-white' : 'border-line-strong bg-sheet',
          )}
        >
          {seleccionada && <Check className="size-3" strokeWidth={3} />}
        </span>
      )}
      <ContextMenu>
      <ContextMenuTrigger asChild disabled={seleccionando || !real}>
      <div
        onClick={(e) => {
          if (seleccionando) return;
          // En el celular (sin mouse), tocar el mensaje muestra "Responder".
          if (
            window.matchMedia('(hover: none)').matches &&
            !(e.target as HTMLElement).closest('a,button,audio,video,input')
          )
            setAcciones((v) => !v);
        }}
        className={cn(
          'relative max-w-[85%] text-sm leading-[1.45] sm:max-w-[68%]',
          // CV-110 (inbox de baked.design): globos de 18 px con la esquina de quien habla más chica;
          // las del cliente, blancas con borde finito y apoyadas; las nuestras, grises
          !sinBurbuja && 'rounded-[18px] px-3.5 pt-2 pb-1.5',
          !sinBurbuja && (saliente ? 'rounded-br-md bg-caja-2' : 'rounded-bl-md border border-borde-suave bg-panel shadow-apoyado'),
          resaltada && 'ring-2 ring-violeta/60',
          m.reacciones?.length ? 'mb-3' : '',
        )}
      >
        {/* El nombre de quién escribe arriba (maqueta): el cliente en las suyas, la persona o Pipo en las nuestras */}
        {!saliente && !agrupado && !sinBurbuja && <p className="mb-0.5 text-2xs font-semibold text-ink">{nombreContacto}</p>}
        {saliente && !agrupado && (m.autor || m.type === 'template') && (
          <p className="mb-0.5 flex items-center gap-1.5 text-2xs font-semibold text-ink">
            {esBot && (
              <span
                className="size-2 rounded-full bg-acento"
                aria-hidden="true"
              />
            )}
            {m.autor ?? 'Equipo'}
            {m.type === 'template' && (
              <span className="font-normal">· plantilla</span>
            )}
          </p>
        )}
        {m.asunto && <p className="mb-1 text-2sm font-semibold">{m.asunto}</p>}
        {m.cita && (
          <button
            type="button"
            onClick={() =>
              m.cita?.id &&
              document
                .getElementById(`m-${m.cita.id}`)
                ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
            }
            className="mb-1 block w-full rounded-md border-l-[3px] border-violeta bg-ink/[0.04] px-2 py-1 text-left dark:bg-white/[0.05]"
          >
            <span className="block text-2xs font-semibold text-violeta">
              {m.cita.direction === 'outbound'
                ? 'Vos'
                : m.cita.direction === 'inbound'
                  ? nombreContacto
                  : 'Mensaje citado'}
            </span>
            <span className="line-clamp-2 text-2sm text-ink-soft">
              {textoCita(m.cita)}
            </span>
          </button>
        )}
        <div className="break-words whitespace-pre-wrap">
          <Contenido m={m} saliente={saliente} />
          {/* Espacio para que la hora no pise el texto */}
          {!sinBurbuja && (
            <span className="inline-block w-[4.5rem]" aria-hidden="true" />
          )}
        </div>
        <span
          className={cn(
            'flex items-center gap-1 text-2xs leading-none text-ink-soft tabular-nums',
            sinBurbuja ? 'justify-end pt-1' : 'absolute right-2.5 bottom-1.5',
          )}
        >
          <time dateTime={t} title={cuando(t)}>
            {hora(t)}
          </time>
          {saliente && <Estado m={m} />}
        </span>
        {m.reacciones?.length > 0 && (
          <span
            className={cn(
              'absolute -bottom-3.5 flex gap-0.5 rounded-full border border-line-soft bg-sheet px-1.5 py-0.5 text-2sm leading-none shadow-sm',
              saliente ? 'right-3' : 'left-3',
            )}
          >
            {m.reacciones.map((r, i) => (
              <span
                key={i}
                title={
                  r.de === 'outbound'
                    ? 'Tu reacción'
                    : `Reacción de ${nombreContacto}`
                }
              >
                {r.emoji}
              </span>
            ))}
          </span>
        )}
        {/* CV-165: si abrió el link que le mandaste (un producto) y cuándo */}
        {saliente && <AperturaDelLink m={m} links={links} />}
      </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-60">
        <OpcionesMensaje m={m} onResponder={onResponder} onReenviar={onReenviar} onSeleccionar={onSeleccionar} onEliminar={onEliminar} onReaccionar={onReaccionar} sinReaccion={sinReaccion} Item={ContextMenuItem} Separador={ContextMenuSeparator} />
      </ContextMenuContent>
      </ContextMenu>
      {/* Las opciones del mensaje también con tres puntitos: en el celular siempre a la vista (además de mantener apretado); en la compu, al pasar el mouse */}
      {real && !seleccionando && (onReenviar || onSeleccionar || onEliminar || onReaccionar || m.body) && (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="mb-0.5 flex size-7 shrink-0 items-center justify-center rounded-full text-ink-faint hover:bg-paper-3 hover:text-ink focus-visible:opacity-100 data-[state=open]:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100"
              aria-label="Opciones del mensaje"
              data-opciones-mensaje
            >
              <MoreHorizontal className="size-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align={saliente ? 'end' : 'start'} className="w-60">
            <OpcionesMensaje m={m} onResponder={onResponder} onReenviar={onReenviar} onSeleccionar={onSeleccionar} onEliminar={onEliminar} onReaccionar={onReaccionar} sinReaccion={sinReaccion} Item={DropdownMenuItem} Separador={DropdownMenuSeparator} />
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      <div
        className={cn(
          'flex shrink-0 gap-0.5 transition-opacity group-hover:opacity-100 focus-within:opacity-100',
          seleccionando && 'hidden',
          acciones
            ? 'opacity-100'
            : 'opacity-0 [@media(hover:none)]:pointer-events-none',
        )}
      >
        {onResponder && m.external_id && m.status !== 'failed' && (
          <button
            type="button"
            onClick={() => {
              setAcciones(false);
              onResponder(m);
            }}
            className="flex size-7 items-center justify-center rounded-full text-ink-soft hover:bg-paper-3 hover:text-ink"
            aria-label="Responder a este mensaje"
            title="Responder"
          >
            <CornerUpLeft className="size-4" />
          </button>
        )}
        {m.body && (
          <button
            type="button"
            onClick={() =>
              navigator.clipboard
                .writeText(m.body ?? '')
                .then(() => toast.success('Copiado'))
            }
            className="hidden size-7 items-center justify-center rounded-full text-ink-soft hover:bg-paper-3 hover:text-ink sm:flex"
            aria-label="Copiar el texto"
            title="Copiar"
          >
            <Copy className="size-3.5" />
          </button>
        )}
      </div>

      {m.status === 'failed' && saliente && (
        <p className="basis-full text-right text-2xs text-rojo">
          No se entregó{m.error_message ? `: ${m.error_message}` : ''}.
          {onReintentar && m.id.startsWith('tmp-') && (
            <button
              type="button"
              onClick={() => onReintentar(m)}
              className="ms-1 font-semibold underline"
            >
              Reintentar
            </button>
          )}
        </p>
      )}
    </div>
  );
}

// ─── Nota interna en el hilo ─────────────────────────────────────────────────

export function NotaEnHilo({
  nota,
}: {
  nota: { texto: string; autor_nombre: string | null; created_at: string };
}) {
  return (
    <div className="mx-auto mt-3 w-full max-w-[560px] rounded-xl border border-dashed border-line-strong bg-paper-2 px-3.5 py-2.5">
      <p className="mb-0.5 flex items-center gap-1.5 text-2xs font-semibold text-ink-soft">
        <StickyNote className="size-3.5" />
        Nota interna
        {nota.autor_nombre ? ` de ${nota.autor_nombre.split(' ')[0]}` : ''}
        <span className="font-normal">
          · {hora(nota.created_at)} · el cliente no la ve
        </span>
      </p>
      <p className="text-sm break-words whitespace-pre-wrap text-ink">
        {nota.texto}
      </p>
    </div>
  );
}
