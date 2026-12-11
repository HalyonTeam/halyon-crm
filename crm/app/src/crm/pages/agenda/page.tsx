import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ReunionForm } from '@/crm/components/reunion-form';
import { ACTUALIZAR_VIVO_MS } from '@/crm/lib/intervalos';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { useWorkspaceFeatures } from '@/crm/hooks/use-workspace-features';
import { mayuscula, useTextos } from '@/crm/lib/rubro';
import {
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  List,
  MoreHorizontal,
  Plus,
  Video,
} from '@/components/iconos';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import {
  calendarApi,
  googleApi,
  reunionesApi,
  tasksApi,
  turnosApi,
  type ApiReunion,
  type ApiTask,
  type ConfigTurnos,
  type Feriado,
  type PersonaTurno,
  type ServicioTurno,
} from '@/lib/crm-api';
import { diaRelativo, hora } from '@/lib/formato';
import { useEsCompu } from '@/lib/pantalla';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Vacio } from '@/components/halyon/piezas';
import { Segmentado } from '@/components/halyon/pestanas';
import {
  acomodar,
  lugaresDelDia,
  masDelDia,
  deGoogle,
  deReunion,
  eventosDeTurnos,
  ANCHO_MAS,
  HORA_PX,
  lunesDe,
  mismoDia,
  sumarDias,
  deTarea,
  juntarLibres,
  repartirTareas,
  tareaConHora,
  tareaVencida,
  type Evento,
  type TareaAgenda,
} from './eventos';
import { Editar as EditarTarea } from '@/crm/pages/tareas/page';
import { useEquipo } from '@/crm/pages/conversaciones/panel-lateral';
import { ofrecerTodoElEquipo, puedeTildar, tareasVisibles } from '@/crm/lib/tareas-visibles';
import { tildarTarea } from '@/crm/lib/tildar-tarea';
import { ReunionSheet } from './reunion-sheet';
import { SemanaMesas } from './semana-mesas';
import { BotonDiasReuniones } from './dias-reuniones';
import { MenuLugar, NuevaTareaEn, type Lugar } from './agregar-aca';
import { horaSugerida, horaTexto, inicioDesdeY, queSePuedeAgregar, type QueAgregar } from './lugar';
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu';
import { NuevoTurno } from '@/crm/pages/turnos/nuevo-turno';
import { estadoDelDia, rangoDeAtencion } from '@/crm/pages/turnos/util';
import { useTipoNegocio } from '@/crm/lib/turnos-tipo';
import { Calendario } from '@/components/halyon/fecha';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { aTextoFecha, deTextoFecha } from '@/lib/fechas';
import { CalendarClock, RefreshCw } from '@/components/iconos';
import { tituloDePagina } from '@/lib/marca';
import { respaldo, useAlCambiar } from '@/lib/tiempo-real';

const CLAVE_VISTA = 'halyon:agenda-vista';
const dfDia = new Intl.DateTimeFormat('es-AR', { weekday: 'short' });
const dfMes = new Intl.DateTimeFormat('es-AR', { month: 'long' });
/** "2026-09-30" del día local (para ubicar los días en las pruebas). */
const diaISOLocal = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dfCorto = new Intl.DateTimeFormat('es-AR', { weekday: 'short', day: 'numeric' });
const dfLargo = new Intl.DateTimeFormat('es-AR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

function rango(lunes: Date) {
  const domingo = sumarDias(lunes, 6);
  if (lunes.getMonth() === domingo.getMonth())
    return `${lunes.getDate()} al ${domingo.getDate()} de ${dfMes.format(lunes)}`;
  return `${lunes.getDate()} de ${dfMes.format(lunes)} al ${domingo.getDate()} de ${dfMes.format(domingo)}`;
}

/** CV-169: tarjetas de color suave por tipo (el turno, del color de quien atiende). */
function colorDe(e: Evento) {
  if (e.estado === 'cancelada' || e.estado === 'cancelled') return 'bg-caja-2 text-ink-faint line-through';
  if (e.fuente === 'google') return 'bg-caja-2 text-ink-soft';
  if (e.fuente === 'turno') return 'bg-ambar-bg text-ink';
  return 'bg-violeta-bg text-ink';
}

const rangoHoras = (e: Evento) => `${hora(e.inicio)} – ${hora(e.fin)}`;

/**
 * Una tarea en la Agenda (A2): la casilla la tilda (con "Deshacer") y el
 * nombre la abre. La de otra persona no se tilda si no corresponde.
 */
function TareaChip({
  t,
  ahora,
  onTarea,
  onTildar,
  tildable,
  className,
  style,
}: {
  t: TareaAgenda;
  ahora: Date;
  onTarea: (t: TareaAgenda) => void;
  onTildar: (t: TareaAgenda) => void;
  tildable: boolean;
  className?: string;
  style?: React.CSSProperties;
}) {
  const hecha = t.status === 'hecho';
  const vencida = tareaVencida(t, ahora);
  return (
    <div
      data-tarea-agenda={t.id}
      style={style}
      className={cn(
        'flex min-w-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-left text-2xs leading-4',
        hecha ? 'bg-sheet text-ink-faint line-through' : vencida ? 'bg-rojo-bg text-rojo' : 'bg-paper-2 text-ink',
        className,
      )}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={hecha}
        aria-label={`${hecha ? 'Volver a pendiente' : 'Marcar como hecha'}: ${t.title}`}
        title={tildable ? undefined : 'Es de otra persona: la marca hecha ella o quien administra'}
        disabled={!tildable}
        onClick={(ev) => {
          ev.stopPropagation();
          onTildar(t);
        }}
        className={cn(
          'flex size-3.5 shrink-0 items-center justify-center rounded-[3px] border',
          hecha ? 'border-verde bg-verde text-white' : 'border-current',
          !tildable && 'cursor-not-allowed border-dashed opacity-60',
        )}
      >
        {hecha && <Check className="size-2.5" strokeWidth={3} />}
      </button>
      <button type="button" onClick={() => onTarea(t)} title={`Abrir la tarea: ${t.title}`} className="min-w-0 flex-1 truncate text-left">
        {t.due_date && tareaConHora(t.due_date) && <span className="tabular-nums">{hora(t.due_date)} </span>}
        {t.title}
      </button>
    </div>
  );
}

// ─── Semana ──────────────────────────────────────────────────────────────────

function Semana({
  lunes,
  eventos,
  tareas,
  onHueco,
  onEvento,
  onTarea,
  onTildar,
  tildable,
  menu,
  onLugar,
  onDia,
  onConfirmar,
  soloDia,
  horasVisibles,
  cerradoDe,
}: {
  lunes: Date;
  eventos: Evento[];
  tareas: TareaAgenda[];
  onHueco: (d: Date) => void;
  onEvento: (e: Evento) => void;
  /** A2: tocar la tarea la abre; la casilla es la que la tilda (con Deshacer). */
  onTarea: (t: TareaAgenda) => void;
  onTildar: (t: TareaAgenda) => void;
  tildable: (t: TareaAgenda) => boolean;
  /** A1: el menú del botón derecho (lo arma la página con el lugar elegido). */
  menu: React.ReactNode;
  onLugar: (l: Lugar) => void;
  /** CV-62: tocar el día lo abre en detalle (en la Semana de Turnos). */
  onDia?: (d: Date) => void;
  /** CV-169: confirmar un turno desde su tarjeta. */
  onConfirmar?: (e: Evento) => void;
  /** En el celular, un solo día (los siete juntos quedaban apretados). */
  soloDia?: Date;
  /** T3: las horas que se muestran (en Turnos, el rango de atención); por defecto, el día entero. */
  horasVisibles?: { desde: number; hasta: number };
  /** T3: si el día está cerrado, por qué (se pinta y se dice arriba). */
  cerradoDe?: (d: Date) => string | null;
}) {
  // Las tareas con hora también estiran el rango (nunca quedan afuera de la grilla)
  const conHoraEnSemana = tareas.filter((t) => t.due_date && tareaConHora(t.due_date) && new Date(t.due_date) >= lunes && new Date(t.due_date) < sumarDias(lunes, 7)).map((t) => new Date(t.due_date!));
  const desdeH = Math.min(horasVisibles?.desde ?? 0, ...conHoraEnSemana.map((d) => d.getHours()));
  const hastaH = Math.max(horasVisibles?.hasta ?? 24, ...conHoraEnSemana.map((d) => Math.min(24, d.getHours() + 1)));
  const horas = Array.from({ length: hastaH - desdeH }, (_, i) => desdeH + i);
  /** Minutos del día → píxeles dentro del rango que se muestra. */
  const yDe = (minutosDelDia: number) => (minutosDelDia / 60 - desdeH) * HORA_PX;
  const dias = soloDia ? [soloDia] : Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i));
  const columnas = { gridTemplateColumns: `56px repeat(${dias.length}, minmax(0, 1fr))` };
  const scroll = useRef<HTMLDivElement>(null);
  // El ancho de un día: cuántas tarjetas entran lado a lado (las demás van en "+N")
  const [anchoDia, setAnchoDia] = useState(0);
  useLayoutEffect(() => {
    const el = scroll.current;
    if (!el) return;
    const medir = () => setAnchoDia((el.clientWidth - 56) / dias.length);
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, [dias.length]);
  // V5: arriba solo las de todo el día; las que tienen hora van en su hora
  const todoElDia = tareas.filter((t) => t.due_date && !tareaConHora(t.due_date));
  const enSuHora = tareas.filter((t) => t.due_date && tareaConHora(t.due_date)).map(deTarea);
  const [ahora, setAhora] = useState(new Date());

  useEffect(() => {
    const t = setInterval(() => setAhora(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);

  // Arranca mostrando desde las 07:45 (o una hora antes de ahora), así "08:00" no queda cortado (V5).
  // Con el rango de atención (T3), desde el principio del rango.
  // En el celular (un día), arranca en el primer evento del día o una hora antes de ahora
  const primeroDelDia = soloDia ? eventos.filter((e) => mismoDia(e.inicio, soloDia)).reduce<number | null>((m, e) => (m === null ? e.inicio.getHours() : Math.min(m, e.inicio.getHours())), null) : null;
  useLayoutEffect(() => {
    let h = desdeH > 0 ? 0 : Math.max(0, Math.min(new Date().getHours() - 1, 7.75));
    if (soloDia) h = Math.max(0, (primeroDelDia ?? (mismoDia(soloDia, new Date()) ? new Date().getHours() : 8)) - 0.5 - desdeH);
    if (scroll.current) scroll.current.scrollTop = h * HORA_PX;
  }, [lunes, desdeH, soloDia, primeroDelDia]);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-borde-suave bg-panel shadow-apoyado">
      {/* Días */}
      {/* En el celular el día ya está elegido arriba: esta fila solo aparece si hay tareas del día */}
      <div className={cn('grid border-b border-line-soft', soloDia && !todoElDia.some((t) => t.due_date && mismoDia(new Date(t.due_date), soloDia)) && 'hidden')} style={columnas}>
        {/* Las tareas del día van arriba, debajo de la fecha (no ocupan una hora en la grilla) */}
        <div className="flex items-end justify-end pe-2 pb-2 text-2xs text-ink-faint">{todoElDia.length > 0 && 'Tareas'}</div>
        {dias.map((d) => {
          const hoy = mismoDia(d, ahora);
          const delDia = todoElDia.filter(
            (t) => t.due_date && mismoDia(new Date(t.due_date), d),
          );
          return (
            <div
              key={d.toISOString()}
              className="flex min-w-0 flex-col gap-1 border-s border-line-soft px-1.5 pt-2 pb-1.5"
            >
              {(() => {
                // CV-169: el día de hoy, en una píldora negra de todo el ancho
                const cabeza = (
                  <span className={cn('flex w-full items-baseline justify-center gap-1.5 rounded-md px-2 py-1', hoy && 'bg-tinta text-panel')} data-hoy-semana={hoy ? '' : undefined}>
                    <span className={cn('text-2xs capitalize', hoy ? 'text-panel/80' : 'text-ink-soft')}>{dfDia.format(d).replace('.', '')}</span>
                    <span className="text-base font-semibold tabular-nums">{d.getDate()}</span>
                  </span>
                );
                // CV-62: en la Semana de Turnos, el día se toca para verlo en detalle
                return onDia ? (
                  <button
                    type="button"
                    onClick={() => onDia(d)}
                    title="Ver este día en detalle"
                    className="flex w-full rounded-md hover:bg-paper-2"
                    data-abrir-dia={diaISOLocal(d)}
                  >
                    {cabeza}
                  </button>
                ) : (
                  <div className="flex w-full">{cabeza}</div>
                );
              })()}
              {/* T3: el día cerrado se dice arriba (y la columna va pintada) */}
              {cerradoDe?.(d) && (
                <span className="truncate px-1 text-2xs text-ink-soft" data-cerrado-semana title={cerradoDe(d) ?? undefined}>
                  Cerrado
                </span>
              )}
              {delDia.slice(0, 3).map((t) => (
                <TareaChip key={t.id} t={t} ahora={ahora} onTarea={onTarea} onTildar={onTildar} tildable={tildable(t)} />
              ))}
              {delDia.length > 3 && (
                <Link
                  to="/crm/tareas"
                  className="px-1.5 text-2xs text-ink-soft hover:underline"
                >
                  y {delDia.length - 3} más
                </Link>
              )}
            </div>
          );
        })}
      </div>

      {/* Horas */}
      <div ref={scroll} className="relative min-h-0 flex-1 overflow-y-auto">
        <div
          className="grid"
          style={{ ...columnas, height: (hastaH - desdeH) * HORA_PX }}
        >
          <div className="relative">
            {/* CV-169: la hora de ahora, en una píldora negra al costado (la línea va en el día de hoy) */}
            {dias.some((d) => mismoDia(d, ahora)) && ahora.getHours() >= desdeH && ahora.getHours() < hastaH && (
              <span className="absolute right-1 z-20 -translate-y-1/2 rounded-full bg-tinta px-1.5 py-0.5 text-2xs font-semibold text-panel tabular-nums" style={{ top: yDe(ahora.getHours() * 60 + ahora.getMinutes()) }} data-ahora-semana>
                {hora(ahora)}
              </span>
            )}
            {horas.map((h) => (
              <span
                key={h}
                // La primera hora del rango va pegada arriba (si no, quedaría cortada); a medianoche no se escribe
                className={cn('absolute right-2 text-2xs text-ink-faint tabular-nums', h === desdeH ? 'translate-y-0.5' : '-translate-y-1/2')}
                style={{ top: (h - desdeH) * HORA_PX }}
              >
                {h ? `${String(h).padStart(2, '0')}:00` : ''}
              </span>
            ))}
          </div>
          {dias.map((d) => {
            const delDia = acomodar(
              [...eventos, ...enSuHora].filter((e) => mismoDia(e.inicio, d)),
            );
            const lugares = lugaresDelDia(delDia, yDe, HORA_PX, 44, anchoDia || Infinity);
            const mas = masDelDia(delDia, lugares);
            const hoy = mismoDia(d, ahora);
            const cerradoDia = cerradoDe?.(d) ?? null;
            return (
              // A1: botón derecho sobre el día y la hora: lo que hay y agregar ahí
              <ContextMenu key={d.toISOString()}>
              <ContextMenuTrigger asChild>
              <div
                className={cn('relative border-s border-line-soft', cerradoDia && 'bg-paper-2/70')}
                data-dia-semana={diaISOLocal(d)}
                data-dia-cerrado={cerradoDia ? 'si' : undefined}
                title={cerradoDia ?? undefined}
                onContextMenu={(ev) => {
                  const y = ev.clientY - ev.currentTarget.getBoundingClientRect().top;
                  onLugar({ dia: d, inicio: inicioDesdeY(d, y + desdeH * HORA_PX), conHora: true });
                }}
                onClick={(ev) => {
                  if (ev.target !== ev.currentTarget) return;
                  const y = ev.nativeEvent.offsetY + desdeH * HORA_PX;
                  const minutos = Math.floor(y / (HORA_PX / 2)) * 30;
                  const inicio = new Date(d);
                  inicio.setHours(0, minutos, 0, 0);
                  if (inicio.getTime() < Date.now() - 30 * 60_000) return;
                  onHueco(inicio);
                }}
              >
                {horas.map((h) => (
                  <div
                    key={h}
                    className="pointer-events-none absolute inset-x-0 border-t border-line-soft"
                    style={{ top: (h - desdeH) * HORA_PX }}
                  />
                ))}
                {hoy && ahora.getHours() >= desdeH && ahora.getHours() < hastaH && (
                  <div
                    className="pointer-events-none absolute inset-x-0 z-10 flex items-center"
                    style={{
                      top: yDe(ahora.getHours() * 60 + ahora.getMinutes()),
                    }}
                  >
                    <span className="h-0.5 flex-1 bg-tinta" />
                  </div>
                )}
                {delDia.map((e) => {
                  // CV-169: las que se pisan, en cascada (o lado a lado si empiezan juntas)
                  const lugar = lugares.get(e.id)!;
                  if (lugar.oculto) return null;
                  const { top, alto } = lugar;
                  const angosta = lugar.span < lugar.cols;
                  // Con "+N", las columnas se reparten el ancho menos su franja
                  const util = lugar.conMas ? `(100% - ${ANCHO_MAS}px)` : '100%';
                  const ancho = { left: `calc(${util} * ${lugar.col / lugar.cols} + 2px)`, width: `calc(${util} * ${lugar.span / lugar.cols} - 4px)` };
                  // V5: la tarea con hora, en su hora (la casilla la tilda; el nombre la abre)
                  if (e.tarea)
                    return (
                      <TareaChip
                        key={e.id}
                        t={e.tarea}
                        ahora={ahora}
                        onTarea={onTarea}
                        onTildar={onTildar}
                        tildable={tildable(e.tarea)}
                        className="absolute z-[5] h-[22px]"
                        style={{ top, ...ancho }}
                      />
                    );
                  // CV-169: tarjeta de color suave, con el horario, "…" y, en el turno, Confirmado o el botón para confirmar
                  const confirmado = e.fuente === 'turno' && e.estado === 'confirmed';
                  const porConfirmar = e.fuente === 'turno' && e.estado === 'pending_confirmation' && !!onConfirmar;
                  const conPie = alto >= 76 && (confirmado || porConfirmar);
                  return (
                    <div
                      key={e.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => onEvento(e)}
                      onKeyDown={(ev) => {
                        if (ev.key === 'Enter' || ev.key === ' ') {
                          ev.preventDefault();
                          onEvento(e);
                        }
                      }}
                      title={[e.titulo, rangoHoras(e), e.detalle].filter(Boolean).join(' · ')}
                      data-evento-semana={e.fuente}
                      className={cn(
                        'group/ev absolute z-[6] flex cursor-pointer flex-col overflow-hidden rounded-lg px-2 py-1.5 text-left text-2xs leading-tight ring-1 ring-panel transition-[filter,box-shadow] hover:shadow-apoyado hover:brightness-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        colorDe(e),
                      )}
                      style={{
                        top,
                        height: alto,
                        ...ancho,
                        // CV-62: el turno, del color de quien atiende
                        ...(e.persona?.color && e.estado !== 'cancelled' ? { background: `color-mix(in oklab, ${e.persona.color} 18%, var(--sheet))` } : {}),
                      }}
                    >
                      <span className="flex items-start gap-1">
                        {e.bot && <span className="mt-1 size-1.5 shrink-0 rounded-full bg-eclipse" aria-label="La agendó el agente" />}
                        {e.estado === 'hecha' && <Check className="size-3 shrink-0 text-verde" />}
                        {/* Angosto (varios a la vez): solo el nombre de pila */}
                        <span className="min-w-0 flex-1 truncate text-[12px] font-semibold">{angosta && e.fuente === 'turno' ? e.titulo.split(' ')[0] : e.titulo}</span>
                        {!angosta && <MoreHorizontal className="size-3.5 shrink-0 text-ink-soft opacity-60 group-hover/ev:opacity-100" aria-hidden="true" />}
                      </span>
                      {alto > 34 && (
                        <span className="mt-0.5 block truncate text-ink-soft tabular-nums">
                          {rangoHoras(e)}
                          {e.detalle && alto <= 52 ? ` · ${e.detalle}` : ''}
                        </span>
                      )}
                      {alto > 52 && e.detalle && <span className="mt-0.5 block truncate text-ink-soft">{e.detalle}</span>}
                      {conPie && (
                        <span className="mt-auto flex">
                          {confirmado ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-panel px-2 py-0.5 text-[11px] font-medium text-ink shadow-apoyado">
                              <CheckCircle2 className="size-3 text-verde" /> Confirmado
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                onConfirmar?.(e);
                              }}
                              className="inline-flex items-center gap-1 rounded-full bg-tinta px-2 py-0.5 text-[11px] font-medium text-panel hover:opacity-90"
                              data-confirmar-turno
                            >
                              Confirmar
                            </button>
                          )}
                        </span>
                      )}
                    </div>
                  );
                })}
                {/* Las que no entran lado a lado: "+N" que abre la lista */}
                {mas.map((m) => {
                  const ocultos = m.ids.map((id) => delDia.find((e) => e.id === id)!).filter(Boolean);
                  return (
                    <Popover key={m.id}>
                      <PopoverTrigger asChild>
                        <button
                          type="button"
                          className="absolute right-0.5 z-[7] flex h-[26px] items-center justify-center rounded-md bg-paper-2 text-[11px] font-semibold text-ink ring-1 ring-borde-suave hover:bg-tinta hover:text-panel"
                          style={{ top: m.top, width: ANCHO_MAS - 4 }}
                          title={`${ocultos.length} más a esta hora`}
                          data-mas-semana={ocultos.length}
                        >
                          +{ocultos.length}
                        </button>
                      </PopoverTrigger>
                      <PopoverContent align="start" className="w-64 p-1.5">
                        <p className="px-2 pt-1 pb-1.5 text-2xs text-ink-soft">{ocultos.length} más a esta hora</p>
                        <div className="flex max-h-72 flex-col gap-1 overflow-y-auto">
                          {ocultos.map((e) => (
                            <button
                              key={e.id}
                              type="button"
                              onClick={() => (e.tarea ? onTarea(e.tarea) : onEvento(e))}
                              className={cn('flex flex-col rounded-lg px-2.5 py-1.5 text-left text-xs hover:brightness-[0.97]', colorDe(e))}
                              style={e.persona?.color && e.estado !== 'cancelled' ? { background: `color-mix(in oklab, ${e.persona.color} 18%, var(--sheet))` } : undefined}
                            >
                              <span className="truncate font-semibold">{e.tarea ? e.tarea.title : e.titulo}</span>
                              <span className="truncate text-ink-soft tabular-nums">
                                {rangoHoras(e)}
                                {e.detalle ? ` · ${e.detalle}` : ''}
                              </span>
                            </button>
                          ))}
                        </div>
                      </PopoverContent>
                    </Popover>
                  );
                })}
              </div>
              </ContextMenuTrigger>
              {menu}
              </ContextMenu>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ─── Lista (celular y "Próximos días") ───────────────────────────────────────

function ListaDias({
  desde,
  dias,
  eventos,
  tareas,
  onEvento,
  onTarea,
  onTildar,
  tildable,
  menu,
  onLugar,
  diasLibres,
  esCompu,
  cerradoDe,
}: {
  desde: Date;
  dias: number;
  eventos: Evento[];
  tareas: TareaAgenda[];
  onEvento: (e: Evento) => void;
  onTarea: (t: TareaAgenda) => void;
  onTildar: (t: TareaAgenda) => void;
  tildable: (t: TareaAgenda) => boolean;
  menu: React.ReactNode;
  onLugar: (l: Lugar) => void;
  /** A1: los primeros días se ven aunque estén libres, para poder agregar ahí. */
  diasLibres: number;
  esCompu: boolean;
  /** T3: si el día está cerrado, por qué (dice "Cerrado", nunca "Libre"). */
  cerradoDe?: (d: Date) => string | null;
}) {
  // Sobre un día (tocar y mantener en el celular): lo que hay y agregar. Si
  // se mantiene sobre una reunión o un turno, se propone la hora en que termina.
  const elegir = (d: Date, ev: React.SyntheticEvent) => {
    const fin = (ev.target as HTMLElement).closest<HTMLElement>('[data-fin]')?.dataset.fin;
    const despues = fin ? new Date(fin) : null;
    onLugar({ dia: d, inicio: despues && despues.getTime() > Date.now() ? despues : horaSugerida(d), conHora: false });
  };
  const grupos = Array.from({ length: dias }, (_, i) => sumarDias(desde, i))
    .map((d) => ({
      d,
      eventos: eventos
        .filter((e) => mismoDia(e.inicio, d))
        .sort((a, b) => a.inicio.getTime() - b.inicio.getTime()),
      tareas: tareas.filter(
        (t) => t.due_date && mismoDia(new Date(t.due_date), d),
      ),
    }))
    .filter((g, i) => g.eventos.length || g.tareas.length || i < diasLibres)
    .map((g) => ({ ...g, vacio: !g.eventos.length && !g.tareas.length, cerrado: cerradoDe?.(g.d) ?? null }));
  // V5: los días libres seguidos, en un solo renglón
  const filas = juntarLibres(grupos);

  if (!grupos.some((g) => g.eventos.length || g.tareas.length) && !diasLibres)
    return (
      <Vacio
        icon={CalendarDays}
        titulo="Nada agendado en estos días"
        texto="Las reuniones que agendes vos o el agente aparecen acá, con su link de Meet."
      />
    );

  const nombreDe = (d: Date) => {
    const rel = diaRelativo(d);
    return rel === 'hoy' || rel === 'mañana' ? `${rel}, ${dfLargo.format(d)}` : dfLargo.format(d);
  };
  return (
    <ol className="flex flex-col gap-6">
      {/* V5: la ayuda, una sola vez (no en cada día libre) */}
      {diasLibres > 0 && (
        <li className="-mb-3 text-2xs text-ink-soft" data-ayuda-agregar>
          {esCompu ? 'Botón derecho sobre un día para agregar ahí.' : 'Mantené apretado un día para agregar ahí.'}
        </li>
      )}
      {filas.map((fila) => {
        if (fila.libre) {
          const { desde: d, hasta, cerrado } = fila;
          const varios = !mismoDia(d, hasta);
          return (
            <ContextMenu key={d.toISOString()}>
              <ContextMenuTrigger asChild>
                <li
                  className="-my-3 flex items-baseline justify-between gap-3 rounded-md px-1 py-2 select-none [-webkit-touch-callout:none]"
                  data-dia-lista={diaISOLocal(d)}
                  onContextMenu={(ev) => elegir(d, ev)}
                  onPointerDown={(ev) => ev.pointerType === 'touch' && elegir(d, ev)}
                >
                  <span className="text-base font-semibold first-letter:uppercase">
                    {varios ? `${dfCorto.format(d)} al ${dfCorto.format(hasta)}` : nombreDe(d)}
                  </span>
                  <span className={cn('text-2xs', cerrado ? 'text-ink-faint' : 'text-ink-soft')} data-dia-cerrado={cerrado ? 'si' : undefined}>
                    {cerrado ? `Cerrado · ${cerrado}` : varios ? 'Libres' : 'Libre'}
                  </span>
                </li>
              </ContextMenuTrigger>
              {menu}
            </ContextMenu>
          );
        }
        const { d, eventos: evs, tareas: ts } = fila.grupo;
        const nombreDia = nombreDe(d);
        return (
          <ContextMenu key={d.toISOString()}>
          <ContextMenuTrigger asChild>
          <li
            data-dia-lista={diaISOLocal(d)}
            className="select-none [-webkit-touch-callout:none]"
            onContextMenu={(ev) => elegir(d, ev)}
            onPointerDown={(ev) => ev.pointerType === 'touch' && elegir(d, ev)}
          >
            <h2 className="mb-2 text-base font-semibold first-letter:uppercase">
              {nombreDia}
            </h2>
            <ul className="flex flex-col divide-y divide-line-soft overflow-hidden rounded-2xl border border-borde-suave bg-panel shadow-apoyado">
              {/* V5: eventos y tareas en el orden del día (las tareas sin hora, arriba) */}
              {[
                ...evs.map((e) => ({ orden: e.inicio.getTime(), nodo: (
                <li key={e.id} data-fin={e.fin.toISOString()}>
                  <button
                    type="button"
                    onClick={() => onEvento(e)}
                    className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-paper-2"
                  >
                    <span className="w-12 shrink-0 pt-0.5 text-2sm font-medium tabular-nums">
                      {hora(e.inicio)}
                    </span>
                    <span
                      className={cn(
                        'mt-1 h-8 w-[3px] shrink-0 rounded-full',
                        e.fuente === 'google'
                          ? 'bg-line-strong'
                          : e.fuente === 'turno'
                            ? 'bg-ink/60'
                            : 'bg-ink',
                      )}
                    />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span
                        className={cn(
                          'truncate text-sm font-medium',
                          e.estado === 'cancelada' &&
                            'text-ink-faint line-through',
                        )}
                      >
                        {e.titulo}
                      </span>
                      <span className="truncate text-2xs text-ink-soft">
                        hasta las {hora(e.fin)}
                        {e.detalle ? ` · ${e.detalle}` : ''}
                        {e.fuente === 'google' ? ' · de tu Google' : ''}
                        {e.estado === 'hecha'
                          ? ' · hecha'
                          : e.estado === 'no_vino'
                            ? ' · no vino'
                            : ''}
                      </span>
                    </span>
                    {e.meet &&
                      e.estado === 'agendada' &&
                      e.fin.getTime() > Date.now() && (
                        <Video
                          className="mt-0.5 size-4 shrink-0 text-ink-soft"
                          aria-label="Con Meet"
                        />
                      )}
                  </button>
                </li>
                ) })),
                ...ts.map((t) => {
                const hecha = t.status === 'hecho';
                const sePuede = tildable(t);
                const orden = t.due_date && tareaConHora(t.due_date) ? new Date(t.due_date).getTime() : -1;
                return { orden, nodo: (
                  <li key={t.id} className="flex items-center gap-3 px-4 py-2.5 hover:bg-paper-2" data-tarea-agenda={t.id}>
                    <span className={cn('w-12 shrink-0 text-2xs tabular-nums', tareaVencida(t, new Date()) ? 'text-rojo' : 'text-ink-soft')}>
                      {t.due_date && tareaConHora(t.due_date) ? hora(t.due_date) : 'Tarea'}
                    </span>
                    {/* A2: la casilla tilda (con Deshacer); el nombre abre la tarea */}
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={hecha}
                      aria-label={`${hecha ? 'Volver a pendiente' : 'Marcar como hecha'}: ${t.title}`}
                      title={sePuede ? undefined : 'Es de otra persona: la marca hecha ella o quien administra'}
                      disabled={!sePuede}
                      onClick={() => onTildar(t)}
                      className={cn(
                        'toque-44 flex size-4 shrink-0 items-center justify-center rounded border',
                        hecha ? 'border-verde bg-verde text-white' : 'border-line-strong',
                        !sePuede && 'cursor-not-allowed border-dashed opacity-60',
                      )}
                    >
                      {hecha && <Check className="size-3" strokeWidth={3} />}
                    </button>
                    <button
                      type="button"
                      onClick={() => onTarea(t)}
                      className={cn('min-w-0 flex-1 truncate text-left text-sm', hecha && 'text-ink-faint line-through')}
                    >
                      {t.title}
                    </button>
                  </li>
                ) };
              }),
              ]
                .sort((x, y) => x.orden - y.orden)
                .map((x) => x.nodo)}
            </ul>
          </li>
          </ContextMenuTrigger>
          {menu}
          </ContextMenu>
        );
      })}
    </ol>
  );
}

// ─── Página ──────────────────────────────────────────────────────────────────

/** enTurnos (CV-06): en un negocio de turnos es la "Semana" de Turnos, no una sección aparte. */
export function AgendaPage({ enTurnos = false }: { enTurnos?: boolean } = {}) {
  const { role, accesos, me, veEquipo } = useWorkspace();
  const gestion = role === 'owner' || role === 'admin';
  const personas = useEquipo().length;
  // A1: "Mías" por defecto, como en Tareas; "Todo el equipo" con la misma regla
  const [equipoEntero, setEquipoEntero] = useState(false);
  const [tareaAbierta, setTareaAbierta] = useState<ApiTask | null>(null);
  const { tipo } = useTipoNegocio();
  const t = useTextos();
  const { hasAppointments } = useWorkspaceFeatures();
  const soloLectura = role === 'viewer';
  const esCompu = useEsCompu();
  const navegar = useNavigate();
  const [vista, setVista] = useState<'semana' | 'lista'>(() => {
    try {
      return localStorage.getItem(CLAVE_VISTA) === 'lista' ? 'lista' : 'semana';
    } catch {
      return 'semana';
    }
  });
  const [lunes, setLunes] = useState(() => lunesDe(new Date()));
  // En el celular, la semana se ve de a un día (hoy, si está en la semana; si no, el lunes)
  const [diaCel, setDiaCel] = useState<Date>(() => { const h = new Date(); h.setHours(0, 0, 0, 0); return h; });
  useEffect(() => {
    const h = new Date();
    h.setHours(0, 0, 0, 0);
    setDiaCel(h >= lunes && h < sumarDias(lunes, 7) ? h : lunes);
  }, [lunes]);
  const [eventos, setEventos] = useState<Evento[] | null>(null);
  const [todasLasTareas, setTodasLasTareas] = useState<ApiTask[]>([]);
  const [google, setGoogle] = useState<{
    conectado: boolean;
    email?: string;
  } | null>(null);
  const [nueva, setNueva] = useState<{ inicio: Date | null } | null>(null);
  const [abierta, setAbierta] = useState<ApiReunion | null>(null);
  const [irA, setIrA] = useState(false);
  const [sincronizando, setSincronizando] = useState(false);
  // A1: lugar elegido con el botón derecho (o tocando y manteniendo)
  const [lugar, setLugar] = useState<Lugar | null>(null);
  const [tareaEn, setTareaEn] = useState<Date | null>(null);
  const [turnoEn, setTurnoEn] = useState<Date | null>(null);
  const [cfgTurnos, setCfgTurnos] = useState<{ servicios: ServicioTurno[]; equipo: PersonaTurno[]; dia: { config: ConfigTurnos; feriados?: Feriado[] } } | null>(null);
  // CV-62: en la Semana de Turnos se elige a quién mirar (todos o una persona)
  const [persona, setPersona] = useState<string | null>(null);
  useEffect(() => {
    if (!enTurnos || cfgTurnos) return;
    turnosApi
      .config()
      .then((c) => setCfgTurnos({ servicios: c.servicios, equipo: c.equipo, dia: { config: c.config, feriados: c.feriados } }))
      .catch(() => {});
  }, [enTurnos, cfgTurnos]);
  const quienes = enTurnos ? (cfgTurnos?.equipo ?? []).filter((p) => p.active !== false) : [];
  // T3: en la Semana de Turnos, los días cerrados se dicen (no "Libre") y se ven solo las horas de atención
  const cerradoDe = enTurnos && cfgTurnos ? (d: Date) => {
    const e = estadoDelDia(cfgTurnos.dia, d);
    return e.abierto ? null : e.texto;
  } : undefined;
  const puede = queSePuedeAgregar({ role, accesos, daTurnos: hasAppointments });

  // La agenda existente también se puede elegir en teléfono.
  const verLista = vista === 'lista';
  // En lista: desde hoy (o el lunes elegido) y tres semanas
  const desde = verLista
    ? mismoDia(lunes, lunesDe(new Date()))
      ? new Date(new Date().setHours(0, 0, 0, 0))
      : lunes
    : lunes;
  const dias = verLista ? 21 : 7;

  useEffect(() => {
    document.title = tituloDePagina(enTurnos ? 'Semana' : 'Agenda');
    googleApi
      .status()
      .then((s) => setGoogle({ conectado: !!s.connected, email: s.email }))
      .catch(() => setGoogle({ conectado: false }));
  }, [enTurnos]);

  useEffect(() => {
    try {
      localStorage.setItem(CLAVE_VISTA, vista);
    } catch {
      /* sin almacenamiento */
    }
  }, [vista]);

  const cargar = useCallback(async () => {
    const hasta = sumarDias(desde, dias);
    const [rs, ts, turnos, gs, clases] = await Promise.all([
      reunionesApi
        .list({ desde: desde.toISOString(), hasta: hasta.toISOString() })
        .catch(() => []),
      tasksApi.list().catch(() => []),
      hasAppointments
        ? turnosApi
            .list({ desde: desde.toISOString(), hasta: hasta.toISOString() })
            .catch(() => [])
        : Promise.resolve([]),
      google?.conectado
        ? calendarApi
            .listEvents(desde.toISOString(), hasta.toISOString())
            .catch(() => [])
        : Promise.resolve([]),
      // C1: en clases, una caja por clase con su cupo (no cada alumno suelto)
      enTurnos && tipo === 'clases'
        ? turnosApi.clasesEntre(diaISOLocal(desde), dias).catch(() => null)
        : Promise.resolve(null),
    ]);
    const propias = new Set(rs.map((r) => r.google_event_id).filter(Boolean));
    setEventos([
      ...rs.map(deReunion),
      ...eventosDeTurnos(turnos, clases),
      ...gs
        .filter((g) => !propias.has(g.id))
        .map(deGoogle)
        .filter((x): x is Evento => !!x),
    ]);
    setTodasLasTareas(ts.filter((t) => t.due_date));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desde.getTime(), dias, hasAppointments, google?.conectado, enTurnos, tipo]);

  useEffect(() => {
    setEventos(null);
    cargar();
    // Menos consultas (05/10): con el tiempo real, esto es respaldo cada 4 vueltas (60 s)
    const toca = respaldo(4);
    const t = setInterval(() => document.visibilityState === 'visible' && toca() && cargar(), ACTUALIZAR_VIVO_MS);
    return () => clearInterval(t);
  }, [cargar]);
  // CV-30: lo que cambia se ve al instante (con el canal andando)
  useAlCambiar(['turnos', 'ventas', 'tareas'], () => cargar());

  // A1 y V5: las tareas que se ven (mías y de nadie, o todo el equipo); las
  // atrasadas de días anteriores van juntas en un renglón; el resto, en su día
  const hastaRango = sumarDias(desde, dias);
  const { tareas, atrasadas } = useMemo(() => {
    const r = repartirTareas(tareasVisibles(todasLasTareas, { yo: me?.id, equipoEntero }), new Date());
    const enRango = (t: ApiTask) => new Date(t.due_date!) >= desde && new Date(t.due_date!) < hastaRango;
    return { tareas: [...r.delDia, ...r.conHora].filter(enRango), atrasadas: r.atrasadas };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todasLasTareas, me?.id, equipoEntero, desde.getTime(), hastaRango.getTime()]);
  const tildable = (t: TareaAgenda) => !soloLectura && puedeTildar(t as ApiTask, { yo: me?.id, gestion });
  const reemplazarTarea = (n: ApiTask) => setTodasLasTareas((xs) => xs.map((x) => (x.id === n.id ? n : x)));
  const abrirTarea = (t: TareaAgenda) => {
    const completa = todasLasTareas.find((x) => x.id === t.id);
    if (completa && !soloLectura) setTareaAbierta(completa);
  };

  // CV-62: solo los turnos de la persona elegida (y lo que no es un turno, como las reuniones)
  const visibles = useMemo(
    () => (eventos && persona ? eventos.filter((e) => e.fuente !== 'turno' || e.persona?.id === persona) : eventos),
    [eventos, persona],
  );

  const hoyEnRango = useMemo(
    () => mismoDia(lunes, lunesDe(new Date())),
    [lunes],
  );

  const diasConAlgo = useMemo(
    () =>
      new Set([
        ...(eventos ?? []).map((e) => aTextoFecha(e.inicio)),
        ...tareas.map((x) => aTextoFecha(new Date(x.due_date!))),
      ]),
    [eventos, tareas],
  );

  async function sincronizarGoogle() {
    setSincronizando(true);
    try {
      const r = await reunionesApi.sincronizar();
      const partes = [
        r.subidas && `${r.subidas} ${r.subidas === 1 ? 'subida' : 'subidas'} a Google`,
        r.movidas && `${r.movidas} ${r.movidas === 1 ? 'movida' : 'movidas'}`,
        r.canceladas && `${r.canceladas} ${r.canceladas === 1 ? 'cancelada' : 'canceladas'} allá`,
      ].filter(Boolean);
      toast.success(partes.length ? `Listo: ${partes.join(', ')}.` : 'Todo al día con Google Calendar.');
      await cargar();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSincronizando(false);
    }
  }

  function abrirEvento(e: Evento) {
    if (e.reunion) setAbierta(e.reunion);
    else if (e.link?.startsWith('/')) navegar(e.link);
    else if (e.link) window.open(e.link, '_blank', 'noopener');
  }

  async function agregar(que: QueAgregar, inicio: Date) {
    if (que === 'reunion') setNueva({ inicio });
    else if (que === 'tarea') setTareaEn(inicio);
    else if (tipo === 'gastronomia') navegar(`/crm/turnos?dia=${diaISOLocal(inicio)}`);
    else {
      try {
        if (!cfgTurnos) {
          const c = await turnosApi.config();
          setCfgTurnos({ servicios: c.servicios, equipo: c.equipo, dia: { config: c.config, feriados: c.feriados } });
        }
        setTurnoEn(inicio);
      } catch (e) {
        toast.error((e as Error).message);
      }
    }
  }

  const menu = (
    <MenuLugar
      lugar={lugar}
      eventos={eventos ?? []}
      tareas={tareas}
      puede={puede}
      tipo={tipo}
      onEvento={abrirEvento}
      onTarea={abrirTarea}
      onAgregar={agregar}
    />
  );

  // A2: la casilla tilda con "Deshacer" (antes un toque la cerraba sin vuelta, aunque fuera de otro)
  function tildar(t: TareaAgenda) {
    if (!tildable(t)) return;
    tildarTarea(t, reemplazarTarea);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col lg:h-[calc(100dvh-var(--barra-soporte,0px)-var(--carteles-arriba,0px)-var(--marco))] lg:flex-none">
      <div className="container-fluid flex flex-wrap items-center gap-x-4 gap-y-3 py-3.5 lg:py-4">
        <h1 className="sr-only">{enTurnos ? 'Semana' : 'Agenda'}</h1>
        {/* CV-87 (10/10): en el celular, arriba moverse entre semanas y "+ Reunión"; abajo lo secundario, compacto */}
        <div className="order-2 flex items-center gap-2 lg:order-none">
          {enTurnos ? <Button variant="outline" asChild><Link to="/crm/turnos" data-volver-al-dia><CalendarClock /> Por día</Link></Button> : (
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="ghost" className="min-w-0 gap-2 px-2 text-ink-soft" aria-label={google?.conectado ? 'Google Calendar conectado. Ver sincronización' : 'Conectar Google Calendar'}>
                  <RefreshCw className={cn('size-4 shrink-0', sincronizando && 'animate-spin motion-reduce:animate-none')} />
                  <span className="truncate max-2xl:sr-only">Google Calendar</span>
                  <span className={cn('size-1.5 shrink-0 rounded-full', google?.conectado ? 'bg-verde' : 'bg-ink-faint')} aria-hidden />
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-[min(320px,calc(100vw-2rem))] space-y-3 p-4">
                <p className="text-sm font-semibold">Google Calendar</p>
                <p className="break-words text-2sm text-ink-soft">{google === null ? 'Consultando la conexión…' : google.conectado ? `Conectado${google.email ? ` como ${google.email}` : ''}.` : 'Conectalo para ver tus eventos y sincronizar las reuniones.'}</p>
                {google?.conectado ? <Button variant="outline" onClick={sincronizarGoogle} disabled={sincronizando} data-sincronizar-google><RefreshCw className={cn(sincronizando && 'animate-spin motion-reduce:animate-none')} />{sincronizando ? 'Sincronizando…' : 'Sincronizar ahora'}</Button> : <Button asChild variant="outline"><Link to="/crm/ajustes?seccion=conexiones&pestana=google">Conectar Google Calendar</Link></Button>}
              </PopoverContent>
            </Popover>
          )}
        </div>
        {/* 05/10: los días en que el agente puede ofrecer reuniones */}
        {!enTurnos && !soloLectura && <div className="order-2 lg:order-none"><BotonDiasReuniones /></div>}
        <div className="order-1 flex w-full items-center gap-1 lg:order-none lg:w-auto">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setLunes((l) => sumarDias(l, -7))}
            aria-label="Semana anterior"
          >
            <ChevronLeft />
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setLunes(lunesDe(new Date()))}
            disabled={hoyEnRango}
          >
            Hoy
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setLunes((l) => sumarDias(l, 7))}
            aria-label="Semana siguiente"
          >
            <ChevronRight />
          </Button>
          <Popover open={irA} onOpenChange={setIrA}>
            <PopoverTrigger asChild>
              {/* 12/10 (Maxi, celular): la fecha usa el lugar que queda y se corta con "…" (antes se metía debajo de "+ Reunión") */}
              <Button variant="ghost" className="ms-1 min-w-0 flex-1 justify-start px-2 text-sm text-ink max-sm:px-1 lg:flex-none" aria-label="Ir a otra fecha" data-ir-a-fecha>
                <span className="truncate">
                  {verLista
                    ? `Desde el ${desde.getDate()} de ${dfMes.format(desde)}`
                    : rango(lunes)}
                </span>
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-[296px] p-3">
              <Calendario
                valor={aTextoFecha(verLista ? desde : lunes)}
                conAlgo={diasConAlgo}
                onElegir={(f) => {
                  const d = deTextoFecha(f);
                  if (d) setLunes(lunesDe(d));
                  setIrA(false);
                }}
              />
            </PopoverContent>
          </Popover>
          {!soloLectura && <Button className="ms-1 shrink-0 max-sm:px-3.5 lg:hidden" onClick={() => (enTurnos ? agregar('turno', new Date()) : setNueva({ inicio: null }))}><Plus /> {enTurnos ? (tipo === 'clases' ? 'Anotar' : tipo === 'gastronomia' ? 'Reserva' : 'Turno') : mayuscula(t.reunion)}</Button>}
        </div>
        {ofrecerTodoElEquipo({ veEquipo, personas }) && (
          <button
            type="button"
            aria-pressed={equipoEntero}
            onClick={() => setEquipoEntero((v) => !v)}
            data-tareas-equipo
            className={cn(
              'order-2 inline-flex h-8 items-center rounded-full px-3 text-2sm font-medium transition-colors lg:order-none lg:h-7',
              equipoEntero ? 'pastilla-elegida' : 'bg-paper-2 text-ink-soft hover:text-ink',
            )}
            title="Ver también las tareas del resto del equipo"
          >
            Todo el equipo
          </button>
        )}
        <Segmentado
          className="order-2 max-lg:ms-auto lg:order-none"
          etiqueta="Vista"
          rol="tab"
          actual={vista}
          onCambio={setVista}
          opciones={[
            { id: 'semana', nombre: 'Semana', icono: CalendarDays },
            { id: 'lista', nombre: 'Lista', icono: List },
          ]}
        />
        {!soloLectura && (
          <Button
            className="hidden lg:inline-flex"
            onClick={() => (enTurnos ? agregar('turno', new Date()) : setNueva({ inicio: null }))}
            data-agregar-semana
          >
            <Plus /> {enTurnos ? (tipo === 'clases' ? 'Anotar' : tipo === 'gastronomia' ? 'Reserva' : 'Turno') : mayuscula(t.reunion)}
          </Button>
        )}
      </div>

      {/* CV-62: a quién mirar, cada persona con su color */}
      {quienes.length > 1 && (
        <div className="container-fluid -mt-1 flex flex-wrap items-center gap-1.5 pb-3" role="radiogroup" aria-label="Quién atiende" data-filtro-persona>
          <span className="me-1 text-2sm text-ink-soft">Quién atiende:</span>
          {[{ id: null as string | null, name: 'Todos', color: null as string | null }, ...quienes].map((p) => (
            <button
              key={p.id ?? 'todos'}
              type="button"
              role="radio"
              aria-checked={persona === p.id}
              onClick={() => setPersona(p.id)}
              className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-2sm font-medium transition-colors toque-44 lg:h-7',
                persona === p.id ? 'pastilla-elegida' : 'bg-paper-2 text-ink-soft hover:text-ink',
              )}
            >
              {p.color && <span className="size-2.5 rounded-full" style={{ background: p.color }} aria-hidden="true" />}
              {p.name}
            </button>
          ))}
        </div>
      )}

      <div
        className={cn(
          'container-fluid flex min-h-0 flex-1 flex-col pb-4',
          verLista && 'pb-8',
        )}
      >
        {/* V5: las atrasadas, juntas en un renglón (no repetidas en rojo por la semana) */}
        {eventos !== null && atrasadas.length > 0 && (
          <Link
            to="/crm/tareas?filtro=vencidas"
            className="mb-2 inline-flex items-center gap-1 self-start text-2sm font-medium text-rojo hover:underline"
            data-tareas-atrasadas
          >
            {atrasadas.length === 1 ? '1 tarea atrasada' : `${atrasadas.length} tareas atrasadas`}
            <ChevronRight className="size-4" />
          </Link>
        )}
        {enTurnos && tipo === 'gastronomia' ? (
          // M1: en un restaurante, la semana es la lista de reservas por día y servicio
          <SemanaMesas desde={verLista ? desde : lunes} dias={verLista ? dias : 7} />
        ) : eventos === null ? (
          <Skeleton className="h-[60vh] w-full rounded-xl" />
        ) : verLista ? (
          <ListaDias
            desde={desde}
            dias={dias}
            eventos={visibles ?? []}
            tareas={tareas}
            onEvento={abrirEvento}
            onTarea={abrirTarea}
            onTildar={tildar}
            tildable={tildable}
            menu={menu}
            onLugar={setLugar}
            diasLibres={puede.length ? 7 : 0}
            esCompu={esCompu}
            cerradoDe={cerradoDe}
          />
        ) : (
          <div className="flex h-[65dvh] min-h-0 flex-none flex-col gap-2 rounded-xl lg:h-auto lg:flex-1" data-agenda-existente>
            {/* Celular: los días de la semana arriba y uno por vez abajo (los siete juntos quedaban apretados) */}
            {!esCompu && (
              <div className="grid grid-cols-7 gap-1" role="tablist" aria-label="Día de la semana" data-dias-celular>
                {Array.from({ length: 7 }, (_, n) => sumarDias(lunes, n)).map((d) => {
                  const elegido = mismoDia(d, diaCel);
                  const hoy = mismoDia(d, new Date());
                  const cuantos = (visibles ?? []).filter((e) => mismoDia(e.inicio, d)).length;
                  return (
                    <button
                      key={d.toISOString()}
                      type="button"
                      role="tab"
                      aria-selected={elegido}
                      onClick={() => setDiaCel(d)}
                      className={cn('flex h-14 flex-col items-center justify-center rounded-xl text-2xs transition-colors', elegido ? 'bg-tinta text-panel' : hoy ? 'bg-caja-2 text-ink' : 'text-ink-soft')}
                    >
                      <span className="capitalize">{dfDia.format(d).replace('.', '')}</span>
                      <span className="text-base font-semibold tabular-nums">{d.getDate()}</span>
                      <span className={cn('size-1 rounded-full', cuantos ? (elegido ? 'bg-panel' : 'bg-ink-soft') : 'bg-transparent')} aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            )}
            <div className="flex min-h-0 flex-1 flex-col">
          <Semana
            soloDia={esCompu ? undefined : diaCel}
            lunes={lunes}
            eventos={visibles ?? []}
            tareas={tareas}
            onHueco={(d) => !soloLectura && (enTurnos ? agregar('turno', d) : setNueva({ inicio: d }))}
            onDia={enTurnos ? (d) => navegar(`/crm/turnos?dia=${diaISOLocal(d)}`) : undefined}
            onConfirmar={
              soloLectura
                ? undefined
                : async (e) => {
                    try {
                      await turnosApi.cambiar(e.id.slice(2), { estado: 'confirmed' });
                      toast.success('Turno confirmado');
                      void cargar();
                    } catch (err) {
                      toast.error((err as Error).message);
                    }
                  }
            }
            onEvento={abrirEvento}
            onTarea={abrirTarea}
            onTildar={tildar}
            tildable={tildable}
            menu={menu}
            onLugar={setLugar}
            cerradoDe={cerradoDe}
            horasVisibles={enTurnos && cfgTurnos ? rangoDeAtencion(cfgTurnos.dia.config.horarios, (visibles ?? []).filter((e) => e.inicio >= lunes && e.inicio < sumarDias(lunes, 7))) : undefined}
          />
            </div>
          </div>
        )}
        {puede.length > 0 && eventos !== null && !verLista && !(enTurnos && tipo === 'gastronomia') && (
          <p className="mt-2 text-2xs text-ink-soft">{!esCompu ? 'Tocá un día arriba para verlo. Tocá un horario para agregar ahí.' : enTurnos ? 'Tocá un hueco libre para agregar ahí, o usá el botón derecho para ver lo que hay.' : 'Botón derecho sobre un día y una hora para ver lo que hay y agregar ahí.'}</p>
        )}
      </div>

      <ReunionForm
        open={!!nueva}
        onOpenChange={(v) => !v && setNueva(null)}
        inicio={nueva?.inicio ?? null}
        elegirContacto
        onCreada={() => cargar()}
      />
      <NuevaTareaEn inicio={tareaEn} onCerrar={() => setTareaEn(null)} onCreada={() => cargar()} />
      {cfgTurnos && (
        <NuevoTurno
          open={!!turnoEn}
          onOpenChange={(v) => !v && setTurnoEn(null)}
          servicios={cfgTurnos.servicios}
          equipo={cfgTurnos.equipo}
          diaInicial={turnoEn ? diaISOLocal(turnoEn) : diaISOLocal(new Date())}
          horaPreferida={turnoEn ? horaTexto(turnoEn) : null}
          onCreado={() => cargar()}
        />
      )}
      <EditarTarea t={tareaAbierta} onCerrar={() => setTareaAbierta(null)} onGuardada={reemplazarTarea} />
      <ReunionSheet
        reunion={abierta}
        onCerrar={() => setAbierta(null)}
        onCambio={cargar}
        soloLectura={soloLectura}
      />
    </div>
  );
}
