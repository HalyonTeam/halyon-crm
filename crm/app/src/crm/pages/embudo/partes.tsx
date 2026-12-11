/**
 * Las piezas del tablero del embudo (rediseño del 04/10, maqueta de Maxi):
 * las columnas sin caja (separadas por una línea fina), las filas plegables
 * de Ganadas y Perdidas debajo, el selector de responsable y los filtros.
 */
import { useState } from 'react';
import { useDroppable } from '@dnd-kit/core';
import { Check, ChevronDown, ListFilter, Plus, Trophy, X } from '@/components/iconos';
import type { Etapa } from '@/crm/lib/embudo';
import { SEMAFORO } from '@/crm/lib/embudo';
import { useTextos } from '@/crm/lib/rubro';
import type { ApiLead, MiembroCorto, Semaforo } from '@/lib/crm-api';
import { monto } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { SemaforoPunto } from '@/components/halyon/embudo';
import { Tarjeta, type AccionesTarjeta } from './tarjeta';

export const DIAS_CERRADAS = 30;

// ─── Columna ─────────────────────────────────────────────────────────────────

export function Columna({
  etapa,
  leads,
  total,
  equipo,
  onAbrir,
  onNueva,
  soloLectura,
  acciones,
}: {
  etapa: Etapa;
  leads: ApiLead[];
  total: number;
  equipo: MiembroCorto[];
  onAbrir: (id: string) => void;
  onNueva: () => void;
  soloLectura: boolean;
  acciones?: AccionesTarjeta;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: etapa.id, disabled: soloLectura });
  const textos = useTextos();
  return (
    <section
      ref={setNodeRef}
      aria-label={etapa.nombre}
      className="group/columna flex min-w-[264px] flex-1 basis-0 flex-col rounded-xl border border-borde-suave bg-caja p-2.5"
    >
      <header className="flex items-start justify-between gap-2 px-1.5 pt-1 pb-3">
        <div className="min-w-0">
          <h2 className="flex items-baseline gap-2 font-titulo text-base font-bold" title={etapa.terminadoCuando ? `Pasa a la siguiente cuando: ${etapa.terminadoCuando}` : undefined}>
            <span className="truncate">{etapa.nombre}</span>
            <span className="rounded-full bg-panel px-2 py-px font-sans text-2xs font-semibold text-tinta-2 tabular-nums shadow-apoyado">{leads.length}</span>
          </h2>
          <p className="text-2sm text-ink-soft tabular-nums">{total > 0 ? monto(total) : ' '}</p>
        </div>
        {!soloLectura && (
          <button
            type="button"
            onClick={onNueva}
            aria-label={`Nueva ${textos.oportunidad} en ${etapa.nombre}`}
            title={`Nueva ${textos.oportunidad} en ${etapa.nombre}`}
            className="mt-0.5 flex size-7 items-center justify-center rounded-md text-ink-soft opacity-0 transition-[opacity,background-color] group-hover/columna:opacity-100 hover:bg-panel hover:text-ink focus-visible:opacity-100"
          >
            <Plus className="size-4" />
          </button>
        )}
      </header>
      <div className={cn('flex min-h-28 flex-1 flex-col gap-2.5 rounded-lg transition-colors', isOver && 'bg-acento-suave/60')}>
        {leads.map((l) => (
          <Tarjeta
            key={l.id}
            l={l}
            etapa={etapa}
            responsable={equipo.find((m) => m.id === l.assigned_to)}
            onAbrir={onAbrir}
            arrastrable={!soloLectura}
            acciones={acciones}
          />
        ))}
        {!leads.length && <p className="px-1 py-2 text-2sm text-ink-faint">{soloLectura ? 'Nada por acá.' : `Arrastrá una ${textos.oportunidad} acá.`}</p>}
      </div>
    </section>
  );
}

// ─── Ganadas y Perdidas ──────────────────────────────────────────────────────

/** Una fila plegable con las cerradas de los últimos 30 días. Se puede soltar una tarjeta encima para cerrarla. */
export function FilaCerrada({
  etapa,
  leads,
  total,
  equipo,
  onAbrir,
  soloLectura,
  acciones,
  celular = false,
}: {
  etapa: Etapa;
  leads: ApiLead[];
  total: number;
  equipo: MiembroCorto[];
  onAbrir: (id: string) => void;
  soloLectura: boolean;
  acciones?: AccionesTarjeta;
  celular?: boolean;
}) {
  const [abierta, setAbierta] = useState(false);
  const { setNodeRef, isOver } = useDroppable({ id: etapa.id, disabled: soloLectura || celular });
  const ganada = etapa.tipo === 'ganada';
  const Icono = ganada ? Trophy : X;
  // CV-124 (10/10): una caja gris como las columnas del tablero, con su total. Cerrada es angosta
  // (así Pipo flotante no la tapa ni tiene que subirse, CV-125); abierta ocupa todo el ancho.
  return (
    <section
      ref={setNodeRef}
      aria-label={etapa.nombre}
      className={cn(
        'rounded-xl border border-borde-suave bg-caja p-1.5 transition-colors',
        abierta || celular ? 'basis-full' : 'sm:min-w-[264px]',
        isOver && 'bg-acento-suave/60',
      )}
    >
      <button
        type="button"
        aria-expanded={abierta}
        onClick={() => setAbierta((v) => !v)}
        className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-panel/70"
        title={`Las de los últimos ${DIAS_CERRADAS} días`}
      >
        <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-full', ganada ? 'bg-verde-bg text-verde' : 'bg-panel text-ink-soft shadow-apoyado')} aria-hidden="true">
          <Icono className="size-4" />
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="flex items-baseline gap-2 font-titulo text-base font-bold">
            {etapa.nombre}
            <span className="rounded-full bg-panel px-2 py-px font-sans text-2xs font-semibold text-tinta-2 tabular-nums shadow-apoyado">{leads.length}</span>
          </span>
          <span className="text-2sm text-ink-soft tabular-nums">{total > 0 ? monto(total) : `Últimos ${DIAS_CERRADAS} días`}</span>
        </span>
        <ChevronDown className={cn('ms-auto size-4 shrink-0 text-ink-soft transition-transform', !abierta && '-rotate-90')} aria-hidden="true" />
      </button>
      {abierta && (
        <div className={cn('px-1 pt-1.5 pb-1', celular ? 'flex flex-col gap-2.5' : 'grid grid-cols-[repeat(auto-fill,minmax(264px,1fr))] gap-2.5')}>
          {leads.map((l) => (
            <Tarjeta
              key={l.id}
              l={l}
              etapa={etapa}
              responsable={equipo.find((m) => m.id === l.assigned_to)}
              onAbrir={onAbrir}
              arrastrable={!soloLectura && !celular}
              acciones={acciones}
            />
          ))}
          {!leads.length && <p className="px-1 py-2 text-2sm text-ink-faint">Nada en los últimos {DIAS_CERRADAS} días.</p>}
        </div>
      )}
    </section>
  );
}

// ─── Responsable ─────────────────────────────────────────────────────────────

/** 'todos', 'yo', 'sin' (sin asignar) o el id de una persona del equipo. */
export type FiltroResponsable = string;

export function nombreResponsable(v: FiltroResponsable, equipo: MiembroCorto[]) {
  if (v === 'todos') return 'Todos';
  if (v === 'yo') return 'Yo';
  if (v === 'sin') return 'Sin asignar';
  if (v === 'mio') return 'Tuyas y sin asignar';
  const m = equipo.find((x) => x.id === v);
  return m ? m.name || m.email : 'Todos';
}

function OpcionesResponsable({ valor, onCambio, equipo, yo }: { valor: FiltroResponsable; onCambio: (v: FiltroResponsable) => void; equipo: MiembroCorto[]; yo?: string | null }) {
  const otros = equipo.filter((m) => m.id !== yo);
  return (
    <DropdownMenuRadioGroup value={valor} onValueChange={onCambio}>
      <DropdownMenuRadioItem value="todos">Todos</DropdownMenuRadioItem>
      <DropdownMenuRadioItem value="yo">Yo</DropdownMenuRadioItem>
      {otros.length > 0 && <DropdownMenuSeparator />}
      {otros.map((m) => (
        <DropdownMenuRadioItem key={m.id} value={m.id}>
          {m.name || m.email}
        </DropdownMenuRadioItem>
      ))}
      <DropdownMenuSeparator />
      <DropdownMenuRadioItem value="sin">Sin asignar</DropdownMenuRadioItem>
    </DropdownMenuRadioGroup>
  );
}

/** "Responsable  Todos ⌄", con el alto y el borde de un campo. */
export function SelectorResponsable({ valor, onCambio, equipo, yo, className }: { valor: FiltroResponsable; onCambio: (v: FiltroResponsable) => void; equipo: MiembroCorto[]; yo?: string | null; className?: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          'inline-flex h-9 min-w-0 items-center gap-2 rounded-md border border-line bg-sheet ps-3 pe-2.5 text-sm transition-colors hover:border-line-strong data-[state=open]:border-line-strong lg:h-8',
          className,
        )}
      >
        <span className="text-ink-soft">Responsable</span>
        <span className={cn('truncate', valor !== 'todos' && 'font-medium')}>{nombreResponsable(valor, equipo)}</span>
        <ChevronDown className="ms-auto size-4 shrink-0 text-ink-soft" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-[var(--radix-dropdown-menu-trigger-width)] min-w-52">
        <OpcionesResponsable valor={valor} onCambio={onCambio} equipo={equipo} yo={yo} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ─── Filtrar ─────────────────────────────────────────────────────────────────

export interface EstadoFiltros {
  aPoner: boolean;
  recuperar: boolean;
  semaforo: Semaforo | 'sin' | null;
}

function Casilla({ elegida, onClick, children, ayuda }: { elegida: boolean; onClick: () => void; children: React.ReactNode; ayuda?: string }) {
  return (
    <button
      type="button"
      aria-pressed={elegida}
      onClick={onClick}
      title={ayuda}
      className={cn('flex min-h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-sm transition-colors', elegida ? 'pastilla-elegida' : 'hover:bg-paper-2')}
    >
      <span className="min-w-0 flex-1">{children}</span>
      {elegida && <Check className="size-4 shrink-0" />}
    </button>
  );
}

export function Filtrar({
  filtros,
  onCambio,
  cuantosAPoner,
  cuantosRecuperar,
  esCompu,
  responsable,
}: {
  filtros: EstadoFiltros;
  onCambio: (f: EstadoFiltros) => void;
  cuantosAPoner: number;
  cuantosRecuperar: number | null;
  esCompu: boolean;
  /** En el celular el responsable va adentro de los filtros */
  responsable?: { valor: FiltroResponsable; onCambio: (v: FiltroResponsable) => void; equipo: MiembroCorto[]; yo?: string | null };
}) {
  const [abierto, setAbierto] = useState(false);
  const elegidos = Number(filtros.aPoner) + Number(filtros.recuperar) + Number(!!filtros.semaforo) + Number(!!responsable && responsable.valor !== 'todos');
  const poner = (p: Partial<EstadoFiltros>) => onCambio({ ...filtros, ...p });

  const contenido = (
    <div className="flex flex-col gap-3">
      {responsable && (
        <div className="flex flex-col gap-1">
          <p className="px-1 text-2xs font-medium text-ink-soft">Responsable</p>
          <SelectorResponsable {...responsable} className="w-full" />
        </div>
      )}
      <div className="flex flex-col gap-0.5">
        <p className="px-1 pb-0.5 text-2xs font-medium text-ink-soft">Qué mostrar</p>
        <Casilla elegida={filtros.aPoner} onClick={() => poner({ aPoner: !filtros.aPoner })} ayuda="Con el próximo paso atrasado o sin próximo paso">
          Para poner al día <span className="text-ink-soft tabular-nums">{cuantosAPoner}</span>
        </Casilla>
        <Casilla elegida={filtros.recuperar} onClick={() => poner({ recuperar: !filtros.recuperar })} ayuda="Presupuestos sin seguimiento, clientes que esperan respuesta y quietas hace más de 7 días (lo mismo que en Hoy)">
          Para recuperar {cuantosRecuperar != null && <span className="text-ink-soft tabular-nums">{cuantosRecuperar}</span>}
        </Casilla>
      </div>
      <div className="flex flex-col gap-0.5">
        <p className="px-1 pb-0.5 text-2xs font-medium text-ink-soft">Semáforo</p>
        {(['verde', 'amarillo', 'rojo', 'sin'] as const).map((s) => (
          <Casilla key={s} elegida={filtros.semaforo === s} onClick={() => poner({ semaforo: filtros.semaforo === s ? null : s })} ayuda={s === 'sin' ? undefined : SEMAFORO[s].ayuda}>
            <span className="flex items-center gap-2">
              {s === 'sin' ? <span className="size-2 rounded-full border border-line-strong" /> : <SemaforoPunto valor={s} className="size-2" />}
              {s === 'sin' ? 'Sin semáforo' : SEMAFORO[s].corto}
            </span>
          </Casilla>
        ))}
      </div>
      {elegidos > 0 && (
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          onClick={() => {
            onCambio({ aPoner: false, recuperar: false, semaforo: null });
            responsable?.onCambio('todos');
          }}
        >
          Sacar los filtros
        </Button>
      )}
    </div>
  );

  const boton = (
    <Button
      type="button"
      variant={esCompu ? 'outline' : 'secondary'}
      data-boton-filtros
      aria-label={elegidos ? `Filtrar (${elegidos} elegidos)` : 'Filtrar'}
      className={cn('shrink-0', elegidos > 0 && 'opcion-elegida border')}
    >
      <ListFilter />
      Filtrar
      {elegidos > 0 && <span className="tabular-nums">{elegidos}</span>}
    </Button>
  );

  return esCompu ? (
    <Popover open={abierto} onOpenChange={setAbierto}>
      <PopoverTrigger asChild>{boton}</PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-2.5" onOpenAutoFocus={(e) => e.preventDefault()}>
        {contenido}
      </PopoverContent>
    </Popover>
  ) : (
    <Sheet open={abierto} onOpenChange={setAbierto}>
      <SheetTrigger asChild>{boton}</SheetTrigger>
      <SheetContent side="bottom" onOpenAutoFocus={(e) => e.preventDefault()} className="max-h-[85dvh] gap-3 overflow-y-auto rounded-t-2xl border-line-soft bg-sheet px-4 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <SheetTitle className="text-lg font-semibold">Filtrar</SheetTitle>
        <SheetDescription className="sr-only">Responsable, qué mostrar y semáforo</SheetDescription>
        {contenido}
        <Button onClick={() => setAbierto(false)}>Listo</Button>
      </SheetContent>
    </Sheet>
  );
}
