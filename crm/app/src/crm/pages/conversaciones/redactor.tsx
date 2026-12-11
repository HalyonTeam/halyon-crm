import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  Mic,
  Paperclip,
  Pencil,
  SendHorizontal,
  Store,
  Wand2,
  StickyNote,
  Trash2,
  UserRound,
  X,
  Zap,
} from '@/components/iconos';
import { toast } from 'sonner';
import { snippetsApi, type ApiSnippet, type Mensaje } from '@/lib/crm-api';
import { cn } from '@/lib/utils';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { textoCita } from './burbuja';
import { ACEPTA_ARCHIVOS, avisarAlPasarAResponder, modoAlUsarPropuesta, modoEfectivo, usarPropuesta, type Borrador, type ModoRedactor } from './util';
import { MarcaIA, PIPO, PipoCara, TarjetaIA } from '@/components/halyon/pipo';
import { Button } from '@/components/ui/button';
import { ConfirmarAccion, type PedidoConfirmar } from '@/components/halyon/confirmar';
import { AdministrarRespuestas } from './respuestas-rapidas';
import { ElegirProducto } from './elegir-producto';

export type { ModoRedactor } from './util';

// ─── Respuestas rápidas ───────────────────────────────────────────────────────

let cacheRapidas: ApiSnippet[] | null = null;

function useRespuestasRapidas() {
  const [lista, setLista] = useState<ApiSnippet[]>(cacheRapidas ?? []);
  const recargar = useCallback(() => {
    snippetsApi
      .list()
      .then((l) => {
        cacheRapidas = l;
        setLista(l);
      })
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!cacheRapidas) recargar();
  }, [recargar]);
  return { lista, recargar };
}

function completar(cuerpo: string, nombre: string) {
  const primero = nombre.split(' ')[0] ?? '';
  return cuerpo.replace(/\{\{?\s*nombre\s*\}?\}/gi, primero);
}

// ─── Grabador de notas de voz ─────────────────────────────────────────────────

const TIPOS_AUDIO = [
  'audio/ogg;codecs=opus',
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
];
const MAX_SEG = 5 * 60;

function Grabador({
  onListo,
  onCancelar,
}: {
  onListo: (b: Blob) => void;
  onCancelar: () => void;
}) {
  const [seg, setSeg] = useState(0);
  const rec = useRef<MediaRecorder | null>(null);
  const partes = useRef<Blob[]>([]);
  const cancelado = useRef(false);

  useEffect(() => {
    let flujo: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    (async () => {
      try {
        flujo = await navigator.mediaDevices.getUserMedia({ audio: true });
        const tipo = TIPOS_AUDIO.find((t) => MediaRecorder.isTypeSupported(t));
        const r = new MediaRecorder(
          flujo,
          tipo ? { mimeType: tipo } : undefined,
        );
        rec.current = r;
        r.ondataavailable = (e) => e.data.size && partes.current.push(e.data);
        r.onstop = () => {
          flujo?.getTracks().forEach((t) => t.stop());
          if (!cancelado.current)
            onListo(
              new Blob(partes.current, {
                type: r.mimeType || tipo || 'audio/webm',
              }),
            );
        };
        r.start(250);
        timer = setInterval(() => setSeg((s) => s + 1), 1000);
      } catch {
        toast.error(
          'No pudimos usar el micrófono. Revisá el permiso del navegador.',
        );
        onCancelar();
      }
    })();
    return () => {
      if (timer) clearInterval(timer);
      if (rec.current?.state === 'recording') {
        cancelado.current = true;
        rec.current.stop();
      }
      flujo?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (seg >= MAX_SEG && rec.current?.state === 'recording')
      rec.current.stop();
  }, [seg]);

  return (
    <div className="flex h-12 flex-1 items-center gap-3 rounded-full border border-borde-suave bg-panel px-2 shadow-flotante">
      <button
        type="button"
        onClick={() => {
          cancelado.current = true;
          rec.current?.stop();
          onCancelar();
        }}
        className="flex size-9 items-center justify-center rounded-full text-ink-soft hover:bg-paper-2 hover:text-rojo"
        aria-label="Descartar el audio"
      >
        <Trash2 className="size-[18px]" />
      </button>
      <span
        className="size-2.5 animate-pulse rounded-full bg-rojo-punto"
        aria-hidden="true"
      />
      <span className="flex-1 text-base tabular-nums" aria-live="polite">
        {Math.floor(seg / 60)}:{String(seg % 60).padStart(2, '0')}
        <span className="ms-2 text-2sm text-ink-soft">Grabando…</span>
      </span>
      <button
        type="button"
        onClick={() => rec.current?.state === 'recording' && rec.current.stop()}
        className="flex size-10 items-center justify-center rounded-full bg-primario text-primario-texto"
        aria-label="Mandar el audio"
      >
        <SendHorizontal className="size-[18px]" />
      </button>
    </div>
  );
}

// ─── Redactor ─────────────────────────────────────────────────────────────────

export function Redactor({
  nombreContacto,
  respondiendo,
  onCancelarRespuesta,
  onEnviarTexto,
  onNota,
  onArchivo,
  onAudio,
  onMejorar,
  soloNota = false,
  deshabilitado,
  borrador,
  onBorrador,
  conProductos = false,
  onComoCliente,
  onModoElegido,
  avisoAlResponder = null,
  onPipo,
  pipoAviso = false,
  conversacionId,
}: {
  /** CV-165: la charla abierta (los links de productos llevan su código para saber si los abrió). */
  conversacionId?: string | null;
  /** Abre la ventana de Pipo, que ya sabe qué charla está abierta (sin esto, no hay botón). */
  onPipo?: () => void;
  /** Pipo encontró datos nuevos para guardar: el puntito violeta en su botón. */
  pipoAviso?: boolean;
  /** Charla de prueba (CV-20): el modo que se eligió a mano, para recordarlo en esa charla. */
  onModoElegido?: (modo: ModoRedactor) => void;
  /**
   * Charla de prueba con el agente prendido (CV-20): antes de mandar como el
   * negocio se pregunta con este texto (el agente se calla 30 minutos).
   */
  avisoAlResponder?: string | null;
  /**
   * Charla de una cuenta de prueba, para Halyon (Super Admin o soporte):
   * escribir como si fuera el cliente. Entra como mensaje entrante, por el
   * mismo camino que uno real (Pipo, avisos y el agente reaccionan igual).
   */
  onComoCliente?: (texto: string) => Promise<boolean>;
  /** La IA mejora lo que está escrito (P15). */
  onMejorar?: (texto: string) => Promise<string | null>;
  nombreContacto: string;
  respondiendo: Mensaje | null;
  onCancelarRespuesta: () => void;
  onEnviarTexto: (texto: string) => Promise<boolean>;
  onNota: (texto: string) => Promise<boolean>;
  onArchivo: (f: File) => void;
  onAudio: (b: Blob) => void;
  /** Ventana de 24 h cerrada: solo se pueden dejar notas internas. */
  soloNota?: boolean;
  deshabilitado?: string | null;
  /** Lo escrito y en qué modo (AU-06): los dos se guardan juntos por charla. */
  borrador: Borrador;
  onBorrador: (cambio: (b: Borrador) => Borrador) => void;
  /** La empresa vende productos (V1): botón para mandar uno como link o con la foto. */
  conProductos?: boolean;
}) {
  // El modo vive con el borrador (AU-06): al volver a una charla con una nota a
  // medias, vuelve en Nota. Nunca cambia solo de Nota a Responder.
  const texto = borrador.texto;
  const modo: ModoRedactor = modoEfectivo(borrador.modo, { soloNota, comoCliente: !!onComoCliente });
  const setTexto = useCallback((t: string) => onBorrador((b) => ({ ...b, texto: t })), [onBorrador]);
  const setModo = useCallback((m: ModoRedactor) => onBorrador((b) => ({ ...b, modo: m })), [onBorrador]);
  /** El modo que se elige a mano (se recuerda en las charlas de prueba). */
  const elegirModo = (m: ModoRedactor) => {
    setModo(m);
    onModoElegido?.(m);
  };
  // "¿Seguro?" en la misma pantalla: en el navegador de Maxi no existe confirm() (CV-19)
  const [pedido, setPedido] = useState<PedidoConfirmar | null>(null);
  // Charla de prueba para quien puede escribir como el cliente: los dos modos se distinguen fuerte (CV-20)
  const prueba = !!onComoCliente;
  const [enviando, setEnviando] = useState(false);
  const [grabando, setGrabando] = useState(false);
  // Lo que propone Pipo sale como borrador aparte (CH-4, PR-11): se usa o se descarta
  const [pipo, setPipo] = useState<{ tipo: 'respuesta' | 'mejora' | 'resumen'; texto: string } | null>(null);
  const [pensando, setPensando] = useState<'respuesta' | 'mejora' | 'resumen' | null>(null);
  const [falloPipo, setFalloPipo] = useState<string | null>(null);
  const [elegida, setElegida] = useState(0);
  const [rapidasAbiertas, setRapidasAbiertas] = useState(false);
  const [productosAbiertos, setProductosAbiertos] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const archivo = useRef<HTMLInputElement>(null);
  const { lista: rapidas, recargar: recargarRapidas } = useRespuestasRapidas();
  const [administrar, setAdministrar] = useState(false);
  const esTactil = useMemo(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia('(hover: none)').matches,
    [],
  );

  // Con la ventana de 24 h cerrada solo hay notas: se guarda así (de Nota a Responder no se vuelve solo)
  useEffect(() => {
    if (soloNota && borrador.modo === 'responder') setModo('nota');
  }, [soloNota, borrador.modo, setModo]);

  /** Pasar a Responder a mano. Si hay algo escrito como nota, se pregunta antes (AU-06). */
  function pasarAResponder() {
    if (modo === 'responder') return;
    const pasar = () => {
      setPedido(null);
      elegirModo('responder');
    };
    if (avisarAlPasarAResponder(modo, texto)) {
      setPedido({ titulo: '¿Pasar a Responder?', texto: 'Lo que escribiste es una nota interna. Si pasás a Responder, al tocar Mandar le llega al cliente.', si: 'Pasar a Responder', onSi: pasar });
      return;
    }
    if (modo === 'cliente' && texto.trim()) {
      setPedido({ titulo: '¿Pasar a responder como el negocio?', texto: 'Lo que escribiste es como el cliente. Si pasás a Responder, al tocar Mandar sale como respuesta del negocio.', si: 'Pasar a Responder', onSi: pasar });
      return;
    }
    pasar();
  }

  // Alto automático del cuadro de texto
  useEffect(() => {
    const a = area.current;
    if (!a) return;
    a.style.height = 'auto';
    // Con el borde sumado (si no, sobraba un píxel y aparecía la barrita de scroll con la caja vacía)
    const alto = a.scrollHeight + (a.offsetHeight - a.clientHeight);
    a.style.height = `${Math.min(alto, 180)}px`;
    a.style.overflowY = alto > 180 ? 'auto' : 'hidden';
  }, [texto]);

  useEffect(() => {
    if (respondiendo) area.current?.focus();
  }, [respondiendo]);

  const busquedaRapida =
    modo === 'responder' && texto.startsWith('/') && !texto.includes('\n')
      ? texto.slice(1).toLowerCase()
      : null;
  const sugeridas = useMemo(() => {
    if (busquedaRapida === null) return [];
    return rapidas
      .filter(
        (r) =>
          !busquedaRapida ||
          r.shortcut.toLowerCase().includes(busquedaRapida) ||
          r.label.toLowerCase().includes(busquedaRapida),
      )
      .slice(0, 6);
  }, [busquedaRapida, rapidas]);

  function usarRapida(r: ApiSnippet) {
    setTexto(completar(r.body, nombreContacto));
    setRapidasAbiertas(false);
    setElegida(0);
    requestAnimationFrame(() => area.current?.focus());
  }

  async function enviar(confirmado = false) {
    const t = texto.trim();
    if (!t || enviando) return;
    // CV-20: en una charla de prueba, responder como el negocio calla al agente 30 minutos. Se avisa antes.
    if (modo === 'responder' && avisoAlResponder && !confirmado) {
      setPedido({
        titulo: '¿Mandarlo como el negocio?',
        texto: avisoAlResponder,
        si: 'Mandarlo igual',
        onSi: () => {
          setPedido(null);
          void enviar(true);
        },
      });
      return;
    }
    setEnviando(true);
    const ok = modo === 'nota' ? await onNota(t) : modo === 'cliente' && onComoCliente ? await onComoCliente(t) : await onEnviarTexto(t);
    setEnviando(false);
    if (ok) {
      setTexto('');
      area.current?.focus();
    }
  }

  async function pedirAPipo(tipo: 'mejora') {
    const fn = onMejorar ? () => onMejorar(texto) : undefined;
    if (!fn || pensando) return;
    setPensando(tipo);
    setFalloPipo(null);
    setPipo(null);
    try {
      const r = await fn();
      if (r) setPipo({ tipo, texto: r });
      else setFalloPipo('Pipo no pudo armarlo esta vez. Probá de nuevo en un rato.');
    } finally {
      setPensando(null);
    }
  }

  function usarPipo() {
    if (!pipo) return;
    // Un resumen va como nota interna (el cliente no lo ve). Una respuesta no
    // convierte en mensaje una nota que ya estaba escrita (AU-06).
    const nuevoModo = modoAlUsarPropuesta(modo, texto, pipo.tipo);
    if (nuevoModo === 'nota' && modo === 'nota' && pipo.tipo === 'respuesta') toast.info('Quedó como nota interna, junto a lo que ya habías escrito. Para mandarlo, pasá a Responder.');
    const propuesta = pipo;
    onBorrador((b) => ({ texto: usarPropuesta(b.texto, propuesta.texto, propuesta.tipo), modo: nuevoModo }));
    setPipo(null);
    requestAnimationFrame(() => area.current?.focus());
  }

  if (deshabilitado) {
    return (
      <div className="border-t border-line-soft bg-sheet px-4 py-4 text-center text-2sm text-ink-soft">
        {deshabilitado}
      </div>
    );
  }

  const nota = modo === 'nota';
  const cliente = modo === 'cliente';
  /** CV-20: en una charla de prueba, el botón dice qué se manda y quién lo manda. */
  const botonMandarPrueba = (clase = '') => (
    <button
      type="button"
      onClick={() => void enviar()}
      disabled={!texto.trim() || enviando}
      data-mandar={modo}
      className={cn(
        'inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-2sm font-medium whitespace-nowrap transition-[opacity,scale] active:scale-[0.97] disabled:opacity-40 lg:h-8',
        cliente ? 'bg-azul text-white dark:text-paper' : nota ? 'bg-ambar text-white dark:text-paper' : 'bg-primario text-primario-texto',
        clase,
      )}
    >
      {cliente ? <UserRound className="size-4" /> : nota ? <StickyNote className="size-4" /> : <Store className="size-4" />}
      {cliente ? 'Mandar como el cliente' : nota ? 'Guardar la nota' : 'Responder como el negocio'}
    </button>
  );
  // Como el cliente se escribe solo texto: sin adjuntos, productos ni respuestas rápidas
  const soloTexto = nota || cliente;
  return (
    <div className="bg-paper px-3 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-4">
      {/* Tanda 2 (10/10, como el inbox de baked): una caja blanca con las pestañas en segmentado,
          las respuestas rápidas en chips, el texto y abajo los íconos y el botón redondo.
          CV-154 (11/10): más baja, con menos aire entre las partes (de 148 a ~124 px) */}
      <div className="rounded-2xl bg-panel px-3 pt-2 pb-2 shadow-flotante ring-1 ring-borde-suave">
      <div className="mb-1 flex items-center gap-2 whitespace-nowrap">
      <div
        className="inline-flex h-8 shrink-0 items-center gap-0.5 rounded-full bg-caja-2 p-0.5"
        role="tablist"
        aria-label="Qué querés escribir"
      >
        {/* En una charla de prueba, "Como el cliente" va primero: es lo que se usa para probar (CV-20) */}
        {prueba && (
          <button
            type="button"
            role="tab"
            aria-selected={cliente}
            onClick={() => elegirModo('cliente')}
            data-como-cliente
            title="Charla de prueba: lo que escribas entra como si te lo mandara el cliente"
            className={cn(
              'inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-2sm font-medium transition-[color,background-color,box-shadow] duration-150',
              cliente ? 'segmento-elegido !text-azul' : 'text-ink-soft hover:text-ink',
            )}
          >
            <UserRound className="size-3.5" />
            <span className="hidden sm:inline">Como el cliente</span>
            <span className="sm:hidden">Cliente</span>
          </button>
        )}
        {!soloNota && (
          <button
            type="button"
            role="tab"
            aria-selected={!soloTexto}
            onClick={pasarAResponder}
            data-como-negocio
            className={cn(
              'inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-2sm font-medium transition-[color,background-color,box-shadow] duration-150',
              !soloTexto ? 'segmento-elegido' : 'text-ink-soft hover:text-ink',
            )}
          >
            {prueba ? (
              <>
                <Store className="size-3.5" />
                <span className="hidden sm:inline">Responder como el negocio</span>
                <span className="sm:hidden">Negocio</span>
              </>
            ) : (
              'Responder'
            )}
          </button>
        )}
        <button
          type="button"
          role="tab"
          aria-selected={nota}
          onClick={() => elegirModo('nota')}
          className={cn(
            'inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-2sm font-medium transition-[color,background-color,box-shadow] duration-150',
            nota ? 'segmento-elegido !text-ambar' : 'text-ink-soft hover:text-ink',
          )}
        >
          Nota
          <span className={cn(prueba && 'hidden')}> interna</span>
        </button>
      </div>
        {/* Pipo en la charla va en un solo lugar (Maxi, 04/10): acá, a la derecha de las pestañas */}
        {onPipo && (
          <button
            type="button"
            onClick={onPipo}
            data-pipo-charla
            data-pipo-aviso={pipoAviso ? '' : undefined}
            aria-label={pipoAviso ? `${PIPO}: encontró datos nuevos para guardar` : `Preguntale a ${PIPO} sobre esta charla`}
            title={pipoAviso ? `${PIPO} encontró datos nuevos para guardar` : `${PIPO}: qué le contesto, un resumen y lo que falta`}
            className="relative ms-auto inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-2sm font-medium text-violeta transition-colors hover:bg-violeta-bg"
          >
            <PipoCara tamano="sm" className="size-5" />
            {PIPO}
            {pipoAviso && (
              <span className="absolute top-0.5 left-5 flex size-2.5" aria-hidden="true">
                <span className="absolute inset-0 rounded-full bg-acento opacity-60 motion-safe:animate-ping motion-safe:[animation-duration:2s]" />
                <span className="relative size-2.5 rounded-full bg-acento ring-2 ring-sheet" />
              </span>
            )}
          </button>
        )}
      </div>

      {pipo && (
        <TarjetaIA
          className="mb-2"
          pie={
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" onClick={usarPipo}>
                {pipo.tipo === 'resumen' ? 'Pasar a nota interna' : pipo.tipo === 'mejora' ? 'Usar esta versión' : 'Usar'}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setPipo(null)}>
                Descartar
              </Button>
              <span className="text-2xs text-ink-soft">{pipo.tipo === 'resumen' ? 'El cliente no la ve.' : 'Nada se manda hasta que toques Enviar.'}</span>
            </div>
          }
        >
          <MarcaIA estado="sugerencia" />
          <p className="max-h-40 overflow-y-auto text-sm whitespace-pre-wrap">{pipo.texto}</p>
        </TarjetaIA>
      )}
      {falloPipo && (
        <div className="mb-2 flex items-center justify-between gap-2 rounded-md bg-rojo-bg px-3 py-2">
          <MarcaIA estado="fallo" motivo={falloPipo} />
          <button type="button" onClick={() => setFalloPipo(null)} className="rounded p-1 text-ink-soft hover:bg-paper-3" aria-label="Cerrar aviso">
            <X className="size-4" />
          </button>
        </div>
      )}

      {cliente && (
        // Que se note que esto NO es una respuesta: entra como mensaje del cliente
        <p
          data-aviso-cliente
          role="status"
          className="mb-2 flex items-center gap-2 rounded-md border border-azul/40 bg-azul-bg px-3 py-1.5 text-2sm font-medium text-azul"
        >
          <UserRound className="size-4 shrink-0" />
          <span>
            Escribís como {nombreContacto}, el cliente (prueba).{' '}
            <span className="font-normal">Entra como si te lo mandara por el chat, y el agente y {PIPO} reaccionan como con uno real.</span>
          </span>
        </p>
      )}
      {prueba && modo === 'responder' && (
        // CV-20: que se note que esto sale como el negocio (y calla al agente)
        <p
          data-aviso-negocio
          role="status"
          className="mb-2 flex items-center gap-2 rounded-md border border-line-strong bg-paper-3 px-3 py-1.5 text-2sm font-medium text-ink"
        >
          <Store className="size-4 shrink-0" />
          <span>
            Respondés como el negocio: le llega a {nombreContacto} como mensaje de la empresa.{' '}
            {avisoAlResponder && <span className="font-normal">El agente se calla 30 minutos en esta charla.</span>}
          </span>
        </p>
      )}
      {respondiendo && !soloTexto && (
        <div className="mb-2 flex items-start gap-2 rounded-md border-l-[3px] border-violeta bg-paper-2 px-3 py-1.5">
          <div className="min-w-0 flex-1">
            <p className="text-2xs font-semibold text-violeta">
              Respondiendo a{' '}
              {respondiendo.direction === 'inbound'
                ? nombreContacto
                : 'tu mensaje'}
            </p>
            <p className="truncate text-2sm text-ink-soft">
              {textoCita({
                body: respondiendo.body,
                type: respondiendo.type,
                nombre: respondiendo.media_nombre,
              })}
            </p>
          </div>
          <button
            type="button"
            onClick={onCancelarRespuesta}
            className="rounded p-1 text-ink-soft hover:bg-paper-3"
            aria-label="No responder a ese mensaje"
          >
            <X className="size-4" />
          </button>
        </div>
      )}

      <div className="relative flex flex-col">
        {sugeridas.length > 0 && (
          <ul
            role="listbox"
            aria-label="Respuestas rápidas"
            className="absolute right-0 bottom-full left-0 z-20 mb-2 max-h-72 overflow-y-auto rounded-xl border border-borde-suave bg-panel p-1.5 shadow-flotante"
          >
            {sugeridas.map((r, i) => (
              <li key={r.id} role="option" aria-selected={i === elegida}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => usarRapida(r)}
                  className={cn(
                    'flex w-full flex-col rounded-md px-3 py-2 text-left',
                    i === elegida ? 'bg-paper-2' : 'hover:bg-paper-2',
                  )}
                >
                  <span className="text-2sm font-medium">
                    <span className="text-ink-soft">/{r.shortcut}</span> ·{' '}
                    {r.label}
                  </span>
                  <span className="line-clamp-1 text-2xs text-ink-soft">
                    {r.body}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {/* Tanda 2: las respuestas rápidas a mano, en chips (con el cuadro vacío; con "/" se buscan) */}
        {!grabando && !soloTexto && !texto.trim() && rapidas.length > 0 && (
          <div className="-mx-1 mb-2 flex gap-1.5 overflow-x-auto px-1 [scrollbar-width:none]" aria-label="Respuestas rápidas">
            {rapidas.slice(0, 6).map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => usarRapida(r)}
                title={r.body}
                data-chip-rapida
                className="h-7 shrink-0 rounded-full border border-borde px-3 text-2xs font-medium text-tinta-2 transition-colors hover:border-borde-fuerte hover:bg-caja hover:text-ink"
              >
                {r.label}
              </button>
            ))}
          </div>
        )}
        {grabando ? (
          <Grabador
            onCancelar={() => setGrabando(false)}
            onListo={(b) => {
              setGrabando(false);
              onAudio(b);
            }}
          />
        ) : (
          <>
            <textarea
              ref={area}
              value={texto}
              rows={1}
              onChange={(e) => {
                setTexto(e.target.value);
                setElegida(0);
              }}
              onPaste={(e) => {
                const f = Array.from(e.clipboardData.files)[0];
                if (f && !soloTexto) {
                  e.preventDefault();
                  onArchivo(f);
                }
              }}
              onKeyDown={(e) => {
                if (sugeridas.length) {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setElegida((i) => (i + 1) % sugeridas.length);
                    return;
                  }
                  if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setElegida(
                      (i) => (i - 1 + sugeridas.length) % sugeridas.length,
                    );
                    return;
                  }
                  if (e.key === 'Enter' || e.key === 'Tab') {
                    e.preventDefault();
                    usarRapida(sugeridas[elegida]!);
                    return;
                  }
                  if (e.key === 'Escape') {
                    setTexto('');
                    return;
                  }
                }
                if (
                  e.key === 'Enter' &&
                  !e.shiftKey &&
                  !esTactil &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  enviar();
                }
              }}
              placeholder={
                cliente
                  ? `Escribí como ${nombreContacto.split(' ')[0] || 'el cliente'} (el cliente)`
                  : prueba && modo === 'responder'
                  ? `Respuesta del negocio a ${nombreContacto.split(' ')[0] || 'el cliente'}`
                  : nota
                  ? // CV-86: el aviso de que no le llega al cliente se dice una sola vez (abajo, junto a "Guardar nota")
                    'Escribí la nota'
                  : esTactil
                    ? 'Mensaje'
                    : // CV-86: el texto largo ("o tocá / para respuestas") no entraba; lo de "/" queda en el botón del rayo
                      'Escribí un mensaje'
              }
              aria-label={cliente ? 'Mensaje como el cliente (prueba)' : nota ? 'Nota interna' : 'Mensaje'}
              className={cn(
                'min-h-9 w-full resize-none rounded-xl border px-3 py-1.5 text-sm leading-[1.45] placeholder:text-ink-faint focus:outline-none',
                cliente ? 'border-azul/30 bg-azul-bg' : nota ? 'border-ambar/15 bg-ambar-bg/55' : 'border-transparent bg-transparent px-1.5',
              )}
            />
            <div className="mt-1 flex items-center gap-1">
            {!soloTexto && (
              <div className="flex shrink-0 items-center">
                <input
                  ref={archivo}
                  type="file"
                  className="hidden"
                  accept={ACEPTA_ARCHIVOS}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) onArchivo(f);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => archivo.current?.click()}
                  className="flex size-8 items-center justify-center rounded-full text-ink-soft hover:bg-caja hover:text-ink"
                  aria-label="Adjuntar un archivo"
                  title="Adjuntar foto, video o documento"
                >
                  <Paperclip className="size-[18px]" />
                </button>
                {conProductos && (
                  <ElegirProducto
                    conversacionId={conversacionId}
                    open={productosAbiertos}
                    onOpenChange={setProductosAbiertos}
                    onTexto={(t) => {
                      setTexto(texto.trim() ? `${texto.trim()}\n${t}` : t);
                      setProductosAbiertos(false);
                      area.current?.focus();
                    }}
                    onFoto={(f) => {
                      onArchivo(f);
                      setProductosAbiertos(false);
                    }}
                  />
                )}
                <Popover
                  open={rapidasAbiertas}
                  onOpenChange={setRapidasAbiertas}
                >
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      className="flex size-8 items-center justify-center rounded-full text-ink-soft hover:bg-caja hover:text-ink"
                      aria-label="Respuestas rápidas"
                      title="Respuestas rápidas (o escribí / en el mensaje)"
                    >
                      <Zap className="size-[18px]" />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent align="start" side="top" className="w-80 p-1">
                    {rapidas.length === 0 ? (
                      <p className="px-3 py-3 text-2sm text-ink-soft">
                        Todavía no hay respuestas rápidas: son textos que usás seguido.
                      </p>
                    ) : (
                      <ul className="max-h-80 overflow-y-auto">
                        {rapidas.map((r) => (
                          <li key={r.id}>
                            <button
                              type="button"
                              onClick={() => usarRapida(r)}
                              className="flex w-full flex-col rounded-md px-3 py-2 text-left hover:bg-paper-2"
                            >
                              <span className="text-2sm font-medium">
                                {r.label}
                              </span>
                              <span className="line-clamp-2 text-2xs text-ink-soft">
                                {r.body}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setRapidasAbiertas(false);
                        setAdministrar(true);
                      }}
                      className="mt-1 flex w-full items-center gap-2 rounded-md border-t border-line-soft px-3 py-2 text-left text-2sm font-medium text-ink-soft hover:bg-paper-2 hover:text-ink"
                    >
                      <Pencil className="size-4" /> {rapidas.length ? 'Cargar o editar respuestas' : 'Cargar la primera'}
                    </button>
                  </PopoverContent>
                </Popover>
                {/* "Mejorar lo que escribí" (Pipo, sin su carita: Maxi, 04/10) */}
                {onMejorar && (
                  <button
                    type="button"
                    onClick={() => void pedirAPipo('mejora')}
                    disabled={!!pensando || texto.trim().length < 4}
                    className={cn('flex size-8 items-center justify-center rounded-full text-ink-soft hover:bg-caja hover:text-ink disabled:opacity-40', pensando && 'animate-pulse text-violeta')}
                    aria-label="Mejorar lo que escribí"
                    title="Mejorar lo que escribí: más claro y amable, sin inventar nada"
                    data-mejorar
                  >
                    <Wand2 className="size-[18px]" />
                  </button>
                )}
              </div>
            )}
              {nota && (
                // Resguardo visual (AU-06): que se note siempre que esto NO le llega al cliente. CV-86: una sola vez y corto
                <p data-aviso-nota role="status" className="flex min-w-0 items-center gap-1.5 ps-1 text-2xs font-medium text-ambar">
                  <StickyNote className="size-3.5 shrink-0" />
                  <span>El cliente no la ve</span>
                </p>
              )}
              <span className="flex-1" />
              {!soloTexto && !prueba && (
                <button
                  type="button"
                  onClick={() => {
                    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
                      toast.error('Este navegador no deja grabar audio.');
                      return;
                    }
                    setGrabando(true);
                  }}
                  className="flex size-8 shrink-0 items-center justify-center rounded-full text-ink-soft hover:bg-caja hover:text-ink"
                  aria-label="Grabar una nota de voz"
                  title="Grabar una nota de voz"
                >
                  <Mic className="size-[18px]" />
                </button>
              )}
              {prueba ? (
                botonMandarPrueba('hidden shrink-0 sm:inline-flex')
              ) : (
                // Tanda 2: mandar es un círculo negro con la flecha; la nota, una píldora que dice qué hace
                <button
                  type="button"
                  onClick={() => void enviar()}
                  disabled={!texto.trim() || enviando}
                  data-mandar={modo}
                  className={cn(
                    'toque-44 inline-flex h-8 shrink-0 items-center justify-center rounded-full bg-primario text-primario-texto transition-[opacity,scale,background-color] duration-150 hover:bg-primario-hover active:scale-[0.94] disabled:opacity-30',
                    nota ? 'px-4 text-2sm font-medium' : 'w-8',
                  )}
                  aria-label={nota ? 'Guardar la nota' : 'Mandar'}
                  title={nota ? 'Guardar la nota' : 'Mandar (Enter)'}
                >
                  {nota ? 'Guardar nota' : <ArrowUp className="size-[18px]" strokeWidth={2.2} />}
                </button>
              )}
            </div>
          </>
        )}
      </div>
      </div>
      {prueba && !grabando && (
        // CV-20: en el celular, el botón que dice qué se manda va abajo (en la compu, al lado del cuadro)
        <div className="mt-2 flex justify-end sm:hidden">{botonMandarPrueba()}</div>
      )}
      <ConfirmarAccion pedido={pedido} onCerrar={() => setPedido(null)} />
      <AdministrarRespuestas open={administrar} onOpenChange={setAdministrar} onCambio={recargarRapidas} />
    </div>
  );
}
