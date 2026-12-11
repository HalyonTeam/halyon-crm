import { useEffect, useRef, useState } from 'react';
import { BarraUsoIA, useUsoIA } from '@/crm/components/uso-ia';
import { mostrarEnPipo } from '@/crm/lib/uso-ia';
import { useAsistenteAbierto } from '@/crm/lib/asistente-store';
import { useWorkspaceFeatures } from '@/crm/hooks/use-workspace-features';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { pantallaDe } from '@/crm/lib/pipo-pantallas';
import { tomarAccionPendiente, useDatosCharla, usePipoCharla, type AccionRapida } from '@/crm/lib/pipo-contexto';
import { fechaDeCuando } from '@/crm/lib/pipo-propuestas';
import { TarjetaPropuesta } from './pipo-propuesta';
import { claveMemoria, guardarMemoria, leerMemoria, paraMandar, type ItemPipo, type MemoriaPipo } from '@/crm/lib/pipo-memoria';
import { refrescarAlertas } from '@/crm/lib/alertas-store';
import {
  CheckCheck,
  CheckSquare,
  MessagesSquare,
  Mic,
  Paperclip,
  RotateCcw,
  Send,
  StickyNote,
  X,
} from '@/components/iconos';
import {
  Link,
  useLocation,
  useSearchParams,
} from 'react-router-dom';
import { toast } from 'sonner';
import {
  ApiError,
  asistenteApi,
  conversacionesApi,
  iaTodosApi,
  type ContextoPipo,
  type MemoriaContacto,
} from '@/lib/crm-api';
import { cuando, hora } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { useEsCompu } from '@/lib/pantalla';
import { useNav } from '@/crm/hooks/use-nav';
import type { NavItem } from '@/crm/config/nav';
import { enlacesDe } from '@/crm/lib/pipo-enlaces';
import { Button } from '@/components/ui/button';
import { MarcaIA, PIPO, PipoCara } from '@/components/halyon/pipo';
import { PipoAnimado } from '@/components/halyon/pipo-animado';
import { InicioPipo } from './pipo-inicio';
import { TextoIA } from './texto-ia';
import { Dialog as DialogPrimitive } from 'radix-ui';

// ─── Estado ──────────────────────────────────────────────────────────────────
// Queda al cerrar y abrir el panel y también al recargar la página (F3): se
// guarda por persona y empresa (lib/pipo-memoria). Si el navegador no deja
// guardar, al menos queda en memoria mientras la pestaña esté abierta.

type Item = ItemPipo;
const enMemoria = new Map<string, MemoriaPipo>();
function recordar(clave: string | null): MemoriaPipo {
  return (clave && enMemoria.get(clave)) || leerMemoria(clave);
}

/** Dictado del navegador (Web Speech API), lo mínimo que se usa. */
interface Dictado {
  lang: string;
  interimResults: boolean;
  start: () => void;
  onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onend: () => void;
  onerror: () => void;
}

// La leyenda "Preguntale a Pipo" se ve hasta que la persona lo abre una vez (CP-3)
function Burbuja({
  m,
  lado,
  nueva = false,
  onEstado,
  usarRespuesta,
  menu,
  onIr,
}: {
  m: Item;
  lado: 'yo' | 'otro';
  /** B8: llegó con el panel abierto (entra suave); las de antes aparecen quietas. */
  nueva?: boolean;
  onEstado?: (id: string, e: 'hecha' | 'descartada', hecho?: { texto: string; link?: string }) => void;
  /** La respuesta propuesta va al cuadro para escribir de esta charla (si está abierta). */
  usarRespuesta?: (conversacion: string) => ((t: string) => void) | null;
  /** CV-89: botones para ir a lo que nombra la respuesta ("Ver turnos") */
  menu?: NavItem[];
  onIr?: () => void;
}) {
  const enlaces = lado === 'otro' && menu ? enlacesDe(m.texto, menu) : [];
  return (
    <div
      className={cn('flex', lado === 'yo' ? 'justify-end' : 'justify-start', nueva && 'animar-entrada')}
    >
      <div
        className={cn(
          // CV-89 (maqueta): las de la persona en gris a la derecha; las de Pipo, blancas con borde fino
          'max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed',
          lado === 'yo' ? 'rounded-br-md bg-paper-3/80 text-ink' : 'rounded-bl-md border border-line-soft bg-sheet',
          m.propuestas?.length && 'w-full max-w-full',
        )}
      >
        {lado === 'otro' ? (
          <TextoIA texto={m.texto} />
        ) : (
          <p className="whitespace-pre-wrap">{m.texto}</p>
        )}
        {enlaces.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-2" data-pipo-enlaces>
            {enlaces.map((e) => {
              const Icono = menu?.find((x) => x.id === e.id)?.icon;
              return (
                <Button key={e.id} variant="pipo" size="sm" asChild>
                  <Link to={e.ruta} onClick={onIr}>
                    {Icono && <Icono />} {e.texto}
                  </Link>
                </Button>
              );
            })}
          </div>
        )}
        {m.hora && (
          <p className={cn('mt-1 flex items-center justify-end gap-1 text-2xs text-ink-soft tabular-nums')}>
            {hora(m.hora)}
            {lado === 'yo' && <CheckCheck className="size-3.5 text-violeta" aria-label="Leído" />}
          </p>
        )}
        {/* P3 (Bloque 17): lo que Pipo propone hacer, para confirmar */}
        {m.propuestas?.map((p) => (
          <TarjetaPropuesta
            key={p.id}
            propuesta={p}
            estado={m.estados?.[p.id] ?? null}
            onEstado={(e, h) => onEstado?.(p.id, e, h)}
            onUsarRespuesta={p.tipo === 'respuesta' ? usarRespuesta?.(p.extra.conversacion_id) ?? null : null}
          />
        ))}
        {/* Lo que hacía antes del Bloque 17 (charlas guardadas): se sigue viendo */}
        {m.acciones?.map((a) => (
          <div
            key={a.id}
            className="mt-2 flex items-center gap-2 rounded-lg bg-paper-2 px-2.5 py-2 text-2sm"
          >
            {a.tipo === 'tarea' ? (
              <CheckSquare className="size-4 shrink-0 text-verde" />
            ) : (
              <StickyNote className="size-4 shrink-0 text-ambar" />
            )}
            <span className="min-w-0 flex-1">
              <MarcaIA estado="aplicado" className="mb-0.5 flex" />
              {a.tipo === 'tarea' ? (
                <>
                  Tarea: <span className="font-medium">{a.titulo}</span>
                  {a.cuando && (
                    <span className="text-ink-soft"> · {cuando(a.cuando)}</span>
                  )}
                </>
              ) : (
                <>Nota guardada en {a.contacto}</>
              )}
            </span>
            <Link
              to={
                a.tipo === 'tarea'
                  ? '/crm/tareas'
                  : `/crm/contactos/${a.contacto_id}`
              }
              className="shrink-0 text-2xs font-medium text-violeta hover:underline"
            >
              Ver
            </Link>
          </div>
        ))}
      </div>
    </div>
  );
}

function Escribir({
  texto,
  setTexto,
  onEnviar,
  onAdjunto,
  deshabilitado,
  placeholder,
}: {
  /** Lo escrito vive afuera: si Pipo falla, la pregunta vuelve acá (AU-16, AU-18). */
  texto: string;
  setTexto: (t: string | ((x: string) => string)) => void;
  onEnviar: (t: string) => void;
  /** Un archivo (audio, imagen o texto) para que Pipo lo lea (Bloque 10). */
  onAdjunto?: (f: File) => void;
  deshabilitado: boolean;
  placeholder: string;
}) {
  const area = useRef<HTMLTextAreaElement>(null);
  const archivo = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const a = area.current;
    if (!a) return;
    a.style.height = 'auto';
    a.style.height = `${Math.min(a.scrollHeight, 140)}px`;
  }, [texto]);
  const mandar = () => {
    if (!texto.trim() || deshabilitado) return;
    onEnviar(texto.trim());
    setTexto('');
  };
  // Dictar con la voz (lo hace el navegador: no gasta IA)
  const Reconocimiento =
    typeof window !== 'undefined' ? ((window as unknown as { SpeechRecognition?: new () => Dictado; webkitSpeechRecognition?: new () => Dictado }).SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: new () => Dictado }).webkitSpeechRecognition) : undefined;
  const [escuchando, setEscuchando] = useState(false);
  const dictar = () => {
    if (!Reconocimiento) return;
    const r = new Reconocimiento();
    r.lang = 'es-AR';
    r.interimResults = false;
    r.onresult = (e) => {
      const dicho = Array.from(e.results).map((x) => x[0]?.transcript ?? '').join(' ').trim();
      if (dicho) setTexto((t) => (t.trim() ? `${t.trim()} ${dicho}` : dicho));
    };
    r.onend = () => setEscuchando(false);
    r.onerror = () => setEscuchando(false);
    setEscuchando(true);
    r.start();
  };
  return (
    <div className="flex items-end gap-2 bg-paper px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
      {/* I2: el clip y el micrófono van adentro del cuadro, así el campo para escribir es lo principal */}
      <div className="relative min-w-0 flex-1">
        {onAdjunto && (
          <>
            <input
              ref={archivo}
              type="file"
              accept="audio/*,image/*,text/plain,text/csv,.txt,.csv,.md"
              className="hidden"
              data-pipo-adjunto
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) onAdjunto(f);
              }}
            />
            <button
              type="button"
              onClick={() => archivo.current?.click()}
              disabled={deshabilitado}
              className="absolute bottom-1 left-1 z-10 flex size-9 items-center justify-center rounded-full text-ink-soft hover:bg-paper-2 hover:text-ink"
              aria-label="Adjuntar un audio, una imagen o un texto"
              title="Adjuntar un audio, una imagen o un texto"
            >
              <Paperclip className="size-[18px]" />
            </button>
          </>
        )}
        <textarea
          ref={area}
          rows={1}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === 'Enter' &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing &&
              window.matchMedia('(hover: hover)').matches
            ) {
              e.preventDefault();
              mandar();
            }
          }}
          placeholder={placeholder}
          aria-label={placeholder}
          className={cn(
            'block min-h-11 w-full resize-none rounded-md border border-line bg-sheet px-4 py-2.5 text-base placeholder:text-ink-faint focus:border-line-strong focus:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30',
            onAdjunto && 'ps-11',
            Reconocimiento && !texto.trim() && 'pe-11',
          )}
        />
        {Reconocimiento && !texto.trim() && (
          <button
            type="button"
            onClick={dictar}
            disabled={escuchando || deshabilitado}
            className={cn('absolute right-1 bottom-1 flex size-9 items-center justify-center rounded-full text-ink-soft hover:bg-paper-2 hover:text-ink', escuchando && 'animate-pulse text-violeta')}
            aria-label="Dictar con la voz"
            title="Dictar con la voz"
          >
            <Mic className="size-[18px]" />
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={mandar}
        disabled={!texto.trim() || deshabilitado}
        className="flex size-11 shrink-0 items-center justify-center rounded-md bg-acento text-white transition-[background-color,scale] duration-(--dur-toque) hover:bg-acento-hover active:scale-[0.96] disabled:bg-paper-2 disabled:text-ink-faint"
        aria-label="Mandar"
      >
        <Send className="size-[18px]" />
      </button>
    </div>
  );
}

// ─── Panel ───────────────────────────────────────────────────────────────────

/** Lo que Pipo sabe de esta persona, en pocas líneas (Ponerme al día). */
function textoDeMemoria(m: MemoriaContacto): string {
  const partes = [m.resumen];
  if (m.busca) partes.push(`Busca: ${m.busca}.`);
  if (m.ultimo_acuerdo) partes.push(`Último acuerdo: ${m.ultimo_acuerdo}.`);
  if (m.pendientes.length) partes.push(`Pendiente:\n${m.pendientes.map((x) => `- ${x.texto}`).join('\n')}`);
  if (m.proximo_paso) partes.push(`Próximo paso: ${m.proximo_paso} (${m.cuando}).`);
  return partes.filter(Boolean).join('\n\n');
}

export function Asistente() {
  const { hasAI } = useWorkspaceFeatures();
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  // Compartido: en el celular se abre desde la pastilla de la barra de arriba (UI1)
  const [abierto, setAbierto] = useAsistenteAbierto();
  const { workspace, me, role, accesos } = useWorkspace();
  const gestion = role === 'owner' || role === 'admin';
  const clave = claveMemoria(workspace?.id, me?.id);
  const [claveCargada, setClaveCargada] = useState(clave);
  const [ayuda, setAyuda] = useState<Item[]>(() => recordar(clave).ayuda);
  const [pensando, setPensando] = useState(false);
  // 14/10 (Maxi): la respuesta de Pipo va apareciendo mientras se escribe; mientras mira datos, dice qué mira
  const [vivo, setVivo] = useState<{ texto: string; estado: string | null } | null>(null);
  const [entrada, setEntrada] = useState('');
  const fin = useRef<HTMLDivElement>(null);
  // B8: desde qué burbuja animar. Al abrir el panel, lo que ya estaba (la charla
  // recordada) aparece quieto; lo que llega con el panel abierto entra suave.
  const abiertoAntes = useRef(false);
  const desde = useRef(0);
  if (abierto && !abiertoAntes.current) desde.current = ayuda.length;
  if (ayuda.length < desde.current) desde.current = ayuda.length;
  abiertoAntes.current = abierto;
  const nuevasDesde = desde.current;
  // P2 (Bloque 17): la pantalla y, en Chats y Correo, la charla o el mail abierto
  const pantalla = pantallaDe(pathname);
  const charlaAbierta = usePipoCharla();
  const datosCharla = useDatosCharla();
  const ventana = useRef<HTMLDivElement>(null);
  const charla = pantalla === 'chats' || pantalla === 'correo' ? charlaAbierta : null;
  // IA1 (Bloque 18 B): si el uso del mes está cerca del tope (o llegó), la barra se ve arriba (sin dólares salvo dueños y administradores)
  const uso = useUsoIA(abierto && hasAI);
  const esCompu = useEsCompu();
  const menu = useNav();

  // Cambió la persona o la empresa (o terminó de cargar): su propia charla
  if (clave !== claveCargada) {
    const m = recordar(clave);
    setClaveCargada(clave);
    setAyuda(m.ayuda);
  }

  useEffect(() => {
    if (!clave || clave !== claveCargada) return;
    // La práctica vive en el Laboratorio de Pipo (Bloque 16): se guarda la charla sin pisar la práctica
    const m = { ...leerMemoria(clave), ayuda };
    enMemoria.set(clave, m);
    guardarMemoria(clave, m);
  }, [clave, claveCargada, ayuda]);

  useEffect(() => {
    const caja = fin.current?.parentElement;
    if (caja) caja.scrollTop = caja.scrollHeight;
  }, [ayuda, pensando, abierto, vivo?.texto.length, vivo?.estado]);

  const contexto: ContextoPipo = {
    contact_id: /^\/crm\/contactos\/([0-9a-f-]{36})/.exec(pathname)?.[1] ?? null,
    lead_id: params.get('oportunidad'),
    pantalla,
    conversacion_id: charla?.id ?? null,
    // 14/10: en Reportes, el período que se está mirando (Pipo explica ese, no siempre 30 días)
    periodo: pantalla === 'reportes' ? params.get('periodo') : null,
  };

  async function preguntar(texto: string) {
    const nuevos = [...ayuda, { rol: 'usuario' as const, texto, hora: new Date().toISOString() }];
    setAyuda(nuevos);
    setPensando(true);
    setVivo({ texto: '', estado: null });
    try {
      const r = await asistenteApi.conversarEnVivo(
        {
          modo: 'ayuda',
          mensajes: paraMandar(nuevos),
          contexto,
        },
        {
          texto: (t) => setVivo((v) => ({ texto: (v?.texto ?? '') + t, estado: null })),
          reiniciar: () => setVivo((v) => ({ texto: '', estado: v?.estado ?? null })),
          estado: (e) => setVivo({ texto: '', estado: e }),
        },
      );
      setAyuda((xs) => [
        ...xs,
        { rol: 'asistente', texto: r.texto, hora: new Date().toISOString(), ...(r.propuestas.length ? { propuestas: r.propuestas } : {}) },
      ]);
    } catch (e) {
      // AU-16 y AU-18: la pregunta no se pierde (vuelve al cuadro para mandarla de nuevo)
      // y, como Pipo solo propone, reintentar no duplica nada
      toast.error((e as Error).message || `${PIPO} no pudo responder. Probá de nuevo.`);
      setAyuda((xs) => xs.slice(0, -1));
      setEntrada((t) => (t.trim() ? t : texto));
    } finally {
      setPensando(false);
      setVivo(null);
    }
  }

  // Acciones rápidas sobre la charla o el mail abierto (Chats y Correo): usan lo mismo
  // que el menú del cuadro para escribir y el panel lateral, en un solo lugar
  async function rapida(id: AccionRapida) {
    if (!charla || pensando) return;
    const mail = charla.canal === 'email';
    if (id === 'falta') return preguntar('¿Qué me falta preguntarle para avanzar?');
    const pedido = id === 'contestar' ? (mail ? 'Proponé la respuesta del mail' : '¿Qué le contesto?') : id === 'resumen' ? (mail ? 'Resumime el hilo' : '¿De qué se habló en esta charla?') : 'Ponerme al día';
    setAyuda((xs) => [...xs, { rol: 'usuario', texto: pedido, hora: new Date().toISOString() }]);
    setPensando(true);
    try {
      let item: Item;
      if (id === 'contestar') {
        const r = await conversacionesApi.sugerir(charla.id);
        item = {
          rol: 'asistente',
          texto: mail ? 'Te propongo esta respuesta para el mail. Corregila si hace falta:' : 'Te propongo esta respuesta. Corregila si hace falta y pasala al cuadro:',
          propuestas: [{ id: crypto.randomUUID(), tipo: 'respuesta', resumen: `Respuesta para ${charla.nombre}`, datos: { texto: r.texto }, extra: { conversacion_id: charla.id, canal: charla.canal } }],
        };
      } else if (id === 'resumen') {
        const r = await conversacionesApi.analizar(charla.id);
        const puedePaso = !!r.proximo_paso && !!r.oportunidad_id && role !== 'viewer' && accesos.embudo === 'editar';
        item = {
          rol: 'asistente',
          texto: `${r.resumen}${r.proximo_paso ? `\n\nPróximo paso sugerido: ${r.proximo_paso} (${r.cuando}).` : ''}`,
          ...(puedePaso
            ? { propuestas: [{ id: crypto.randomUUID(), tipo: 'proximo_paso' as const, resumen: `Poner como próximo paso: ${r.proximo_paso}`, datos: { proxima_accion: r.proximo_paso!, proxima_accion_at: fechaDeCuando(r.cuando) }, extra: { oportunidad_id: r.oportunidad_id!, oportunidad: `La de ${charla.nombre}`, antes: null } }] }
            : {}),
        };
      } else {
        const r = await iaTodosApi.ponermeAlDia(charla.id);
        item = { rol: 'asistente', texto: textoDeMemoria(r.memoria) };
      }
      setAyuda((xs) => [...xs, { ...item, hora: new Date().toISOString() }]);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : `${PIPO} no pudo esta vez. Probá de nuevo.`);
      setAyuda((xs) => xs.slice(0, -1));
    } finally {
      setPensando(false);
    }
  }

  // Una acción pedida desde afuera (el botón de Pipo de la charla, el menú del cuadro)
  useEffect(() => {
    if (!abierto || !hasAI) return;
    const a = tomarAccionPendiente();
    if (a) void rapida(a);
    // rapida cambia en cada render; alcanza con mirar al abrir y al cambiar de charla
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto, hasAI, charla?.id]);

  // Un archivo para Pipo (audio, imagen o texto): se transcribe o describe y entra a la charla como algo que dijo la persona
  async function adjuntar(f: File) {
    setPensando(true);
    try {
      const r = await iaTodosApi.adjuntoPipo(f);
      setPensando(false);
      await preguntar(`${r.texto}\n\n¿Qué hago con esto?`);
    } catch (e) {
      setPensando(false);
      toast.error(e instanceof ApiError ? e.message : 'Pipo no pudo leer el archivo.');
    }
  }

  function marcar(indice: number, id: string, estado: 'hecha' | 'descartada', hecho?: { texto: string; link?: string }) {
    setAyuda((xs) => xs.map((m, i) => (i === indice ? { ...m, estados: { ...(m.estados ?? {}), [id]: { estado, ...(hecho ?? {}) } } } : m)));
    if (estado === 'hecha') refrescarAlertas();
  }

  const usarRespuesta = (conversacion: string) => (charla && charla.id === conversacion && charla.usarRespuesta ? (t: string) => {
    charla.usarRespuesta?.(t);
    setAbierto(false);
  } : null);

  return (
    <>
      {/* 04/10 (Maxi): Pipo se abre como ventana flotante, en la misma esquina del botón;
          no achica ni corre la página. En el celular, también flotante, con márgenes. */}
      <DialogPrimitive.Root open={abierto} onOpenChange={setAbierto} modal={!esCompu}>
        <DialogPrimitive.Portal>
          {!esCompu && (
            <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/20 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
          )}
          <DialogPrimitive.Content
            aria-describedby={undefined}
            onInteractOutside={(e) => esCompu && e.preventDefault()}
            // Sin el aro de foco en la X al abrir: el foco va a la ventana misma
            onOpenAutoFocus={(e) => {
              e.preventDefault();
              if (!esCompu) ventana.current?.focus();
            }}
            ref={ventana}
            tabIndex={-1}
            data-pipo-ventana
            className={cn(
              'fixed z-50 flex origin-bottom-right flex-col overflow-hidden rounded-xl border border-line-soft bg-sheet shadow-pop outline-none',
              'inset-x-2 top-[calc(var(--barra-soporte,0px)+env(safe-area-inset-top)+4rem)] bottom-[calc(env(safe-area-inset-bottom)+0.5rem)]',
              'lg:inset-x-auto lg:top-auto lg:right-6 lg:bottom-6 lg:h-[min(640px,calc(100dvh-3rem))] lg:w-[400px]',
              'ease-out data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=closed]:duration-150 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=open]:slide-in-from-bottom-2 data-[state=open]:duration-200',
            )}
          >
          <DialogPrimitive.Title className="sr-only">{PIPO}, tu copiloto</DialogPrimitive.Title>
          {/* CV-89 (maqueta): Pipo grande, "Te ayudo con tu día" y la X */}
          <header className="flex items-center gap-3 border-b border-line-soft px-4 py-3.5">
            {/* CV-75: en el panel abierto, Pipo con movimiento (versión chica, ~70 KB, se pausa al cerrar) */}
            <PipoAnimado variante="chico" className="size-10 shrink-0" />
            <span className="min-w-0 flex-1">
              <span className="block text-lg leading-tight font-semibold">{PIPO}</span>
              <span className="block text-sm text-ink-soft">Te ayudo con tu día</span>
            </span>
            {/* CV-26: practicar se hace solo en Configuración → Laboratorio de Pipo; acá solo se pregunta */}
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setAbierto(false)}
              aria-label="Cerrar"
            >
              <X className="size-5" />
            </Button>
          </header>
          {charla && (
            <div className="flex items-center gap-2 border-b border-line-soft bg-paper px-4 py-2 text-2xs text-ink-soft" data-pipo-sobre>
              <MessagesSquare className="size-3.5 shrink-0" />
              <span className="truncate">
                Trabajando sobre {charla.canal === 'email' ? 'el mail de' : 'la charla con'} <span className="font-medium text-ink">{charla.nombre}</span>
              </span>
            </div>
          )}

          {charla && datosCharla && (
            <div className="max-h-[40%] shrink-0 overflow-y-auto border-b border-line-soft px-4 py-3" data-pipo-datos>
              {datosCharla}
            </div>
          )}
          {hasAI && uso && mostrarEnPipo(uso) && (
            <div className="border-b border-line-soft bg-sheet px-4 py-2.5" data-pipo-uso-ia>
              <BarraUsoIA uso={uso} gestion={gestion} compacta />
            </div>
          )}
          {!hasAI ? (
            <div className="flex flex-1 flex-col items-start justify-center gap-2 p-6">
              <p className="text-base font-medium">
                La IA está apagada para tu empresa
              </p>
              <p className="text-2sm text-ink-soft">
                Se prende en Configuración → Automatizaciones.
                {!gestion && ' Pedíselo a quien administra el CRM.'}
              </p>
              {gestion && (
                <Button size="sm" variant="outline" asChild onClick={() => setAbierto(false)}>
                  <Link to="/crm/ajustes?seccion=automatizaciones">Ir a Automatizaciones</Link>
                </Button>
              )}
            </div>
          ) : (
            <>
              <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto bg-paper px-4 py-4">
                {!ayuda.length && (
                  <InicioPipo
                    pantalla={pantalla}
                    charla={charla}
                    pensando={pensando}
                    onRapida={rapida}
                    onIr={() => setAbierto(false)}
                    onPreguntar={(q) => (q.includes('…') ? toast.message('Escribilo abajo con los datos que faltan') : preguntar(q))}
                  />
                )}
                {ayuda.map((m, i) => (
                  <Burbuja
                    key={i}
                    m={m}
                    lado={m.rol === 'usuario' ? 'yo' : 'otro'}
                    nueva={i >= nuevasDesde}
                    onEstado={(id, e, h) => marcar(i, id, e, h)}
                    usarRespuesta={usarRespuesta}
                    menu={menu}
                    onIr={() => !esCompu && setAbierto(false)}
                  />
                ))}
                {pensando && vivo?.texto ? (
                  // Lo que va escribiendo, en su globo (al terminar lo reemplaza la respuesta completa)
                  <div className="flex justify-start" data-pipo-en-vivo>
                    <div className="max-w-[88%] rounded-2xl rounded-bl-md border border-line-soft bg-sheet px-3.5 py-2.5 text-sm leading-relaxed">
                      <TextoIA texto={vivo.texto} />
                    </div>
                  </div>
                ) : pensando ? (
                  <div
                    className="flex items-center gap-1.5 px-1 text-2sm text-ink-soft"
                    aria-live="polite"
                    data-pipo-estado
                  >
                    <PipoCara tamano="sm" className="animate-pulse" />{' '}
                    {vivo?.estado ?? `${PIPO} está pensando…`}
                  </div>
                ) : null}
                <div ref={fin} />
              </div>
              {ayuda.length > 0 && (
                // La fila entera con el mismo fondo que la charla (en el celular quedaba una franja blanca)
                <div className="flex w-full items-center gap-3 bg-paper px-4 pb-2">
                  <button
                    type="button"
                    onClick={() => setAyuda([])}
                    data-pipo-de-nuevo
                    className="inline-flex items-center gap-1 text-left text-2xs text-ink-soft hover:text-ink"
                  >
                    <RotateCcw className="size-3" /> Empezar de nuevo
                  </button>
                  {charla && (
                    <span className="ms-auto flex gap-2">
                      {(['contestar', 'resumen'] as const).map((a) => (
                        <button key={a} type="button" disabled={pensando} onClick={() => rapida(a)} className="text-2xs font-medium text-violeta hover:underline disabled:opacity-50">
                          {a === 'contestar' ? (charla.canal === 'email' ? 'Proponé la respuesta' : '¿Qué le contesto?') : 'Resumir'}
                        </button>
                      ))}
                    </span>
                  )}
                </div>
              )}
              <Escribir
                texto={entrada}
                setTexto={setEntrada}
                onEnviar={preguntar}
                onAdjunto={adjuntar}
                deshabilitado={pensando}
                placeholder={charla ? `Preguntá sobre ${charla.canal === 'email' ? 'este mail' : 'la charla'}…` : `Escribile a ${PIPO}…`}
              />
            </>
          )}
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </>
  );
}
