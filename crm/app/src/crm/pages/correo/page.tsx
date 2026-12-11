import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ACTUALIZAR_CORREO_MS } from '@/crm/lib/intervalos';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Archive, ArchiveRestore, ArrowLeft, Forward, Inbox, Mail, MailOpen, Paperclip, PenSquare, Reply, ReplyAll, RotateCw, Search, Send, Trash2, UserRound, Wand2, X } from '@/components/iconos';
import { toast } from 'sonner';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { useWorkspaceFeatures } from '@/crm/hooks/use-workspace-features';
import { refreshUnreadNow, useSinLeerPorCanal } from '@/crm/lib/unread-store';
import { setAsistenteAbierto } from '@/crm/lib/asistente-store';
import { pedirAccion, useAnotarCharla } from '@/crm/lib/pipo-contexto';
import { CLASE_PASTILLA_PIPO, PIPO, PipoCara } from '@/components/halyon/pipo';
import { Avatar } from '@/crm/layout/components/user-menu';
import { conversacionesApi, type Conversacion, type FiltroCharlas, type MailCompleto, type Mensaje } from '@/lib/crm-api';
import { CuerpoDelMail, listaDeDirecciones } from './mail-cuerpo';
import { CampoDestinatarios } from '../conversaciones/destinatarios';
import { cuando } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { Panel, Vacio } from '@/components/halyon/piezas';
import { NuevoMailDialog } from '../conversaciones/nuevo-mail';
import { horaLista, nombreCharla, sinLeer } from '../conversaciones/util';
import { MARCA, tituloDePagina } from '@/lib/marca';
import { preguntar } from '@/lib/preguntar';
import { useAlCambiar } from '@/lib/tiempo-real';

// Correo: la bandeja de mail, aparte de los chats, con la forma de un webmail
// de siempre (carpetas, lista de mails y el mail abierto). Cada "hilo" es la
// correspondencia con una dirección; adentro se ven todos sus mails.

type Carpeta = 'entrada' | 'sin-leer' | 'enviados' | 'mias' | 'archivados';
const CARPETAS: { id: Carpeta; nombre: string; icono: typeof Inbox; filtro: FiltroCharlas }[] = [
  { id: 'entrada', nombre: 'Entrada', icono: Inbox, filtro: 'abiertas' },
  { id: 'sin-leer', nombre: 'Sin leer', icono: Mail, filtro: 'sin-leer' },
  { id: 'enviados', nombre: 'Enviados', icono: Send, filtro: 'abiertas' },
  { id: 'mias', nombre: 'Asignados a mí', icono: UserRound, filtro: 'mias' },
  { id: 'archivados', nombre: 'Archivados', icono: Archive, filtro: 'archivadas' },
];
const INTERVALO_MS = ACTUALIZAR_CORREO_MS;

type DatosHilo = Awaited<ReturnType<typeof conversacionesApi.get>>;

function esCarpeta(v: string | null): v is Carpeta {
  return !!v && CARPETAS.some((c) => c.id === v);
}

/** "Re: Re: Consulta" → "Consulta", para armar el asunto al responder o reenviar. */
const asuntoBase = (a: string | null | undefined) => (a ?? '').replace(/^\s*((re|rv|fw|fwd|reenviado)\s*:\s*)+/i, '').trim();

export function CorreoPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { role, permisos } = useWorkspace();
  const { hasAI } = useWorkspaceFeatures();
  const { correo: sinLeerCorreo } = useSinLeerPorCanal();
  const carpeta: Carpeta = esCarpeta(params.get('carpeta')) ? (params.get('carpeta') as Carpeta) : 'entrada';
  const abierto = params.get('mail');
  const [lista, setLista] = useState<Conversacion[]>([]);
  const [cargando, setCargando] = useState(true);
  const [busqueda, setBusqueda] = useState('');
  const [q, setQ] = useState('');
  const [redactar, setRedactar] = useState<{ para?: string; asunto?: string; texto?: string } | null>(null);
  const pedido = useRef(0);

  useEffect(() => {
    document.title = tituloDePagina(`${sinLeerCorreo ? `(${sinLeerCorreo}) ` : ''}Correo`);
  }, [sinLeerCorreo]);

  useEffect(() => {
    const t = setTimeout(() => setQ(busqueda.trim()), 250);
    return () => clearTimeout(t);
  }, [busqueda]);

  const cambiar = useCallback(
    (cambios: Record<string, string | null>, push = false) => {
      const p = new URLSearchParams(params);
      for (const [k, v] of Object.entries(cambios)) {
        if (v === null) p.delete(k);
        else p.set(k, v);
      }
      setParams(p, { replace: !push });
    },
    [params, setParams],
  );

  const [actualizando, setActualizando] = useState(false);
  const cargar = useCallback(async () => {
    const n = ++pedido.current;
    try {
      const def = CARPETAS.find((c) => c.id === carpeta)!;
      let l = await conversacionesApi.list(def.filtro, q, null, { grupo: 'correo' });
      // Enviados: los hilos donde lo último lo mandamos nosotros
      if (carpeta === 'enviados') l = l.filter((c) => c.ultimo_mensaje_direccion === 'outbound');
      if (n === pedido.current) setLista(l);
    } catch {
      /* se reintenta en la próxima vuelta */
    } finally {
      if (n === pedido.current) setCargando(false);
    }
  }, [carpeta, q]);

  useEffect(() => {
    setCargando(true);
    cargar();
    const t = setInterval(() => document.visibilityState === 'visible' && cargar(), INTERVALO_MS);
    return () => clearInterval(t);
  }, [cargar]);
  // CV-30: lo que cambia se ve al instante (con el canal andando)
  useAlCambiar(['charlas'], () => cargar());

  const abrir = (id: string) => cambiar({ mail: id }, !abierto);
  const cerrar = () => (abierto ? cambiar({ mail: null }) : navigate(-1));

  return (
    <div className="flex flex-1 lg:h-[calc(100dvh-var(--barra-soporte,0px)-var(--carteles-arriba,0px)-var(--marco))] lg:min-h-0 lg:flex-none">
      {/* Carpetas (compu) */}
      <nav aria-label="Carpetas" className="hidden w-56 shrink-0 flex-col gap-1 border-r border-line-soft bg-paper px-3 py-4 xl:flex">
        <Button className="mb-3 w-full justify-start" onClick={() => setRedactar({})} disabled={role === 'viewer'}>
          <PenSquare /> Redactar
        </Button>
        {CARPETAS.map((c) => {
          const Icono = c.icono;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => cambiar({ carpeta: c.id === 'entrada' ? null : c.id, mail: null })}
              aria-current={carpeta === c.id ? 'page' : undefined}
              className={cn(
                'flex h-9 items-center gap-2.5 rounded-full px-3.5 text-sm transition-colors',
                carpeta === c.id ? 'bg-paper-3 font-semibold text-ink' : 'text-ink-soft hover:bg-paper-2 hover:text-ink',
              )}
            >
              <Icono className="size-4" /> {c.nombre}
              {c.id === 'entrada' && sinLeerCorreo > 0 && <span className="ms-auto text-2xs font-bold tabular-nums">{sinLeerCorreo}</span>}
            </button>
          );
        })}
        <p className="mt-auto px-3 text-2xs leading-4 text-ink-faint">
          La casilla se conecta en <Link to="/crm/ajustes?seccion=conexiones&pestana=mail" className="underline">Configuración → Conexiones</Link>.
        </p>
      </nav>

      {/* Lista de mails */}
      <section aria-label="Mails" className={cn('flex w-full min-h-0 flex-col bg-paper lg:bg-sheet lg:w-[380px] lg:shrink-0 lg:border-r lg:border-line-soft', abierto && 'hidden lg:flex')}>
        <div className="sticky top-14 z-10 flex flex-col gap-3 bg-paper px-4 pt-4 pb-3 lg:static lg:border-b lg:border-line-soft lg:bg-sheet">
          <h1 className="sr-only">{carpeta === 'entrada' ? 'Correo' : CARPETAS.find((c) => c.id === carpeta)?.nombre}</h1>
          {/* 14/10 (Maxi): en el celular, el buscador y "buscar mails nuevos" en la misma fila (antes el botón quedaba solo en una fila) */}
          <div className="flex items-center gap-2">
          <label className="relative block flex-1">
            <span className="sr-only">Buscar mail</span>
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-faint" />
            <input
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por nombre, dirección o texto"
              className="h-9 w-full rounded-full border border-transparent bg-caja-2 transition-colors hover:bg-presionado/70 focus:bg-panel px-9 text-sm placeholder:text-ink-faint focus:border-borde-fuerte focus:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30 lg:h-8"
            />
            {busqueda && (
              <button type="button" onClick={() => setBusqueda('')} aria-label="Borrar búsqueda" className="absolute top-1/2 right-2 flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-ink-soft hover:bg-paper-2">
                <X className="size-4" />
              </button>
            )}
          </label>
          <Button
            size="icon"
            variant="ghost"
            onClick={async () => {
              setActualizando(true);
              await cargar();
              setActualizando(false);
            }}
            disabled={actualizando}
            aria-label="Buscar mails nuevos"
            title="Buscar mails nuevos"
            className="shrink-0 lg:hidden"
            data-actualizar-correo-celular
          >
            <RotateCw className={cn(actualizando && 'animate-spin motion-reduce:animate-none')} />
          </Button>
          </div>
          <div className="hidden items-center justify-between gap-2 lg:flex">
            <div className="flex items-center gap-1.5">
              {/* CV-29: Correo se actualiza cada 2 minutos; para verlo ya, este botón */}
              <Button
                size="icon"
                variant="ghost"
                onClick={async () => {
                  setActualizando(true);
                  await cargar();
                  setActualizando(false);
                }}
                disabled={actualizando}
                aria-label="Buscar mails nuevos"
                title="Buscar mails nuevos"
                data-actualizar-correo
              >
                <RotateCw className={cn(actualizando && 'animate-spin motion-reduce:animate-none')} />
              </Button>
              {/* En el celular está el botón redondo de abajo; este, solo en pantallas medianas (sin la columna de carpetas) */}
              <Button size="sm" variant="outline" onClick={() => setRedactar({})} disabled={role === 'viewer'} className="hidden lg:inline-flex xl:hidden">
                <PenSquare /> Redactar
              </Button>
            </div>
          </div>
          {/* Carpetas (celular y tablet) */}
          <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] xl:hidden" role="tablist" aria-label="Carpetas">
            {CARPETAS.map((c) => (
              <button
                key={c.id}
                type="button"
                role="tab"
                aria-selected={carpeta === c.id}
                onClick={() => cambiar({ carpeta: c.id === 'entrada' ? null : c.id, mail: null })}
                className={cn('inline-flex h-8 shrink-0 items-center rounded-full px-3 text-2sm font-medium whitespace-nowrap transition-colors lg:h-7', carpeta === c.id ? 'pastilla-elegida' : 'bg-paper-2 text-ink-soft hover:text-ink')}
              >
                {c.nombre}
              </button>
            ))}
          </div>
        </div>
        <div className="min-h-0 flex-1 px-3 pt-1 pb-4 lg:overflow-y-auto lg:px-0 lg:pt-0 lg:pb-20">
          {cargando && !lista.length ? (
            <ul className="flex flex-col gap-1 p-3" aria-busy="true">
              {Array.from({ length: 8 }).map((_, i) => (
                <li key={i} className="flex items-start gap-3 px-2 py-2.5">
                  <Skeleton className="size-10 shrink-0 rounded-full" />
                  <span className="flex flex-1 flex-col gap-2">
                    <Skeleton className="h-3.5 w-2/5" />
                    <Skeleton className="h-3 w-3/5" />
                    <Skeleton className="h-3 w-4/5" />
                  </span>
                </li>
              ))}
            </ul>
          ) : lista.length === 0 ? (
            <Vacio
              className="px-5"
              titulo={busqueda ? 'No encontramos mails con eso' : carpeta === 'sin-leer' ? 'Leíste todo' : carpeta === 'archivados' ? 'No hay mails archivados' : 'No hay mails'}
              texto={busqueda ? 'Probá con otro nombre, una dirección o una palabra del mail.' : 'Los mails que lleguen a tu casilla aparecen acá. Si todavía no la conectaste, se hace en Configuración → Conexiones.'}
            />
          ) : (
            <ul className="flex flex-col divide-y divide-line-soft overflow-hidden rounded-2xl bg-panel shadow-apoyado ring-1 ring-inset ring-borde-suave lg:gap-0.5 lg:divide-y-0 lg:overflow-visible lg:rounded-none lg:bg-transparent lg:px-1.5 lg:py-1.5 lg:shadow-none lg:ring-0">
              {lista.map((c) => (
                <FilaMail key={c.id} c={c} activa={c.id === abierto} onAbrir={() => abrir(c.id)} />
              ))}
            </ul>
          )}
        </div>
        <button
          type="button"
          onClick={() => setRedactar({})}
          disabled={role === 'viewer'}
          className="fixed right-4 bottom-[calc(var(--barra-abajo)+0.75rem+env(safe-area-inset-bottom,0px))] z-20 flex h-11 items-center gap-2 rounded-full bg-primario px-4 text-sm font-medium text-primario-texto shadow-pop active:scale-[0.97] disabled:opacity-40 lg:hidden"
        >
          <PenSquare className="size-5" /> Redactar
        </button>
      </section>

      {/* Mail abierto */}
      {abierto ? (
        <div className="fixed inset-x-0 top-[var(--barra-soporte,0px)] bottom-0 z-40 flex overscroll-none bg-paper lg:static lg:z-auto lg:min-w-0 lg:flex-1">
          <Hilo
            key={abierto}
            id={abierto}
            onVolver={cerrar}
            onCambio={cargar}
            onReenviar={(inicial) => setRedactar(inicial)}
            soloLectura={role === 'viewer'}
            conIA={hasAI && permisos.asistente}
          />
        </div>
      ) : (
        <div className="hidden flex-1 flex-col items-center justify-center gap-3 bg-paper p-10 text-center lg:flex">
          <MailOpen className="size-8 text-ink-faint" strokeWidth={1.5} />
          <p className="text-base font-medium">Elegí un mail para leerlo</p>
          <p className="max-w-sm text-2sm text-ink-soft">{sinLeerCorreo ? `Tenés ${sinLeerCorreo === 1 ? 'un mail' : `${sinLeerCorreo} mails`} sin leer.` : 'Estás al día.'}</p>
        </div>
      )}

      <NuevoMailDialog
        open={redactar !== null}
        onOpenChange={(v) => !v && setRedactar(null)}
        conIA={hasAI && permisos.asistente}
        inicial={redactar}
        titulo={redactar?.asunto?.startsWith('Rv:') ? 'Reenviar' : 'Nuevo mail'}
        onEnviado={(id) => {
          setRedactar(null);
          cargar();
          cambiar({ mail: id, carpeta: null });
        }}
      />
    </div>
  );
}

function FilaMail({ c, activa, onAbrir }: { c: Conversacion; activa: boolean; onAbrir: () => void }) {
  const nuevo = sinLeer(c);
  const nombre = nombreCharla(c);
  // CV-130: la misma fila que Chats (carita con iniciales, tarjeta redondeada y punto de sin leer)
  return (
    <li>
      <button
        type="button"
        onClick={onAbrir}
        aria-current={activa ? 'true' : undefined}
        className={cn('flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors lg:rounded-xl lg:px-3 lg:py-3', activa ? 'bg-caja' : 'hover:bg-caja/70')}
      >
        <span className="relative mt-0.5 shrink-0">
          <Avatar nombre={nombre} className="size-10 text-2sm" />
          <span className="absolute -right-1 -bottom-1 flex size-[18px] items-center justify-center rounded-full bg-sheet ring-2 ring-sheet" aria-hidden="true">
            <Mail className="size-3 text-ink-soft" />
          </span>
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex items-baseline justify-between gap-2">
            <span className={cn('truncate text-sm', nuevo ? 'font-semibold' : 'font-medium')}>{c.ultimo_mensaje_direccion === 'outbound' ? `Para: ${nombre}` : nombre}</span>
            <span className="flex shrink-0 items-center gap-1.5">
              <time className={cn('text-2xs tabular-nums', nuevo ? 'font-semibold text-ink' : 'text-ink-soft')}>{horaLista(c.ultimo_mensaje_at)}</time>
              {nuevo && <span className="size-2 rounded-full bg-rojo-punto" aria-label="Sin leer" />}
            </span>
          </span>
          <span className={cn('truncate text-2sm', nuevo ? 'font-semibold text-ink' : 'text-ink')}>{c.asunto || '(sin asunto)'}</span>
          <span className={cn('truncate text-2sm', nuevo ? 'text-ink' : 'text-ink-soft')}>{c.ultimo_mensaje_texto || ''}</span>
        </span>
      </button>
    </li>
  );
}

/** El hilo abierto: todos los mails con esa dirección, y responder o reenviar. */
function Hilo({
  id,
  onVolver,
  onCambio,
  onReenviar,
  soloLectura,
  conIA,
}: {
  id: string;
  onVolver: () => void;
  onCambio: () => void;
  onReenviar: (inicial: { asunto: string; texto: string }) => void;
  soloLectura: boolean;
  conIA: boolean;
}) {
  const [datos, setDatos] = useState<DatosHilo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [respuesta, setRespuesta] = useState<string | null>(null);
  const [mandando, setMandando] = useState(false);
  const [mejorando, setMejorando] = useState(false);
  // 14/10 (Maxi): con copia y copia oculta al responder
  const [cc, setCc] = useState<string[]>([]);
  const [cco, setCco] = useState<string[]>([]);
  const [conCopias, setConCopias] = useState(false);
  // El mail completo de cada uno (su diseño y quiénes iban); la lista trae solo el resumen
  const [completos, setCompletos] = useState<Record<string, MailCompleto | null>>({});
  const final = useRef<HTMLDivElement>(null);

  const cargar = useCallback(async () => {
    try {
      const d = await conversacionesApi.get(id);
      setDatos(d);
      if (sinLeer(d.conversacion)) {
        await conversacionesApi.leida(id).catch(() => {});
        refreshUnreadNow();
        onCambio();
      }
    } catch (e) {
      setError((e as Error).message);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const mails = useMemo(() => datos?.mensajes ?? [], [datos]);
  useEffect(() => {
    const faltan = mails.filter((m) => !(m.id in completos));
    if (!faltan.length) return;
    setCompletos((c) => ({ ...c, ...Object.fromEntries(faltan.map((m) => [m.id, null])) }));
    for (const m of faltan)
      conversacionesApi
        .verMail(id, m.id)
        .then((mail) => setCompletos((c) => ({ ...c, [m.id]: mail })))
        .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mails, id]);
  const conv = datos?.conversacion;
  const ultimoAsunto = [...mails].reverse().find((m) => m.asunto)?.asunto ?? conv?.asunto ?? null;
  const nombre = conv ? nombreCharla(conv) : '';
  // P2 (Bloque 17): Pipo sabe qué mail está abierto; su respuesta queda en el cuadro de Responder (no se manda sola)
  const usarRespuestaDePipo = useCallback((t: string) => setRespuesta((r) => (r?.trim() ? `${r.trim()}\n\n${t}` : t)), []);
  useAnotarCharla(conv && conIA ? { id: conv.id, nombre, canal: conv.canal, usarRespuesta: soloLectura ? undefined : usarRespuestaDePipo } : null);

  useEffect(() => {
    if (respuesta !== null) final.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [respuesta]);

  async function mandar() {
    if (!respuesta?.trim()) return;
    setMandando(true);
    try {
      await conversacionesApi.enviar(id, respuesta.trim(), null, ultimoAsunto ? `Re: ${asuntoBase(ultimoAsunto)}` : undefined, { cc, cco });
      toast.success('Mail enviado');
      setRespuesta(null);
      setCc([]);
      setCco([]);
      setConCopias(false);
      await cargar();
      onCambio();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setMandando(false);
    }
  }

  async function mejorar() {
    if (!respuesta?.trim()) return;
    setMejorando(true);
    try {
      setRespuesta(await conversacionesApi.redactar(respuesta, 'email'));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setMejorando(false);
    }
  }

  async function archivar(valor: boolean) {
    try {
      await conversacionesApi.cambiar(id, { estado: valor ? 'archivada' : 'abierta' });
      toast.success(valor ? 'Archivado' : 'Volvió a la entrada');
      onCambio();
      onVolver();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  // CV-123 (10/10, Maxi): borrar sincronizado con la casilla (va a su papelera, se puede recuperar desde ahí)
  async function borrar() {
    const varios = mails.length > 1;
    if (!(await preguntar(`¿Borrar ${varios ? `estos ${mails.length} mails` : 'este mail'}? ${varios ? 'Se van' : 'Se va'} de ${MARCA.nombre} y a la papelera de tu casilla de mail, de donde ${varios ? 'los' : 'lo'} podés recuperar.`, { si: 'Sí, borrar' }))) return;
    try {
      const r = await conversacionesApi.borrarMail(id);
      toast.success(r.sin_papelera ? `Borrado de ${MARCA.nombre} (en tu casilla no encontramos la papelera: quedó donde estaba)` : 'Borrado: está en la papelera de tu casilla');
      refreshUnreadNow();
      onCambio();
      onVolver();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function noLeido() {
    try {
      await conversacionesApi.cambiar(id, { marcada_no_leida: true });
      refreshUnreadNow();
      onCambio();
      onVolver();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  function reenviar(m: Mensaje) {
    const de = m.direction === 'inbound' ? nombre : 'nosotros';
    const c = completos[m.id];
    onReenviar({
      asunto: `Rv: ${asuntoBase(m.asunto ?? ultimoAsunto) || 'sin asunto'}`,
      texto: `\n\n---------- Mail reenviado ----------\nDe: ${de}${conv && m.direction === 'inbound' ? ` <${conv.contacto_ref}>` : ''}\nFecha: ${m.sent_at ? cuando(m.sent_at) : ''}\nAsunto: ${m.asunto ?? ultimoAsunto ?? ''}${c?.para.length ? `\nPara: ${listaDeDirecciones(c.para)}` : ''}${c?.cc.length ? `\nCC: ${listaDeDirecciones(c.cc)}` : ''}\n\n${c?.texto || m.body || ''}`,
    });
  }

  /** Los demás que iban en el mail (Para y CC), sin la casilla de la empresa ni el cliente. */
  function losDemas(m: Mensaje): string[] {
    const c = completos[m.id];
    if (!c || !conv) return [];
    const fuera = [String(conv.cuenta ?? '').toLowerCase(), String(conv.contacto_ref ?? '').toLowerCase()];
    return [...new Set([...c.para, ...c.cc].map((d) => d.address.toLowerCase()).filter((d) => d && !fuera.includes(d)))];
  }

  function responder(todos: boolean, m?: Mensaje) {
    const otros = todos && m ? losDemas(m) : [];
    setCc(otros);
    setCco([]);
    setConCopias(otros.length > 0);
    setRespuesta((r) => r ?? '');
  }

  if (error) return <Vacio className="flex-1" titulo="No pudimos abrir el mail" texto={error} />;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-paper">
      <header className="flex items-center gap-2 border-b border-line-soft bg-sheet px-3 py-2.5 lg:px-6">
        <Button type="button" variant="ghost" size="icon" onClick={onVolver} aria-label="Volver" className="lg:hidden">
          <ArrowLeft className="size-5" />
        </Button>
        {/* CV-130: como el encabezado de una charla: la carita, el asunto y de quién es */}
        {datos ? <Avatar nombre={nombre} className="hidden size-10 shrink-0 text-2sm lg:flex" /> : <Skeleton className="hidden size-10 shrink-0 rounded-full lg:block" />}
        {/* 14/10 (Maxi): en el celular el asunto va grande arriba del mail (acá no entraba) */}
        <span className="flex-1 lg:hidden" />
        <span className="hidden min-w-0 flex-1 lg:block">
          <h2 className="truncate text-base font-semibold">{datos ? ultimoAsunto || '(sin asunto)' : <Skeleton className="h-5 w-1/2" />}</h2>
          {conv && (
            <span className="flex min-w-0 items-center gap-1.5 text-2sm text-ink-soft">
              <Mail className="size-3.5 shrink-0" />
              <span className="truncate">
                {nombre}
                {conv.contacto_ref && conv.contacto_ref !== nombre ? ` · ${conv.contacto_ref}` : ''}
              </span>
            </span>
          )}
        </span>
        {conv && conIA && (
          <button
            type="button"
            onClick={() => {
              pedirAccion(null);
              setAsistenteAbierto(true);
            }}
            aria-label={`Preguntale a ${PIPO} sobre este mail`}
            title={`${PIPO}: resumir el hilo y proponer la respuesta`}
            data-pipo-mail
            className={CLASE_PASTILLA_PIPO}
          >
            <PipoCara tamano="sm" className="size-6" />
            {PIPO}
          </button>
        )}
        {conv && !soloLectura && (
          <>
            <Button size="sm" variant="ghost" onClick={noLeido} title="Marcar como no leído" aria-label="Marcar como no leído">
              <Mail /> <span className="hidden 2xl:inline">No leído</span>
            </Button>
            {conv.estado === 'archivada' ? (
              <Button size="sm" variant="ghost" onClick={() => archivar(false)} title="Volver a la entrada" aria-label="Volver a la entrada">
                <ArchiveRestore /> <span className="hidden 2xl:inline">A la entrada</span>
              </Button>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => archivar(true)} title="Archivar" aria-label="Archivar">
                <Archive /> <span className="hidden 2xl:inline">Archivar</span>
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={borrar} title="Borrar (va a la papelera de tu casilla)" aria-label="Borrar" className="text-rojo hover:text-rojo" data-borrar-mail>
              <Trash2 /> <span className="hidden 2xl:inline">Borrar</span>
            </Button>
          </>
        )}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4 lg:px-8 lg:py-6">
        <div className="mx-auto flex max-w-3xl flex-col gap-3">
          {datos && <h2 className="px-1 text-xl leading-snug font-semibold [overflow-wrap:anywhere] lg:hidden">{ultimoAsunto || '(sin asunto)'}</h2>}
          {!datos
            ? Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="h-40 rounded-xl" />)
            : mails.map((m, i) => {
                const c = completos[m.id];
                const quien = m.direction === 'inbound' ? nombre : m.autor || 'Vos';
                const direccion = m.direction === 'inbound' ? c?.de[0]?.address || conv?.contacto_ref : null;
                const ultimo = i === mails.length - 1;
                const otros = losDemas(m);
                return (
                  // 14/10 (Maxi): como un mail de verdad: de quién, para quién, con copia y el mail con su diseño
                  <Panel as="article" key={m.id} className="p-4 sm:p-5" data-mail={m.id}>
                    <header className="mb-4 flex items-start gap-3">
                      <Avatar nombre={quien} className="size-10 shrink-0 text-2xs" />
                      <div className="min-w-0 flex-1">
                        <div className="flex min-w-0 items-baseline gap-2">
                          <p className="min-w-0 flex-1 truncate text-sm">
                            <span className="font-semibold">{quien}</span>
                            {direccion && <span className="text-ink-soft"> &lt;{direccion}&gt;</span>}
                          </p>
                          <time className="shrink-0 text-2xs text-ink-soft tabular-nums" dateTime={m.sent_at ?? undefined}>
                            {m.sent_at ? cuando(m.sent_at) : ''}
                          </time>
                        </div>
                        <p className="truncate text-2xs text-ink-soft" title={c ? listaDeDirecciones(c.para) : undefined}>
                          Para: {c?.para.length ? listaDeDirecciones(c.para) : m.direction === 'inbound' ? 'vos' : nombre}
                        </p>
                        {!!c?.cc.length && (
                          <p className="truncate text-2xs text-ink-soft" title={listaDeDirecciones(c.cc)} data-mail-cc>
                            CC: {listaDeDirecciones(c.cc)}
                          </p>
                        )}
                        {!!c?.cco.length && (
                          <p className="truncate text-2xs text-ink-soft" title={listaDeDirecciones(c.cco)}>
                            CCO: {listaDeDirecciones(c.cco)}
                          </p>
                        )}
                        {m.asunto && m.asunto !== ultimoAsunto && <p className="truncate text-2xs font-medium text-ink">{m.asunto}</p>}
                      </div>
                    </header>
                    <CuerpoDelMail key={c ? 'completo' : 'resumen'} mail={c ?? null} resumen={m.body || (m.media_url ? '' : '(sin texto)')} />
                    {c?.html_recortado && <p className="mt-2 text-2xs text-ink-soft">Este mail es muy largo: se muestra solo el texto.</p>}
                    {m.media_url && (
                      <Button asChild variant="outline" size="sm" className="mt-3">
                        <a href={m.media_url} target="_blank" rel="noopener noreferrer">
                          <Paperclip /> {m.media_nombre || 'Adjunto'}
                        </a>
                      </Button>
                    )}
                    {!soloLectura && (ultimo ? respuesta === null : true) && (
                      <div className={cn('mt-4 flex flex-wrap gap-2 border-t border-line-soft pt-3', !ultimo && 'mt-3 pt-2')}>
                        <Button size="sm" variant={ultimo ? 'outline' : 'ghost'} onClick={() => responder(false)} data-responder-mail>
                          <Reply /> Responder
                        </Button>
                        {otros.length > 0 && (
                          <Button size="sm" variant={ultimo ? 'outline' : 'ghost'} onClick={() => responder(true, m)} data-responder-todos>
                            <ReplyAll /> Responder a todos
                          </Button>
                        )}
                        <Button size="sm" variant={ultimo ? 'outline' : 'ghost'} onClick={() => reenviar(m)} data-reenviar-mail>
                          <Forward /> Reenviar
                        </Button>
                      </div>
                    )}
                  </Panel>
                );
              })}
          {respuesta !== null && (
            // CV-130: la misma caja que el chat: blanca y flotante, y abajo el botón redondo
            <div className="rounded-2xl bg-panel px-3 pt-2.5 pb-2.5 shadow-flotante ring-1 ring-borde-suave" role="group" aria-label="Respuesta" data-respuesta-mail>
              <div className="flex items-center gap-1.5 text-2sm text-ink-soft">
                <Reply className="size-3.5 shrink-0" /> Para <span className="truncate font-medium text-ink">{nombre}</span>
                {ultimoAsunto ? <span className="min-w-0 truncate">· Re: {asuntoBase(ultimoAsunto)}</span> : null}
                {!conCopias && (
                  <button type="button" onClick={() => setConCopias(true)} className="ms-auto shrink-0 rounded-full px-2 py-0.5 text-2xs font-medium text-ink-soft hover:bg-paper-2 hover:text-ink" data-con-copia>
                    CC / CCO
                  </button>
                )}
              </div>
              {conCopias && (
                <div className="mt-1">
                  <CampoDestinatarios rotulo="CC" valor={cc} onCambio={setCc} placeholder="Con copia: nombre o mail" />
                  <CampoDestinatarios rotulo="CCO" valor={cco} onCambio={setCco} placeholder="Copia oculta" />
                </div>
              )}
              <Textarea
                value={respuesta}
                onChange={(e) => setRespuesta(e.target.value)}
                rows={6}
                autoFocus
                placeholder="Escribí tu respuesta…"
                aria-label="Respuesta"
                className="mt-1 min-h-32 resize-none border-0 bg-transparent px-0 shadow-none focus-visible:ring-0"
              />
              <div className="flex flex-wrap items-center gap-1">
                {conIA && (
                  <button
                    type="button"
                    onClick={mejorar}
                    disabled={mejorando || respuesta.trim().length < 4}
                    title="La IA mejora lo que escribiste: más claro y amable, sin inventar nada."
                    className="inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-2sm font-medium text-ink-soft transition-colors hover:bg-paper-2 hover:text-ink disabled:opacity-40"
                  >
                    <Wand2 className="size-4" /> {mejorando ? 'Mejorando…' : 'Mejorar con IA'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setRespuesta(null);
                    setCc([]);
                    setCco([]);
                    setConCopias(false);
                  }}
                  className="inline-flex h-8 items-center rounded-full px-2.5 text-2sm text-ink-soft hover:bg-paper-2 hover:text-ink">
                  Descartar
                </button>
                <button
                  type="button"
                  onClick={() => void mandar()}
                  disabled={mandando || !respuesta.trim()}
                  aria-label="Mandar la respuesta"
                  title="Mandar la respuesta"
                  data-mandar-mail
                  className="ms-auto inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-primario px-4 text-2sm font-medium text-primario-texto transition-[opacity,scale,background-color] duration-150 hover:bg-primario-hover active:scale-[0.94] disabled:opacity-30"
                >
                  <Send className="size-4" /> {mandando ? 'Mandando…' : 'Mandar'}
                </button>
              </div>
            </div>
          )}
          <div ref={final} />
        </div>
      </div>
    </div>
  );
}
