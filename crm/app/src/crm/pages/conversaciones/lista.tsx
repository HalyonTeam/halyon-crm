import { useTipoNegocio } from '@/crm/lib/turnos-tipo';
import { TEXTOS } from '@/crm/lib/textos';
import { useEffect, useState } from 'react';
import { estadoDeCarga } from '@/crm/lib/estado-carga';
import { admite, CATALOGO_CANALES, canalesDeChat } from '@/crm/lib/canales';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { Avatar } from '@/crm/layout/components/user-menu';
import { etapaPorId, etapasDe } from '@/crm/lib/embudo';
import { Archive, ArchiveRestore, Bot, Check, ListChecks, Mail, Mail as MailIcon, MailOpen, MessageCircle, MessageSquarePlus, MessagesSquare, MoreHorizontal, Search, SlidersHorizontal, UserRound, X } from '@/components/iconos';
import { Segmentado } from '@/components/halyon/pestanas';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { LogoCanal } from '@/components/halyon/logos-canales';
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
import { useEquipo } from './panel-lateral';
import { ItemsAsignar } from './asignar';
import type { CanalCharla, Conversacion, FiltroCharlas, TareaBot } from '@/lib/crm-api';
import { useCanales } from '@/crm/hooks/use-canales';
import { useSinLeerPorCanal } from '@/crm/lib/unread-store';
import { useWorkspaceFeatures } from '@/crm/hooks/use-workspace-features';
import { cn } from '@/lib/utils';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Vacio } from '@/components/halyon/piezas';
import { horaLista, nombreCharla, opcionesAsignar, sinLeer, vistaPrevia } from './util';
import { esPrincipal, filtrosActivos, filtrosDeLaEmpresa, invitarAConectarWhatsapp, temaVisible, type ChipActivo } from './filtros';
import { useEsCompu } from '@/lib/pantalla';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { OportunidadesDeCharlas } from './oportunidades-charlas';
import { PIPO, PipoCara } from '@/components/halyon/pipo';
import { toast } from 'sonner';
import { plural } from '@/lib/formato';

/** Una opción del panel de filtros: se marca con un tilde. */
function OpcionFiltro({ elegida, onElegir, children, ...resto }: { elegida: boolean; onElegir: () => void; children: React.ReactNode } & Record<`data-${string}`, string>) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={elegida}
      onClick={onElegir}
      className={cn('flex min-h-10 w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-start text-sm transition-colors', elegida ? 'bg-paper-2 font-medium' : 'hover:bg-paper-2')}
      {...resto}
    >
      {children}
      {elegida ? <Check className="size-4 shrink-0" /> : <span className="size-4 shrink-0" />}
    </button>
  );
}

const Contador = ({ n }: { n: number }) => <span className="rounded-full bg-rojo-punto px-1.5 text-2xs font-semibold text-white dark:text-paper tabular-nums">{n > 99 ? '99+' : n}</span>;

export { FILTROS } from './filtros';

/** Canales de Chats (P14), del catálogo: cada uno por separado, o todos juntos. El mail va en Correo. */
export const CANALES: { id: CanalCharla; nombre: string; icono: typeof Mail }[] = canalesDeChat().map((c) => ({ id: c.id as CanalCharla, nombre: c.nombre, icono: c.icono }));
export const ICONO_CANAL: Partial<Record<CanalCharla, typeof Mail>> = Object.fromEntries(Object.values(CATALOGO_CANALES).map((c) => [c.id, c.icono]));

/** Mensajes directos o comentarios (Instagram y Facebook). */
export type VistaChats = 'mensajes' | 'comentarios';

const VACIOS: Record<FiltroCharlas, { titulo: string; texto: string }> = {
  abiertas: {
    titulo: 'Todavía no hay charlas',
    texto:
      'Cuando alguien escriba a tu WhatsApp, la charla aparece acá. También podés empezar una vos.',
  },
  'sin-leer': {
    titulo: 'Leíste todo',
    texto: 'No hay mensajes sin leer.',
  },
  'sin-responder': {
    titulo: 'Respondiste todo',
    texto: 'No hay clientes esperando que les contesten.',
  },
  mias: {
    titulo: 'No tenés charlas asignadas',
    texto: 'Asignate una desde el chat para verla acá.',
  },
  'sin-asignar': {
    titulo: 'Todas tienen a alguien',
    texto: 'Cada charla abierta ya tiene una persona asignada.',
  },
  derivadas: {
    titulo: 'Nadie pidió una persona',
    texto: 'Cuando el agente pase una charla al equipo, aparece acá.',
  },
  archivadas: {
    titulo: 'No hay charlas archivadas',
    texto: 'Archivá las que ya terminaron para tener la bandeja limpia.',
  },
  'con-oportunidad': {
    titulo: 'Ninguna charla tiene una oportunidad abierta',
    texto: 'Cuando una charla tenga una oportunidad en el embudo, aparece acá.',
  },
  'con-turno': {
    titulo: 'Nadie con turno por venir',
    texto: 'Acá aparecen las charlas de clientes con un turno sacado.',
  },
};

/** Lo que se puede hacer desde el menú de una charla (clic derecho o mantener apretado, P17). */
export type AccionCharla =
  | { tipo: 'leida' }
  | { tipo: 'no-leida' }
  | { tipo: 'asignar'; a: string | null }
  | { tipo: 'bot'; pausado: boolean }
  | { tipo: 'archivar' }
  | { tipo: 'desarchivar' };

type CompMenu = React.ComponentType<{ onSelect?: (e: Event) => void; children?: React.ReactNode; className?: string }>;
type PiezasMenu = { Item: CompMenu; Separator: React.ComponentType; Label: React.ComponentType<{ children?: React.ReactNode }>; Sub: React.ComponentType<{ children?: React.ReactNode }>; SubTrigger: React.ComponentType<{ children?: React.ReactNode }>; SubContent: React.ComponentType<{ children?: React.ReactNode }> };
const PIEZAS_CONTEXTO: PiezasMenu = { Item: ContextMenuItem, Separator: ContextMenuSeparator, Label: ContextMenuLabel, Sub: ContextMenuSub, SubTrigger: ContextMenuSubTrigger, SubContent: ContextMenuSubContent };
const PIEZAS_DESPLEGABLE: PiezasMenu = { Item: DropdownMenuItem, Separator: DropdownMenuSeparator, Label: DropdownMenuLabel, Sub: DropdownMenuSub, SubTrigger: DropdownMenuSubTrigger, SubContent: DropdownMenuSubContent };

/** Las opciones de una charla: las mismas en el botón derecho (o mantener apretado) y en los tres puntitos. */
function OpcionesCharla({ c, onAccion, onElegir, m }: { c: Conversacion; onAccion: (c: Conversacion, a: AccionCharla) => void; onElegir?: () => void; m: PiezasMenu }) {
  const equipo = useEquipo();
  const { me } = useWorkspace();
  const hay = sinLeer(c);
  return (
    <>
      <m.Label>{nombreCharla(c)}</m.Label>
      <m.Item onSelect={() => onAccion(c, { tipo: hay ? 'leida' : 'no-leida' })}>
        {hay ? <MailOpen /> : <MailIcon />} {hay ? 'Marcar como leída' : 'Marcar como no leída'}
      </m.Item>
      <m.Sub>
        <m.SubTrigger>
          <UserRound /> Asignar a…
        </m.SubTrigger>
        <m.SubContent>
          <ItemsAsignar opciones={opcionesAsignar(equipo, me?.id, c.asignada_a)} Item={m.Item} Separador={m.Separator} onElegir={(a) => onAccion(c, { tipo: 'asignar', a })} />
        </m.SubContent>
      </m.Sub>
      {admite(c.canal, 'bot') && (
        <m.Item onSelect={() => onAccion(c, { tipo: 'bot', pausado: !(c.bot_pausado || c.derivada) })}>
          <Bot /> {c.bot_pausado || c.derivada ? TEXTOS.reactivarBot : TEXTOS.pausarBot}
        </m.Item>
      )}
      {/* CV-166: elegir varias desde acá (en el celular no hay otra forma de descubrirlo) */}
      {onElegir && (
        <m.Item onSelect={onElegir}>
          <ListChecks /> Elegir varias
        </m.Item>
      )}
      <m.Separator />
      {c.estado === 'archivada' ? (
        <m.Item onSelect={() => onAccion(c, { tipo: 'desarchivar' })}>
          <ArchiveRestore /> Volver a la bandeja
        </m.Item>
      ) : (
        <m.Item onSelect={() => onAccion(c, { tipo: 'archivar' })}>
          <Archive /> Archivar
        </m.Item>
      )}
    </>
  );
}

function MenuCharla({ c, onAccion, onElegir, children }: { c: Conversacion; onAccion?: (c: Conversacion, a: AccionCharla) => void; onElegir?: () => void; children: React.ReactNode }) {
  if (!onAccion) return <>{children}</>;
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent>
        <OpcionesCharla c={c} onAccion={onAccion} onElegir={onElegir} m={PIEZAS_CONTEXTO} />
      </ContextMenuContent>
    </ContextMenu>
  );
}

function Fila({
  c,
  activa,
  onAbrir,
  onAccion,
  cuenta,
  conCanal,
  tema,
  eligiendo = false,
  elegida = false,
  onElegir,
}: {
  /** "Elegir varias" desde el menú de la charla (arranca la selección con esta). */
  onElegir?: () => void;
  /** CV-166: eligiendo varias charlas, tocar la fila la elige (no la abre). */
  eligiendo?: boolean;
  elegida?: boolean;
  c: Conversacion;
  activa: boolean;
  onAbrir: () => void;
  onAccion?: (c: Conversacion, a: AccionCharla) => void;
  /** Nombre de la cuenta, si la empresa tiene más de una del mismo canal. */
  cuenta?: string | null;
  /** Bloque 16 bis: de qué se habla ("Turnos", "Consulta"), si los agentes atienden más de un tema. */
  tema?: string | null;
  /** Mostrar de qué canal es (si la empresa tiene más de uno). */
  conCanal?: boolean;
}) {
  const { workspace } = useWorkspace();
  const nueva = sinLeer(c);
  const nombre = nombreCharla(c);
  const etapa = c.oportunidad ? etapaPorId(c.oportunidad.stage, etapasDe(workspace)) : null;
  const quien = c.ultimo_mensaje_direccion === 'outbound' ? 'Vos: ' : '';
  const nombreCanal = CANALES.find((x) => x.id === c.canal)?.nombre;
  // 04/10 (maqueta de Chats): a la derecha, cómo está la charla en una palabra y con su color
  const estado = c.derivada
    ? { texto: 'Pide una persona', clase: 'text-ambar font-medium' }
    : c.ultimo_mensaje_direccion === 'inbound' && !nueva
      ? { texto: 'Espera respuesta', clase: 'text-rojo' }
      : nueva
        ? { texto: 'Sin leer', clase: 'font-semibold text-ink' }
        : etapa
          ? { texto: etapa.nombre, clase: 'text-ambar' }
          : null;
  const detalle = [conCanal || c.canal !== 'whatsapp' ? nombreCanal : null, cuenta, tema, c.asignada ? (c.asignada.name || c.asignada.email).split(' ')[0] : null].filter(Boolean).join(' · ');
  return (
    <li className="group/fila relative">
      <MenuCharla c={c} onAccion={onAccion} onElegir={onElegir}>
        <button
          type="button"
          onClick={onAbrir}
          aria-current={activa && !eligiendo ? 'true' : undefined}
          aria-pressed={eligiendo ? elegida : undefined}
          className={cn('flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors lg:rounded-xl lg:px-3 lg:py-3', onAccion && !eligiendo && 'pe-11 lg:pe-3', (eligiendo ? elegida : activa) ? 'bg-caja' : 'hover:bg-caja/70')}
        >
          {eligiendo && (
            <span className={cn('mt-2.5 flex size-5 shrink-0 items-center justify-center rounded-full border', elegida ? 'border-primario bg-primario text-primario-texto' : 'border-line-strong')} aria-hidden="true">
              {elegida && <Check className="size-3.5" strokeWidth={2.5} />}
            </span>
          )}
          <span className="relative mt-0.5 shrink-0">
            <Avatar nombre={nombre} className="size-10 text-2sm" />
            <span className="absolute -right-1 -bottom-1 flex size-[18px] items-center justify-center rounded-full bg-sheet ring-2 ring-sheet" aria-hidden="true">
              <LogoCanal canal={c.canal} titulo={false} className="size-[15px]" />
            </span>
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="flex items-baseline justify-between gap-2">
              <span className={cn('truncate text-sm', nueva ? 'font-semibold' : 'font-medium')}>{nombre}</span>
              <span className="flex shrink-0 items-center gap-1.5">
                <time className={cn('text-2xs tabular-nums', nueva ? 'font-semibold text-ink' : 'text-ink-soft')}>{horaLista(c.ultimo_mensaje_at)}</time>
                {nueva && <span className="size-2 rounded-full bg-rojo-punto" aria-label="Sin leer" />}
              </span>
            </span>
            {c.canal === 'email' && c.asunto && <span className={cn('truncate text-2sm', nueva ? 'font-semibold text-ink' : 'text-ink')}>{c.asunto}</span>}
            <span className={cn('truncate text-2sm', nueva ? 'text-ink' : 'text-ink-soft')}>
              {quien}
              {vistaPrevia(c)}
            </span>
            {(detalle || estado) && (
              <span className="flex min-w-0 items-center justify-between gap-2 text-2xs">
                <span className="truncate text-ink-faint" data-fila-cuenta={cuenta ? '' : undefined}>
                  {detalle}
                </span>
                {estado && <span className={cn('shrink-0', estado.clase)}>{estado.texto}</span>}
              </span>
            )}
          </span>
        </button>
      </MenuCharla>
      {/* Las opciones también con tres puntitos: en el celular el botón derecho no existe (y mantener apretado no se descubre). En la compu, al pasar el mouse */}
      {onAccion && !eligiendo && (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={`Opciones de la charla con ${nombre}`}
              className="absolute top-1/2 right-2 flex size-9 -translate-y-1/2 items-center justify-center rounded-full text-ink-soft hover:bg-caja hover:text-ink focus-visible:opacity-100 data-[state=open]:opacity-100 lg:right-1.5 lg:size-8 lg:bg-panel lg:opacity-0 lg:shadow-apoyado lg:group-hover/fila:opacity-100"
              data-opciones-charla
            >
              <MoreHorizontal className="size-[18px]" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <OpcionesCharla c={c} onAccion={onAccion} onElegir={onElegir} m={PIEZAS_DESPLEGABLE} />
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </li>
  );
}

export function ListaCharlas({
  charlas,
  cargando,
  fallo = false,
  activa,
  filtro,
  onFiltro,
  busqueda,
  onBusqueda,
  onAbrir,
  onNueva,
  sinLeerTotal,
  canal,
  onCanal,
  cuenta,
  onCuenta,
  tema = null,
  onTema,
  vista,
  onVista,
  contenido,
  onAccion,
  onLimpiar,
  className,
  extra,
  hayMas = false,
  cargandoMas = false,
  onCargarMas,
}: {
  /** Hay más charlas que las que se ven (llegan de a 50). */
  hayMas?: boolean;
  cargandoMas?: boolean;
  onCargarMas?: () => void;
  /** Algo más al lado del título (ej. "Charla de prueba" en las empresas demo, solo para Halyon). */
  extra?: React.ReactNode;
  onAccion?: (c: Conversacion, a: AccionCharla) => void;
  /** Saca canal, cuenta y filtro de una vez. */
  onLimpiar: () => void;
  /** Clave de la cuenta elegida (varios WhatsApp o Instagram), o null para todas. */
  cuenta: string | null;
  onCuenta: (c: string | null) => void;
  /** Bloque 16 bis: tema elegido (turnos, ventas o consulta), o null para todos. */
  tema?: TareaBot | null;
  onTema?: (t: TareaBot | null) => void;
  vista: VistaChats;
  onVista: (v: VistaChats) => void;
  /** En Comentarios, la lista de comentarios ocupa el lugar de las charlas. */
  /** CV-166: con función, recibe el modo Elegir (Comentarios también arma oportunidades). */
  contenido?: React.ReactNode | ((eleccion: { eligiendo: boolean; elegidas: string[]; alternar: (id: string) => void }) => React.ReactNode);
  charlas: Conversacion[];
  cargando: boolean;
  /** No se pudo traer la lista (AU-56): no se muestra como "no hay charlas". */
  fallo?: boolean;
  activa: string | null;
  filtro: FiltroCharlas;
  onFiltro: (f: FiltroCharlas) => void;
  canal: CanalCharla | null;
  onCanal: (c: CanalCharla | null) => void;
  busqueda: string;
  onBusqueda: (q: string) => void;
  onAbrir: (id: string) => void;
  onNueva: () => void;
  sinLeerTotal: number;
  className?: string;
}) {
  // CV-67: "Con turno", "Con clase" o "Con reserva", según el negocio
  const { tipo, textos: textosTurnos } = useTipoNegocio();
  const vacio =
    filtro === 'con-turno'
      ? {
          titulo: tipo === 'gastronomia' ? 'Nadie con reserva por venir' : tipo === 'clases' ? 'Nadie anotado a una clase por venir' : VACIOS[filtro].titulo,
          texto: tipo === 'gastronomia' ? 'Acá aparecen las charlas de clientes con una mesa reservada.' : tipo === 'clases' ? 'Acá aparecen las charlas de alumnos anotados a una clase.' : VACIOS[filtro].texto,
        }
      : VACIOS[filtro];
  const nombreFiltro = (f: { id: FiltroCharlas; nombre: string }) => (f.id === 'con-turno' ? `Con ${textosTurnos.uno}` : f.nombre);
  // En el celular (CV-10): el título, las pestañas, el buscador y los filtros
  // quedan fijos y scrollea solo la lista, dentro de su caja. Nada se esconde
  // con JS al bajar (eso cambiaba el alto mientras se scrolleaba y la lista
  // temblaba, C2). Todo el fondo es del mismo color (crema), así no queda
  // mitad blanca y mitad crema.
  const { por_canal, canales, por_cuenta, comentarios } = useSinLeerPorCanal();
  const { deChat, porClave, temas } = useCanales();
  const { hasSales, hasAppointments } = useWorkspaceFeatures();
  const esCompu = useEsCompu();
  const [verFiltros, setVerFiltros] = useState(false);
  // CV-166: elegir varias charlas y que Pipo arme las oportunidades
  const [eligiendo, setEligiendo] = useState(false);
  const [elegidas, setElegidas] = useState<string[]>([]);
  const [armando, setArmando] = useState(false);
  const { workspace: ws, permisos: misPermisos } = useWorkspace();
  const puedeArmar = !!ws?.ai_features_enabled && misPermisos.asistente !== false && hasSales;
  const salirDeElegir = () => {
    setEligiendo(false);
    setElegidas([]);
  };
  const alternar = (id: string) => setElegidas((xs) => (xs.includes(id) ? xs.filter((x) => x !== id) : xs.length >= 10 ? (toast.message('Hasta 10 por vez'), xs) : [...xs, id]));
  // Al pasar de Mensajes a Comentarios se empieza de cero
  useEffect(() => salirDeElegir(), [vista]);
  const filtros = filtrosDeLaEmpresa({ ventas: hasSales, turnos: hasAppointments });
  // Los canales que tiene la empresa (cuentas conectadas o charlas que ya hay).
  // WhatsApp siempre (CH-3): si no está conectado, invita a conectarlo.
  const canalesVisibles = CANALES.filter((c) => c.id === 'whatsapp' || canales.includes(c.id) || deChat.some((x) => x.canal === c.id) || c.id === canal);
  const sinWhatsapp = !deChat.some((x) => x.canal === 'whatsapp' && x.estado === 'conectada');
  // Maxi (04/10): una empresa vacía no tiene ningún canal: se invita a elegir el primero, no solo WhatsApp
  const sinCanales = !deChat.some((x) => x.estado === 'conectada');
  const { role } = useWorkspace();
  const gestion = role === 'owner' || role === 'admin';
  // C1: a la vista, solo los principales. El resto, en "Filtros".
  const principales = filtros.filter((f) => esPrincipal(f.id));
  const secundarios = filtros.filter((f) => !esPrincipal(f.id));
  // Cuentas para elegir: las del canal elegido (o todas), si hay más de una.
  // En Comentarios, solo Instagram y Facebook.
  const cuentasVisibles = deChat.filter((x) => (vista === 'comentarios' ? x.canal === 'instagram' || x.canal === 'facebook' : !canal || x.canal === canal));
  // Comentarios: si hay Instagram o Facebook conectados
  const conComentarios = deChat.some((x) => x.canal === 'instagram' || x.canal === 'facebook') || comentarios > 0;
  const variasDelMismoCanal = (c: CanalCharla) => deChat.filter((x) => x.canal === c).length > 1;
  const chips = filtrosActivos(
    { filtro: vista === 'mensajes' ? filtro : 'abiertas', canal: vista === 'mensajes' ? canal : null, cuenta, tema: vista === 'mensajes' ? tema : null },
    { canal: (c) => CANALES.find((x) => x.id === c)?.nombre, cuenta: (k) => porClave.get(k)?.nombre, tema: (t) => temas.find((x) => x.id === t)?.nombre },
  );
  // En Comentarios, "Filtros" solo tiene sentido si hay más de una cuenta
  const conFiltros = vista === 'mensajes' || cuentasVisibles.length > 1;
  const quitar = (clave: ChipActivo['clave']) => (clave === 'canal' ? onCanal(null) : clave === 'cuenta' ? onCuenta(null) : clave === 'tema' ? onTema?.(null) : onFiltro('abiertas'));

  const contenidoFiltros = (
    <div className="flex flex-col gap-4" data-panel-filtros>
      {/* Primero lo que más se usa: qué charlas mostrar */}
      {vista === 'mensajes' && secundarios.length > 0 && (
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1.5 text-2xs font-semibold tracking-wide text-ink-soft uppercase">Mostrar solo</legend>
          {secundarios.map((f) => (
            <OpcionFiltro key={f.id} elegida={filtro === f.id} onElegir={() => onFiltro(filtro === f.id ? 'abiertas' : f.id)} data-filtro={f.id}>
              <span className="flex-1">{nombreFiltro(f)}</span>
            </OpcionFiltro>
          ))}
        </fieldset>
      )}
      {vista === 'mensajes' && (
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1.5 text-2xs font-semibold tracking-wide text-ink-soft uppercase">Canal</legend>
          {[{ id: null, nombre: 'Todos los canales', icono: MessagesSquare }, ...canalesVisibles].map((c) => {
            const Icono = c.icono;
            const n = c.id ? por_canal[c.id] : 0;
            const apagado = c.id === 'whatsapp' && sinWhatsapp;
            return (
              <OpcionFiltro key={c.id ?? 'todos'} elegida={canal === c.id} onElegir={() => onCanal(c.id)} data-filtro-canal={c.id ?? 'todos'}>
                <Icono className="size-4 text-ink-soft" />
                <span className="flex-1">{c.nombre}{apagado ? <span className="text-ink-faint"> · sin conectar</span> : null}</span>
                {n > 0 && <Contador n={n} />}
              </OpcionFiltro>
            );
          })}
        </fieldset>
      )}
      {cuentasVisibles.length > 1 && (
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1.5 text-2xs font-semibold tracking-wide text-ink-soft uppercase">Cuenta</legend>
          <OpcionFiltro elegida={!cuenta} onElegir={() => onCuenta(null)}>
            <span className="flex-1">Todas {canal && vista === 'mensajes' ? `las de ${CANALES.find((x) => x.id === canal)?.nombre}` : 'las cuentas'}</span>
          </OpcionFiltro>
          {cuentasVisibles.map((x) => (
            <OpcionFiltro key={x.id} elegida={cuenta === x.clave} onElegir={() => onCuenta(x.clave)} data-filtro-cuenta={x.clave}>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate">{x.nombre}</span>
                {x.detalle && <span className="truncate text-2xs text-ink-soft">{x.detalle}</span>}
              </span>
              {vista === 'mensajes' && por_cuenta[x.clave] ? <Contador n={por_cuenta[x.clave]!} /> : null}
            </OpcionFiltro>
          ))}
        </fieldset>
      )}
      {/* Bloque 16 bis: por tema, si los agentes atienden más de uno */}
      {vista === 'mensajes' && temas.length > 1 && onTema && (
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1.5 text-2xs font-semibold tracking-wide text-ink-soft uppercase">Tema</legend>
          <OpcionFiltro elegida={!tema} onElegir={() => onTema(null)}>
            <span className="flex-1">Todos los temas</span>
          </OpcionFiltro>
          {temas.map((t) => (
            <OpcionFiltro key={t.id} elegida={tema === t.id} onElegir={() => onTema(t.id)} data-filtro-tema={t.id}>
              <span className="flex-1">{t.nombre}</span>
            </OpcionFiltro>
          ))}
        </fieldset>
      )}
      {chips.length > 0 && (
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          onClick={() => {
            onLimpiar();
            setVerFiltros(false);
          }}
        >
          Sacar los filtros
        </Button>
      )}
    </div>
  );

  const botonFiltros = (
    <Button
      type="button"
      variant="outline"
      data-boton-filtros
      aria-label={chips.length ? `Filtros (${chips.length} elegidos)` : 'Filtros'}
      className={cn('relative', chips.length > 0 && 'opcion-elegida')}
    >
      <SlidersHorizontal />
      <span>Filtros</span>
      {chips.length > 0 && <span className="tabular-nums">{chips.length}</span>}
    </Button>
  );

  return (
    <section
      aria-label="Chats"
      className={cn('relative flex min-h-0 flex-col bg-paper lg:bg-sheet', className)}
      data-lista-chats
    >
      {/* CV-118 (10/10): pb-1 (y pt-1 en la franja de abajo) para que la franja de filtros, que va encima (z-10), no tape el borde de "Filtros" */}
      <div className="flex flex-col gap-2.5 bg-paper px-4 pt-3 pb-1 lg:bg-sheet lg:px-3 lg:pt-4">
        {/* 04/10 (Maxi): sin el título a la vista, para ganar lugar; arriba de todo, Mensajes/Comentarios y el buscador */}
        <h1 className="sr-only">Chats</h1>
        {/* Buscar y, al lado, "Filtros" (C1: lo secundario, plegado) */}
        <div className="flex items-center gap-2">
          <label className="relative block min-w-0 flex-1">
            <span className="sr-only">Buscar charla</span>
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-faint" />
            <input
              value={busqueda}
              onChange={(e) => onBusqueda(e.target.value)}
              // Corto: con "Elegir" al lado, "Buscar charla" quedaba cortado
              placeholder="Buscar"
              title={vista === 'comentarios' ? 'Por usuario o texto del comentario' : 'Por nombre, número o texto del mensaje'}
              className={cn('h-10 w-full rounded-full border border-transparent bg-caja-2 ps-9 text-sm', busqueda ? 'pe-9' : 'pe-3', 'transition-colors lg:h-9 placeholder:text-ink-faint hover:bg-presionado/70 focus:border-borde-fuerte focus:bg-panel focus:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30')}
            />
            {busqueda && (
              <button
                type="button"
                onClick={() => onBusqueda('')}
                aria-label="Borrar búsqueda"
                className="absolute top-1/2 right-1.5 flex size-7 -translate-y-1/2 items-center justify-center rounded-full text-ink-soft hover:bg-caja"
              >
                <X className="size-4" />
              </button>
            )}
          </label>
          {/* CV-166: elegir varias charlas para que Pipo arme las oportunidades */}
          {puedeArmar && (
            <button
              type="button"
              onClick={() => (eligiendo ? salirDeElegir() : setEligiendo(true))}
              aria-pressed={eligiendo}
              title={eligiendo ? 'Dejar de elegir' : `Elegir ${vista === 'comentarios' ? 'comentarios' : 'charlas'} para que ${PIPO} arme las oportunidades`}
              className={cn('order-last h-10 shrink-0 rounded-full px-2.5 text-2sm font-medium transition-colors lg:h-9', eligiendo ? 'bg-caja-2 text-ink' : 'text-ink-soft hover:bg-caja-2 hover:text-ink')}
              data-elegir-charlas
            >
              {eligiendo ? 'Listo' : 'Elegir'}
            </button>
          )}
          {/* Tanda 2 (10/10): "Nueva" va acá, redonda y negra; flotando abajo tapaba la hora de las charlas */}
          {vista === 'mensajes' && (
            <button
              type="button"
              onClick={onNueva}
              aria-label="Nueva charla"
              title="Nueva charla"
              className="order-last flex size-10 shrink-0 items-center justify-center rounded-full bg-primario text-primario-texto transition-[background-color,scale] duration-(--dur-toque) hover:bg-primario-hover active:scale-[0.94] lg:size-9"
              data-nueva-charla
            >
              <MessageSquarePlus className="size-[18px]" />
            </button>
          )}
          {conFiltros &&
            (esCompu ? (
              <Popover open={verFiltros} onOpenChange={setVerFiltros}>
                <PopoverTrigger asChild>{botonFiltros}</PopoverTrigger>
                <PopoverContent align="end" className="max-h-[70vh] w-72 overflow-y-auto p-3">
                  {contenidoFiltros}
                </PopoverContent>
              </Popover>
            ) : (
              <Sheet open={verFiltros} onOpenChange={setVerFiltros}>
                <SheetTrigger asChild>{botonFiltros}</SheetTrigger>
                <SheetContent side="bottom" className="max-h-[85dvh] gap-3 overflow-y-auto rounded-t-2xl border-line-soft bg-sheet px-4 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
                  <SheetTitle className="text-lg font-semibold">Filtros</SheetTitle>
                  <SheetDescription className="sr-only">Canal, cuenta y qué charlas mostrar</SheetDescription>
                  {contenidoFiltros}
                  <Button onClick={() => setVerFiltros(false)}>Ver las charlas</Button>
                </SheetContent>
              </Sheet>
            ))}
        </div>
        {/* Mensajes y Comentarios (a Maxi le gustan). 10/10: con el mismo segmentado de toda la app (la píldora que se desliza) */}
        {conComentarios && (
          <Segmentado
            etiqueta="Qué ver"
            rol="tab"
            ancho
            className="sm:self-stretch [&>button]:flex-1"
            actual={vista}
            onCambio={onVista}
            opciones={[
              { id: 'mensajes', nombre: 'Mensajes' },
              {
                id: 'comentarios',
                icono: MessageCircle,
                nombre: (
                  <>
                    Comentarios
                    {comentarios > 0 && <span className="rounded-full bg-rojo-punto px-1.5 text-2xs font-semibold text-white tabular-nums dark:text-paper">{comentarios}</span>}
                  </>
                ),
              },
            ]}
          />
        )}
      </div>
      {/* Los filtros principales, fijos arriba de la lista (CV-10: en el celular también el título, las pestañas y el buscador) */}
      <div className="z-10 flex flex-col border-line-soft bg-paper px-4 pt-1 pb-0.5 lg:border-b lg:bg-sheet lg:pb-2.5 lg:px-3 empty:hidden" data-filtros-chats>
        {(vista === 'mensajes' || chips.length > 0) && (
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Filtrar charlas">
            {vista === 'mensajes' &&
              principales.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  role="tab"
                  aria-selected={filtro === f.id}
                  onClick={() => onFiltro(f.id)}
                  className={cn(
                    'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-2sm font-medium whitespace-nowrap transition-colors lg:h-7 toque-44',
                    filtro === f.id ? 'pastilla-elegida' : 'bg-paper-2 text-ink-soft hover:text-ink',
                  )}
                >
                  {nombreFiltro(f)}
                  {/* 14/10: el número es "lo tuyo y lo sin asignar" (A4); a quien no administra y ve todo, la lista le muestra más y no coincidía */}
                  {f.id === 'sin-leer' && gestion && sinLeerTotal > 0 && <span className="text-rojo tabular-nums">{sinLeerTotal}</span>}
                </button>
              ))}
            {/* Lo elegido en "Filtros", a la vista y con × para sacarlo */}
            {chips.map((c) => (
              <span key={c.clave} className="inline-flex h-8 max-w-full items-center gap-1 rounded-full border border-ink/70 ps-3 pe-1 text-2sm font-medium lg:h-7" data-chip-filtro={c.clave}>
                <span className="truncate">{c.texto}</span>
                <button type="button" onClick={() => quitar(c.clave)} aria-label={`Sacar el filtro ${c.texto}`} className="flex size-6 items-center justify-center rounded-full text-ink-soft hover:bg-paper-2 hover:text-ink toque-44">
                  <X className="size-3.5" />
                </button>
              </span>
            ))}
            {/* La charla de prueba (si hay cuentas de prueba), al final de la fila */}
            {vista === 'mensajes' && extra && <span className="ms-auto">{extra}</span>}
          </div>
        )}
      </div>

      {/* Lo único que scrollea (CV-10): contain para que el tirón no pase a la página.
          CV-119 (10/10): en el celular el que scrollea tiene el ancho y las puntas redondas del panel blanco,
          así al bajar la lista se corta con el redondeo y no en recto contra los filtros */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain mx-3 mt-3 rounded-t-2xl pb-[calc(var(--barra-abajo)+2.5rem+env(safe-area-inset-bottom,0px))] lg:mx-0 lg:mt-0 lg:rounded-none lg:px-1.5 lg:py-1.5 lg:pb-3" data-charlas>
        {contenido ? (
          typeof contenido === 'function' ? contenido({ eligiendo, elegidas, alternar }) : contenido
        ) : cargando && !charlas.length ? (
          <ul className="flex flex-col gap-1 p-3" aria-busy="true">
            {Array.from({ length: 7 }).map((_, i) => (
              <li key={i} className="flex items-center gap-3 py-2">
                <Skeleton className="size-10 rounded-full" />
                <span className="flex flex-1 flex-col gap-2">
                  <Skeleton className="h-3.5 w-2/5" />
                  <Skeleton className="h-3 w-4/5" />
                </span>
              </li>
            ))}
          </ul>
        ) : estadoDeCarga({ cargando, fallo, cantidad: charlas.length }) === 'fallo' ? (
          <Vacio
            className="px-5"
            titulo="No pudimos traer las charlas"
            texto="Puede ser la conexión. Lo volvemos a intentar solo en unos segundos."
          />
        ) : invitarAConectarWhatsapp({ cantidad: charlas.length, canal, sinWhatsapp, busqueda }) ? (
          sinCanales ? (
            <Vacio
              className="px-5"
              titulo="Conectá tu primer canal"
              texto={gestion ? 'Elegí por dónde te escriben tus clientes: WhatsApp, Instagram o Facebook. Las charlas entran acá.' : 'Pedile a quien administra el CRM que conecte el WhatsApp, el Instagram o el Facebook de la empresa.'}
              accion={
                gestion ? (
                  <div className="flex flex-col items-start gap-3">
                    <span className="flex items-center gap-2" aria-hidden="true">
                      {['whatsapp', 'instagram', 'facebook'].map((c) => (
                        <LogoCanal key={c} canal={c} titulo={false} className="size-6" />
                      ))}
                    </span>
                    <Button asChild>
                      <Link to="/crm/ajustes?seccion=canales">Conectar un canal</Link>
                    </Button>
                  </div>
                ) : undefined
              }
            />
          ) : (
            <Vacio
              className="px-5"
              titulo="Todavía no conectaste WhatsApp"
              texto={gestion ? 'Conectalo y las charlas de tu número entran acá. Es un minuto.' : 'Pedile a quien administra el CRM que conecte el WhatsApp de la empresa.'}
              accion={
                gestion ? (
                  <Button asChild>
                    <Link to="/crm/ajustes?seccion=canales">Conectar WhatsApp</Link>
                  </Button>
                ) : undefined
              }
            />
          )
        ) : charlas.length === 0 ? (
          <Vacio
            className="px-5"
            titulo={busqueda ? 'No encontramos charlas con eso' : vacio.titulo}
            texto={
              busqueda
                ? 'Probá con otro nombre, un pedazo del número o una palabra del mensaje.'
                : vacio.texto
            }
          />
        ) : (
          <ul className="flex flex-col divide-y divide-line-soft overflow-hidden rounded-2xl bg-panel shadow-apoyado ring-1 ring-inset ring-borde-suave lg:gap-0.5 lg:divide-y-0 lg:overflow-visible lg:rounded-none lg:bg-transparent lg:shadow-none lg:ring-0">
            {charlas.map((c) => (
              <Fila
                key={c.id}
                c={c}
                activa={c.id === activa}
                eligiendo={eligiendo}
                elegida={elegidas.includes(c.id)}
                onAbrir={() => (eligiendo ? alternar(c.id) : onAbrir(c.id))}
                onElegir={puedeArmar ? () => {
                  setEligiendo(true);
                  setElegidas([c.id]);
                } : undefined}
                onAccion={onAccion}
                conCanal={canalesVisibles.length > 1 && !canal}
                cuenta={variasDelMismoCanal(c.canal) && !cuenta ? porClave.get(c.cuenta)?.nombre ?? null : null}
                tema={tema ? null : temaVisible(c.tema, temas)}
              />
            ))}
            {hayMas && onCargarMas && (
              <li className="p-3 text-center">
                <Button variant="ghost" onClick={onCargarMas} disabled={cargandoMas}>
                  {cargandoMas ? 'Cargando…' : 'Cargar más'}
                </Button>
              </li>
            )}
          </ul>
        )}
      </div>

      {/* CV-166: la barra de las elegidas */}
      {eligiendo && (
        <div className="sticky bottom-0 z-10 flex items-center gap-2 border-t border-line-soft bg-panel px-4 py-3" data-barra-elegidas>
          <span className="min-w-0 flex-1 truncate text-2sm text-ink-soft">{elegidas.length ? plural(elegidas.length, 'elegida', 'elegidas') : vista === 'comentarios' ? 'Tocá los comentarios' : 'Tocá las charlas'}</span>
          <Button size="sm" disabled={!elegidas.length} onClick={() => setArmando(true)} data-armar-oportunidades>
            <PipoCara tamano="xs" /> Armar oportunidades
          </Button>
        </div>
      )}
      {armando && <OportunidadesDeCharlas {...(vista === 'comentarios' ? { ids: [], comentarios: elegidas } : { ids: elegidas })} open={armando} onOpenChange={setArmando} onListo={salirDeElegir} />}
    </section>
  );
}
