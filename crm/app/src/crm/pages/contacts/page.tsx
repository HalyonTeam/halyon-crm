/**
 * Contactos (rediseño del 04/10, maqueta de Maxi): el título con "+ Contacto",
 * el buscador con dos filtros ("Todos" y "Todos los canales") y la tabla sin
 * caja: Nombre, Negocio, Canal (el logo), Último contacto y Responsable. En la
 * compu grande, la ficha del elegido va a la derecha; en el celular (o en una
 * pantalla chica), tocar un contacto abre su ficha.
 *
 * Menos consultas (0070): la lista llega de a 50 ("Mostrar más"), y la
 * búsqueda y los filtros se aplican en el servidor.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronDown, ChevronRight, Download, FileUp, MoreHorizontal, Plus, Search, Users, X } from '@/components/iconos';
import { ContactoForm } from '@/crm/components/contacto-form';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { useWorkspaceFeatures } from '@/crm/hooks/use-workspace-features';
import { Avatar } from '@/crm/layout/components/user-menu';
import { nombreCanal } from '@/crm/lib/canales';
import { mayuscula, useTerminology } from '@/crm/lib/terminology';
import { useTipoNegocio } from '@/crm/lib/turnos-tipo';
import { useEquipo } from '@/crm/pages/conversaciones/panel-lateral';
import { toast } from 'sonner';
import { contactsApi, type ApiContact, type FiltroContactos, type GrupoDuplicados } from '@/lib/crm-api';
import { descargar, escribirCsv } from '@/lib/csv';
import { cuando, diaRelativo, telefono } from '@/lib/formato';
import { tituloDePagina } from '@/lib/marca';
import { useMedia } from '@/lib/pantalla';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { LogoCanal } from '@/components/halyon/logos-canales';
import { Vacio } from '@/components/halyon/piezas';
import { DuplicadosDialog } from './duplicados-dialog';
import { FichaContacto, useFichaContacto } from './ficha-contacto';
import { ImportarDialog } from './importar-dialog';

type Filtro = FiltroContactos;

/**
 * T3 (Bloque 15): en un negocio de turnos no se habla de "oportunidad": se
 * filtra por quién tiene turno por venir y quién hace rato que no viene.
 */
export function filtroTurnos(c: Pick<ApiContact, 'turnos'>, filtro: Filtro, ahora = Date.now()): boolean {
  const t = c.turnos;
  if (filtro === 'proximo') return !!t?.proximo;
  if (filtro === 'hace_rato') return !t?.proximo && !!t?.ultima_visita && ahora - new Date(t.ultima_visita).getTime() > 60 * 86_400_000;
  return true;
}

/** V6: cómo se lo encuentra, aunque no tenga teléfono (Instagram, Facebook o el mail). */
export function comoContactarlo(c: Pick<ApiContact, 'phone' | 'instagram' | 'email' | 'source'>): string {
  if (c.phone) return telefono(c.phone);
  if (c.instagram) return `@${c.instagram.replace(/^@/, '')}`;
  if (c.email) return c.email;
  if (c.source === 'facebook' || c.source === 'messenger') return 'Por Facebook';
  if (c.source === 'instagram') return 'Por Instagram';
  return '';
}

const dfDiaMes = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'long' });

function oportunidadAbierta(c: ApiContact) {
  return (c.leads ?? []).find((l) => !l.cerrada_at) ?? null;
}

function exportar(contactos: ApiContact[]) {
  const filas = [
    ['Nombre', 'Negocio', 'WhatsApp', 'Mail', 'Instagram', 'Web', 'Rubro', 'Ciudad', 'Notas', 'Alta'],
    ...contactos.map((c) => [c.name, c.company, c.phone, c.email, c.instagram, c.website, c.rubro, c.ciudad, c.notes, c.created_at.slice(0, 10)]),
  ];
  descargar(`contactos-${new Date().toISOString().slice(0, 10)}.csv`, escribirCsv(filas));
}

/** Un filtro con la forma de un campo: "Todos ⌄". */
function Selector<T extends string>({ valor, opciones, onCambio, etiqueta, className }: { valor: T; opciones: readonly (readonly [T, string])[]; onCambio: (v: T) => void; etiqueta: string; className?: string }) {
  const actual = opciones.find(([v]) => v === valor)?.[1] ?? opciones[0]?.[1];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`${etiqueta}: ${actual}`}
        className={cn('inline-flex h-9 min-w-0 shrink-0 items-center gap-2 rounded-md border border-line bg-sheet ps-3 pe-2.5 text-sm transition-colors hover:border-line-strong data-[state=open]:border-line-strong lg:h-8', className)}
      >
        <span className={cn('truncate', valor !== opciones[0]?.[0] && 'font-medium')}>{actual}</span>
        <ChevronDown className="ms-auto size-4 shrink-0 text-ink-soft" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-[var(--radix-dropdown-menu-trigger-width)]">
        <DropdownMenuRadioGroup value={valor} onValueChange={(v) => onCambio(v as T)}>
          {opciones.map(([v, n]) => (
            <DropdownMenuRadioItem key={v} value={v}>
              {n}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** La ficha del contacto elegido, a la derecha de la lista (compu grande). */
function PanelFicha({ id, onCambioLista }: { id: string; onCambioLista: () => void }) {
  const { ficha, error, cargar } = useFichaContacto(id);
  const [editar, setEditar] = useState(false);
  return (
    <aside className="sticky top-[calc(var(--carteles-arriba,0px)+1rem)] max-h-[calc(100dvh-var(--carteles-arriba,0px)-2rem-var(--marco))] overflow-y-auto rounded-2xl border border-borde-suave bg-panel p-5 shadow-apoyado [scrollbar-width:thin]" aria-label="Ficha del contacto">
      {error ? (
        <Vacio compacto titulo="No pudimos abrir la ficha" texto={error} />
      ) : !ficha ? (
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-4">
            <Skeleton className="size-16 rounded-full" />
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className="h-6 w-40 rounded-md" />
              <Skeleton className="h-4 w-56 rounded-md" />
            </div>
          </div>
          <Skeleton className="h-40 rounded-xl" />
        </div>
      ) : (
        <>
          <FichaContacto ficha={ficha} variante="panel" onCambio={cargar} onEditar={() => setEditar(true)} />
          <ContactoForm
            open={editar}
            onOpenChange={setEditar}
            contacto={ficha.contact}
            onGuardado={() => {
              cargar();
              onCambioLista();
            }}
          />
        </>
      )}
    </aside>
  );
}

export default function ContactsPage() {
  const navigate = useNavigate();
  const term = useTerminology();
  const { permisos } = useWorkspace();
  const features = useWorkspaceFeatures();
  const soloTurnos = features.hasAppointments && !features.hasSales;
  const { textos: deTurnos } = useTipoNegocio();
  const equipo = useEquipo();
  // La ficha al costado, solo si entra (1280 px o más); si no, tocar abre la ficha entera
  const conPanel = useMedia('(min-width: 1280px)');
  const [params, setParams] = useSearchParams();
  const [contactos, setContactos] = useState<ApiContact[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  // La búsqueda va al servidor con una pausa corta, para no consultar en cada tecla
  const [qServidor, setQServidor] = useState('');
  // 10/10: "Ver todos" de "Hace rato que no vienen" llega con ?mostrar=hace_rato
  const [filtro, setFiltro] = useState<Filtro>(() => (params.get('mostrar') === 'hace_rato' ? 'hace_rato' : 'todos'));
  const [canal, setCanal] = useState('todos');
  const [rubro, setRubro] = useState('todos');
  // Cuántos hay con los filtros, en total y lo que llena los filtros (lo manda el servidor)
  const [total, setTotal] = useState(0);
  const [totalTodos, setTotalTodos] = useState(0);
  const [siguiente, setSiguiente] = useState<number | null>(null);
  const [rubros, setRubros] = useState<string[]>([]);
  const [canales, setCanales] = useState<string[]>([]);
  const [cargandoMas, setCargandoMas] = useState(false);
  const [nuevo, setNuevo] = useState(() => params.get('nuevo') === '1');
  // CV-145: el buscador lo abre con ?nuevo=1 aunque ya estés en Contactos
  useEffect(() => {
    if (params.get('nuevo') !== '1') return;
    setNuevo(true);
    const p = new URLSearchParams(params);
    p.delete('nuevo');
    setParams(p, { replace: true });
  }, [params, setParams]);
  const [importar, setImportar] = useState(false);
  const [duplicados, setDuplicados] = useState<GrupoDuplicados[]>([]);
  const [verDuplicados, setVerDuplicados] = useState(false);
  // El último pedido manda: una respuesta vieja (otra búsqueda) no pisa la nueva
  const pedido = useRef(0);
  const cargados = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => setQServidor(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);

  const filtros = useMemo(
    () => ({ q: qServidor, filtro, canal: canal === 'todos' ? null : canal, rubro: rubro === 'todos' ? null : rubro, conTurnos: soloTurnos }),
    [qServidor, filtro, canal, rubro, soloTurnos],
  );

  /** La primera página (o, al recargar, tantos como ya se veían). */
  const cargarLista = useCallback(
    async (cuantos = 50) => {
      const n = ++pedido.current;
      try {
        const r = await contactsApi.pagina({ ...filtros, limite: Math.min(500, Math.max(50, cuantos)) });
        if (n !== pedido.current) return;
        cargados.current = r.contacts.length;
        setContactos(r.contacts);
        setTotal(r.total);
        setSiguiente(r.siguiente);
        if (r.total_todos !== undefined) setTotalTodos(r.total_todos);
        if (r.rubros) setRubros([...r.rubros].sort((a, b) => a.localeCompare(b)));
        if (r.canales) setCanales(r.canales);
        setError(null);
      } catch (err) {
        if (n === pedido.current) setError((err as Error).message);
      }
    },
    [filtros],
  );
  const cargarDuplicados = useCallback(() => contactsApi.duplicados().then(setDuplicados).catch(() => {}), []);
  const cargar = useCallback(async () => {
    await Promise.all([cargarLista(cargados.current), cargarDuplicados()]);
  }, [cargarLista, cargarDuplicados]);

  useEffect(() => {
    cargarLista();
  }, [cargarLista]);
  useEffect(() => {
    cargarDuplicados();
  }, [cargarDuplicados]);
  useEffect(() => {
    document.title = tituloDePagina(`${term.contacts}`);
  }, [term.contacts]);

  async function cargarMas() {
    if (siguiente === null || cargandoMas) return;
    const n = pedido.current;
    setCargandoMas(true);
    try {
      const r = await contactsApi.pagina({ ...filtros, desde: siguiente });
      if (n !== pedido.current) return;
      setContactos((prev) => {
        const ya = new Set((prev ?? []).map((c) => c.id));
        const todos = [...(prev ?? []), ...r.contacts.filter((c) => !ya.has(c.id))];
        cargados.current = todos.length;
        return todos;
      });
      setTotal(r.total);
      setSiguiente(r.siguiente);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setCargandoMas(false);
    }
  }

  /** Exportar trae todos los de estos filtros (de a 500), no solo los que se ven. */
  async function exportarLista() {
    try {
      const todos: ApiContact[] = [];
      for (let desde = 0; ; ) {
        const r = await contactsApi.pagina({ ...filtros, exportar: true, limite: 500, desde });
        todos.push(...r.contacts);
        if (r.siguiente === null || todos.length >= 50_000) break;
        desde = r.siguiente;
      }
      exportar(todos);
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  const visibles = contactos ?? [];

  // El elegido (en la dirección, así se puede compartir): si no hay, el primero de la lista
  const elegido = params.get('contacto') ?? (conPanel ? (visibles[0]?.id ?? null) : null);
  function elegir(c: ApiContact) {
    if (!conPanel) return navigate(`/crm/contactos/${c.id}`);
    const p = new URLSearchParams(params);
    p.set('contacto', c.id);
    setParams(p, { replace: true });
  }

  const responsable = (c: ApiContact) => {
    const id = oportunidadAbierta(c)?.assigned_to ?? c.leads?.[0]?.assigned_to;
    const m = id ? equipo.find((x) => x.id === id) : null;
    return m ? (m.name || m.email).split(' ')[0] : null;
  };

  const opcionesFiltro = soloTurnos
    ? ([
        ['todos', 'Todos'],
        ['proximo', `Con ${deTurnos.uno} por venir`],
        // 14/10: no es la misma regla que la tarjeta de Turnos (que mira lo que suele tardar cada uno)
        ['hace_rato', 'Más de 2 meses sin venir'],
      ] as const)
    : ([
        ['todos', 'Todos'],
        ['con', `Con ${term.lead}`],
        ['sin', `Sin ${term.lead}`],
      ] as const);

  const lista = (
    <div className="flex min-w-0 flex-col gap-4">
      {duplicados.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-borde-suave bg-panel shadow-apoyado px-4 py-2.5">
          <p className="flex items-center gap-2 text-sm">
            <span className="size-2 rounded-full bg-ambar" aria-hidden="true" />
            {duplicados.length === 1 ? `Hay ${term.contacts.toLowerCase()} que parecen repetidos (mismo teléfono o mail).` : `Hay ${duplicados.length} grupos de ${term.contacts.toLowerCase()} que parecen repetidos.`}
          </p>
          <Button size="sm" variant="outline" onClick={() => setVerDuplicados(true)}>
            Revisar
          </Button>
        </div>
      )}

      {/* Buscar y los dos filtros */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Buscar {term.contacts.toLowerCase()}</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-faint" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={`Buscar ${term.contacts.toLowerCase()}…`}
            title="Por nombre, negocio, teléfono, mail o Instagram"
            className="h-9 w-full rounded-full border border-transparent bg-caja-2 transition-colors hover:bg-presionado/70 focus:bg-panel ps-9 pe-8 text-sm placeholder:text-ink-faint focus:border-borde-fuerte focus:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30 lg:h-8"
          />
          {q && (
            <button type="button" onClick={() => setQ('')} aria-label="Borrar búsqueda" className="absolute top-1/2 right-1.5 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-ink-soft hover:bg-paper-2">
              <X className="size-3.5" />
            </button>
          )}
        </label>
        {/* En el celular, los filtros en una fila que se desliza */}
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:overflow-visible sm:px-0 [&::-webkit-scrollbar]:hidden">
        <Selector etiqueta="Mostrar" valor={filtro} onCambio={setFiltro} opciones={opcionesFiltro} />
        {canales.length > 1 && (
          <Selector etiqueta="Canal" valor={canal} onCambio={setCanal} opciones={[['todos', 'Todos los canales'], ...canales.map((x) => [x, nombreCanal(x)] as const)]} />
        )}
        {rubros.length > 1 && <Selector etiqueta="Rubro" valor={rubro} onCambio={setRubro} opciones={[['todos', 'Todos los rubros'], ...rubros.map((r) => [r, r] as const)]} />}
        </div>
      </div>

      {error ? (
        <Vacio
          titulo={`No pudimos cargar los ${term.contacts.toLowerCase()}`}
          texto="Revisá tu conexión y probá de nuevo."
          accion={
            <Button variant="outline" onClick={cargar}>
              Reintentar
            </Button>
          }
        />
      ) : !contactos ? (
        <div className="flex flex-col gap-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-12 rounded-md" />
          ))}
        </div>
      ) : totalTodos === 0 ? (
        <Vacio
          icon={Users}
          titulo={`Todavía no hay ${term.contacts.toLowerCase()}`}
          texto="Cargá el primero a mano o traé tu lista desde un Excel. Los que escriban por WhatsApp se agregan solos."
          accion={
            <div className="flex gap-2">
              <Button onClick={() => setNuevo(true)}>
                <Plus /> {mayuscula(term.contact)}
              </Button>
              {permisos.importar && (
                <Button variant="outline" onClick={() => setImportar(true)}>
                  <FileUp /> Importar
                </Button>
              )}
            </div>
          }
        />
      ) : visibles.length === 0 ? (
        <Vacio titulo={`No hay ${term.contacts.toLowerCase()} con esos filtros`} texto="Probá con otra palabra o sacá los filtros." />
      ) : (
        <div>
          {/* Compu: la tabla en una caja redondeada, con el encabezado sobre gris (CV-110, tabla de Manus) */}
          <div className="hidden overflow-hidden rounded-xl border border-borde bg-panel md:block">
          <table className="w-full table-fixed">
            <colgroup>
              <col />
              <col className={soloTurnos ? 'w-40' : 'w-[22%]'} />
              <col className="w-16" />
              <col className="w-[19%]" />
              <col className="w-[15%]" />
            </colgroup>
            <thead>
              <tr className="h-10 bg-caja text-2sm text-tinta-3">
                <th className="px-3 py-2.5 text-start font-medium">Nombre</th>
                <th className="px-3 py-2.5 text-start font-medium">{soloTurnos ? 'Contacto' : 'Negocio'}</th>
                <th className="px-3 py-2.5 text-center font-medium">Canal</th>
                <th className="px-3 py-2.5 text-start font-medium">{soloTurnos ? `Próximo ${deTurnos.uno}` : 'Último contacto'}</th>
                <th className="px-3 py-2.5 text-start font-medium">{soloTurnos ? 'Última visita' : 'Responsable'}</th>
              </tr>
            </thead>
            <tbody>
              {visibles.map((c) => {
                const activo = conPanel && elegido === c.id;
                const quien = responsable(c);
                return (
                  <tr
                    key={c.id}
                    onClick={(e) => {
                      // Con Cmd o Ctrl, el nombre abre la ficha en otra pestaña
                      if (e.metaKey || e.ctrlKey) return;
                      elegir(c);
                    }}
                    aria-selected={activo || undefined}
                    className={cn('h-14 cursor-pointer border-t border-borde-suave transition-colors', activo ? 'bg-caja' : 'hover:bg-caja/60')}
                    data-fila-contacto={c.id}
                  >
                    <td className="px-3">
                      <a
                        href={`/crm/contactos/${c.id}`}
                        onClick={(e) => {
                          if (e.metaKey || e.ctrlKey) return;
                          e.preventDefault();
                        }}
                        className="flex min-w-0 items-center gap-3"
                      >
                        <Avatar nombre={c.name} className="size-8" />
                        <span className="truncate text-sm font-medium">{c.name}</span>
                      </a>
                    </td>
                    <td className="truncate px-3 text-sm text-ink-soft">{soloTurnos ? comoContactarlo(c) : c.company || '—'}</td>
                    <td className="px-3">
                      <span className="flex justify-center">{c.source && <LogoCanal canal={c.source} className="size-5" />}</span>
                    </td>
                    <td className="truncate px-3 text-sm text-ink-soft tabular-nums">
                      {soloTurnos ? (
                        c.turnos?.proximo ? (
                          <span className="first-letter:uppercase">{cuando(c.turnos.proximo)}</span>
                        ) : (
                          '—'
                        )
                      ) : (c.ultimo_contacto_at ?? c.last_contacted_at) ? (
                        dfDiaMes.format(new Date((c.ultimo_contacto_at ?? c.last_contacted_at)!))
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="truncate px-3 text-sm text-ink-soft">
                      {soloTurnos ? (c.turnos?.ultima_visita ? <span className="first-letter:uppercase">{diaRelativo(c.turnos.ultima_visita)}</span> : '—') : (quien ?? <span className="text-ink-faint">Sin asignar</span>)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>

          {/* Celular: la lista; tocar abre la ficha */}
          {/* Celular: los contactos en un panel blanco redondeado (Tours) */}
          <ul className="divide-y divide-borde-suave overflow-hidden rounded-2xl border border-borde-suave bg-panel shadow-apoyado md:hidden">
            {visibles.map((c) => (
              <li key={c.id}>
                <Link to={`/crm/contactos/${c.id}`} className="flex min-h-16 items-center gap-3 px-4 py-2.5 active:bg-paper-2" data-fila-contacto={c.id}>
                  <Avatar nombre={c.name} className="size-10" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-base font-medium">{c.name}</span>
                    <span className="block truncate text-2sm text-ink-soft">
                      {soloTurnos && c.turnos?.proximo ? <span className="first-letter:uppercase">Próximo: {cuando(c.turnos.proximo)}</span> : [c.company !== c.name ? c.company : null, comoContactarlo(c)].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  {c.source && <LogoCanal canal={c.source} className="size-5" />}
                  <ChevronRight className="size-4 shrink-0 text-ink-faint" />
                </Link>
              </li>
            ))}
          </ul>

          {siguiente !== null && (
            <div className="p-3 text-center">
              <Button variant="ghost" onClick={cargarMas} disabled={cargandoMas}>
                Mostrar más ({Math.max(0, total - visibles.length)})
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="container-fluid flex flex-col gap-5 pt-5 pb-8 lg:gap-6 lg:pt-8">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-5">
        <div className="min-w-0">
          <h1 className="sr-only">{term.contacts}</h1>
          <p className="text-sm text-ink-soft sm:text-base">
            {contactos === null ? 'Cargando…' : <><strong className="me-1 text-[2rem] leading-none font-semibold tracking-[-0.03em] text-ink tabular-nums">{totalTodos}</strong> {term.contacts.toLowerCase()}</>}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {/* Importar y exportar, si el dueño lo habilitó para el rol (P49) */}
          {permisos.importar && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Importar o exportar">
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem onSelect={() => setImportar(true)}>
                  <FileUp className="size-4" /> Importar desde Excel
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void exportarLista()} disabled={!visibles.length}>
                  <Download className="size-4" /> Exportar la lista
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Button onClick={() => setNuevo(true)}>
            <Plus /> {mayuscula(term.contact)}
          </Button>
        </div>
      </header>

      {conPanel && contactos && totalTodos > 0 ? (
        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_420px] 2xl:grid-cols-[minmax(0,1fr)_460px]">
          {lista}
          {elegido ? <PanelFicha id={elegido} onCambioLista={cargar} /> : <span />}
        </div>
      ) : (
        lista
      )}

      <ContactoForm open={nuevo} onOpenChange={setNuevo} onGuardado={(c) => navigate(conPanel ? `/crm/contactos?contacto=${c.id}` : `/crm/contactos/${c.id}`)} />
      <ImportarDialog open={importar} onOpenChange={setImportar} onListo={cargar} />
      <DuplicadosDialog
        open={verDuplicados}
        onOpenChange={setVerDuplicados}
        grupos={duplicados}
        onListo={async () => {
          await cargar();
        }}
      />
    </div>
  );
}
