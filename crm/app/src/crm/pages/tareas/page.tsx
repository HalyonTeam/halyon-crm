import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ElegirFechaHora } from '@/components/halyon/fecha';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { Avatar } from '@/crm/layout/components/user-menu';
import { refrescarAlertas } from '@/crm/lib/alertas-store';
import { ejemploTarea } from '@/crm/lib/pipo-rubro';
import { useTipoNegocio } from '@/crm/lib/turnos-tipo';
import { ofrecerTodoElEquipo, puedeTildar, tareasVisibles } from '@/crm/lib/tareas-visibles';
import { useEquipo } from '@/crm/pages/conversaciones/panel-lateral';
import {
  Check,
  CheckSquare,
  Clock,
  Flag,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
  X,
} from '@/components/iconos';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { tasksApi, type ApiTask } from '@/lib/crm-api';
import { cuando, diasDesdeHoy, hace, hora } from '@/lib/formato';
import { useEsCompu } from '@/lib/pantalla';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { Vacio } from '@/components/halyon/piezas';
import { Segmentado } from '@/components/halyon/pestanas';
import { tituloDePagina } from '@/lib/marca';
import { useAlCambiar } from '@/lib/tiempo-real';

// ─── Fechas rápidas ──────────────────────────────────────────────────────────

function a(dias: number, h = 10) {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  d.setHours(h, 0, 0, 0);
  return d;
}
function enUnRato() {
  const d = new Date();
  d.setMinutes(0, 0, 0);
  d.setHours(Math.min(d.getHours() + 2, 20));
  return d;
}
function viernes() {
  const hoy = new Date().getDay();
  const faltan = (5 - hoy + 7) % 7 || 7;
  return a(faltan);
}

const RAPIDAS: { id: string; nombre: string; fecha: () => Date | null }[] = [
  { id: 'hoy', nombre: 'Hoy', fecha: enUnRato },
  { id: 'manana', nombre: 'Mañana', fecha: () => a(1) },
  { id: 'viernes', nombre: 'El viernes', fecha: viernes },
  { id: 'semana', nombre: 'En una semana', fecha: () => a(7) },
  { id: 'sin', nombre: 'Sin fecha', fecha: () => null },
];

const p2 = (n: number) => String(n).padStart(2, '0');
const aInput = (d: Date) =>
  `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}`;

// ─── Grupos ──────────────────────────────────────────────────────────────────

type Grupo = 'atrasadas' | 'hoy' | 'manana' | 'semana' | 'despues' | 'sin';
const GRUPOS: { id: Grupo; nombre: string }[] = [
  { id: 'atrasadas', nombre: 'Atrasadas' },
  { id: 'hoy', nombre: 'Hoy' },
  { id: 'manana', nombre: 'Mañana' },
  { id: 'semana', nombre: 'Esta semana' },
  { id: 'despues', nombre: 'Más adelante' },
  { id: 'sin', nombre: 'Sin fecha' },
];

function grupoDe(t: ApiTask): Grupo {
  if (!t.due_date) return 'sin';
  const d = new Date(t.due_date);
  if (d.getTime() < Date.now()) return 'atrasadas';
  const n = diasDesdeHoy(d);
  if (n <= 0) return 'hoy';
  if (n === 1) return 'manana';
  if (n < 7) return 'semana';
  return 'despues';
}

// ─── Agregar rápido ──────────────────────────────────────────────────────────

function AgregarRapido({ onCreada }: { onCreada: (t: ApiTask) => void }) {
  const { me, workspace } = useWorkspace();
  const { tipo } = useTipoNegocio();
  // A7: el ejemplo es del rubro (a una peluquería no se le habla de webs)
  const ejemplo = ejemploTarea({ plantillas: workspace?.plantillas, tipo });
  const esCompu = useEsCompu();
  const [titulo, setTitulo] = useState('');
  const [cuandoId, setCuandoId] = useState('hoy');
  const [guardando, setGuardando] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function crear(e: React.FormEvent) {
    e.preventDefault();
    if (!titulo.trim() || guardando) return;
    setGuardando(true);
    try {
      const f = RAPIDAS.find((r) => r.id === cuandoId)!.fecha();
      const t = await tasksApi.create({
        title: titulo.trim(),
        due_date: f ? f.toISOString() : null,
        status: 'pendiente',
        priority: 'media',
        assigned_to: me?.id ?? null,
      });
      onCreada(t);
      setTitulo('');
      refrescarAlertas();
      input.current?.focus();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <form
      onSubmit={crear}
      className="flex flex-col gap-2.5 rounded-2xl border border-borde-suave bg-panel shadow-apoyado p-4 focus-within:border-line-strong sm:p-5"
    >
      <div className="flex items-center gap-2">
        <Plus className="ms-1 size-4 shrink-0 text-ink-faint" />
        <input
          ref={input}
          value={titulo}
          onChange={(e) => setTitulo(e.target.value)}
          placeholder={esCompu ? `Agregá una tarea. Ej: ${ejemplo}` : 'Agregá una tarea'}
          aria-label="Nueva tarea"
          className="h-9 min-w-0 flex-1 bg-transparent text-base placeholder:text-ink-faint focus:outline-none"
        />
        <Button
          type="submit"
          disabled={!titulo.trim() || guardando}
          className="shrink-0"
        >
          Agregar
        </Button>
      </div>
      <div
        className="flex flex-wrap gap-1.5 ps-8"
        role="group"
        aria-label="Para cuándo"
      >
        {RAPIDAS.map((r) => (
          <button
            key={r.id}
            type="button"
            aria-pressed={cuandoId === r.id}
            onClick={() => setCuandoId(r.id)}
            className={cn(
              'inline-flex h-8 items-center rounded-full px-3 text-2sm font-medium transition-colors lg:h-7',
              cuandoId === r.id
                ? 'pastilla-elegida'
                : 'bg-paper-2 text-ink-soft hover:text-ink',
            )}
          >
            {r.nombre}
          </button>
        ))}
      </div>
    </form>
  );
}

// ─── Fila ────────────────────────────────────────────────────────────────────

function Fila({
  t,
  verResponsable,
  soloLectura,
  onCambio,
  onEditar,
  onBorrada,
}: {
  t: ApiTask;
  verResponsable: boolean;
  soloLectura: boolean;
  onCambio: (t: ApiTask) => void;
  onEditar: (t: ApiTask) => void;
  onBorrada: (id: string) => void;
}) {
  const equipo = useEquipo();
  const { role, me } = useWorkspace();
  const hecha = t.status === 'hecho';
  // A2: la de otra persona la tilda (o la borra) su responsable o quien administra
  const ajena = !puedeTildar(t, { yo: me?.id, gestion: role === 'owner' || role === 'admin' });
  const atrasada =
    !hecha && !!t.due_date && new Date(t.due_date).getTime() < Date.now();
  const resp = equipo.find((m) => m.id === t.assigned_to);

  async function cambiar(
    c: Parameters<typeof tasksApi.update>[1],
    aviso?: string,
    deshacer?: Parameters<typeof tasksApi.update>[1],
  ) {
    try {
      const n = await tasksApi.update(t.id, c);
      onCambio(n);
      refrescarAlertas();
      if (aviso)
        toast.success(
          aviso,
          deshacer
            ? {
                action: {
                  label: 'Deshacer',
                  onClick: async () =>
                    onCambio(await tasksApi.update(t.id, deshacer)),
                },
              }
            : undefined,
        );
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <li
      className={cn(
        'group flex items-start gap-3 px-4 py-3 transition-colors hover:bg-paper-2/60',
        hecha && 'opacity-60',
      )}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={hecha}
        aria-label={`${hecha ? 'Volver a pendiente' : 'Marcar como hecha'}: ${t.title}`}
        title={ajena ? 'Es de otra persona: la marca hecha ella o quien administra' : undefined}
        disabled={soloLectura || ajena}
        onClick={() =>
          cambiar(
            hecha ? { status: 'pendiente' } : { status: 'hecho' },
            hecha ? 'Tarea pendiente otra vez' : 'Tarea hecha',
            hecha ? undefined : { status: 'pendiente' },
          )
        }
        className={cn(
          'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md border transition-colors',
          hecha
            ? 'border-verde bg-verde text-white'
            : 'border-line-strong hover:border-ink',
          ajena && 'cursor-not-allowed border-dashed opacity-60 hover:border-line-strong',
        )}
      >
        {hecha && <Check className="size-3.5" strokeWidth={3} />}
      </button>
      <button
        type="button"
        onClick={() => !soloLectura && onEditar(t)}
        className="flex min-w-0 flex-1 flex-col text-left"
      >
        <span
          className={cn('text-sm leading-snug', hecha && 'line-through')}
        >
          {t.priority === 'alta' && !hecha && (
            <Flag
              className="me-1.5 inline size-3.5 -translate-y-px text-rojo"
              aria-label="Importante"
            />
          )}
          {t.title}
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-2xs text-ink-soft">
          {hecha && t.completed_at ? (
            <span>Hecha {hace(t.completed_at)}</span>
          ) : (
            t.due_date && (
              <span className={cn(atrasada && 'font-semibold text-rojo')}>
                {atrasada
                  ? `Venció ${cuando(t.due_date)}`
                  : diasDesdeHoy(t.due_date) === 0
                    ? `Hoy ${hora(t.due_date)}`
                    : cuando(t.due_date)}
              </span>
            )
          )}
          {t.contact && (
            <Link
              to={`/crm/contactos/${t.contact.id}`}
              onClick={(e) => e.stopPropagation()}
              className="hover:text-ink hover:underline"
            >
              {t.contact.name}
            </Link>
          )}
          {t.lead && (
            <Link
              to={`/crm/embudo?oportunidad=${t.lead.id}`}
              onClick={(e) => e.stopPropagation()}
              className="hover:text-ink hover:underline"
            >
              {t.lead.title}
            </Link>
          )}
          {t.description && (
            <span className="max-w-[40ch] truncate">{t.description}</span>
          )}
        </span>
      </button>
      {verResponsable && resp && (
        <Avatar
          nombre={resp.name || resp.email}
          className="mt-0.5 size-6 text-2xs"
        />
      )}
      {!soloLectura && (
        <div className="flex shrink-0 items-center gap-0.5 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100">
          {!hecha && (
            <Button
              variant="ghost"
              size="icon"
              className="size-8"
              aria-label="Pasar a mañana"
              title="Pasar a mañana"
              onClick={() => {
                const antes = t.due_date;
                // Mañana a la misma hora (o a las 10 si no tenía)
                const base = t.due_date ? new Date(t.due_date) : null;
                const nueva = a(1, base?.getHours() || 10);
                if (base) nueva.setMinutes(base.getMinutes());
                cambiar({ due_date: nueva.toISOString() }, 'Pasó para mañana', {
                  due_date: antes,
                });
              }}
            >
              <Clock className="size-4" />
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-8"
                aria-label="Más opciones"
              >
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => onEditar(t)}>
                <Pencil /> Editar
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() =>
                  cambiar({
                    priority: t.priority === 'alta' ? 'media' : 'alta',
                  })
                }
              >
                <Flag />{' '}
                {t.priority === 'alta'
                  ? 'Sacar de importantes'
                  : 'Marcar como importante'}
              </DropdownMenuItem>
              {!ajena && <DropdownMenuSeparator />}
              {!ajena && (
              <DropdownMenuItem
                className="text-rojo"
                onClick={async () => {
                  try {
                    await tasksApi.delete(t.id);
                    onBorrada(t.id);
                    refrescarAlertas();
                    toast.success('Tarea borrada');
                  } catch (e) {
                    toast.error((e as Error).message);
                  }
                }}
              >
                <Trash2 /> Borrar
              </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
    </li>
  );
}

// ─── Editar ──────────────────────────────────────────────────────────────────

export function Editar({
  t,
  onCerrar,
  onGuardada,
}: {
  t: ApiTask | null;
  onCerrar: () => void;
  onGuardada: (t: ApiTask) => void;
}) {
  const equipo = useEquipo();
  const [titulo, setTitulo] = useState('');
  const [desc, setDesc] = useState('');
  const [fecha, setFecha] = useState('');
  const [resp, setResp] = useState('');
  const [importante, setImportante] = useState(false);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (!t) return;
    setTitulo(t.title);
    setDesc(t.description ?? '');
    setFecha(t.due_date ? aInput(new Date(t.due_date)) : '');
    setResp(t.assigned_to ?? '');
    setImportante(t.priority === 'alta');
  }, [t]);

  if (!t) return null;
  return (
    <Sheet open onOpenChange={(v) => !v && onCerrar()}>
      <SheetContent
        side="right"
        close={false}
        className="w-full gap-0 overflow-y-auto p-0 sm:max-w-[440px]"
      >
        <SheetTitle className="sr-only">Editar tarea</SheetTitle>
        <form
          className="flex flex-col gap-4 p-5 sm:p-6"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!titulo.trim()) return;
            setGuardando(true);
            try {
              const n = await tasksApi.update(t.id, {
                title: titulo.trim(),
                description: desc.trim() || null,
                due_date: fecha ? new Date(fecha).toISOString() : null,
                assigned_to: resp || null,
                priority: importante ? 'alta' : 'media',
              });
              onGuardada(n);
              refrescarAlertas();
              toast.success('Tarea guardada');
              onCerrar();
            } catch (err) {
              toast.error((err as Error).message);
            } finally {
              setGuardando(false);
            }
          }}
        >
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Tarea</h2>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onCerrar}
              aria-label="Cerrar"
            >
              <X />
            </Button>
          </div>
          <label className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">Qué hay que hacer</span>
            <Input
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              autoFocus
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">Detalle (opcional)</span>
            <Textarea
              rows={3}
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
            />
          </label>
          <div className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">Para cuándo</span>
            <div className="flex flex-wrap gap-1.5">
              {RAPIDAS.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    const f = r.fecha();
                    setFecha(f ? aInput(f) : '');
                  }}
                  className="inline-flex h-8 items-center rounded-full bg-paper-2 px-3 text-2sm font-medium text-ink-soft hover:text-ink lg:h-7"
                >
                  {r.nombre}
                </button>
              ))}
            </div>
            <ElegirFechaHora value={fecha} onChange={setFecha} borrable aria-label="Fecha y hora" />
            <p className="text-2xs text-ink-soft">
              Te avisamos en la campana un rato antes.
            </p>
          </div>
          <label className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">Quién la hace</span>
            <select
              value={resp}
              onChange={(e) => setResp(e.target.value)}
              className="h-9 rounded-md border border-input bg-sheet px-2 text-sm lg:h-8"
            >
              <option value="">Nadie en particular</option>
              {equipo.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name || m.email}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2.5 text-sm">
            <input
              type="checkbox"
              checked={importante}
              onChange={(e) => setImportante(e.target.checked)}
              className="size-4 accent-[var(--ink)]"
            />
            Es importante
          </label>
          {(t.contact || t.lead) && (
            <p className="text-2sm text-ink-soft">
              De{' '}
              {t.contact && (
                <Link
                  to={`/crm/contactos/${t.contact.id}`}
                  className="underline"
                >
                  {t.contact.name}
                </Link>
              )}
              {t.contact && t.lead && ' · '}
              {t.lead && (
                <Link
                  to={`/crm/embudo?oportunidad=${t.lead.id}`}
                  className="underline"
                >
                  {t.lead.title}
                </Link>
              )}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit" disabled={guardando || !titulo.trim()}>
              {guardando ? 'Guardando…' : 'Guardar'}
            </Button>
            <Button type="button" variant="ghost" onClick={onCerrar}>
              Cancelar
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}

// ─── Página ──────────────────────────────────────────────────────────────────

export function TareasPage() {
  const { role, me, veEquipo } = useWorkspace();
  const soloLectura = role === 'viewer';
  const personas = useEquipo().length;
  const [params, setParams] = useSearchParams();
  const filtroUrl = params.get('filtro'); // vencidas | hoy (desde la campana)
  // Tanda 16: ?tarea=<id> (desde el aviso "te asignó la tarea…" o desde Hoy) la abre
  const tareaUrl = params.get('tarea');
  const [vista, setVista] = useState<'pendientes' | 'hechas'>('pendientes');
  // 14/10: desde Hoy con "Todo el equipo" (?equipo=1), para que el número coincida con la lista
  const [equipoEntero, setEquipoEntero] = useState(() => params.get('equipo') === '1');
  const [tareas, setTareas] = useState<ApiTask[] | null>(null);
  const [editando, setEditando] = useState<ApiTask | null>(null);

  const cargar = useCallback(async () => {
    try {
      const l =
        vista === 'pendientes'
          ? await tasksApi.list({ abiertas: true })
          : await tasksApi.list({
              hechas_desde: new Date(
                Date.now() - 30 * 86_400_000,
              ).toISOString(),
            });
      setTareas(l);
    } catch (e) {
      toast.error((e as Error).message);
      setTareas((x) => x ?? []);
    }
  }, [vista]);

  useEffect(() => {
    document.title = tituloDePagina('Tareas');
    setTareas(null);
    cargar();
    const t = setInterval(
      () => document.visibilityState === 'visible' && cargar(),
      60_000,
    );
    return () => clearInterval(t);
  }, [cargar]);
  // CV-30: lo que cambia se ve al instante (con el canal andando)
  useAlCambiar(['tareas'], () => cargar());

  // Tanda 16: la tarea del link se abre una vez que llegó la lista (y el link se limpia, así no se vuelve a abrir)
  useEffect(() => {
    if (!tareaUrl || !tareas) return;
    const t = tareas.find((x) => x.id === tareaUrl);
    if (t) setEditando(t);
    else toast.info('Esa tarea ya no está pendiente o no la podés ver.');
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        n.delete('tarea');
        return n;
      },
      { replace: true },
    );
  }, [tareaUrl, tareas, setParams]);

  // A1: la misma regla que la Agenda, el número rojo y la campana
  const visibles = useMemo(
    () => tareasVisibles(tareas ?? [], { yo: me?.id, equipoEntero }),
    [tareas, equipoEntero, me],
  );
  const grupos = useMemo(() => {
    const m = new Map<Grupo, ApiTask[]>();
    for (const t of visibles.filter((x) => x.status !== 'hecho')) {
      const g = grupoDe(t);
      if (!m.has(g)) m.set(g, []);
      m.get(g)!.push(t);
    }
    return GRUPOS.map((g) => ({ ...g, tareas: m.get(g.id) ?? [] })).filter(
      (g) => g.tareas.length,
    );
  }, [visibles]);
  const atrasadas =
    grupos.find((g) => g.id === 'atrasadas')?.tareas.length ?? 0;
  const paraHoy = grupos.find((g) => g.id === 'hoy')?.tareas.length ?? 0;

  function reemplazar(t: ApiTask) {
    setTareas((xs) => {
      if (!xs) return xs;
      const sigue =
        vista === 'pendientes' ? t.status !== 'hecho' : t.status === 'hecho';
      // Al tildar, queda un momento en la lista (tachada) y después se va
      if (!sigue)
        setTimeout(
          () =>
            setTareas(
              (ys) =>
                ys?.filter(
                  (y) =>
                    y.id !== t.id ||
                    (vista === 'pendientes'
                      ? y.status !== 'hecho'
                      : y.status === 'hecho'),
                ) ?? ys,
            ),
          900,
        );
      return xs.map((x) => (x.id === t.id ? t : x));
    });
  }

  return (
    <div className="container-fluid flex max-w-[920px] flex-col gap-5 pt-6 pb-12 lg:pt-10">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-5">
        <div>
          <h1 className="sr-only">
            Tareas
          </h1>
          <p className="text-xl font-medium leading-snug tracking-[-0.02em] text-ink">
            {tareas === null
              ? ' '
              : vista === 'hechas'
                ? 'Las que se hicieron en los últimos 30 días.'
                : atrasadas || paraHoy
                  ? [
                      atrasadas
                        ? `${atrasadas === 1 ? 'Una atrasada' : `${atrasadas} atrasadas`}`
                        : '',
                      paraHoy
                        ? `${paraHoy === 1 ? 'una para hoy' : `${paraHoy} para hoy`}`
                        : '',
                    ]
                      .filter(Boolean)
                      .join(' y ')
                      .replace(/^./, (c) => c.toUpperCase()) + '.'
                  : 'Nada atrasado ni para hoy.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {ofrecerTodoElEquipo({ veEquipo, personas }) && (
            <button
              type="button"
              aria-pressed={equipoEntero}
              onClick={() => setEquipoEntero((v) => !v)}
              className={cn(
                'inline-flex h-8 items-center rounded-full px-3 text-2sm font-medium transition-colors lg:h-7',
                equipoEntero
                  ? 'pastilla-elegida'
                  : 'bg-paper-2 text-ink-soft hover:text-ink',
              )}
            >
              Todo el equipo
            </button>
          )}
          <Segmentado
            etiqueta="Qué tareas ver"
            rol="tab"
            actual={vista}
            onCambio={setVista}
            opciones={[
              { id: 'pendientes', nombre: 'Para hacer' },
              { id: 'hechas', nombre: 'Hechas' },
            ]}
          />
        </div>
      </header>

      {!soloLectura && vista === 'pendientes' && (
        <AgregarRapido
          onCreada={(t) => setTareas((xs) => [...(xs ?? []), t])}
        />
      )}

      {tareas === null ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-12 w-full rounded-xl" />
          <Skeleton className="h-12 w-full rounded-xl" />
          <Skeleton className="h-12 w-full rounded-xl" />
        </div>
      ) : vista === 'hechas' ? (
        visibles.length ? (
          <ul className="divide-y divide-line-soft overflow-hidden rounded-2xl border border-borde-suave bg-panel shadow-apoyado">
            {visibles
              .sort(
                (x, y) =>
                  new Date(y.completed_at ?? 0).getTime() -
                  new Date(x.completed_at ?? 0).getTime(),
              )
              .map((t) => (
                <Fila
                  key={t.id}
                  t={t}
                  verResponsable={equipoEntero}
                  soloLectura={soloLectura}
                  onCambio={reemplazar}
                  onEditar={setEditando}
                  onBorrada={(id) =>
                    setTareas((xs) => xs?.filter((x) => x.id !== id) ?? xs)
                  }
                />
              ))}
          </ul>
        ) : (
          <Vacio
            icon={CheckSquare}
            titulo="Todavía no hay tareas hechas este mes"
          />
        )
      ) : grupos.length ? (
        <div className="flex flex-col gap-6">
          {grupos.map((g) => (
            <section
              key={g.id}
              aria-label={g.nombre}
              className={cn(
                filtroUrl === 'vencidas' &&
                  g.id !== 'atrasadas' &&
                  'opacity-50',
                filtroUrl === 'hoy' && g.id !== 'hoy' && 'opacity-50',
              )}
            >
              <h2
                className={cn(
                  'mb-2 flex items-center gap-2 text-lg font-semibold',
                  g.id === 'atrasadas' && 'text-rojo',
                )}
              >
                {g.nombre}
                <span className="text-2sm font-medium text-ink-soft tabular-nums">
                  {g.tareas.length}
                </span>
              </h2>
              <ul className="divide-y divide-line-soft overflow-hidden rounded-2xl border border-borde-suave bg-panel shadow-apoyado">
                {g.tareas.map((t) => (
                  <Fila
                    key={t.id}
                    t={t}
                    verResponsable={equipoEntero}
                    soloLectura={soloLectura}
                    onCambio={reemplazar}
                    onEditar={setEditando}
                    onBorrada={(id) =>
                      setTareas((xs) => xs?.filter((x) => x.id !== id) ?? xs)
                    }
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <Vacio
          icon={CheckSquare}
          titulo="No tenés tareas pendientes"
          texto="Anotá acá lo que tenés que hacer y para cuándo. Las que crees desde una charla o una oportunidad también aparecen."
        />
      )}

      <Editar
        t={editando}
        onCerrar={() => setEditando(null)}
        onGuardada={reemplazar}
      />
    </div>
  );
}
