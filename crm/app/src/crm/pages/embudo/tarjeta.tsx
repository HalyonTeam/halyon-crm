/**
 * La tarjeta de una oportunidad en el embudo (rediseño del 04/10, maqueta de
 * Maxi): el título y el cliente, el canal con su logo y el monto, una línea
 * fina, el próximo paso con su fecha (en rojo si venció) y el responsable. Los
 * tres puntitos abren lo que se hace sin entrar a la ficha (pasar de etapa,
 * semáforo). En el celular, el paso y el responsable van en dos columnas y
 * abajo "Mover de etapa".
 *
 * 04/10 (Maxi): todas iguales de alto. Cada fila está siempre, aunque no haya
 * dato (un guion suave): título en una línea, cliente en una línea, canal y
 * monto, el próximo paso en una línea con su fecha debajo, y el responsable.
 */
import { Avatar } from '@/crm/layout/components/user-menu';
import { destinosDesde, SEMAFORO, type Etapa } from '@/crm/lib/embudo';
import { canalInfo } from '@/crm/lib/canales';
import { useTextos } from '@/crm/lib/rubro';
import { useDraggable } from '@dnd-kit/core';
import { ArrowRight, CalendarDays, Check, MessagesSquare, MoreVertical } from '@/components/iconos';
import { Link } from 'react-router-dom';
import type { ApiLead, MiembroCorto, Semaforo } from '@/lib/crm-api';
import { cuando, diaRelativo, diasDesdeHoy, hora, monto } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { useEsCompu } from '@/lib/pantalla';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { SemaforoPunto } from '@/components/halyon/embudo';
import { LogoCanal } from '@/components/halyon/logos-canales';
import { estadoPaso } from './util';

/** Lo que se puede hacer desde la tarjeta sin abrir la ficha (P29). */
export interface AccionesTarjeta {
  etapas: Etapa[];
  onMover: (l: ApiLead, destino: string) => void;
  onSemaforo: (l: ApiLead, s: Semaforo | null) => void;
}

const SEMAFOROS = Object.keys(SEMAFORO) as Semaforo[];

const mayus = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** "Hoy 10:00", "Mañana 11:00" o, si ya pasó, "Venció ayer". */
export function fechaDelPaso(at: string | null | undefined): string {
  if (!at) return '';
  if (new Date(at).getTime() >= Date.now()) return mayus(cuando(at));
  return diasDesdeHoy(at) === 0 ? `Venció hoy ${hora(at)}` : `Venció ${diaRelativo(at)}`;
}

/**
 * V7: quién es, debajo del título: el contacto y su negocio, sin repetir lo que
 * ya dice el título ("Consulta de Sofía" no lleva "Sofía" de nuevo abajo).
 */
export function quienDeLaTarjeta(l: { title: string; company?: string | null; channel?: string | null; contact?: { name?: string | null; company?: string | null; phone?: string | null; email?: string | null; instagram?: string | null } | null }): string {
  const titulo = l.title.toLocaleLowerCase('es-AR');
  // 14/10 (Maxi): cómo encontrarlo, a la primera: el usuario de Instagram o el teléfono (o el mail)
  const usuario = l.contact?.instagram ? `@${l.contact.instagram.replace(/^@/, '')}` : null;
  const dato = l.channel === 'instagram' ? usuario || l.contact?.phone : l.contact?.phone || usuario || l.contact?.email;
  return [l.contact?.name, l.company || l.contact?.company, dato]
    .filter((x, i, a): x is string => !!x && a.indexOf(x) === i && !titulo.includes(x.toLocaleLowerCase('es-AR')))
    .join(' · ');
}

/** 14/10 (Maxi): el contacto nació con esta consulta (se creó junto con la oportunidad). */
export function esContactoNuevo(l: { created_at?: string | null; contact?: { created_at?: string | null } | null }): boolean {
  const c = l.contact?.created_at ? Date.parse(l.contact.created_at) : NaN;
  const o = l.created_at ? Date.parse(l.created_at) : NaN;
  return Number.isFinite(c) && Number.isFinite(o) && Math.abs(o - c) < 10 * 60_000;
}

const primerNombre = (m: MiembroCorto) => (m.name || m.email.split('@')[0]).split(' ')[0];

/** De dónde vino: el canal de la charla o, si no, el origen del contacto. */
function canalDe(l: ApiLead) {
  const c = l.channel ?? l.contact?.source ?? null;
  if (!c || c === 'directo' || c === 'otro') return null;
  const nombre = canalInfo(c)?.nombre ?? (c === 'landing' ? 'Página web' : c === 'referido' ? 'Referido' : c === 'email' ? 'Mail' : null);
  return nombre ? { canal: c, nombre } : null;
}

export function ContenidoTarjeta({
  l,
  etapa,
  responsable,
  celular = false,
}: {
  l: ApiLead;
  etapa: Etapa;
  responsable?: MiembroCorto | null;
  /** El paso y el responsable en dos columnas, con su rótulo (maqueta del celular) */
  celular?: boolean;
}) {
  const paso = estadoPaso(l);
  const abierta = etapa.tipo === 'abierta';
  const canal = canalDe(l);
  const quien = quienDeLaTarjeta(l);
  const nuevo = abierta && esContactoNuevo(l);

  // Siempre dos líneas (lo que sigue y la fecha), así todas las tarjetas miden lo mismo
  const vacia = <p aria-hidden="true">&nbsp;</p>;
  const proximo = (
    <div className="flex min-w-0 items-start gap-2.5">
      <CalendarDays className="mt-0.5 size-4 shrink-0 text-ink-soft" aria-hidden="true" />
      <div className="min-w-0 flex-1 text-2sm leading-snug">
        {celular && <p className="text-2xs text-ink-soft">Próximo paso</p>}
        {!abierta ? (
          <>
            <p className={cn('truncate', l.motivo_descarte ? 'text-ink-soft' : 'text-ink-faint')}>{l.motivo_descarte || 'Sin motivo anotado'}</p>
            {vacia}
          </>
        ) : paso === 'falta' ? (
          <>
            <p className="truncate font-medium text-ambar">Sin próximo paso</p>
            {vacia}
          </>
        ) : (
          <>
            <p className="truncate">{l.proxima_accion}</p>
            {l.proxima_accion_at ? <p className={cn('truncate tabular-nums', paso === 'atrasado' ? 'text-rojo' : 'text-ink-soft')}>{fechaDelPaso(l.proxima_accion_at)}</p> : vacia}
          </>
        )}
      </div>
    </div>
  );

  const quienLleva = (
    <div className="flex min-w-0 items-center gap-2.5 text-2sm">
      {responsable ? (
        <Avatar nombre={responsable.name || responsable.email} className={cn('text-[0.6875rem]', celular ? 'size-7' : 'size-6')} />
      ) : (
        <span className={cn('shrink-0 rounded-full border border-dashed border-line-strong', celular ? 'size-7' : 'size-6')} aria-hidden="true" />
      )}
      <div className="min-w-0 leading-snug">
        {celular && <p className="text-2xs text-ink-soft">Responsable</p>}
        <p className={cn('truncate', responsable ? (celular ? 'text-ink' : 'text-ink-soft') : 'text-ink-faint')}>{responsable ? primerNombre(responsable) : 'Sin asignar'}</p>
      </div>
    </div>
  );

  return (
    <>
      {/* El título deja lugar a los tres puntitos, que van aparte (arriba a la derecha) */}
      <div className="pe-7">
        <p className="flex min-w-0 items-center gap-1.5">
          <span className="min-w-0 truncate text-sm leading-snug font-semibold" title={l.title}>{l.title}</span>
          {l.semaforo && <SemaforoPunto valor={l.semaforo} className="size-2 shrink-0" />}
        </p>
        {/* CV-128 (10/10): sin el dato, el renglón queda vacío (sin la raya), así todas miden lo mismo */}
        <p className="truncate text-2sm leading-snug text-ink-soft">{quien || '\u00a0'}</p>
      </div>
      {/* El canal y el monto: la fila está siempre (sin ninguno de los dos, queda vacía) */}
      <div className="mt-2.5 flex h-5 min-w-0 items-center gap-2 border-b border-line-soft pb-2.5 box-content">
        {canal ? (
          <>
            <LogoCanal canal={canal.canal} className="size-4" titulo={false} />
            <span className="truncate text-2xs text-ink-soft">{canal.nombre}</span>
          </>
        ) : null}
        {nuevo && (
          <span className="shrink-0 rounded-full bg-caja px-2 py-0.5 text-2xs font-medium text-ink" data-contacto-nuevo>
            Contacto nuevo
          </span>
        )}
        <span className="ms-auto shrink-0 text-sm font-medium tabular-nums">{l.monto != null ? monto(l.monto, l.moneda ?? 'ARS') : ''}</span>
      </div>
      {celular ? (
        <div className="mt-2.5 grid grid-cols-2 gap-3">
          {proximo}
          {quienLleva}
        </div>
      ) : (
        <div className="mt-2.5 flex flex-col gap-2.5">
          {proximo}
          {quienLleva}
        </div>
      )}
    </>
  );
}

/** Opciones de "Pasar a": la que sigue primero, después las demás y cerrar. */
function useDestinos(l: ApiLead, etapas: Etapa[]) {
  const d = destinosDesde(l.stage, etapas);
  const nombre = (e: Etapa) => (e.tipo === 'ganada' ? `${e.nombre} (ganada)` : e.tipo === 'perdida' ? `${e.nombre} (perdida)` : e.nombre);
  return { ...d, nombre };
}

const puntoCierre = (e: Etapa) => <span className={cn('size-2 rounded-full', e.tipo === 'ganada' ? 'bg-verde' : 'bg-rojo-punto')} />;

/** Los tres puntitos: abrir, pasar de etapa y el semáforo. */
function MenuTarjeta({ l, acciones, onAbrir }: { l: ApiLead; acciones?: AccionesTarjeta; onAbrir: (id: string) => void }) {
  const textos = useTextos();
  const d = useDestinos(l, acciones?.etapas ?? []);
  // 06/10 (Maxi): en el celular el submenú "Mover a otra etapa" se abría fuera de la pantalla; ahí se mueve con el botón de la tarjeta
  const esCompu = useEsCompu();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="absolute top-2.5 right-2 flex size-7 items-center justify-center rounded-md text-ink-soft transition-colors hover:bg-paper-2 hover:text-ink data-[state=open]:bg-paper-2 after:absolute after:size-11 after:content-['']"
        aria-label={`Más opciones de ${l.title}`}
      >
        <MoreVertical className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuItem onSelect={() => onAbrir(l.id)}>Abrir la {textos.oportunidad}</DropdownMenuItem>
        {l.conversacion_id && (
          <DropdownMenuItem asChild>
            <Link to={`/crm/chats?charla=${l.conversacion_id}`}>
              <MessagesSquare className="text-ink-soft" /> Ver chat
            </Link>
          </DropdownMenuItem>
        )}
        {acciones && (
          <>
            <DropdownMenuSeparator />
            {d.siguiente && (
              <DropdownMenuItem onSelect={() => acciones.onMover(l, d.siguiente!.id)}>
                <ArrowRight className="text-ink-soft" /> Pasar a {d.siguiente.nombre}
              </DropdownMenuItem>
            )}
            {esCompu && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>Mover a otra etapa</DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-52">
                {d.abiertas.map((e) => (
                  <DropdownMenuItem key={e.id} onSelect={() => acciones.onMover(l, e.id)}>
                    {e.nombre}
                  </DropdownMenuItem>
                ))}
                {d.cierres.length > 0 && d.abiertas.length > 0 && <DropdownMenuSeparator />}
                {d.cierres.map((e) => (
                  <DropdownMenuItem key={e.id} onSelect={() => acciones.onMover(l, e.id)}>
                    {puntoCierre(e)}
                    {d.nombre(e)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuLabel>¿Cómo viene el interés?</DropdownMenuLabel>
            {SEMAFOROS.map((s) => (
              <DropdownMenuItem key={s} onSelect={() => acciones.onSemaforo(l, l.semaforo === s ? null : s)}>
                <SemaforoPunto valor={s} />
                <span className="flex-1">{SEMAFORO[s].corto}</span>
                {l.semaforo === s && <Check className="text-verde" />}
              </DropdownMenuItem>
            ))}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** En el celular: "Mover de etapa", a lo ancho, siempre a la vista. */
function MoverDeEtapa({ l, acciones }: { l: ApiLead; acciones: AccionesTarjeta }) {
  const { siguiente, abiertas, cierres, nombre } = useDestinos(l, acciones.etapas);
  const actual = acciones.etapas.find((e) => e.id === l.stage);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="mt-3 inline-flex h-9 w-full items-center justify-center gap-2 rounded-md border border-line-strong bg-sheet text-2sm font-medium transition-[background-color,scale] hover:bg-paper-2 lg:h-8 duration-(--dur-toque) active:scale-[0.98] data-[state=open]:bg-paper-2">
        <ArrowRight className="size-4" /> Mover de etapa
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center" className="w-64">
        {actual && <DropdownMenuLabel>Está en {actual.nombre}. Pasar a:</DropdownMenuLabel>}
        {siguiente && (
          <DropdownMenuItem onSelect={() => acciones.onMover(l, siguiente.id)} className="py-2">
            <ArrowRight className="text-ink-soft" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">{siguiente.nombre}</span>
              <span className="block text-2xs text-ink-soft">La que sigue</span>
            </span>
          </DropdownMenuItem>
        )}
        {siguiente && abiertas.length > 0 && <DropdownMenuSeparator />}
        {abiertas.map((e) => (
          <DropdownMenuItem key={e.id} onSelect={() => acciones.onMover(l, e.id)}>
            {e.nombre}
          </DropdownMenuItem>
        ))}
        {cierres.length > 0 && <DropdownMenuSeparator />}
        {cierres.map((e) => (
          <DropdownMenuItem key={e.id} onSelect={() => acciones.onMover(l, e.id)} className={e.tipo === 'ganada' ? 'text-verde focus:text-verde' : 'text-rojo focus:text-rojo'}>
            {puntoCierre(e)}
            {nombre(e)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** En la compu: clic derecho sobre la tarjeta (además de arrastrarla y de los tres puntitos). */
function MenuClicDerecho({ l, acciones, children }: { l: ApiLead; acciones: AccionesTarjeta; children: React.ReactNode }) {
  const { siguiente, abiertas, cierres, nombre } = useDestinos(l, acciones.etapas);
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-60">
        {siguiente && (
          <ContextMenuItem onSelect={() => acciones.onMover(l, siguiente.id)}>
            <ArrowRight className="text-ink-soft" /> Pasar a {siguiente.nombre}
          </ContextMenuItem>
        )}
        <ContextMenuSub>
          <ContextMenuSubTrigger>Mover a otra etapa</ContextMenuSubTrigger>
          <ContextMenuSubContent className="w-52">
            {abiertas.map((e) => (
              <ContextMenuItem key={e.id} onSelect={() => acciones.onMover(l, e.id)}>
                {e.nombre}
              </ContextMenuItem>
            ))}
            {cierres.length > 0 && abiertas.length > 0 && <ContextMenuSeparator />}
            {cierres.map((e) => (
              <ContextMenuItem key={e.id} onSelect={() => acciones.onMover(l, e.id)}>
                {puntoCierre(e)}
                {nombre(e)}
              </ContextMenuItem>
            ))}
          </ContextMenuSubContent>
        </ContextMenuSub>
        <ContextMenuSeparator />
        <ContextMenuLabel>Semáforo</ContextMenuLabel>
        {SEMAFOROS.map((s) => (
          <ContextMenuItem key={s} onSelect={() => acciones.onSemaforo(l, l.semaforo === s ? null : s)}>
            <SemaforoPunto valor={s} />
            <span className="flex-1">{SEMAFORO[s].corto}</span>
            {l.semaforo === s && <Check className="text-verde" />}
          </ContextMenuItem>
        ))}
      </ContextMenuContent>
    </ContextMenu>
  );
}

export function Tarjeta({
  l,
  etapa,
  responsable,
  onAbrir,
  arrastrable = true,
  acciones,
}: {
  l: ApiLead;
  etapa: Etapa;
  responsable?: MiembroCorto | null;
  onAbrir: (id: string) => void;
  arrastrable?: boolean;
  /** Mover y semáforo sin abrir la ficha (sin esto, la tarjeta solo se abre). */
  acciones?: AccionesTarjeta;
}) {
  const textos = useTextos();
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: l.id,
    data: { etapa: l.stage },
    disabled: !arrastrable,
  });
  const celular = !arrastrable;
  // Los botones (tres puntitos, "Mover de etapa") van fuera de la parte que abre
  // la ficha: un botón adentro de otro no se puede usar con lector de pantalla.
  const cuerpo = (
    <div
      ref={setNodeRef}
      {...(arrastrable ? { ...attributes, ...listeners } : {})}
      role="button"
      tabIndex={0}
      onClick={() => onAbrir(l.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onAbrir(l.id);
      }}
      aria-label={`${l.title}. Abrir la ${textos.oportunidad}`}
      className="-m-1 cursor-pointer rounded-md p-1 text-left outline-none select-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <ContenidoTarjeta l={l} etapa={etapa} responsable={responsable} celular={celular} />
    </div>
  );
  const tarjeta = (
    <div
      className={cn(
        'relative rounded-lg border border-borde-suave bg-panel shadow-apoyado transition-[border-color,opacity,box-shadow] hover:border-borde-fuerte hover:shadow-flotante',
        celular ? 'px-4 py-3.5' : 'px-3.5 py-3',
        isDragging && 'opacity-40',
      )}
      data-tarjeta-oportunidad
    >
      {cuerpo}
      {/* CV-175: la consulta que entró por un chat vuelve a su charla (fuera de la parte que abre la ficha) */}
      {l.conversacion_id && (
        <Link
          to={`/crm/chats?charla=${l.conversacion_id}`}
          className="mt-2.5 flex items-center gap-1.5 border-t border-line-soft pt-2 text-2sm font-medium text-ink-soft transition-colors hover:text-ink"
          data-ver-chat={l.conversacion_id}
        >
          <MessagesSquare className="size-4" /> Ver chat
        </Link>
      )}
      <MenuTarjeta l={l} acciones={acciones} onAbrir={onAbrir} />
      {celular && acciones && <MoverDeEtapa l={l} acciones={acciones} />}
    </div>
  );
  return acciones && arrastrable ? (
    <MenuClicDerecho l={l} acciones={acciones}>
      {tarjeta}
    </MenuClicDerecho>
  ) : (
    tarjeta
  );
}
