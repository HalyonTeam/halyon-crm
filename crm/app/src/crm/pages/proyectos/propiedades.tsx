/**
 * Propiedades de la inmobiliaria (rediseño del 04/10, maqueta de Maxi):
 * "Todas / Venta / Alquiler" y el estado, una tabla (Propiedad con su foto y
 * dirección, Operación, Precio, Estado, Superficie, Dormitorios, Publicado) y,
 * en la compu grande, la elegida a la derecha: precio y estado, dormitorios,
 * ambientes y m², las fotos, la información principal, el propietario y
 * Copiar link, Compartir y Editar. En el celular, tarjetas que se despliegan.
 */
import { useMemo, useState } from 'react';
import { periodoDelPrecio, sufijoDelPeriodo } from '@/crm/lib/precio-propiedad';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, BedDouble, Camera, Check, ChevronDown, ChevronRight, Copy, House, LayoutGrid, MoreVertical, Pencil, Ruler, Search, Share2 } from '@/components/iconos';
import { toast } from 'sonner';
import { etapaProyecto } from '@/crm/lib/proyectos';
import { INMOBILIARIA_OPERACIONES } from '@/crm/lib/rubro-helpers';
import { type ApiProject, type EtapaProyecto } from '@/lib/crm-api';
import { monto, telefono } from '@/lib/formato';
import { useMedia } from '@/lib/pantalla';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Vacio } from '@/components/halyon/piezas';

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];
const fechaCorta = (v: string) => {
  const d = new Date(v);
  return `${d.getDate()} ${MESES[d.getMonth()]}`;
};
const operacionDe = (p: ApiProject) => INMOBILIARIA_OPERACIONES.find((o) => o.value === p.rubro_data?.operacion)?.label ?? null;
const esAlquiler = (p: ApiProject) => p.rubro_data?.operacion === 'alquiler' || p.rubro_data?.operacion === 'alquiler_temporario';
const superficie = (p: ApiProject) => p.rubro_data?.m2_cubiertos ?? p.rubro_data?.m2_totales ?? null;
/** El link del aviso público (04/10). El de seguimiento del dueño (/p/…) vive en su pestaña de la ficha. */
const linkDe = (p: ApiProject) => p.link_publico ?? null;
const propietarioDe = (p: ApiProject) => p.contact?.name || p.client_name || null;

/** "USD 118.000", "$ 420.000 / mes" o "$ 95.000 / noche"; sin precio, "Sin precio". */
function Precio({ p, grande = false }: { p: ApiProject; grande?: boolean }) {
  const d = p.rubro_data ?? {};
  if (!d.precio) return <span className={cn('text-ink-soft', grande && 'text-titulo font-semibold')}>Sin precio</span>;
  return (
    <span className={cn('tabular-nums', grande && 'whitespace-nowrap')}>
      <span className={cn('whitespace-nowrap', grande ? 'text-[1.75rem] leading-none font-semibold tracking-[-0.02em]' : 'font-medium')}>{monto(d.precio, d.moneda_precio ?? 'USD')}</span>
      {/* 09/10: "/ mes", o en el temporario lo que se eligió (noche, semana o mes) */}
      {sufijoDelPeriodo(periodoDelPrecio(d.operacion, d.precio_por)) && <span className="whitespace-nowrap text-ink-soft"> {sufijoDelPeriodo(periodoDelPrecio(d.operacion, d.precio_por))}</span>}
    </span>
  );
}

/** El estado (la etapa) en una pastilla: en captación gris, reservada ámbar, publicada verde suave, vendida verde lleno. */
function PastillaEstado({ p, etapas }: { p: ApiProject; etapas: EtapaProyecto[] }) {
  const e = etapaProyecto(p.stage, etapas);
  const i = etapas.findIndex((x) => x.id === e.id);
  const tono = e.tipo === 'terminada' ? 'bg-verde text-white' : /reserv|seña/i.test(e.nombre) ? 'bg-ambar-bg text-ambar' : i <= 0 ? 'bg-paper-3 text-ink-soft' : 'bg-verde-bg text-verde';
  return <span className={cn('inline-flex h-6 items-center rounded-full px-2 text-2sm font-medium whitespace-nowrap', tono)}>{e.nombre}</span>;
}

function Foto({ p, className }: { p: ApiProject; className?: string }) {
  const foto = p.fotos_urls?.[0]?.url;
  return (
    <span className={cn('flex shrink-0 flex-col items-center justify-center gap-0.5 overflow-hidden rounded-lg bg-paper-2 text-ink-soft', className)}>
      {foto ? <img src={foto} alt="" className="size-full object-cover" loading="lazy" /> : <Camera className="size-5" />}
    </span>
  );
}

async function copiarLink(p: ApiProject) {
  const l = linkDe(p);
  if (!l) return toast.info('Todavía no está en tu página: en la ficha, pestaña Aviso, prendé "Mostrar en mi página".');
  await navigator.clipboard.writeText(l).catch(() => {});
  toast.success('Link del aviso copiado');
}

async function compartir(p: ApiProject) {
  const l = linkDe(p);
  if (l && navigator.share) {
    try {
      await navigator.share({ title: p.name, url: l });
      return;
    } catch {
      /* canceló */
      return;
    }
  }
  return copiarLink(p);
}

function MenuPropiedad({ p, etapas, onAbrir, onMover, soloLectura }: { p: ApiProject; etapas: EtapaProyecto[]; onAbrir: () => void; onMover: (p: ApiProject, etapa: string) => void; soloLectura: boolean }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`Opciones de ${p.name}`} onClick={(e) => e.stopPropagation()}>
          <MoreVertical />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56" onClick={(e) => e.stopPropagation()}>
        <DropdownMenuItem onSelect={onAbrir}>Abrir la ficha</DropdownMenuItem>
        {!soloLectura && (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>Cambiar el estado</DropdownMenuSubTrigger>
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
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Filas({ filas }: { filas: [string, React.ReactNode][] }) {
  return (
    <dl className="flex flex-col gap-1.5">
      {filas.map(([d, v]) => (
        <div key={d} className="grid grid-cols-[minmax(0,9rem)_1fr] gap-3 text-sm">
          <dt className="text-ink-soft">{d}</dt>
          <dd className="min-w-0 truncate">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function PanelPropiedad({ p, etapas, onCerrar, onAbrir, soloLectura }: { p: ApiProject; etapas: EtapaProyecto[]; onCerrar: () => void; onAbrir: () => void; onCambio: (p: ApiProject) => void; soloLectura: boolean }) {
  const d = p.rubro_data ?? {};
  const foto = p.fotos_urls?.[0]?.url;
  const m2 = superficie(p);
  const datos = [
    d.dormitorios ? [BedDouble, `${d.dormitorios} ${d.dormitorios === 1 ? 'dormitorio' : 'dormitorios'}`] : null,
    d.ambientes ? [LayoutGrid, `${d.ambientes} ${d.ambientes === 1 ? 'ambiente' : 'ambientes'}`] : null,
    m2 ? [Ruler, `${m2} m²`] : null,
  ].filter(Boolean) as [typeof BedDouble, string][];
  return (
    <aside className="sticky top-[calc(var(--carteles-arriba,0px)+1rem)] flex max-h-[calc(100dvh-var(--carteles-arriba,0px)-2rem-var(--marco))] flex-col gap-5 overflow-y-auto rounded-2xl border border-borde-suave bg-panel p-5 shadow-apoyado [scrollbar-width:thin]" aria-label="Propiedad elegida">
      <button type="button" onClick={onCerrar} className="inline-flex items-center gap-1.5 self-start text-sm text-ink-soft hover:text-ink">
        <ArrowLeft className="size-4" /> Volver a propiedades
      </button>
      <div>
        <h2 className="text-titulo font-semibold tracking-[-0.02em]">{p.name}</h2>
        {d.direccion && <p className="text-base text-ink-soft">{[d.direccion, d.localidad].filter(Boolean).join(', ')}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Precio p={p} grande />
        <span className="h-6 w-px bg-line" aria-hidden="true" />
        <PastillaEstado p={p} etapas={etapas} />
      </div>
      {datos.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-ink-soft">
          {datos.map(([I, t]) => (
            <span key={t} className="inline-flex items-center gap-2">
              <I className="size-[1.125rem]" /> {t}
            </span>
          ))}
        </div>
      )}
      {foto ? (
        <button type="button" onClick={onAbrir} className="relative aspect-[16/9] overflow-hidden rounded-xl bg-paper-2">
          <img src={foto} alt="" className="size-full object-cover" />
          {(p.fotos_urls?.length ?? 0) > 1 && (
            <span className="absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-full bg-ink/70 px-2 py-0.5 text-2xs font-medium text-paper">
              <Camera className="size-3" /> {p.fotos_urls!.length}
            </span>
          )}
        </button>
      ) : (
        <div className="flex aspect-[16/8] flex-col items-center justify-center gap-2 rounded-xl bg-paper-2 text-ink-soft">
          <Camera className="size-6" />
          <span className="text-sm">Sin fotos cargadas</span>
          {!soloLectura && (
            <Button size="sm" onClick={onAbrir} className="mt-1">
              Agregar fotos
            </Button>
          )}
        </div>
      )}
      <section className="flex flex-col gap-2 border-t border-line-soft pt-4">
        <h3 className="text-base font-semibold">Información principal</h3>
        <Filas
          filas={[
            ['Operación', operacionDe(p) ?? '—'],
            ['Estado', etapaProyecto(p.stage, etapas).nombre],
            ['Dirección', [d.direccion, d.localidad].filter(Boolean).join(', ') || '—'],
            ['Superficie', m2 ? `${m2} m²` : '—'],
            ['Ambientes', d.ambientes ?? '—'],
            ['Dormitorios', d.dormitorios ?? '—'],
          ]}
        />
      </section>
      <section className="flex flex-col gap-2 border-t border-line-soft pt-4">
        <h3 className="text-base font-semibold">Propietario</h3>
        <Filas
          filas={[
            ['Nombre', propietarioDe(p) ?? 'Sin cargar'],
            ['Contacto', p.contact?.email || telefono(p.contact?.phone) || 'Sin cargar'],
          ]}
        />
      </section>
      <div className="flex flex-wrap gap-2 border-t border-line-soft pt-4">
        <Button variant="outline" onClick={() => copiarLink(p)} >
          <Copy /> Copiar link
        </Button>
        <Button variant="outline" onClick={() => compartir(p)} >
          <Share2 /> Compartir
        </Button>
        <Button onClick={onAbrir} className="ms-auto">
          <Pencil /> Editar
        </Button>
      </div>
    </aside>
  );
}

function TarjetaPropiedad({ p, etapas, abierta, onToggle, onAbrir }: { p: ApiProject; etapas: EtapaProyecto[]; abierta: boolean; onToggle: () => void; onAbrir: () => void; onCambio: (p: ApiProject) => void; soloLectura: boolean }) {
  const d = p.rubro_data ?? {};
  const m2 = superficie(p);
  const link = linkDe(p);
  return (
    <li className={cn('rounded-xl border border-line-soft', abierta ? 'bg-paper-2/60' : 'bg-sheet')} data-tarjeta-propiedad>
      <button type="button" onClick={onToggle} aria-expanded={abierta} className="flex w-full items-start gap-3 p-3 text-left">
        <Foto p={p} className="size-[4.5rem]" />
        <span className="min-w-0 flex-1">
          <span className="flex items-start justify-between gap-2">
            <span className="text-base leading-snug font-semibold">{p.name}</span>
            <PastillaEstado p={p} etapas={etapas} />
          </span>
          {d.direccion && <span className="block text-sm text-ink-soft">{d.direccion}</span>}
          <span className="mt-0.5 block text-sm">
            <Precio p={p} />
            {operacionDe(p) && <span className="text-ink-soft"> · {operacionDe(p)}</span>}
          </span>
          <span className="block text-sm text-ink-soft">{[m2 ? `${m2} m²` : null, d.dormitorios ? `${d.dormitorios} ${d.dormitorios === 1 ? 'dormitorio' : 'dormitorios'}` : null].filter(Boolean).join(' · ')}</span>
        </span>
        {abierta ? <ChevronDown className="mt-1 size-4 shrink-0 rotate-180 text-ink-soft" /> : <ChevronRight className="mt-1 size-4 shrink-0 text-ink-soft" />}
      </button>
      {abierta && (
        <div className="flex flex-col gap-4 px-3 pb-3">
          <section className="flex flex-col gap-2 border-t border-line-soft pt-3">
            <h3 className="text-base font-semibold">Información principal</h3>
            <Filas
              filas={[
                ['Propietario', propietarioDe(p) ?? 'Sin cargar'],
                ['Teléfono', telefono(p.contact?.phone) || 'Sin cargar'],
                ['Email', p.contact?.email || 'Sin cargar'],
              ]}
            />
          </section>
          <section className="flex flex-col gap-2 border-t border-line-soft pt-3">
            <h3 className="text-base font-semibold">Aviso público</h3>
            <p className="text-sm text-ink-soft">El link para Instagram, WhatsApp o quien pregunte.</p>
            <div className="flex gap-2">
              <span className="flex h-9 min-w-0 flex-1 items-center truncate rounded-md border border-line bg-sheet px-3 text-2sm text-ink-soft lg:h-8">{link ? link.replace(/^https?:\/\//, '') : 'No está en tu página'}</span>
              <Button variant="outline" onClick={() => copiarLink(p)} >
                <Copy /> Copiar link
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <Button variant="outline" onClick={() => compartir(p)} >
                <Share2 /> Compartir
              </Button>
              <Button onClick={onAbrir}>
                <Pencil /> Editar
              </Button>
            </div>
          </section>
        </div>
      )}
    </li>
  );
}

export function PropiedadesLista({
  proyectos,
  etapas,
  soloLectura,
  onAbrirFicha,
  onCambio,
  onMover,
}: {
  proyectos: ApiProject[];
  etapas: EtapaProyecto[];
  soloLectura: boolean;
  onAbrirFicha: (id: string) => void;
  onCambio: (p: ApiProject) => void;
  onMover: (p: ApiProject, etapa: string) => void;
}) {
  const conPanel = useMedia('(min-width: 1280px)');
  const esCelu = !useMedia('(min-width: 768px)');
  const [params, setParams] = useSearchParams();
  const [operacion, setOperacion] = useState<'todas' | 'venta' | 'alquiler'>('todas');
  const [estado, setEstado] = useState('todos');
  const [q, setQ] = useState('');
  const [abiertaCelu, setAbiertaCelu] = useState<string | null>(null);

  const cuantas = useMemo(
    () => ({ todas: proyectos.length, venta: proyectos.filter((p) => p.rubro_data?.operacion === 'venta').length, alquiler: proyectos.filter(esAlquiler).length }),
    [proyectos],
  );
  const visibles = useMemo(() => {
    const t = q.trim().toLowerCase();
    return proyectos
      .filter((p) => operacion === 'todas' || (operacion === 'venta' ? p.rubro_data?.operacion === 'venta' : esAlquiler(p)))
      .filter((p) => estado === 'todos' || p.stage === estado)
      .filter((p) => !t || [p.name, p.rubro_data?.direccion, propietarioDe(p)].some((x) => x?.toLowerCase().includes(t)))
      .sort((a, b) => {
        // Primero lo que está en venta o alquiler, después lo que se prepara y al final lo cerrado
        const peso = (x: ApiProject) => {
          const i = etapas.findIndex((e) => e.id === x.stage);
          return etapas[i]?.tipo === 'terminada' ? 99 : i === 0 ? 50 : i;
        };
        return peso(a) - peso(b) || b.updated_at.localeCompare(a.updated_at);
      });
  }, [proyectos, etapas, operacion, estado, q]);

  const pedido = params.get('ver');
  const elegida = conPanel ? (pedido === 'ninguno' ? null : (visibles.find((p) => p.id === pedido) ?? visibles[0] ?? null)) : null;
  function elegir(id: string | null) {
    const p = new URLSearchParams(params);
    p.set('ver', id ?? 'ninguno');
    setParams(p, { replace: true });
  }

  const pastilla = (activa: boolean) => cn('inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-2sm font-medium whitespace-nowrap transition-colors lg:h-7', activa ? 'pastilla-elegida' : 'bg-paper-2 text-ink-soft hover:text-ink');
  const estadoActual = estado === 'todos' ? 'Todos' : (etapas.find((e) => e.id === estado)?.nombre ?? 'Todos');

  const filtros = (
    <div className="flex flex-col gap-3">
      <label className="relative">
          <span className="sr-only">Buscar propiedades</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-faint" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar propiedades…"
            className="h-9 w-full rounded-full border border-transparent bg-caja-2 transition-colors hover:bg-presionado/70 focus:bg-panel ps-9 pe-3 text-sm placeholder:text-ink-faint focus:border-borde-fuerte focus:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30 lg:h-8"
          />
        </label>
      <div className="-mx-4 flex items-center gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
        {(
          [
            ['todas', 'Todas'],
            ['venta', 'Venta'],
            ['alquiler', 'Alquiler'],
          ] as const
        ).map(([id, n]) => (
          <button key={id} type="button" aria-pressed={operacion === id} onClick={() => setOperacion(id)} className={pastilla(operacion === id)}>
            {n} <span className="font-normal tabular-nums opacity-70">{cuantas[id]}</span>
          </button>
        ))}
        <span className="mx-1 h-6 w-px shrink-0 bg-line" aria-hidden="true" />
        <span className="shrink-0 text-sm text-ink-soft">Estado</span>
        <DropdownMenu>
          <DropdownMenuTrigger className="inline-flex h-9 shrink-0 items-center gap-2 rounded-md border border-line bg-sheet ps-3 pe-2.5 text-sm lg:h-8 hover:border-line-strong data-[state=open]:border-line-strong">
            <span className={cn(estado !== 'todos' && 'font-medium')}>{estadoActual}</span>
            <ChevronDown className="size-4 text-ink-soft" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-48">
            <DropdownMenuRadioGroup value={estado} onValueChange={setEstado}>
              <DropdownMenuRadioItem value="todos">Todos</DropdownMenuRadioItem>
              {etapas.map((e) => (
                <DropdownMenuRadioItem key={e.id} value={e.id}>
                  {e.nombre}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );

  const lista = (
    <div className="flex min-w-0 flex-col gap-4">
      {filtros}
      {!visibles.length ? (
        <Vacio compacto icon={House} titulo="No hay propiedades con ese filtro" />
      ) : esCelu ? (
        <ul className="flex flex-col gap-3">
          {visibles.map((p) => (
            <TarjetaPropiedad
              key={p.id}
              p={p}
              etapas={etapas}
              abierta={abiertaCelu === p.id}
              onToggle={() => setAbiertaCelu(abiertaCelu === p.id ? null : p.id)}
              onAbrir={() => onAbrirFicha(p.id)}
              onCambio={onCambio}
              soloLectura={soloLectura}
            />
          ))}
        </ul>
      ) : (
        // Tanda 2 (10/10): como Clientes, la tabla en una caja redondeada con el encabezado sobre gris
        <div className="overflow-x-auto rounded-xl border border-borde bg-panel">
          <table className="w-full">
            <thead>
              <tr className="h-10 bg-caja text-2sm text-tinta-3">
                <th className="px-2 py-2.5 text-start font-medium">Propiedad</th>
                <th className="px-2 py-2.5 text-start font-medium">Operación</th>
                <th className="px-2 py-2.5 text-start font-medium">Precio</th>
                <th className="px-2 py-2.5 text-start font-medium">Estado</th>
                <th className="px-2 py-2.5 text-start font-medium">Superficie</th>
                <th className="px-2 py-2.5 text-start font-medium">Dorm.</th>
                <th className="px-2 py-2.5 text-start font-medium">Publicado</th>
                <th className="w-11" />
              </tr>
            </thead>
            <tbody>
              {visibles.map((p) => {
                const activa = elegida?.id === p.id;
                const m2 = superficie(p);
                return (
                  <tr
                    key={p.id}
                    onClick={() => (conPanel ? elegir(p.id) : onAbrirFicha(p.id))}
                    aria-selected={activa || undefined}
                    className={cn('cursor-pointer border-t border-borde-suave text-sm transition-colors', activa ? 'bg-caja' : 'hover:bg-caja/60')}
                    data-fila-propiedad={p.id}
                  >
                    <td className="px-2 py-2.5">
                      <div className="flex min-w-0 items-center gap-3">
                        <Foto p={p} className="h-11 w-14" />
                        <div className="min-w-0">
                          <p className="line-clamp-2 min-w-[7rem] font-semibold">{p.name}</p>
                          {p.rubro_data?.direccion && <p className="line-clamp-2 text-2sm text-ink-soft">{p.rubro_data.direccion}</p>}
                        </div>
                      </div>
                    </td>
                    <td className="px-2 whitespace-nowrap">{operacionDe(p) ?? '—'}</td>
                    <td className="px-2">
                      <Precio p={p} />
                    </td>
                    <td className="px-2">
                      <PastillaEstado p={p} etapas={etapas} />
                    </td>
                    <td className="px-2 whitespace-nowrap tabular-nums">{m2 ? `${m2} m²` : '—'}</td>
                    <td className="px-2 tabular-nums">{p.rubro_data?.dormitorios ?? '—'}</td>
                    <td className="px-2 whitespace-nowrap text-ink-soft">{fechaCorta(p.created_at)}</td>
                    <td className="px-1 text-end">
                      <MenuPropiedad p={p} etapas={etapas} onAbrir={() => onAbrirFicha(p.id)} onMover={onMover} soloLectura={soloLectura} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );

  return elegida ? (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_360px] 2xl:grid-cols-[minmax(0,1fr)_440px]">
      {lista}
      <PanelPropiedad p={elegida} etapas={etapas} onCerrar={() => elegir(null)} onAbrir={() => onAbrirFicha(elegida.id)} onCambio={onCambio} soloLectura={soloLectura} />
    </div>
  ) : (
    lista
  );
}
