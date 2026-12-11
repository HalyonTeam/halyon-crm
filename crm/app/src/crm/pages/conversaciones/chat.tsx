import { TEXTOS } from '@/crm/lib/textos';
import { LogoCanal } from '@/components/halyon/logos-canales';
import { preguntar } from '@/lib/preguntar';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { canalInfo } from '@/crm/lib/canales';
import { useCanales } from '@/crm/hooks/use-canales';
import { textoPorDonde } from './por-donde';
import { agenteEnLaCharla, cambioDeAgente, conInterruptorDeAgente, LineaCharla, useEstadoBot } from './estado-bot';
import { AvisoDatosNuevos, DatosNuevos, useDatosNuevos } from './datos-nuevos';
import { useWorkspaceFeatures } from '@/crm/hooks/use-workspace-features';
import { Avatar } from '@/crm/layout/components/user-menu';
import { etapaPorId, etapasDe } from '@/crm/lib/embudo';
import { refreshUnreadNow } from '@/crm/lib/unread-store';
import { setAsistenteAbierto } from '@/crm/lib/asistente-store';
import { pedirAccion, useAnotarCharla, useAnotarDatosCharla, type AccionRapida } from '@/crm/lib/pipo-contexto';
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowLeft,
  Bot,
  ChevronDown,
  Clock,
  ExternalLink,
  IdCard,
  FileText,
  Forward,
  Hand,
  MailOpen,
  MoreVertical,
  Send,
  Trash2,
  UserRound,
  Check,
  X,
} from '@/components/iconos';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import {
  ApiError,
  conversacionesApi,
  notasApi,
  type Conversacion,
  type LinkEnviado,
  type Mensaje,
} from '@/lib/crm-api';
import { ReenviarDialog } from './reenviar';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Burbuja, NotaEnHilo } from './burbuja';
import { PlantillaDialog, type PlantillaElegida } from './plantillas';
import { Redactor } from './redactor';
import { BotonHablarComoCliente, FranjaComoCliente } from './hablar-como-cliente';
import {
  armarHilo,
  asignadaA,
  mimeDe,
  nombreCharla,
  guardarBorrador,
  leerBorrador,
  modoAlUsarPropuesta,
  opcionesAsignar,
  usarPropuesta,
  tamano,
  tiempoRestante,
  unirNovedades,
  type Borrador,
} from './util';
import { ItemsAsignar } from './asignar';
import { useEquipo } from './panel-lateral';
import { linkQueSirve } from '@/lib/link-firmado';
import { respaldo, useAlCambiar } from '@/lib/tiempo-real';

type Datos = Awaited<ReturnType<typeof conversacionesApi.get>>;
type Nota = Datos['notas'][number];

const INTERVALO_MS = 4000;

function vacioMensaje(conv: Conversacion, parcial: Partial<Mensaje>): Mensaje {
  const ahora = new Date().toISOString();
  return {
    id: `tmp-${Math.random().toString(36).slice(2)}`,
    conversacion_id: conv.id,
    channel: conv.canal,
    direction: 'outbound',
    type: 'text',
    body: null,
    status: 'pending',
    error_message: null,
    sent_by: null,
    autor: null,
    sent_at: ahora,
    created_at: ahora,
    external_id: null,
    responde_a: null,
    media_url: null,
    media_mime_type: null,
    media_nombre: null,
    media_tamano: null,
    transcripcion: null,
    reacciones: [],
    asunto: null,
    ubicacion: null,
    cita: null,
    ...parcial,
  };
}

/** Junta lo que vino del servidor con lo que ya estaba (mensajes viejos cargados y envíos en curso). */
function combinar(previos: Mensaje[], nuevos: Mensaje[]): Mensaje[] {
  if (!previos.length) return nuevos;
  // El mismo archivo conserva su link (si no, el audio que suena vuelve a cero)
  const linkDe = new Map(previos.map((m) => [m.id, m.media_url]));
  nuevos = nuevos.map((m) => {
    const url = linkQueSirve(linkDe.get(m.id), m.media_url);
    return url === m.media_url ? m : { ...m, media_url: url ?? null };
  });
  const ids = new Set(nuevos.map((m) => m.id));
  const masViejo = nuevos[0]?.sent_at ?? nuevos[0]?.created_at;
  const viejos = previos.filter(
    (m) =>
      !m.id.startsWith('tmp-') &&
      !ids.has(m.id) &&
      masViejo &&
      (m.sent_at ?? m.created_at) < masViejo,
  );
  // Un envío en curso se descarta si el servidor ya lo tiene (mismo texto, mandado después).
  const yaEsta = (t: Mensaje) =>
    nuevos.some(
      (n) =>
        n.direction === 'outbound' &&
        n.type === t.type &&
        (n.body ?? '') === (t.body ?? '') &&
        new Date(n.sent_at ?? n.created_at).getTime() >=
          new Date(t.sent_at ?? t.created_at).getTime() - 5000,
    );
  const enCurso = previos.filter(
    (m) => m.id.startsWith('tmp-') && (m.status === 'failed' || !yaEsta(m)),
  );
  return [...viejos, ...nuevos, ...enCurso];
}

// ─── Archivo antes de mandar ──────────────────────────────────────────────────

function ArchivoDialog({
  archivo,
  onCerrar,
  onEnviar,
}: {
  archivo: File | null;
  onCerrar: () => void;
  onEnviar: (f: File, pie: string) => void;
}) {
  const [pie, setPie] = useState('');
  const url = useMemo(
    () => (archivo ? URL.createObjectURL(archivo) : null),
    [archivo],
  );
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);
  useEffect(() => {
    setPie('');
  }, [archivo]);
  if (!archivo) return null;
  const mime = mimeDe(archivo);
  const esImagen = mime.startsWith('image/');
  const esVideo = mime.startsWith('video/');
  const admitePie =
    esImagen ||
    esVideo ||
    mime === 'application/pdf' ||
    mime.startsWith('application/') ||
    mime.startsWith('text/');
  return (
    <Dialog open onOpenChange={(v) => !v && onCerrar()}>
      <DialogContent className="max-w-md" aria-labelledby={undefined}>
        <DialogTitle className="text-lg font-semibold">
          Mandar {esImagen ? 'foto' : esVideo ? 'video' : 'archivo'}
        </DialogTitle>
        <div className="mt-3 flex flex-col gap-3">
          {esImagen && url ? (
            <img
              src={url}
              alt=""
              className="max-h-80 w-full rounded-lg bg-paper-2 object-contain"
            />
          ) : esVideo && url ? (
            <video
              src={url}
              controls
              className="max-h-80 w-full rounded-lg bg-black"
            />
          ) : (
            <div className="flex items-center gap-3 rounded-lg border border-line-soft bg-paper-2 px-3 py-3">
              <FileText className="size-8 text-ink-soft" strokeWidth={1.5} />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">
                  {archivo.name}
                </p>
                <p className="text-2xs text-ink-soft">{tamano(archivo.size)}</p>
              </div>
            </div>
          )}
          {admitePie && !mime.startsWith('audio/') && (
            <Input
              autoFocus
              value={pie}
              onChange={(e) => setPie(e.target.value)}
              placeholder="Agregá un texto (opcional)"
              onKeyDown={(e) => {
                if (e.key === 'Enter') onEnviar(archivo, pie);
              }}
            />
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onCerrar}>
              Cancelar
            </Button>
            <Button onClick={() => onEnviar(archivo, pie)}>
              <Send /> Mandar
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Chat ─────────────────────────────────────────────────────────────────────

export function Chat({
  convId,
  resumen,
  onVolver,
  onCambio,
  onFicha,
  onDatos,
}: {
  convId: string;
  /** Lo que ya se sabe de la charla por la lista (para mostrar algo mientras carga). */
  resumen: Conversacion | null;
  onVolver: () => void;
  onCambio: () => void;
  /** C4: abre los datos del contacto al costado (en el celular, una hoja desde abajo), sin dejar la charla. */
  onFicha: () => void;
  onDatos: (d: Datos | null) => void;
}) {
  const { workspace, me, role, permisos, accesos } = useWorkspace();
  const equipo = useEquipo();
  const soloLectura = role === 'viewer';
  const { hasAI, hasProducts } = useWorkspaceFeatures();
  const { cuentas: cuentasCanal, temas: temasBot } = useCanales();
  const etapas = etapasDe(workspace);
  const [datos, setDatos] = useState<Datos | null>(null);
  const [mensajes, setMensajes] = useState<Mensaje[]>([]);
  const [notas, setNotas] = useState<Nota[]>([]);
  // CV-165: los links mandados desde la charla y si el cliente los abrió
  const [links, setLinks] = useState<LinkEnviado[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [respondiendo, setRespondiendo] = useState<Mensaje | null>(null);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [arrastrando, setArrastrando] = useState(false);
  const [plantilla, setPlantilla] = useState(false);
  const [asignarCelular, setAsignarCelular] = useState(false);
  const [nuevosAbajo, setNuevosAbajo] = useState(false);
  const [cargandoViejos, setCargandoViejos] = useState(false);
  const [hayMas, setHayMas] = useState(false);
  const [borrador, setBorrador] = useState<Borrador>(() => leerBorrador(convId));
  // Selección de varios mensajes para reenviar o eliminar (P19)
  const [seleccion, setSeleccion] = useState<Set<string> | null>(null);
  const [aReenviar, setAReenviarLista] = useState<Mensaje[]>([]);
  const [reenviando, setReenviando] = useState(false);
  const setAReenviar = (l: Mensaje[] | null) => {
    if (l) setAReenviarLista(l);
    setReenviando(!!l);
  };
  const alternarSeleccion = (m: Mensaje) =>
    setSeleccion((s) => {
      const n = new Set(s ?? []);
      if (n.has(m.id)) n.delete(m.id);
      else n.add(m.id);
      return n;
    });
  const seleccionados = () => mensajes.filter((m) => seleccion?.has(m.id));
  async function eliminar(lista: Mensaje[]) {
    const uno = lista.length === 1;
    if (!await preguntar(`¿Eliminar ${uno ? 'este mensaje' : `estos ${lista.length} mensajes`} del CRM?${conv?.canal === 'whatsapp' ? ' A tu cliente no se le borra: WhatsApp no deja borrar lo que ya le llegó.' : ''}`)) return;
    try {
      for (const m of lista) await conversacionesApi.eliminarMensaje(convId, m.id);
      setMensajes((xs) => xs.filter((x) => !lista.some((m) => m.id === x.id)));
      setSeleccion(null);
      toast.success(uno ? 'Mensaje eliminado' : `${lista.length} mensajes eliminados`);
      onCambio();
    } catch (err) {
      toast.error((err as Error).message);
    }
  }
  // CV-184: la reacción se ve al instante; si no sale, vuelve como estaba
  async function reaccionar(m: Mensaje, emoji: string | null) {
    const antes = m.reacciones ?? [];
    const poner = (reacciones: Mensaje['reacciones']) => setMensajes((xs) => xs.map((x) => (x.id === m.id ? { ...x, reacciones } : x)));
    poner([...antes.filter((r) => r.de !== 'outbound'), ...(emoji ? [{ de: 'outbound' as const, emoji }] : [])]);
    try {
      const r = await conversacionesApi.reaccionar(convId, m.id, emoji);
      poner(r.reacciones);
    } catch (err) {
      poner(antes);
      toast.error((err as Error).message);
    }
  }
  const hilo = useRef<HTMLDivElement>(null);
  const abajo = useRef(true);
  const ultimoEntrante = useRef<string | null>(null);
  const antes = useRef<{ alto: number; top: number } | null>(null);
  const conv = datos?.conversacion ?? resumen;
  // P2 (Bloque 17): Pipo sabe qué charla está abierta y "Usar en la respuesta" deja el texto acá (nunca lo manda)
  const usarRespuestaDePipo = useCallback(
    (t: string) => setBorrador((b) => ({ texto: usarPropuesta(b.texto, t, 'respuesta'), modo: modoAlUsarPropuesta(b.modo, b.texto, 'respuesta') })),
    [],
  );
  useAnotarCharla(conv ? { id: conv.id, nombre: nombreCharla(conv), canal: conv.canal, usarRespuesta: usarRespuestaDePipo } : null);

  useEffect(() => {
    guardarBorrador(convId, borrador);
  }, [convId, borrador]);

  // Al abrir la charla se marca leída; lo que llega después, solo si se está mirando.
  const marcarLeida = useCallback(
    async (alAbrir = false) => {
      if (!alAbrir && document.visibilityState !== 'visible') return;
      try {
        await conversacionesApi.leida(convId);
        refreshUnreadNow();
        onCambio();
      } catch {
        /* se reintenta en la próxima vuelta */
      }
    },
    [convId, onCambio],
  );

  // Menos consultas (0070): con la charla ya cargada, las recargas (tiempo real o
  // respaldo) piden solo lo que cambió desde `hasta`. Cada 10 vueltas, entera:
  // así llegan las notas y oportunidades que cargó otra persona.
  const hasta = useRef<string | null>(null);
  const vueltas = useRef(0);
  const datosRef = useRef(datos);
  datosRef.current = datos;
  const mensajesRef = useRef(mensajes);
  mensajesRef.current = mensajes;

  const cargar = useCallback(
    async (primera = false, entera = false): Promise<void> => {
      try {
        const previo = datosRef.current;
        if (!primera && !entera && hasta.current && previo?.conversacion.id === convId && ++vueltas.current % 10 !== 0) {
          const n = await conversacionesApi.novedades(convId, hasta.current);
          if (!n.completo) return cargar(false, true);
          hasta.current = n.hasta ?? hasta.current;
          const actual = datosRef.current ?? previo;
          const juntos: Datos = {
            ...actual,
            conversacion: {
              ...n.conversacion,
              nombre_sugerido: n.conversacion.nombre_sugerido ?? actual.conversacion.nombre_sugerido,
              prueba: actual.conversacion.prueba,
            },
          };
          // Lo que entró recién (no lo que solo cambió de estado) avisa "nuevos abajo"
          const entrantes = n.mensajes.filter((m) => m.direction === 'inbound' && !mensajesRef.current.some((p) => p.id === m.id));
          setDatos(juntos);
          onDatos(juntos);
          setError(null);
          setMensajes((prev) => unirNovedades(prev, n.mensajes, n.borrados));
          if (n.links) setLinks(n.links);
          const entrante = entrantes[entrantes.length - 1];
          if (entrante && entrante.id !== ultimoEntrante.current) {
            const habia = ultimoEntrante.current !== null;
            ultimoEntrante.current = entrante.id;
            if (habia && !abajo.current) setNuevosAbajo(true);
          }
          if (n.conversacion.no_leidos > 0) marcarLeida(false);
          return;
        }
        const d = await conversacionesApi.get(convId);
        hasta.current = d.hasta ?? null;
        setDatos(d);
        onDatos(d);
        setError(null);
        setMensajes((prev) =>
          primera ? d.mensajes : combinar(prev, d.mensajes),
        );
        setNotas(d.notas);
        setLinks(d.links ?? []);
        if (primera) setHayMas(d.hay_mas);
        const entrante = [...d.mensajes]
          .reverse()
          .find((m) => m.direction === 'inbound');
        if (entrante && entrante.id !== ultimoEntrante.current) {
          const habia = ultimoEntrante.current !== null;
          ultimoEntrante.current = entrante.id;
          if (habia && !abajo.current) setNuevosAbajo(true);
        }
        if (
          d.conversacion.no_leidos > 0 ||
          (primera && d.conversacion.marcada_no_leida)
        )
          marcarLeida(primera);
      } catch (e) {
        if (primera) setError((e as Error).message);
      }
    },
    [convId, marcarLeida, onDatos],
  );

  // Al cambiar de charla
  useEffect(() => {
    setDatos(null);
    setMensajes([]);
    setNotas([]);
    setLinks([]);
    setRespondiendo(null);
    setNuevosAbajo(false);
    setBorrador(leerBorrador(convId));
    abajo.current = true;
    ultimoEntrante.current = null;
    hasta.current = null;
    vueltas.current = 0;
    cargar(true);
    // Menos consultas (05/10): con el tiempo real conectado, lo nuevo llega por el aviso de abajo y
    // esto queda de respaldo cada 8 vueltas (32 s); si se corta, vuelve a cada 4 s
    const toca = respaldo(8);
    const t = setInterval(
      () => document.visibilityState === 'visible' && toca() && cargar(),
      INTERVALO_MS,
    );
    return () => clearInterval(t);
  }, [convId, cargar]);
  // CV-30: lo que cambia se ve al instante (con el canal andando)
  useAlCambiar(['charlas'], () => cargar());

  // Mantener el scroll abajo si ya estaba abajo; al cargar viejos, conservar la posición.
  useLayoutEffect(() => {
    const el = hilo.current;
    if (!el) return;
    if (antes.current) {
      el.scrollTop = antes.current.top + (el.scrollHeight - antes.current.alto);
      antes.current = null;
      return;
    }
    if (abajo.current) el.scrollTop = el.scrollHeight;
  }, [mensajes, notas]);

  function alScrollear() {
    const el = hilo.current;
    if (!el) return;
    abajo.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (abajo.current) setNuevosAbajo(false);
  }

  function irAbajo() {
    const el = hilo.current;
    if (!el) return;
    abajo.current = true;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    setNuevosAbajo(false);
  }

  async function verAnteriores() {
    const primero = mensajes.find((m) => !m.id.startsWith('tmp-'));
    if (!primero) return;
    setCargandoViejos(true);
    abajo.current = false;
    try {
      const d = await conversacionesApi.get(
        convId,
        primero.sent_at ?? primero.created_at,
      );
      const el = hilo.current;
      antes.current = el ? { alto: el.scrollHeight, top: el.scrollTop } : null;
      setMensajes((prev) => [
        ...d.mensajes.filter((m) => !prev.some((p) => p.id === m.id)),
        ...prev,
      ]);
      setHayMas(d.hay_mas);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setCargandoViejos(false);
    }
  }

  // ─── Envíos ───────────────────────────────────────────────────────────────

  function agregarOptimista(m: Mensaje) {
    abajo.current = true;
    setMensajes((prev) => [...prev, m]);
  }
  function reemplazar(tmpId: string, m: Mensaje | null, error?: string) {
    setMensajes((prev) =>
      prev.flatMap((x) => {
        if (x.id !== tmpId) return [x];
        if (m) return prev.some((y) => y.id === m.id) ? [] : [m];
        if (error === undefined) return [];
        return [{ ...x, status: 'failed' as const, error_message: error }];
      }),
    );
  }
  /** Por qué no salió. Si Halyon como soporte canceló, se dice así (B2) y queda "Reintentar". */
  function motivoDelFallo(e: unknown) {
    if (e instanceof ApiError && e.code === 'soporte_cancelado') return 'lo cancelaste (estás como soporte)';
    return (e as Error).message;
  }
  function ventanaCerrada(e: unknown, tmpId: string) {
    if (e instanceof ApiError && e.code === 'ventana_cerrada') {
      reemplazar(tmpId, null);
      toast.error(
        'Pasaron más de 24 horas desde su último mensaje. Mandale una plantilla.',
      );
      setPlantilla(true);
      cargar();
      return true;
    }
    return false;
  }

  async function enviarTexto(texto: string): Promise<boolean> {
    if (!conv) return false;
    const cita = respondiendo;
    const tmp = vacioMensaje(conv, {
      body: texto,
      sent_by: me ? `miembro:${me.id}` : null,
      autor: me?.name ?? null,
      responde_a: cita?.external_id ?? null,
      cita: cita
        ? {
            id: cita.id,
            body: cita.body,
            type: cita.type,
            direction: cita.direction,
          }
        : null,
    });
    agregarOptimista(tmp);
    setRespondiendo(null);
    // No se espera a la API: el mensaje aparece enseguida con el relojito.
    conversacionesApi
      .enviar(conv.id, texto, cita?.external_id ?? null)
      .then((m) => {
        reemplazar(tmp.id, m);
        onCambio();
      })
      .catch((e) => {
        if (!ventanaCerrada(e, tmp.id))
          reemplazar(tmp.id, null, motivoDelFallo(e));
      });
    return true;
  }

  // Charla de una cuenta de prueba (empresas demo). 05/10 (Maxi, demo para clientes): "Hablar como cliente"
  // va arriba, en una franja aparte, y el cuadro de abajo queda igual que en una empresa real.
  const puedeHablarComoCliente = !!datos?.conversacion.prueba?.como_cliente;
  const [comoClienteAbierto, setComoClienteAbierto] = useState(false);
  useEffect(() => setComoClienteAbierto(false), [convId]);

  // CV-09: el estado del agente en esta charla. Se pide al abrir y cuando entra o sale un mensaje.
  const reales = mensajes.filter((m) => !m.id.startsWith('tmp-'));
  const ultimoMensaje = reales[reales.length - 1]?.id ?? '';
  const { bot, hacer: accionBot } = useEstadoBot(convId, `${ultimoMensaje}|${conv?.bot_pausado}|${conv?.derivada}`);
  async function tocarAccionBot(a: Parameters<typeof accionBot>[0]) {
    await accionBot(a);
    await cargar();
    onCambio();
  }
  async function comoCliente(texto: string): Promise<boolean> {
    if (!conv) return false;
    abajo.current = true;
    // No se espera a la API: el cuadro se vacía enseguida y el mensaje aparece al cargar
    conversacionesApi
      .comoCliente(conv.id, texto)
      .then(() => {
        cargar();
        onCambio();
        // Lo que hace después (el agente, si está prendido) llega en unos segundos
        setTimeout(() => cargar(), 4000);
      })
      .catch((e) => toast.error(`No entró "${texto.slice(0, 40)}": ${(e as Error).message}`));
    return true;
  }

  async function reintentar(m: Mensaje) {
    reemplazar(m.id, null);
    if (m.type === 'text' && m.body) await enviarTexto(m.body);
  }

  async function enviarArchivo(
    f: Blob,
    nombre: string,
    opciones: { texto?: string; voz?: boolean },
  ) {
    if (!conv) return;
    const mime = f instanceof File ? mimeDe(f) : f.type;
    const tipo = opciones.voz
      ? 'audio'
      : mime.startsWith('image/') && mime !== 'image/webp'
        ? 'image'
        : mime.startsWith('video/')
          ? 'video'
          : mime.startsWith('audio/')
            ? 'audio'
            : 'document';
    const local = URL.createObjectURL(f);
    const tmp = vacioMensaje(conv, {
      type: tipo,
      body: opciones.texto || null,
      media_url: local,
      media_mime_type: mime,
      media_nombre: nombre,
      media_tamano: f.size,
      sent_by: me ? `miembro:${me.id}` : null,
      autor: me?.name ?? null,
    });
    agregarOptimista(tmp);
    try {
      const cuerpo =
        f instanceof File && !f.type ? new Blob([f], { type: mime }) : f;
      const m = await conversacionesApi.archivo(
        conv.id,
        cuerpo,
        nombre,
        opciones,
      );
      reemplazar(tmp.id, m);
      onCambio();
    } catch (e) {
      if (!ventanaCerrada(e, tmp.id))
        reemplazar(tmp.id, null, motivoDelFallo(e));
    }
  }

  async function guardarNota(texto: string): Promise<boolean> {
    if (!conv) return false;
    try {
      const n = await notasApi.create({
        texto,
        conversacion: conv.id,
        contact_id: conv.contact_id ?? null,
      });
      abajo.current = true;
      setNotas((prev) => [
        ...prev,
        {
          id: n.id,
          texto: n.texto,
          autor_nombre: n.autor_nombre,
          created_at: n.created_at,
        },
      ]);
      return true;
    } catch (e) {
      toast.error(`No se pudo guardar la nota: ${(e as Error).message}`);
      return false;
    }
  }

  async function mandarPlantilla(p: PlantillaElegida) {
    if (!conv) return;
    try {
      const m = await conversacionesApi.plantilla(
        conv.id,
        p.nombre,
        p.idioma,
        p.parametros,
        p.texto,
      );
      abajo.current = true;
      setMensajes((prev) => [...prev, m]);
      setPlantilla(false);
      toast.success(
        'Plantilla enviada. Cuando responda, vuelve a quedar abierta la charla.',
      );
      onCambio();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function cambiar(
    c: Parameters<typeof conversacionesApi.cambiar>[1],
    aviso?: string,
  ) {
    if (!conv) return;
    try {
      const nueva = await conversacionesApi.cambiar(conv.id, c);
      setDatos((d) =>
        d ? { ...d, conversacion: { ...d.conversacion, ...nueva } } : d,
      );
      if (aviso) toast.success(aviso);
      onCambio();
      refreshUnreadNow();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  // El CRM se completa solo (PR-4): Pipo mira la charla y avisa en su botón de la cabecera
  const alGuardarDatos = useCallback(() => {
    // CV-54: lo guardado (o la oportunidad nueva) se ve enseguida en la ficha de la charla
    onCambio();
    cargar(false, true);
  }, [onCambio, cargar]);
  const deteccion = useDatosNuevos({
    activo: !!conv && hasAI && permisos.asistente,
    convId,
    contactoId: conv?.contact_id ?? null,
    contacto: conv?.contact,
    mensajes,
    puede: { contacto: !soloLectura && accesos.contactos === 'editar', oportunidad: !soloLectura && accesos.embudo === 'editar' },
    onGuardado: alGuardarDatos,
  });
  // Lo encontrado se ve adentro de la ventana de Pipo (no en la charla); acá solo el puntito en su botón
  useAnotarDatosCharla(
    hasAI && permisos.asistente && deteccion.hayAlgo ? <DatosNuevos det={deteccion} onAgregarContacto={soloLectura ? undefined : onFicha} /> : null,
  );

  // ─── Render ───────────────────────────────────────────────────────────────

  const elementos = useMemo(
    () => armarHilo(mensajes, notas),
    [mensajes, notas],
  );

  if (error && !datos) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <p className="text-base font-medium">No pudimos abrir esta charla</p>
        <p className="text-2sm text-ink-soft">{error}</p>
        <Button variant="outline" onClick={() => cargar(true)}>
          Probar de nuevo
        </Button>
      </div>
    );
  }

  const nombre = conv ? nombreCharla(conv) : '';
  const oportunidad = datos?.oportunidades.find((o) => !o.cerrada_at) ?? null;
  const etapa = oportunidad ? etapaPorId(oportunidad.stage, etapas) : null;
  const whatsapp = conv?.canal === 'whatsapp';
  const ventanaAbierta = !whatsapp || !!conv?.ventana_abierta;
  // CV-132: lo último que pasó es una plantilla nuestra (el cliente todavía no respondió)
  const ultimoReal = reales[reales.length - 1];
  const esperaRespuestaDePlantilla = !ventanaAbierta && ultimoReal?.direction === 'outbound' && ultimoReal.type === 'template';
  const conPipo = hasAI && permisos.asistente;
  /** P2 (Bloque 17): abre Pipo sobre esta charla (y, si se pide, arranca una acción rápida). */
  const abrirPipo = (accion: AccionRapida | null = null) => {
    pedirAccion(accion);
    setAsistenteAbierto(true);
  };
  const restante =
    whatsapp && conv?.ventana_abierta
      ? tiempoRestante(conv.ventana_cierra_at)
      : '';
  const poco =
    restante &&
    (restante.endsWith('min') || Number(restante.split(' ')[0]) < 3);
  const quienLaTiene = asignadaA(equipo, me?.id, conv?.asignada_a);
  const opcionesAsignacion = opcionesAsignar(equipo, me?.id, conv?.asignada_a);
  const asignarA = (id: string | null) => {
    if (!conv || id === (conv.asignada_a ?? null)) return;
    const quien = id === me?.id ? 'vos' : equipo.find((m) => m.id === id)?.name || 'esa persona';
    cambiar({ asignada_a: id }, id ? `La charla quedó asignada a ${quien}` : 'La charla quedó sin asignar');
  };

  return (
    <section
      aria-label={`Charla con ${nombre}`}
      className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-paper"
      onDragEnter={(e) => {
        if (soloLectura || !ventanaAbierta || !whatsapp) return;
        if (e.dataTransfer.types.includes('Files')) setArrastrando(true);
      }}
    >
      {seleccion && (
        <div className="flex h-16 shrink-0 items-center gap-2 border-b border-line-soft bg-sheet px-3 sm:px-4" role="toolbar" aria-label="Mensajes seleccionados">
          <Button variant="ghost" size="icon" aria-label="Cancelar la selección" onClick={() => setSeleccion(null)}>
            <X className="size-5" />
          </Button>
          <span className="flex-1 text-base font-medium">
            {seleccion.size ? `${seleccion.size} ${seleccion.size === 1 ? 'seleccionado' : 'seleccionados'}` : 'Tocá los mensajes'}
          </span>
          <Button variant="outline" size="sm" disabled={!seleccion.size} onClick={() => setAReenviar(seleccionados())}>
            <Forward /> Reenviar
          </Button>
          <Button variant="ghost" size="sm" className="text-rojo" disabled={!seleccion.size} onClick={() => eliminar(seleccionados())}>
            <Trash2 /> Eliminar
          </Button>
        </div>
      )}
      {/* Encabezado */}
      <header className={cn('flex h-16 shrink-0 items-center gap-2 border-b border-line-soft bg-sheet px-2 sm:gap-2.5 sm:px-4', seleccion && 'hidden')}>
        <Button
          variant="ghost"
          size="icon"
          onClick={onVolver}
          className="lg:hidden"
          aria-label="Volver a las charlas"
        >
          <ArrowLeft className="size-5" />
        </Button>
        {/* 04/10 (maqueta de Chats): el nombre, y debajo el canal con su logo y a quién está asignada */}
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <button type="button" onClick={onFicha} className="shrink-0 rounded-full" aria-label={`Ver la ficha de ${nombre || 'este contacto'}`} data-ver-ficha>
            <Avatar nombre={nombre} className="size-10 text-2sm" />
          </button>
          <span className="flex min-w-0 flex-col">
            <button type="button" onClick={onFicha} className="truncate text-left text-base leading-5 font-semibold hover:underline hover:decoration-line-strong hover:underline-offset-4">
              {nombre || <Skeleton className="h-4 w-32" />}
            </button>
            <span className="flex min-w-0 items-center gap-1.5 text-2sm text-ink-soft">
              {conv && <LogoCanal canal={conv.canal} titulo={false} className="size-4" />}
              <span className="truncate">{conv ? canalInfo(conv.canal)?.nombre ?? conv.canal : ''}</span>
              {etapa && (
                <span className="hidden truncate sm:inline">
                  <span aria-hidden="true">· </span>
                  {etapa.nombre}
                </span>
              )}
              {conv && !soloLectura && (
                <>
                  <span aria-hidden="true" className="hidden sm:inline">
                    •
                  </span>
                  <DropdownMenu>
                    <DropdownMenuTrigger className="hidden min-w-0 items-center gap-1 rounded-sm text-ink-soft transition-colors hover:text-ink sm:inline-flex" data-asignar-charla>
                      <span className="truncate">{quienLaTiene ? `Asignada a ${quienLaTiene}` : 'Sin asignar'}</span>
                      <ChevronDown className="size-3.5 shrink-0" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-56">
                      <ItemsAsignar opciones={opcionesAsignacion} Item={DropdownMenuItem} Separador={DropdownMenuSeparator} onElegir={asignarA} />
                    </DropdownMenuContent>
                  </DropdownMenu>
                </>
              )}
            </span>
          </span>
        </div>

        {puedeHablarComoCliente && <BotonHablarComoCliente abierto={comoClienteAbierto} onCambiar={setComoClienteAbierto} />}
        <Button variant="outline" size="sm" onClick={onFicha} className="shrink-0 px-2.5 sm:px-3">
          Ver ficha
        </Button>
        {conv && !soloLectura && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Más opciones">
                <MoreVertical className="size-5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              {/* En el celular el botón de arriba no entra: la misma lista en una
                  hoja desde abajo (AU-86: el submenú al costado se cortaba) */}
              <DropdownMenuItem className="sm:hidden" onSelect={() => setAsignarCelular(true)} data-asignar-celular>
                <UserRound /> Asignar a…
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() =>
                  cambiar(
                    { marcada_no_leida: true },
                    'Marcada como no leída',
                  ).then(onVolver)
                }
              >
                <MailOpen /> Marcar como no leída
              </DropdownMenuItem>
              {/* A18: como el interruptor, solo si el agente está prendido en el número */}
              {conInterruptorDeAgente(conv.canal, bot) && (
                <DropdownMenuItem
                  onClick={() =>
                    // Reactivar también destraba una charla pasada al equipo (como dice la ayuda)
                    cambiar(
                      cambioDeAgente(!agenteEnLaCharla(conv)),
                      !agenteEnLaCharla(conv)
                        ? 'El agente vuelve a responder'
                        : 'El agente no va a responder en esta charla',
                    )
                  }
                >
                  <Bot />{' '}
                  {!agenteEnLaCharla(conv) ? TEXTOS.reactivarBot : TEXTOS.pausarBot}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={onFicha}>
                <IdCard /> Ver datos al costado
              </DropdownMenuItem>
              {conv.contact_id && (
                <DropdownMenuItem asChild>
                  <Link to={`/crm/contactos/${conv.contact_id}`}>
                    <ExternalLink /> {TEXTOS.fichaCompleta}
                  </Link>
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              {conv.estado === 'archivada' ? (
                <DropdownMenuItem
                  onClick={() =>
                    cambiar(
                      { estado: 'abierta' },
                      'La charla volvió a la bandeja',
                    )
                  }
                >
                  <ArchiveRestore /> Sacar de archivadas
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem
                  onClick={() =>
                    cambiar(
                      { estado: 'archivada' },
                      'Charla archivada. Si vuelve a escribir, aparece de nuevo.',
                    ).then(onVolver)
                  }
                >
                  <Archive /> Archivar
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </header>
      {comoClienteAbierto && puedeHablarComoCliente && (
        <FranjaComoCliente nombre={nombre} onMandar={comoCliente} onCerrar={() => setComoClienteAbierto(false)} />
      )}
      {/* CV-86: una sola línea con por dónde entró (BOT3) y el agente en esta charla (CV-09), con su único control.
          05/10 (Maxi): el interruptor del agente sigue a la vista, pero acá y no en la cabecera (le comía el nombre) */}
      {conv && (
        <LineaCharla
          porDonde={textoPorDonde(conv, cuentasCanal, temasBot)}
          bot={bot}
          onAccion={tocarAccionBot}
          interruptor={
            // Pasada al equipo: lo que se puede hacer está en su aviso ("La tomo yo" / "Que vuelva a responder")
            conInterruptorDeAgente(conv.canal, bot) && !soloLectura && !conv.derivada
              ? {
                  activo: agenteEnLaCharla(conv),
                  // Prenderlo también destraba una charla pasada al equipo (como el ⋮)
                  onCambiar: (v) => cambiar(cambioDeAgente(v), v ? 'El agente vuelve a responder' : 'El agente no va a responder en esta charla'),
                }
              : null
          }
        />
      )}

      {/* Avisos arriba del chat */}
      {conv?.derivada && (
        <div className="mx-3 mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-md bg-ambar-bg px-3 py-1.5 sm:mx-4">
          <Hand className="size-4 shrink-0 text-ambar" />
          <p className="min-w-0 flex-1 basis-[14rem] text-2sm text-ambar">
            <span className="font-medium">Pasada al equipo</span>
            <span aria-hidden="true"> · </span>
            <span>
              {conv.derivada_motivo || 'Pidió hablar con una persona.'}
            </span>
          </p>
          {!soloLectura && (
            <Button
              size="sm"
              onClick={() =>
                cambiar(
                  {
                    derivada: false,
                    bot_pausado: true,
                    asignada_a: me?.id ?? conv.asignada_a,
                  },
                  'Listo, la charla es tuya. El agente queda en pausa acá.',
                )
              }
            >
              La tomo yo
            </Button>
          )}
          {bot?.estado === 'derivada' && bot.accion && (
            <Button size="sm" variant="outline" data-bot-accion={bot.accion.id} onClick={() => void tocarAccionBot(bot.accion!.id).then(() => toast.success('El agente vuelve a responder en esta charla'), (e) => toast.error((e as Error).message))}>
              {bot.accion.texto}
            </Button>
          )}
        </div>
      )}

      {/* Hilo */}
      <div
        ref={hilo}
        onScroll={alScrollear}
        data-mensajes
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pt-2 pb-5 sm:px-6"
        aria-live="polite"
        aria-relevant="additions"
      >
        {!datos ? (
          <div className="flex flex-col gap-3 pt-6">
            <Skeleton className="h-10 w-2/5 rounded-2xl" />
            <Skeleton className="ms-auto h-10 w-1/3 rounded-2xl" />
            <Skeleton className="h-16 w-1/2 rounded-2xl" />
            <Skeleton className="ms-auto h-10 w-2/5 rounded-2xl" />
          </div>
        ) : (
          <div className="mx-auto flex max-w-[860px] flex-col">
            {hayMas && (
              <button
                type="button"
                onClick={verAnteriores}
                disabled={cargandoViejos}
                className="mx-auto mt-2 mb-2 rounded-full bg-sheet px-3 py-1.5 text-2xs font-medium text-ink-soft ring-1 ring-line-soft hover:text-ink"
              >
                {cargandoViejos ? 'Cargando…' : 'Ver mensajes anteriores'}
              </button>
            )}
            {elementos.length === 0 && (
              <p className="mt-10 text-center text-2sm text-ink-soft">
                Todavía no hay mensajes en esta charla.
              </p>
            )}
            {elementos.map((e) =>
              e.tipo === 'dia' ? (
                <div
                  key={e.clave}
                  className="mx-auto mt-4 mb-1 rounded-full bg-sheet px-3 py-1 text-2xs font-medium text-ink-soft ring-1 ring-line-soft"
                >
                  {e.texto}
                </div>
              ) : e.tipo === 'nota' ? (
                <NotaEnHilo key={e.clave} nota={e.nota} />
              ) : (
                <Burbuja
                  key={e.clave}
                  links={links}
                  m={e.mensaje}
                  agrupado={e.agrupado}
                  nombreContacto={nombre.split(' ')[0] ?? nombre}
                  onResponder={
                    soloLectura || !ventanaAbierta ? undefined : setRespondiendo
                  }
                  onReintentar={reintentar}
                  onReenviar={soloLectura ? undefined : (m) => setAReenviar([m])}
                  onEliminar={soloLectura ? undefined : (m) => eliminar([m])}
                  onSeleccionar={soloLectura ? undefined : alternarSeleccion}
                  onReaccionar={soloLectura || !conv || !['whatsapp', 'instagram', 'facebook'].includes(conv.canal) || (conv.canal === 'whatsapp' && !ventanaAbierta) ? undefined : reaccionar}
                  sinReaccion={conv?.canal === 'whatsapp' && !ventanaAbierta && !soloLectura ? 'En WhatsApp se puede reaccionar hasta 24 h después del último mensaje del cliente.' : null}
                  seleccionando={!!seleccion}
                  seleccionada={!!seleccion?.has(e.mensaje.id)}
                />
              ),
            )}
          </div>
        )}
      </div>

      {nuevosAbajo && (
        <button
          type="button"
          onClick={irAbajo}
          className="absolute right-5 bottom-40 z-10 inline-flex items-center gap-1.5 rounded-full bg-primario px-3 py-2 text-2sm font-medium text-primario-texto shadow-flotante hover:bg-primario-hover"
        >
          <ArrowDown className="size-4" /> Mensajes nuevos
        </button>
      )}

      {/* Pie: lo que encontró Pipo, la ventana de 24 h y el redactor.
          CV-86: avisos de un renglón, sin franjas apiladas; el detalle se abre cuando hace falta */}
      {conPipo && <AvisoDatosNuevos key={convId} det={deteccion} onAgregarContacto={soloLectura ? undefined : onFicha} />}
      {conv && whatsapp && !ventanaAbierta && !soloLectura && (
        <div className="flex items-center gap-3 px-4 pt-2.5 sm:px-5" data-ventana-cerrada data-plantilla-esperando={esperaRespuestaDePlantilla ? '' : undefined}>
          <Clock className="size-4 shrink-0 text-ink-soft" aria-hidden="true" />
          {esperaRespuestaDePlantilla ? (
            // CV-132: la plantilla no abre la charla; recién cuando responde se puede escribir libre (regla de WhatsApp)
            <p className="min-w-0 flex-1 text-2sm text-ink-soft">
              Mandaste una <span className="font-medium text-ink">plantilla</span>. Cuando te responda, vas a poder escribirle libre.
            </p>
          ) : (
            <p className="min-w-0 flex-1 text-2sm text-ink-soft">
              Pasaron más de 24 h: escribile con una <span className="font-medium text-ink">plantilla</span>.
            </p>
          )}
          <Button size="sm" variant={esperaRespuestaDePlantilla ? 'outline' : 'primary'} onClick={() => setPlantilla(true)}>
            {esperaRespuestaDePlantilla ? 'Mandar otra' : 'Elegir plantilla'}
          </Button>
        </div>
      )}
      {conv && whatsapp && poco && !soloLectura && (
        <p className="px-4 pt-2 text-2xs text-ambar sm:px-5">
          Quedan {restante} para responder sin plantilla.
        </p>
      )}
      {conv && (
        <Redactor
          conversacionId={conv.id}
          conProductos={hasProducts && whatsapp}
          nombreContacto={nombre}
          respondiendo={respondiendo}
          onCancelarRespuesta={() => setRespondiendo(null)}
          onEnviarTexto={enviarTexto}
          onNota={guardarNota}
          onArchivo={(f) => setArchivo(f)}
          onAudio={(b) => enviarArchivo(b, 'nota-de-voz', { voz: true })}
          onMejorar={
            hasAI && permisos.asistente
              ? (t) =>
                  conversacionesApi.redactar(t, conv.canal).catch((err) => {
                    toast.error((err as Error).message);
                    return null;
                  })
              : undefined
          }
          soloNota={!ventanaAbierta}
          deshabilitado={
            soloLectura
              ? 'Tu usuario es de solo lectura: podés ver las charlas, pero no responder.'
              : workspace?.plan_chats === false && conv?.canal !== 'email'
                ? 'Tu plan no incluye los chats: podés leer tus charlas de antes. Para responder, pasate al plan Inicial (Configuración → Mi cuenta → Plan).'
                : null
          }
          borrador={borrador}
          onBorrador={setBorrador}
          // 04/10 (Maxi): Pipo en la charla, en un solo lugar: "Pipo" en la fila de las pestañas de la caja para escribir.
          // CV-86: lo que encontró se avisa en su renglón, arriba del cuadro (sin el puntito en este botón)
          onPipo={conPipo ? () => abrirPipo() : undefined}
        />
      )}

      <Sheet open={asignarCelular} onOpenChange={setAsignarCelular}>
        <SheetContent side="bottom" className="max-h-[85dvh] gap-1 overflow-y-auto rounded-t-2xl border-line-soft bg-sheet px-2 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))]" data-hoja-asignar>
          <SheetTitle className="px-2 text-lg font-semibold">Asignar a…</SheetTitle>
          <SheetDescription className="px-2 text-2sm text-ink-soft">Quién sigue esta charla.</SheetDescription>
          <ul className="mt-2 flex flex-col">
            {opcionesAsignacion.map((o) => (
              <li key={o.id ?? 'nadie'}>
                <button
                  type="button"
                  data-asignar-a={o.id ?? ''}
                  onClick={() => {
                    setAsignarCelular(false);
                    asignarA(o.id);
                  }}
                  className={cn('flex min-h-12 w-full items-center gap-3 rounded-md px-3 text-left text-base hover:bg-paper-2', o.id === null && 'mt-1 border-t border-line-soft')}
                >
                  <span className="min-w-0 flex-1 break-words">{o.nombre}</span>
                  {o.actual && <Check className="size-4 shrink-0" />}
                </button>
              </li>
            ))}
          </ul>
        </SheetContent>
      </Sheet>

      {arrastrando && (
        <div
          className="absolute inset-0 z-30 flex items-center justify-center bg-paper/85 p-6 backdrop-blur-sm"
          onDragOver={(e) => e.preventDefault()}
          onDragLeave={(e) => {
            if (e.currentTarget === e.target) setArrastrando(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setArrastrando(false);
            const f = e.dataTransfer.files[0];
            if (f) setArchivo(f);
          }}
        >
          <div className="pointer-events-none flex h-full w-full items-center justify-center rounded-2xl border-2 border-dashed border-line-strong text-base font-medium text-ink-soft">
            Soltá el archivo para mandarlo
          </div>
        </div>
      )}

      <ArchivoDialog
        archivo={archivo}
        onCerrar={() => setArchivo(null)}
        onEnviar={(f, pie) => {
          setArchivo(null);
          enviarArchivo(f, f.name, { texto: pie.trim() || undefined });
        }}
      />
      <PlantillaDialog
        open={plantilla}
        onOpenChange={setPlantilla}
        nombreContacto={nombre}
        cuenta={conv?.cuenta ?? null}
        onEnviar={mandarPlantilla}
      />
      <ReenviarDialog
        mensajes={aReenviar}
        desde={convId}
        open={reenviando}
        onOpenChange={(v) => !v && setAReenviar(null)}
        onListo={() => {
          setAReenviar(null);
          setSeleccion(null);
          onCambio();
        }}
      />
    </section>
  );
}

