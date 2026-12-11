/**
 * Proyectos de un negocio que vende (rediseño del 04/10, maqueta de Maxi):
 * "En curso / Terminados", una tabla (Proyecto, Cliente, Etapa, Entrega,
 * Entregables, Cobrado, Falta cobrar) con los totales al pie y, en la compu
 * grande, el panel del elegido a la derecha: el avance con los entregables
 * para tildar, el link para el cliente, "Abrir ficha" y la información
 * general. En el celular, cada proyecto es una tarjeta que se despliega.
 * (La inmobiliaria sigue con su cartera: ver Propiedades.)
 */
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowRight, Check, ChevronDown, Copy, ExternalLink, MoreHorizontal, MoreVertical, Search, X } from '@/components/iconos';
import { toast } from 'sonner';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { avance, etapaProyecto } from '@/crm/lib/proyectos';
import { useTextos } from '@/crm/lib/rubro';
import { projectsApi, type ApiProject, type EtapaProyecto, type MiembroCorto } from '@/lib/crm-api';
import { diaLargo, monto, plural } from '@/lib/formato';
import { useMedia } from '@/lib/pantalla';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Segmentado } from '@/components/halyon/pestanas';
import { Vacio } from '@/components/halyon/piezas';

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];
/** "9 de oct" */
function fechaCorta(d: string) {
  const [, m, dia] = d.split('-').map(Number);
  return `${dia} de ${MESES[m - 1]}`;
}

function atrasado(p: ApiProject, e: EtapaProyecto) {
  return e.tipo === 'activa' && !!p.delivery_date && new Date(`${p.delivery_date}T23:59:59`) < new Date();
}

const falta = (p: ApiProject) => (p.monto != null ? Math.max(0, Number(p.monto) - Number(p.cobrado)) : null);
const linkDe = (p: ApiProject) => (p.share_enabled && p.share_token ? `${window.location.origin}/p/${p.share_token}` : null);
const clienteDe = (p: ApiProject) => p.client_name || p.contact?.company || p.contact?.name || '';

/** La etapa en una pastilla suave: la primera gris, la última antes de terminar ámbar, las del medio verdes. */
function PastillaEtapa({ p, etapas }: { p: ApiProject; etapas: EtapaProyecto[] }) {
  const e = etapaProyecto(p.stage, etapas);
  const activas = etapas.filter((x) => x.tipo === 'activa');
  const i = activas.findIndex((x) => x.id === e.id);
  const tono =
    e.tipo === 'terminada' ? 'bg-verde text-white' : i <= 0 ? 'bg-paper-3 text-ink-soft' : i === activas.length - 1 ? 'bg-ambar-bg text-ambar' : 'bg-verde-bg text-verde';
  return <span className={cn('inline-flex h-6 items-center rounded-md px-2 text-2sm font-medium whitespace-nowrap', tono)}>{e.nombre}</span>;
}

function Avance({ p, onCambio, soloLectura }: { p: ApiProject; onCambio: (p: ApiProject) => void; soloLectura: boolean }) {
  const pct = avance(p.entregables);
  const hechos = p.entregables.filter((e) => e.hecho).length;
  async function tildar(id: string) {
    const nuevos = p.entregables.map((x) => (x.id === id ? { ...x, hecho: !x.hecho } : x));
    onCambio({ ...p, entregables: nuevos });
    try {
      onCambio(await projectsApi.update(p.id, { entregables: nuevos }));
    } catch (err) {
      onCambio(p);
      toast.error((err as Error).message);
    }
  }
  if (!p.entregables.length) return <p className="text-2sm text-ink-soft">Todavía no tiene entregables. Cargalos en la ficha: el cliente los ve en su link.</p>;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-end justify-between gap-3">
        <p className="text-sm text-ink-soft">
          {hechos} de {p.entregables.length} entregables completados
        </p>
        <span className="text-lg font-semibold tabular-nums">{pct}%</span>
      </div>
      <div className="h-2.5 overflow-hidden rounded-full bg-paper-3/70" aria-hidden="true">
        <div className="h-full rounded-full bg-verde transition-[width] duration-300" style={{ width: `${pct}%` }} />
      </div>
      <ul className="flex flex-col gap-2.5 pt-1">
        {p.entregables.map((e) => (
          <li key={e.id} className="flex items-center gap-3">
            <button
              type="button"
              role="checkbox"
              aria-checked={e.hecho}
              disabled={soloLectura}
              onClick={() => tildar(e.id)}
              aria-label={`${e.hecho ? 'Desmarcar' : 'Marcar'}: ${e.texto}`}
              className={cn(
                'flex size-5 shrink-0 items-center justify-center rounded-full border transition-colors active:scale-[0.94]',
                e.hecho ? 'border-verde bg-verde text-white' : 'border-line-strong bg-sheet hover:border-ink',
              )}
            >
              {e.hecho && <Check className="size-3" strokeWidth={3} />}
            </button>
            <span className="text-sm">{e.texto}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function CopiarLink({ p, onCambio, soloLectura, ancho = false }: { p: ApiProject; onCambio: (p: ApiProject) => void; soloLectura: boolean; ancho?: boolean }) {
  const link = linkDe(p);
  async function armar(): Promise<string> {
    let l = link;
    if (!l) {
      const r = await projectsApi.enableShare(p.id);
      onCambio({ ...p, share_enabled: r.share_enabled, share_token: r.share_token });
      l = `${window.location.origin}/p/${r.share_token}`;
    }
    // CV-165: con su código, para que en la ficha se vea cuándo lo abrió el cliente
    const e = await projectsApi.envio(p.id).catch(() => null);
    return e?.codigo ? `${l}?e=${e.codigo}` : l;
  }
  async function copiar() {
    if (!link && soloLectura) return;
    try {
      // Con ClipboardItem el navegador (Safari) acepta copiar algo que todavía se está armando
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ 'text/plain': armar().then((t) => new Blob([t], { type: 'text/plain' })) })]);
      } else {
        await navigator.clipboard.writeText(await armar());
      }
      toast.success('Link copiado');
    } catch (err) {
      toast.error((err as Error).message || 'No se pudo copiar');
    }
  }
  return (
    <Button variant="outline" onClick={copiar} className={cn(ancho && 'w-full')} disabled={!link && soloLectura}>
      <Copy /> Copiar link
    </Button>
  );
}

function MenuProyecto({ p, etapas, onAbrir, onMover, soloLectura, vertical = false }: { p: ApiProject; etapas: EtapaProyecto[]; onAbrir: () => void; onMover: (p: ApiProject, etapa: string) => void; soloLectura: boolean; vertical?: boolean }) {
  const link = linkDe(p);
  const Icono = vertical ? MoreVertical : MoreHorizontal;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`Opciones de ${p.name}`} onClick={(e) => e.stopPropagation()}>
          <Icono />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56" onClick={(e) => e.stopPropagation()}>
        <DropdownMenuItem onSelect={onAbrir}>Abrir la ficha</DropdownMenuItem>
        {!soloLectura && (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>Pasar a otra etapa</DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-48">
              {etapas
                .filter((e) => e.id !== p.stage)
                .map((e) => (
                  <DropdownMenuItem key={e.id} onSelect={() => onMover(p, e.id)}>
                    {e.tipo === 'terminada' ? <Check className="text-verde" /> : <ArrowRight className="text-ink-soft" />}
                    {e.nombre}
                  </DropdownMenuItem>
                ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )}
        {link && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <a href={link} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="size-4" /> Ver lo que ve el cliente
              </a>
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** El panel del elegido (compu grande). */
function PanelProyecto({
  p,
  etapas,
  equipo,
  onCerrar,
  onAbrir,
  onCambio,
  onMover,
  soloLectura,
}: {
  p: ApiProject;
  etapas: EtapaProyecto[];
  equipo: MiembroCorto[];
  onCerrar: () => void;
  onAbrir: () => void;
  onCambio: (p: ApiProject) => void;
  onMover: (p: ApiProject, etapa: string) => void;
  soloLectura: boolean;
}) {
  const t = useTextos();
  const link = linkDe(p);
  const resp = equipo.find((m) => m.id === p.assigned_to);
  const e = etapaProyecto(p.stage, etapas);
  const f = falta(p);
  const filas: [string, React.ReactNode][] = [
    ['Cliente', clienteDe(p) || '—'],
    ['Etapa', e.nombre],
    ['Entrega estimada', p.delivery_date ? <span className={cn(atrasado(p, e) && 'text-rojo')}>{diaLargo(`${p.delivery_date}T12:00:00`).replace(/^[^,]+, /, '')}</span> : 'Sin fecha'],
    ['Entregables', p.entregables.length ? `${p.entregables.filter((x) => x.hecho).length} / ${p.entregables.length}` : '—'],
    ...(p.monto != null
      ? ([
          ['Cobrado', monto(Number(p.cobrado), p.moneda)],
          ['Falta cobrar', <span className={cn(f ? 'text-rojo' : 'text-verde')}>{monto(f ?? 0, p.moneda)}</span>],
        ] as [string, React.ReactNode][])
      : []),
    ...(resp ? ([['Responsable', resp.name || resp.email]] as [string, React.ReactNode][]) : []),
  ];
  return (
    <aside className="sticky top-[calc(var(--carteles-arriba,0px)+1rem)] flex max-h-[calc(100dvh-var(--carteles-arriba,0px)-2rem-var(--marco))] flex-col gap-5 overflow-y-auto rounded-2xl border border-borde-suave bg-panel p-5 shadow-apoyado [scrollbar-width:thin]" aria-label={`${t.proyecto} elegido`}>
      <header className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="text-titulo font-semibold tracking-[-0.02em]">{p.name}</h2>
          {clienteDe(p) && <p className="text-base text-ink-soft">{clienteDe(p)}</p>}
        </div>
        <MenuProyecto p={p} etapas={etapas} onAbrir={onAbrir} onMover={onMover} soloLectura={soloLectura} />
        <Button variant="ghost" size="icon" onClick={onCerrar} aria-label="Cerrar">
          <X />
        </Button>
      </header>
      <section className="flex flex-col gap-2">
        <h3 className="text-lg font-semibold">Avance de entrega</h3>
        <Avance p={p} onCambio={onCambio} soloLectura={soloLectura} />
      </section>
      <section className="flex flex-col gap-2.5 border-t border-line-soft pt-5">
        <h3 className="text-base font-semibold">Link para el cliente</h3>
        <div className="flex gap-2">
          <span className="flex h-9 min-w-0 flex-1 items-center truncate rounded-md border border-line bg-sheet px-3 text-2sm text-ink-soft lg:h-8" data-link-visible>
            {link ? link.replace(/^https?:\/\//, '') : 'Todavía no lo compartiste'}
          </span>
          <CopiarLink p={p} onCambio={onCambio} soloLectura={soloLectura} />
        </div>
        <div className="mt-1 flex gap-2">
          <Button onClick={onAbrir}>Abrir ficha</Button>
          {!soloLectura && (
            <Button variant="outline" onClick={onAbrir}>
              Editar
            </Button>
          )}
        </div>
      </section>
      <section className="flex flex-col gap-1 border-t border-line-soft pt-5">
        <h3 className="mb-1 text-base font-semibold">Información general</h3>
        <dl className="divide-y divide-line-soft">
          {filas.map(([d, v]) => (
            <div key={d} className="grid grid-cols-[minmax(0,10rem)_1fr] gap-3 py-2 text-sm">
              <dt className="text-ink-soft">{d}</dt>
              <dd className="min-w-0 truncate tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
      </section>
    </aside>
  );
}

/** Celular: un proyecto que se despliega. */
function TarjetaProyecto({ p, etapas, abierto, onToggle, onAbrir, onCambio, soloLectura }: { p: ApiProject; etapas: EtapaProyecto[]; abierto: boolean; onToggle: () => void; onAbrir: () => void; onCambio: (p: ApiProject) => void; soloLectura: boolean }) {
  const e = etapaProyecto(p.stage, etapas);
  const f = falta(p);
  return (
    <li className="rounded-2xl border border-borde-suave bg-panel shadow-apoyado" data-tarjeta-proyecto>
      <button type="button" onClick={onToggle} aria-expanded={abierto} className="flex w-full items-start gap-3 px-4 py-3.5 text-left">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-base font-semibold">{p.name}</span>
          <span className="block truncate text-sm text-ink-soft">{clienteDe(p)}</span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          <PastillaEtapa p={p} etapas={etapas} />
          {p.delivery_date && e.tipo === 'activa' && <span className={cn('text-2sm', atrasado(p, e) ? 'text-rojo' : 'text-ink-soft')}>Entrega: {fechaCorta(p.delivery_date)}</span>}
        </span>
        <ChevronDown className={cn('mt-1 size-4 shrink-0 text-ink-soft transition-transform duration-200', abierto && 'rotate-180')} />
      </button>
      {abierto && (
        <div className="flex flex-col gap-4 px-4 pb-4">
          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold">Avance de entrega</h3>
            <Avance p={p} onCambio={onCambio} soloLectura={soloLectura} />
          </div>
          {p.monto != null && (
            <div className="grid grid-cols-2 border-t border-line-soft pt-3">
              <div>
                <p className="text-2sm text-ink-soft">Cobrado</p>
                <p className="text-base font-semibold tabular-nums">{monto(Number(p.cobrado), p.moneda)}</p>
              </div>
              <div className="border-l border-line ps-4">
                <p className="text-2sm text-ink-soft">Falta cobrar</p>
                <p className={cn('text-base font-semibold tabular-nums', f ? 'text-rojo' : 'text-verde')}>{monto(f ?? 0, p.moneda)}</p>
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Button onClick={onAbrir}>Ver ficha</Button>
            <CopiarLink p={p} onCambio={onCambio} soloLectura={soloLectura} ancho />
          </div>
        </div>
      )}
    </li>
  );
}

export function ProyectosLista({
  proyectos,
  etapas,
  equipo,
  soloLectura,
  onAbrirFicha,
  onCambio,
  onMover,
}: {
  proyectos: ApiProject[];
  etapas: EtapaProyecto[];
  equipo: MiembroCorto[];
  soloLectura: boolean;
  onAbrirFicha: (id: string) => void;
  onCambio: (p: ApiProject) => void;
  onMover: (p: ApiProject, etapa: string) => void;
}) {
  const t = useTextos();
  const { role } = useWorkspace();
  const conPanel = useMedia('(min-width: 1280px)');
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [cuales, setCuales] = useState<'curso' | 'terminados'>('curso');
  const [abiertoCelu, setAbiertoCelu] = useState<string | null | undefined>(undefined);

  const visibles = useMemo(() => {
    const txt = q.trim().toLowerCase();
    return proyectos
      .filter((p) => (etapaProyecto(p.stage, etapas).tipo === 'activa') === (cuales === 'curso'))
      .filter((p) => !txt || [p.name, clienteDe(p), p.contact?.name].some((x) => x?.toLowerCase().includes(txt)))
      .sort((a, b) => (a.delivery_date ?? '9999').localeCompare(b.delivery_date ?? '9999'));
  }, [proyectos, etapas, q, cuales]);

  const pedido = params.get('ver');
  const elegido = conPanel ? (pedido === 'ninguno' ? null : (visibles.find((p) => p.id === pedido) ?? visibles[0] ?? null)) : null;
  function elegir(id: string | null) {
    const p = new URLSearchParams(params);
    p.set('ver', id ?? 'ninguno');
    setParams(p, { replace: true });
  }
  const abiertoEnCelu = abiertoCelu === undefined ? (visibles[0]?.id ?? null) : abiertoCelu;

  const conMontos = visibles.some((p) => p.monto != null);
  const cobrado = visibles.filter((p) => p.moneda === 'ARS').reduce((s, p) => s + Number(p.cobrado || 0), 0);
  const porCobrar = visibles.filter((p) => p.moneda === 'ARS').reduce((s, p) => s + (falta(p) ?? 0), 0);

  const totales = conMontos && visibles.length > 0 && (
    <div className="grid grid-cols-3 items-end border-t border-line-soft pt-5 [&>*:not(:first-child)]:border-l [&>*:not(:first-child)]:border-line [&>*:not(:first-child)]:ps-4 sm:[&>*:not(:first-child)]:ps-6" data-totales-proyectos>
      <p className="self-center text-base font-semibold">
        Totales <span className="font-normal text-ink-soft">({plural(visibles.length, t.proyecto, t.proyectos.toLowerCase())})</span>
      </p>
      <div>
        <p className="text-2sm text-ink-soft">Cobrado</p>
        <p className="text-lg font-semibold tabular-nums sm:text-titulo">{monto(cobrado)}</p>
      </div>
      <div>
        <p className="text-2sm text-ink-soft">{cuales === 'curso' ? 'Por cobrar' : 'Falta cobrar'}</p>
        <p className={cn('text-lg font-semibold tabular-nums sm:text-titulo', porCobrar > 0 && 'text-rojo')}>{monto(porCobrar)}</p>
      </div>
    </div>
  );

  const lista = (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Buscar {t.proyectos.toLowerCase()}</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-faint" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={`Buscar cliente o ${t.proyecto}…`}
            className="h-9 w-full rounded-full border border-transparent bg-caja-2 transition-colors hover:bg-presionado/70 focus:bg-panel ps-9 pe-3 text-sm placeholder:text-ink-faint focus:border-borde-fuerte focus:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30 lg:h-8"
          />
        </label>
        <Segmentado
          etiqueta="Qué ver"
          rol="tab"
          ancho
          opciones={[
            { id: 'curso', nombre: 'En curso' },
            { id: 'terminados', nombre: 'Terminados' },
          ]}
          actual={cuales}
          onCambio={setCuales}
          className="sm:self-center [&>button]:flex-1 sm:[&>button]:flex-none"
        />
      </div>

      {!visibles.length ? (
        <Vacio compacto titulo={q ? `No hay ${t.proyectos.toLowerCase()} con esa búsqueda` : cuales === 'curso' ? `No hay ${t.proyectos.toLowerCase()} en curso` : `Todavía no terminaste ${t.proyectos.toLowerCase()}`} />
      ) : (
        <>
          {/* Compu: la tabla */}
          <div className="hidden overflow-x-auto rounded-xl border border-borde bg-panel md:block">
          <table className="w-full">
            <thead>
              <tr className="h-10 bg-caja text-2sm text-tinta-3">
                <th className="px-2.5 py-2.5 text-start font-medium">{t.proyecto === 'proyecto' ? 'Proyecto' : t.proyecto}</th>
                <th className="px-2.5 py-2.5 text-start font-medium">Cliente</th>
                <th className="px-2.5 py-2.5 text-start font-medium">Etapa</th>
                <th className="px-2.5 py-2.5 text-start font-medium">Entrega</th>
                <th className="px-2.5 py-2.5 text-start font-medium">Entregables</th>
                {conMontos && <th className="px-2.5 py-2.5 text-start font-medium">Cobrado</th>}
                {conMontos && <th className="px-2.5 py-2.5 text-start font-medium">Falta cobrar</th>}
                <th />
              </tr>
            </thead>
            <tbody>
              {visibles.map((p) => {
                const e = etapaProyecto(p.stage, etapas);
                const f = falta(p);
                const activo = elegido?.id === p.id;
                return (
                  <tr
                    key={p.id}
                    onClick={() => (conPanel ? elegir(p.id) : onAbrirFicha(p.id))}
                    aria-selected={activo || undefined}
                    className={cn('min-h-16 cursor-pointer border-t border-borde-suave text-sm transition-colors', activo ? 'bg-caja' : 'hover:bg-caja/60')}
                    data-fila-proyecto={p.id}
                  >
                    <td className="px-2.5 py-2 font-semibold">
                      <span className="line-clamp-2 min-w-[7rem]">{p.name}</span>
                    </td>
                    <td className="px-2.5 py-2">
                      <span className="line-clamp-2 min-w-[6rem]">{clienteDe(p)}</span>
                    </td>
                    <td className="px-2.5 whitespace-nowrap">
                      <PastillaEtapa p={p} etapas={etapas} />
                    </td>
                    <td className={cn('px-2.5 whitespace-nowrap tabular-nums', atrasado(p, e) && 'text-rojo')}>{p.delivery_date ? fechaCorta(p.delivery_date) : '—'}</td>
                    <td className="px-2.5 whitespace-nowrap tabular-nums">{p.entregables.length ? `${p.entregables.filter((x) => x.hecho).length} / ${p.entregables.length}` : '—'}</td>
                    {conMontos && <td className="px-2.5 whitespace-nowrap tabular-nums">{p.monto != null ? monto(Number(p.cobrado), p.moneda) : '—'}</td>}
                    {conMontos && <td className={cn('px-2.5 font-medium whitespace-nowrap tabular-nums', f ? 'text-rojo' : 'text-verde')}>{f != null ? monto(f, p.moneda) : ''}</td>}
                    <td className="w-11 px-1 text-end">
                      <MenuProyecto p={p} etapas={etapas} onAbrir={() => onAbrirFicha(p.id)} onMover={onMover} soloLectura={soloLectura} vertical />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>

          {/* Celular: tarjetas que se despliegan */}
          <ul className="flex flex-col gap-3 md:hidden">
            {visibles.map((p) => (
              <TarjetaProyecto
                key={p.id}
                p={p}
                etapas={etapas}
                abierto={abiertoEnCelu === p.id}
                onToggle={() => setAbiertoCelu(abiertoEnCelu === p.id ? null : p.id)}
                onAbrir={() => onAbrirFicha(p.id)}
                onCambio={onCambio}
                soloLectura={soloLectura}
              />
            ))}
          </ul>
        </>
      )}
      {role !== 'viewer' && totales}
    </div>
  );

  return (
    <div className="flex flex-col gap-5">
      {conPanel && elegido ? (
        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_360px] 2xl:grid-cols-[minmax(0,1fr)_440px]">
          {lista}
          <PanelProyecto p={elegido} etapas={etapas} equipo={equipo} onCerrar={() => elegir(null)} onAbrir={() => onAbrirFicha(elegido.id)} onCambio={onCambio} onMover={onMover} soloLectura={soloLectura} />
        </div>
      ) : (
        lista
      )}
    </div>
  );
}
