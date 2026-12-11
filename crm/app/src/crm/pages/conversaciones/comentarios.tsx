import { useEffect, useState } from 'react';
import { nombreCanal } from '@/crm/lib/canales';
import { LogoCanal } from '@/components/halyon/logos-canales';
import { ArrowLeft, Check, EyeOff, ExternalLink, Heart, Lock, Megaphone, MessageCircle, Paperclip, Pencil, Send, ArrowUp } from '@/components/iconos';
import { PIPO, PipoCara } from '@/components/halyon/pipo';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useWorkspaceFeatures } from '@/crm/hooks/use-workspace-features';
import { ElegirProducto } from './elegir-producto';
import { toast } from 'sonner';
import { Avatar } from '@/crm/layout/components/user-menu';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { comentariosApi, type Comentario } from '@/lib/crm-api';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Vacio } from '@/components/halyon/piezas';
import { refreshUnreadNow } from '@/crm/lib/unread-store';
import { horaLista } from './util';

export type EstadoLista = 'pendientes' | 'todos' | 'ocultos';

const ESTADOS: { id: EstadoLista; nombre: string }[] = [
  { id: 'todos', nombre: 'Todos' },
  { id: 'pendientes', nombre: 'Por responder' },
  { id: 'ocultos', nombre: 'Ocultos' },
];

const quien = (c: Comentario) => (c.autor_usuario ? `@${c.autor_usuario}` : c.autor_nombre || 'Alguien');

/** Tanda 16: ¿Pipo dejó algo para una persona en este comentario (un borrador o un aviso)? */
export function deAgente(c: Comentario): 'borrador' | 'para_persona' | null {
  if (c.estado === 'respondido' || c.estado === 'oculto') return null;
  return c.agente_estado === 'borrador' || c.agente_estado === 'para_persona' ? c.agente_estado : null;
}

/** Cómo está el comentario, en una palabra y con su color (como el estado de una charla en Chats). */
function estadoDe(c: Comentario): { texto: string; clase: string } | null {
  // Tanda 16: lo que dejó Pipo va primero (es lo que hay que hacer)
  if (deAgente(c) === 'borrador') return { texto: `${PIPO} propone`, clase: 'font-semibold text-violeta' };
  if (deAgente(c) === 'para_persona') return { texto: 'Para vos', clase: 'font-semibold text-ambar' };
  if (c.estado === 'nuevo') return { texto: 'Sin leer', clase: 'font-semibold text-ink' };
  if (c.estado === 'visto') return { texto: 'Espera respuesta', clase: 'text-rojo' };
  if (c.estado === 'respondido') return { texto: 'Respondido', clase: 'text-verde' };
  if (c.estado === 'oculto') return { texto: 'Oculto', clase: 'text-ink-soft' };
  return null;
}

/** Lista de comentarios (va en el lugar de las charlas, en Chats → Comentarios). */
export function ListaComentarios({
  comentarios,
  cargando,
  activo,
  estado,
  onEstado,
  onAbrir,
  eligiendo = false,
  elegidas = [],
}: {
  /** CV-166: eligiendo varios para que Pipo arme las oportunidades, tocar la fila la elige. */
  eligiendo?: boolean;
  elegidas?: string[];
  comentarios: Comentario[];
  cargando: boolean;
  activo: string | null;
  estado: EstadoLista;
  onEstado: (e: EstadoLista) => void;
  onAbrir: (id: string) => void;
}) {
  return (
    <div className="flex flex-col">
      {/* 14/10 (Maxi): igual que Mensajes: los filtros arriba y la lista en una tarjeta en el celular */}
      <div className="flex gap-1.5 px-1 pt-0 pb-3 lg:border-b lg:border-line-soft lg:px-3 lg:pt-2 lg:pb-2.5" role="tablist" aria-label="Filtrar comentarios">
        {ESTADOS.map((e) => (
          <button
            key={e.id}
            type="button"
            role="tab"
            aria-selected={estado === e.id}
            onClick={() => onEstado(e.id)}
            className={cn(
              'inline-flex h-8 shrink-0 items-center rounded-full px-3 text-2sm font-medium whitespace-nowrap transition-colors lg:h-7 toque-44',
              estado === e.id ? 'pastilla-elegida' : 'bg-paper-2 text-ink-soft hover:text-ink',
            )}
          >
            {e.nombre}
          </button>
        ))}
      </div>
      {cargando && !comentarios.length ? (
        <ul className="flex flex-col gap-1 p-3" aria-busy="true">
          {Array.from({ length: 5 }).map((_, i) => (
            <li key={i} className="flex items-center gap-3 py-2">
              <Skeleton className="size-10 rounded-full" />
              <span className="flex flex-1 flex-col gap-2">
                <Skeleton className="h-3.5 w-2/5" />
                <Skeleton className="h-3 w-4/5" />
              </span>
            </li>
          ))}
        </ul>
      ) : comentarios.length === 0 ? (
        <Vacio
          className="px-5"
          titulo={estado === 'pendientes' ? 'No hay comentarios por responder' : estado === 'ocultos' ? 'No hay comentarios ocultos' : 'Todavía no hay comentarios'}
          texto={estado === 'ocultos' ? 'Los que ocultes quedan acá, por si querés volver a mostrarlos.' : 'Cuando alguien comente una publicación de tu Instagram o Facebook, aparece acá para responderle.'}
        />
      ) : (
        <ul className="flex flex-col divide-y divide-line-soft overflow-hidden rounded-2xl bg-panel shadow-apoyado ring-1 ring-inset ring-borde-suave lg:gap-0.5 lg:divide-y-0 lg:overflow-visible lg:rounded-none lg:bg-transparent lg:py-1 lg:px-1.5 lg:shadow-none lg:ring-0">
          {comentarios.map((c) => {
            const nuevo = c.estado === 'nuevo';
            const estado = estadoDe(c);
            const elegida = eligiendo && elegidas.includes(c.id);
            return (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => onAbrir(c.id)}
                  aria-current={activo === c.id && !eligiendo ? 'true' : undefined}
                  aria-pressed={eligiendo ? elegida : undefined}
                  data-fila-comentario={c.id}
                  className={cn('flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors lg:rounded-xl lg:px-3 lg:py-3', (eligiendo ? elegida : activo === c.id) ? 'bg-caja' : 'hover:bg-caja/70')}
                >
                  {eligiendo && (
                    <span className={cn('mt-2.5 flex size-5 shrink-0 items-center justify-center rounded-full border', elegida ? 'border-primario bg-primario text-primario-texto' : 'border-line-strong')} aria-hidden="true">
                      {elegida && <Check className="size-3.5" strokeWidth={2.5} />}
                    </span>
                  )}
                  {/* Como en Chats: el logo de la red en la esquina del avatar */}
                  <span className="relative mt-0.5 shrink-0">
                    <Avatar nombre={quien(c).replace('@', '')} className="size-10 text-2sm" />
                    <span className="absolute -right-1 -bottom-1 flex size-[18px] items-center justify-center rounded-full bg-sheet ring-2 ring-sheet" aria-hidden="true">
                      <LogoCanal canal={c.plataforma} titulo={false} className="size-[15px]" />
                    </span>
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className={cn('truncate text-sm', nuevo ? 'font-semibold' : 'font-medium')}>{quien(c)}</span>
                      <time className={cn('shrink-0 text-2xs tabular-nums', nuevo ? 'font-semibold text-ink' : 'text-ink-soft')}>{horaLista(c.escrito_at)}</time>
                    </span>
                    <span className={cn('line-clamp-2 text-2sm', nuevo ? 'text-ink' : 'text-ink-soft')}>{c.texto || '(sin texto)'}</span>
                    <span className="flex min-w-0 items-center justify-between gap-2 text-2xs">
                      <span className="flex min-w-0 items-center gap-1.5 text-ink-faint">
                        {c.anuncio && (
                          <span className="inline-flex shrink-0 items-center gap-1 text-ambar">
                            <Megaphone className="size-3" /> Anuncio ·
                          </span>
                        )}
                        <span className="truncate">en {c.post_texto ? `"${c.post_texto.slice(0, 40)}${c.post_texto.length > 40 ? '…' : ''}"` : 'una publicación'}</span>
                      </span>
                      {estado && <span className={cn('shrink-0', estado.clase)}>{estado.texto}</span>}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Un comentario: la publicación, lo que dijo, nuestras respuestas y la caja para responder. */
export function DetalleComentario({ comentario: c, onVolver, onCambio }: { comentario: Comentario; onVolver: () => void; onCambio: () => void }) {
  const { role } = useWorkspace();
  const soloLectura = role === 'viewer';
  const [texto, setTexto] = useState('');
  const [privado, setPrivado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [productos, setProductos] = useState(false);
  // Tanda 16: editando el borrador de Pipo (al responder, se publica ese borrador con los cambios)
  const [editandoBorrador, setEditandoBorrador] = useState(false);
  const { hasProducts } = useWorkspaceFeatures();
  const red = nombreCanal(c.plataforma);
  const privadoUsado = !!c.respuesta_privada_at;
  const agente = deAgente(c);
  useEffect(() => setEditandoBorrador(false), [c.id]);

  async function responder() {
    if (!texto.trim()) return;
    setEnviando(true);
    try {
      if (editandoBorrador && !privado && agente === 'borrador') await comentariosApi.publicarBorrador(c.id, texto.trim());
      else await comentariosApi.responder(c.id, texto.trim(), privado);
      toast.success(privado ? 'Le mandaste un mensaje privado. La charla aparece en Mensajes.' : 'Respuesta publicada');
      setTexto('');
      setPrivado(false);
      setEditandoBorrador(false);
      refreshUnreadNow();
      onCambio();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  async function publicarBorrador() {
    setEnviando(true);
    try {
      await comentariosApi.publicarBorrador(c.id);
      toast.success('Respuesta publicada');
      refreshUnreadNow();
      onCambio();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  async function descartarBorrador() {
    try {
      await comentariosApi.descartarBorrador(c.id);
      toast.success(agente === 'borrador' ? 'Borrador descartado' : 'Listo');
      setEditandoBorrador(false);
      refreshUnreadNow();
      onCambio();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  function editarBorrador() {
    setTexto(c.agente_texto ?? '');
    setPrivado(false);
    setEditandoBorrador(true);
  }

  function usarInvitacion() {
    setTexto(c.agente_texto ?? '');
    setPrivado(true);
    setEditandoBorrador(false);
  }

  async function ocultar(valor: boolean) {
    try {
      await comentariosApi.ocultar(c.id, valor);
      toast.success(valor ? 'Comentario oculto: ya no lo ve nadie más' : 'Comentario visible de nuevo');
      refreshUnreadNow();
      onCambio();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  // CV-184: el corazón de la empresa (se ve al instante; si no sale, vuelve)
  const [meGusta, setMeGusta] = useState(!!c.me_gusta_at);
  useEffect(() => setMeGusta(!!c.me_gusta_at), [c.id, c.me_gusta_at]);
  async function alternarMeGusta() {
    const valor = !meGusta;
    setMeGusta(valor);
    try {
      await comentariosApi.meGusta(c.id, valor);
      onCambio();
    } catch (e) {
      setMeGusta(!valor);
      toast.error((e as Error).message);
    }
  }

  async function marcar(estado: 'visto' | 'respondido') {
    try {
      await comentariosApi.cambiar(c.id, estado);
      refreshUnreadNow();
      onCambio();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  // Al abrirlo deja de ser "nuevo" (como una charla al leerla)
  const nuevo = c.estado === 'nuevo';
  useEffect(() => {
    if (!nuevo || soloLectura) return;
    comentariosApi
      .cambiar(c.id, 'visto')
      .then(() => {
        refreshUnreadNow();
        onCambio();
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.id, nuevo, soloLectura]);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-paper">
      <header className="flex items-center gap-3 border-b border-line-soft bg-sheet px-3 py-2.5 lg:px-5">
        <Button type="button" variant="ghost" size="icon" onClick={onVolver} aria-label="Volver" className="lg:hidden">
          <ArrowLeft className="size-5" />
        </Button>
        <Avatar nombre={quien(c).replace('@', '')} className="size-10 text-2sm" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-base font-semibold">{quien(c)}</span>
          <span className="flex min-w-0 items-center gap-1.5 text-2sm text-ink-soft">
            <LogoCanal canal={c.plataforma} titulo={false} className="size-4" />
            <span className="truncate">
              Comentario en {red}
              {estadoDe(c) && <span className={cn('ms-1', estadoDe(c)!.clase)}>· {estadoDe(c)!.texto}</span>}
            </span>
          </span>
        </span>
        {!soloLectura && (
          <Button
            variant="outline"
            size="icon"
            onClick={alternarMeGusta}
            aria-pressed={meGusta}
            aria-label={meGusta ? 'Sacar el Me gusta' : 'Me gusta'}
            title={meGusta ? 'Sacar el Me gusta' : 'Me gusta'}
            data-me-gusta
          >
            <Heart className={cn(meGusta && 'fill-rojo text-rojo')} />
          </Button>
        )}
        {!soloLectura && c.estado !== 'oculto' && (
          <Button variant="outline" onClick={() => ocultar(true)} title="Solo lo ven quien lo escribió y tu cuenta">
            <EyeOff /> <span className="hidden sm:inline">Ocultar</span>
          </Button>
        )}
        {!soloLectura && c.estado === 'oculto' && (
          <Button variant="outline" onClick={() => ocultar(false)}>
            Mostrar de nuevo
          </Button>
        )}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 lg:px-8">
        <div className="mx-auto flex max-w-2xl flex-col gap-4">
          <section className="flex gap-3 rounded-2xl border border-borde-suave bg-panel shadow-apoyado p-3.5" aria-label="Publicación">
            {c.post_imagen && <img src={c.post_imagen} alt="" className="size-20 shrink-0 rounded-lg object-cover" />}
            <div className="flex min-w-0 flex-col gap-1">
              <p className="text-2xs font-medium text-ink-soft">
                {c.anuncio ? `Anuncio${c.anuncio.titulo ? `: ${c.anuncio.titulo}` : ''}` : `Publicación de ${red}`}
              </p>
              <p className="line-clamp-4 text-2sm whitespace-pre-line">{c.post_texto || 'Sin texto'}</p>
              {c.post_link && (
                <a href={c.post_link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-2sm font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink">
                  Ver en {red} <ExternalLink className="size-3.5" />
                </a>
              )}
            </div>
          </section>

          {/* Como las burbujas de Chats: lo del cliente blanco con borde fino; lo nuestro gris, a la derecha */}
          <article className="flex max-w-[85%] flex-col gap-0.5 self-start rounded-xl border border-line-soft bg-sheet px-3 pt-1.5 pb-1.5 sm:max-w-[68%]">
            <p className="text-2xs font-semibold">
              {quien(c)}
              {c.autor_usuario && c.autor_nombre && <span className="font-normal text-ink-soft"> · {c.autor_nombre}</span>}
            </p>
            <p className="text-sm leading-[1.45] whitespace-pre-line">{c.texto || '(sin texto)'}</p>
            <time className="self-end text-2xs text-ink-soft tabular-nums">{horaLista(c.escrito_at)}</time>
          </article>

          {c.respuestas.map((r, i) => (
            <article key={i} className="flex max-w-[85%] flex-col gap-0.5 self-end rounded-xl bg-paper-2 px-3 pt-1.5 pb-1.5 sm:max-w-[68%]">
              <p className="text-2xs font-semibold">{r.por_agente ? `Respuesta pública de ${PIPO}` : 'Tu respuesta pública'}</p>
              <p className="text-sm leading-[1.45] whitespace-pre-line">{r.texto}</p>
              <time className="self-end text-2xs text-ink-soft tabular-nums">{horaLista(r.escrito_at)}</time>
            </article>
          ))}
          {/* Tanda 16: el borrador de Pipo, para publicar, editar o descartar */}
          {agente === 'borrador' && c.agente_texto && !editandoBorrador && (
            <article className="flex max-w-[92%] flex-col gap-2 self-end rounded-xl border border-dashed border-violeta/50 bg-sheet px-3 pt-2 pb-2.5 sm:max-w-[72%]" data-borrador-pipo>
              <p className="inline-flex items-center gap-1.5 text-2xs font-semibold text-violeta">
                <PipoCara tamano="sm" className="size-5" /> {PIPO} propone esta respuesta
              </p>
              <p className="text-sm leading-[1.45] whitespace-pre-line">{c.agente_texto}</p>
              {!soloLectura && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" onClick={publicarBorrador} disabled={enviando} data-publicar-borrador>
                    <Send /> {enviando ? 'Publicando…' : 'Publicar'}
                  </Button>
                  <Button size="sm" variant="outline" onClick={editarBorrador} data-editar-borrador>
                    <Pencil /> Editar
                  </Button>
                  <Button size="sm" variant="ghost" onClick={descartarBorrador} className="text-ink-soft" data-descartar-borrador>
                    Descartar
                  </Button>
                </div>
              )}
              <p className="text-2xs text-ink-soft">Queda debajo del comentario, en {red}, y lo ve todo el mundo.</p>
            </article>
          )}
          {/* Tanda 16: lo que Pipo no respondió en público y por qué */}
          {agente === 'para_persona' && (
            <div className="flex items-start gap-2.5 rounded-xl bg-paper-2 px-3 py-2.5 text-2sm" data-para-persona>
              <PipoCara tamano="sm" className="mt-0.5 size-5 shrink-0" />
              <div className="flex min-w-0 flex-col gap-1.5">
                <p>
                  <span className="font-medium">{PIPO} no lo respondió en público.</span> {c.agente_motivo}
                </p>
                {!soloLectura && (
                  <div className="flex flex-wrap items-center gap-3">
                    {c.agente_privado && c.agente_texto && !privadoUsado && (
                      <button type="button" onClick={usarInvitacion} className="font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink" data-usar-invitacion>
                        Invitarlo por mensaje privado
                      </button>
                    )}
                    <button type="button" onClick={descartarBorrador} className="text-ink-soft hover:text-ink">
                      Ya lo vi
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
          {privadoUsado && (
            <p className="ms-10 inline-flex items-center gap-1.5 text-2sm text-ink-soft">
              <Lock className="size-3.5" /> Ya le mandaste un mensaje privado: seguí la charla en Mensajes.
            </p>
          )}
        </div>
      </div>

      {!soloLectura && c.estado !== 'oculto' && (
        <footer className="bg-paper px-3 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-4">
          {/* CV-131: la misma caja que el chat (tanda 2): blanca y flotante, las dos formas en segmentado y el botón redondo.
              CV-154 (11/10): más baja, como la del chat */}
          <div className="mx-auto flex max-w-2xl flex-col rounded-2xl bg-panel px-3 pt-2 pb-2 shadow-flotante ring-1 ring-borde-suave">
            <div className="inline-flex h-8 w-fit shrink-0 items-center gap-0.5 rounded-full bg-caja-2 p-0.5" role="radiogroup" aria-label="Cómo responder">
              {([
                [false, 'Responder en público', MessageCircle, 'Queda debajo del comentario y lo ve todo el mundo'],
                [true, 'Mensaje privado', Lock, privadoUsado ? 'Ya le mandaste uno (Instagram y Facebook dejan uno solo por comentario)' : 'Le llega como mensaje directo; Instagram y Facebook dejan uno solo por comentario'],
              ] as const).map(([valor, nombre, Icono, ayuda]) => (
                <button
                  key={nombre}
                  type="button"
                  role="radio"
                  aria-checked={privado === valor}
                  disabled={valor && privadoUsado}
                  title={ayuda}
                  onClick={() => setPrivado(valor)}
                  className={cn(
                    'inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-2sm font-medium transition-[color,background-color,box-shadow] duration-150 disabled:opacity-40',
                    privado === valor ? 'segmento-elegido' : 'text-ink-soft hover:text-ink',
                  )}
                >
                  <Icono className="size-3.5" /> <span className="hidden sm:inline">{nombre}</span>
                  <span className="sm:hidden">{valor ? 'Privado' : 'En público'}</span>
                </button>
              ))}
            </div>
            {/* Qué pasa con cada una, dicho una vez */}
            <p className="pt-1 text-2xs text-ink-soft">
              {editandoBorrador && !privado && (
                <span className="font-medium text-violeta">
                  Editando lo que propuso {PIPO}.{' '}
                  <button
                    type="button"
                    className="text-ink-soft underline underline-offset-2 hover:text-ink"
                    onClick={() => {
                      setEditandoBorrador(false);
                      setTexto('');
                    }}
                  >
                    Cancelar
                  </button>{' '}
                </span>
              )}
              {privado ? `Le llega a ${quien(c)} como mensaje directo de ${red}. Se puede una sola vez por comentario; después la charla sigue en Mensajes.` : `Queda debajo del comentario, en ${red}, y lo ve todo el mundo.`}
            </p>
            <textarea
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  responder();
                }
              }}
              rows={1}
              placeholder={privado ? `Mensaje privado para ${quien(c)}` : `Respuesta para ${quien(c)}`}
              aria-label="Respuesta"
              className="max-h-32 min-h-9 w-full resize-none bg-transparent py-1.5 text-sm leading-[1.45] [field-sizing:content] placeholder:text-ink-faint focus:outline-none"
            />
            <div className="flex items-center gap-1">
              {/* El clip, como en el chat: acá explica por qué no se puede y dónde sí */}
              <Popover>
                <PopoverTrigger asChild>
                  <button type="button" className="flex size-8 items-center justify-center rounded-md text-ink-soft hover:bg-paper-2 hover:text-ink" aria-label="Adjuntar una foto o un archivo" data-comentario-adjuntar>
                    <Paperclip className="size-[18px]" />
                  </button>
                </PopoverTrigger>
                <PopoverContent side="top" align="start" className="w-72 p-3 text-2sm">
                  <p className="font-medium">Por acá solo se manda texto</p>
                  <p className="mt-1 text-ink-soft">
                    {red} no deja adjuntar fotos ni archivos en la respuesta a un comentario ni en el primer mensaje privado. Cuando te conteste, la charla sigue en Mensajes y ahí sí podés mandarle fotos y archivos.
                  </p>
                  {hasProducts && <p className="mt-1 text-ink-soft">Para mostrarle un producto, mandale su link con el botón de al lado: se ve con la foto.</p>}
                </PopoverContent>
              </Popover>
              {hasProducts && (
                <ElegirProducto
                  open={productos}
                  onOpenChange={setProductos}
                  onTexto={(t) => {
                    setTexto((x) => (x.trim() ? `${x.trim()}\n${t}` : t));
                    setProductos(false);
                  }}
                />
              )}
              <span className="mx-1 h-5 w-px bg-line" aria-hidden="true" />
              {c.estado === 'nuevo' && (
                <button type="button" onClick={() => marcar('visto')} className="text-2xs text-ink-soft hover:text-ink">
                  Marcar como visto
                </button>
              )}
              {c.estado === 'visto' && (
                <button type="button" onClick={() => marcar('respondido')} className="text-2xs text-ink-soft hover:text-ink">
                  Ya lo resolví
                </button>
              )}
              {/* Como en el chat: un círculo negro con la flecha */}
              <button
                type="button"
                onClick={() => void responder()}
                disabled={enviando || !texto.trim()}
                data-responder-comentario
                className="toque-44 ms-auto inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-primario text-primario-texto transition-[opacity,scale,background-color] duration-150 hover:bg-primario-hover active:scale-[0.94] disabled:opacity-30"
                aria-label={privado ? 'Mandar el mensaje privado' : 'Publicar la respuesta'}
                title={privado ? 'Mandar el mensaje privado (Enter)' : 'Publicar la respuesta (Enter)'}
              >
                <ArrowUp className="size-[18px]" strokeWidth={2.2} />
              </button>
            </div>
          </div>
        </footer>
      )}
    </div>
  );
}
