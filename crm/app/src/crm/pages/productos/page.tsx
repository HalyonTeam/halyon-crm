/**
 * Productos (rediseño del 04/10, maqueta de Maxi): "Compartí tus servicios y
 * productos en tus conversaciones". Buscador y segmentado con cantidades
 * (Todos, Servicios, Digitales, Físicos), y una tabla sin caja: el ícono o la
 * foto en un círculo, el nombre y la descripción, el tipo, el precio, el
 * estado (punto y texto) y "Mandar". En la compu grande, el elegido va a la
 * derecha con su link público, "Mandar a una charla" y "Editar producto".
 * En el celular, una lista con "Mandar" en cada uno.
 */
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  Globe,
  ShoppingCart,
  Wrench,
  Copy,
  ExternalLink,
  LayoutGrid,
  List,
  Monitor,
  MoreVertical,
  Package,
  Pencil,
  Plus,
  Search,
  SendHorizontal,
  Settings,
  Settings2,
  Star,
  Trash2,
} from '@/components/iconos';
import { toast } from 'sonner';
import { preguntar } from '@/lib/preguntar';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { Segmentado } from '@/components/halyon/pestanas';
import { Chip, Estado, Vacio } from '@/components/halyon/piezas';
import { InPageSettingsDialog } from '@/crm/components/in-page-settings-dialog';
import { productCategoriesApi, productsApi, type ApiProduct, type ApiProductCategory, type ProductKind } from '@/lib/crm-api';
import { precioDeProducto, vistaSegunPantalla } from '@/crm/lib/productos';
import { useEsCompu, useMedia } from '@/lib/pantalla';
import { tituloDePagina } from '@/lib/marca';
import { cn } from '@/lib/utils';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { ProductModal } from './product-modal';
import { ProductCategoriesTab } from './categories-tab';
import { MandarProducto } from './mandar-producto';

type Filtro = 'todos' | ProductKind;

const TIPO: Record<ProductKind, { nombre: string; icono: typeof Package }> = {
  servicio: { nombre: 'Servicio', icono: Settings },
  digital: { nombre: 'Digital', icono: Monitor },
  fisico: { nombre: 'Físico', icono: Package },
};

type ViewMode = 'list' | 'grid';
const VIEW_MODE_KEY = 'halyon-productos-view-mode';

const linkDe = (p: ApiProduct) => (p.share_token ? `${window.location.origin}/producto/${p.share_token}` : null);
const stockBajo = (p: ApiProduct) => p.stock != null && p.stock_alert != null && p.stock <= p.stock_alert;

/** Sin foto, un ícono que diga qué es (por el nombre); si no, el del tipo. */
const ICONOS: [RegExp, typeof Package][] = [
  [/turno|reserva|agenda/i, CalendarDays],
  [/tienda|carrito|e-?commerce/i, ShoppingCart],
  [/mantenimiento|soporte|arreglo/i, Wrench],
  [/web|sitio|p[aá]gina|landing/i, Globe],
];
const iconoDe = (p: ApiProduct) => ICONOS.find(([re]) => re.test(p.name))?.[1] ?? TIPO[p.kind].icono;

/** La foto o el ícono, en un círculo gris. */
function Icono({ p, grande = false }: { p: ApiProduct; grande?: boolean }) {
  const I = iconoDe(p);
  return (
    <span className={cn('flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-paper-3/80', grande ? 'size-20' : 'size-11')}>
      {p.image_url ? <img src={p.image_url} alt="" className="size-full object-cover" /> : <I className={cn('text-ink', grande ? 'size-9' : 'size-5')} />}
    </span>
  );
}

function PastillaTipo({ kind }: { kind: ProductKind }) {
  const { nombre, icono: I } = TIPO[kind];
  return (
    <Chip>
      <I className="size-3.5" /> {nombre}
    </Chip>
  );
}

function EstadoProducto({ p }: { p: ApiProduct }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <Estado tono={p.active ? 'verde' : 'rojo'}>{p.active ? 'Activo' : 'Inactivo'}</Estado>
      {/* CV-200: destacado en la tienda */}
      {p.destacado && <Star className="size-3.5 fill-ambar text-ambar" aria-label="Destacado en la tienda" />}
    </span>
  );
}

async function copiarLink(p: ApiProduct) {
  const l = linkDe(p);
  if (!l) return toast.error('Este producto todavía no tiene link');
  await navigator.clipboard.writeText(l).catch(() => {});
  toast.success('Link copiado');
}

function MenuProducto({ p, onEditar, onBorrar, onActivo, onDestacar }: { p: ApiProduct; onEditar: () => void; onBorrar: () => void; onActivo: (v: boolean) => void; onDestacar?: (v: boolean) => void }) {
  const link = linkDe(p);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`Opciones de ${p.name}`} onClick={(e) => e.stopPropagation()}>
          <MoreVertical />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52" onClick={(e) => e.stopPropagation()}>
        <DropdownMenuItem onSelect={onEditar}>
          <Pencil className="size-4" /> Editar
        </DropdownMenuItem>
        {link && (
          <>
            <DropdownMenuItem onSelect={() => copiarLink(p)}>
              <Copy className="size-4" /> Copiar link
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <a href={link} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="size-4" /> Ver su página
              </a>
            </DropdownMenuItem>
          </>
        )}
        {onDestacar && (
          <DropdownMenuItem onSelect={() => onDestacar(!p.destacado)} data-destacar-producto>
            <Star className="size-4" /> {p.destacado ? 'Sacar de destacados' : 'Destacar en la tienda'}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={() => onActivo(!p.active)}>{p.active ? 'Desactivar' : 'Activar'}</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onBorrar} className="text-rojo focus:text-rojo">
          <Trash2 className="size-4" /> Eliminar
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** El elegido, a la derecha (compu grande). */
function PanelProducto({ p, onCerrar, onEditar, onMandar }: { p: ApiProduct; onCerrar: () => void; onEditar: () => void; onMandar?: () => void }) {
  const link = linkDe(p);
  return (
    <aside className="sticky top-[calc(var(--carteles-arriba,0px)+1rem)] flex flex-col gap-5 rounded-2xl border border-borde-suave bg-panel p-5 shadow-apoyado" aria-label="Producto elegido">
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={onCerrar} className="inline-flex items-center gap-1.5 text-sm text-ink-soft hover:text-ink">
          <ArrowLeft className="size-4" /> Volver al catálogo
        </button>
      </div>
      <Icono p={p} grande />
      <div>
        <h2 className="text-titulo font-semibold tracking-[-0.02em]">{p.name}</h2>
        {p.description && <p className="mt-1 text-base whitespace-pre-line text-ink-soft">{p.description}</p>}
      </div>
      <div className="grid grid-cols-2 border-t border-line-soft pt-4">
        <div>
          <p className="text-2sm text-ink-soft">Precio</p>
          <p className="text-titulo font-semibold tabular-nums">{precioDeProducto(p)}</p>
        </div>
        <div className="border-l border-line ps-5">
          <p className="text-2sm text-ink-soft">Estado</p>
          <div className="mt-1.5">
            <EstadoProducto p={p} />
          </div>
        </div>
      </div>
      {p.stock != null && (
        <p className={cn('flex items-center gap-1.5 text-sm', stockBajo(p) ? 'text-rojo' : 'text-ink-soft')}>
          {stockBajo(p) && <AlertTriangle className="size-4" />} Stock: {p.stock}
        </p>
      )}
      {link && (
        <div className="flex flex-col gap-2 border-t border-line-soft pt-4">
          <p className="text-2sm text-ink-soft">Link público</p>
          <div className="flex gap-2">
            <a href={link} target="_blank" rel="noopener noreferrer" className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-md border border-line bg-sheet px-3 text-2sm text-ink-soft hover:text-ink lg:h-8">
              <ExternalLink className="size-4 shrink-0" />
              <span className="truncate">{link.replace(/^https?:\/\//, '')}</span>
            </a>
            <Button variant="outline" onClick={() => copiarLink(p)}>
              <Copy /> Copiar link
            </Button>
          </div>
        </div>
      )}
      <div className="flex flex-col gap-2 border-t border-line-soft pt-4">
        {onMandar && p.active && (
          <Button size="lg" onClick={onMandar} data-mandar-producto-boton>
            <SendHorizontal /> Mandar a una charla
          </Button>
        )}
        <Button size="lg" variant="outline" onClick={onEditar}>
          <Pencil /> Editar producto
        </Button>
      </div>
    </aside>
  );
}

export function ProductosPage() {
  const [products, setProducts] = useState<ApiProduct[] | null>(null);
  const [categories, setCategories] = useState<ApiProductCategory[]>([]);
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [q, setQ] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ApiProduct | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Mandar el link de un producto a una charla (PR1): quien puede escribir en Chats
  const { role, accesos, workspace } = useWorkspace();
  const conTienda = workspace?.pedidos?.usar === true && workspace?.pedidos?.web === true;
  const puedeMandar = role !== 'viewer' && accesos.charlas === 'editar';
  const [mandar, setMandar] = useState<ApiProduct | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    try {
      return localStorage.getItem(VIEW_MODE_KEY) === 'grid' ? 'grid' : 'list';
    } catch {
      return 'list';
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(VIEW_MODE_KEY, viewMode);
    } catch {
      /* sin almacenamiento */
    }
  }, [viewMode]);
  const esCompu = useEsCompu();
  const conPanel = useMedia('(min-width: 1280px)');
  const vista = vistaSegunPantalla(viewMode, esCompu);
  const [params, setParams] = useSearchParams();

  async function loadAll() {
    try {
      const [prods, cats] = await Promise.all([productsApi.list(), productCategoriesApi.list()]);
      setProducts(prods);
      setCategories(cats);
    } catch (err) {
      toast.error(`No se pudieron cargar los productos: ${(err as Error).message}`);
      setProducts((x) => x ?? []);
    }
  }
  useEffect(() => {
    document.title = tituloDePagina('Productos');
    loadAll();
  }, []);

  const lista = useMemo(() => products ?? [], [products]);
  const counts = useMemo(() => {
    const c = { todos: lista.length, servicio: 0, digital: 0, fisico: 0 };
    for (const p of lista) c[p.kind] += 1;
    return c;
  }, [lista]);

  const visibles = useMemo(() => {
    const t = q.trim().toLowerCase();
    return lista
      .filter((p) => filtro === 'todos' || p.kind === filtro)
      .filter((p) => !t || [p.name, p.description, p.sku, p.category?.name].some((x) => x?.toLowerCase().includes(t)))
      .sort((a, b) => Number(b.active) - Number(a.active));
  }, [lista, filtro, q]);

  const pedido = params.get('ver');
  const elegido = conPanel && vista === 'list' ? (pedido === 'ninguno' ? null : (visibles.find((p) => p.id === pedido) ?? visibles[0] ?? null)) : null;
  function elegir(id: string | null) {
    const p = new URLSearchParams(params);
    p.set('ver', id ?? 'ninguno');
    setParams(p, { replace: true });
  }

  function openNew() {
    setEditing(null);
    setModalOpen(true);
  }
  function openEdit(p: ApiProduct) {
    setEditing(p);
    setModalOpen(true);
  }
  function handleSaved(p: ApiProduct) {
    setProducts((prev) => {
      const xs = prev ?? [];
      const i = xs.findIndex((x) => x.id === p.id);
      if (i === -1) return [p, ...xs];
      const next = [...xs];
      next[i] = p;
      return next;
    });
  }
  async function handleDelete(p: ApiProduct) {
    if (!(await preguntar(`¿Eliminar "${p.name}"?`))) return;
    const before = products;
    setProducts((prev) => (prev ?? []).filter((x) => x.id !== p.id));
    try {
      await productsApi.delete(p.id);
      toast.success('Producto eliminado');
    } catch (err) {
      toast.error(`No se pudo eliminar: ${(err as Error).message}`);
      setProducts(before);
    }
  }
  // CV-200: destacar en la tienda (solo si la tienda web está prendida)
  async function cambiarDestacado(p: ApiProduct, destacado: boolean) {
    handleSaved({ ...p, destacado });
    try {
      handleSaved(await productsApi.update(p.id, { destacado }));
      toast.success(destacado ? 'Ahora sale en Destacados, arriba de tu tienda' : 'Salió de Destacados');
    } catch (err) {
      handleSaved(p);
      toast.error((err as Error).message);
    }
  }
  async function cambiarActivo(p: ApiProduct, active: boolean) {
    handleSaved({ ...p, active });
    try {
      handleSaved(await productsApi.update(p.id, { active }));
      toast.success(active ? 'Producto activado' : 'Producto desactivado');
    } catch (err) {
      handleSaved(p);
      toast.error((err as Error).message);
    }
  }

  const segmentos = (
    [
      ['todos', 'Todos'],
      ['servicio', 'Servicios'],
      ['digital', 'Digitales'],
      ['fisico', 'Físicos'],
    ] as const
  )
    // En el celular, los tipos que no tiene no ocupan lugar
    .filter(([id]) => esCompu || id === 'todos' || counts[id] > 0)
    .map(([id, nombre]) => ({ id, nombre, cantidad: counts[id] }));

  const tabla = (
    <table className="w-full">
      <thead>
        <tr className="h-10 bg-caja text-2sm text-tinta-3">
          <th className="px-3 py-2.5 text-start font-medium">Producto</th>
          <th className="px-3 py-2.5 text-start font-medium">Tipo</th>
          <th className="px-3 py-2.5 text-start font-medium">Precio</th>
          <th className="px-3 py-2.5 text-start font-medium">Estado</th>
          <th className="px-3 py-2.5 text-start font-medium">Acción</th>
          <th className="w-11" />
        </tr>
      </thead>
      <tbody>
        {visibles.map((p) => {
          const activo = elegido?.id === p.id;
          return (
            <tr
              key={p.id}
              onClick={() => (conPanel ? elegir(p.id) : openEdit(p))}
              aria-selected={activo || undefined}
              className={cn('cursor-pointer border-t border-borde-suave transition-colors', activo ? 'bg-caja' : 'hover:bg-caja/60', !p.active && '[&_td:first-child]:opacity-70')}
              data-fila-producto={p.id}
            >
              <td className="px-3 py-3">
                <div className="flex min-w-0 items-center gap-3">
                  <Icono p={p} />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{p.name}</p>
                    {p.description && <p className="line-clamp-2 max-w-[22rem] text-2sm text-ink-soft">{p.description}</p>}
                  </div>
                </div>
              </td>
              <td className="px-3 py-3 whitespace-nowrap">
                <PastillaTipo kind={p.kind} />
              </td>
              <td className="px-3 py-3 text-sm whitespace-nowrap tabular-nums">
                {precioDeProducto(p)}
                {stockBajo(p) && (
                  <span className="flex items-center gap-1 text-2xs text-rojo">
                    <AlertTriangle className="size-3" /> Stock {p.stock}
                  </span>
                )}
              </td>
              <td className="px-3 py-3 whitespace-nowrap">
                <EstadoProducto p={p} />
              </td>
              <td className="px-3 py-3">
                {puedeMandar && p.active && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={(e) => {
                      e.stopPropagation();
                      setMandar(p);
                    }}
                    title="Mandar el link a un cliente"
                    data-mandar-producto-boton
                  >
                    Mandar
                  </Button>
                )}
              </td>
              <td className="px-1 py-3 text-end">
                <MenuProducto p={p} onEditar={() => openEdit(p)} onBorrar={() => handleDelete(p)} onActivo={(v) => cambiarActivo(p, v)} onDestacar={conTienda ? (v) => cambiarDestacado(p, v) : undefined} />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  const cuadricula = (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
      {visibles.map((p) => (
        <li key={p.id} className={cn('flex flex-col gap-3 rounded-2xl border border-borde-suave bg-panel shadow-apoyado p-4', !p.active && 'opacity-70')}>
          <div className="flex items-start justify-between gap-2">
            <Icono p={p} />
            <MenuProducto p={p} onEditar={() => openEdit(p)} onBorrar={() => handleDelete(p)} onActivo={(v) => cambiarActivo(p, v)} onDestacar={conTienda ? (v) => cambiarDestacado(p, v) : undefined} />
          </div>
          <button type="button" onClick={() => openEdit(p)} className="min-w-0 text-left">
            <p className="line-clamp-2 text-sm font-semibold">{p.name}</p>
            {p.description && <p className="line-clamp-2 text-2sm text-ink-soft">{p.description}</p>}
          </button>
          <div className="mt-auto flex items-center justify-between gap-2">
            <span className="text-sm font-semibold tabular-nums">{precioDeProducto(p)}</span>
            <EstadoProducto p={p} />
          </div>
          {puedeMandar && p.active && (
            <Button size="sm" variant="outline" onClick={() => setMandar(p)} data-mandar-producto-boton>
              <SendHorizontal /> Mandar
            </Button>
          )}
        </li>
      ))}
    </ul>
  );

  /** Celular: una lista; cada uno con su "Mandar". */
  const listaCelular = (
    <ul className="-mx-4 divide-y divide-line-soft border-y border-line-soft">
      {visibles.map((p) => (
        <li key={p.id} className={cn('flex gap-3 px-4 py-4', !p.active && '[&_.atenuar]:opacity-70')}>
          <span className="atenuar">
            <Icono p={p} />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <div className="flex items-start gap-2">
              <button type="button" onClick={() => openEdit(p)} className="atenuar min-w-0 flex-1 text-left">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-base font-semibold">{p.name}</span>
                  <PastillaTipo kind={p.kind} />
                </span>
                {p.description && <span className="mt-0.5 line-clamp-2 block text-sm text-ink-soft">{p.description}</span>}
              </button>
              <MenuProducto p={p} onEditar={() => openEdit(p)} onBorrar={() => handleDelete(p)} onActivo={(v) => cambiarActivo(p, v)} onDestacar={conTienda ? (v) => cambiarDestacado(p, v) : undefined} />
            </div>
            <div className="flex items-center gap-5">
              <span className="text-base font-semibold tabular-nums">{precioDeProducto(p)}</span>
              <EstadoProducto p={p} />
            </div>
            {puedeMandar && p.active && (
              <div className="flex flex-col gap-2">
                {/* Todas las tarjetas iguales (04/10): copiar el link está en el ⋮ */}
                <Button variant="outline" onClick={() => setMandar(p)} data-mandar-producto-boton>
                  <SendHorizontal /> Mandar a una charla
                </Button>
              </div>
            )}
          </div>
        </li>
      ))}
    </ul>
  );

  const contenido = (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Buscar productos</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-faint" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar productos…"
            className="h-9 w-full rounded-full border border-transparent bg-caja-2 transition-colors hover:bg-presionado/70 focus:bg-panel ps-9 pe-3 text-sm placeholder:text-ink-faint focus:border-borde-fuerte focus:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30 lg:h-8"
          />
        </label>
        <Segmentado etiqueta="Tipo" rol="tab" ancho opciones={segmentos} actual={filtro} onCambio={setFiltro} className="[&>button]:flex-1 lg:[&>button]:flex-none" />
        {esCompu && (
          <Segmentado
            etiqueta="Vista"
            opciones={[
              { id: 'list', nombre: <span className="sr-only">Lista</span>, icono: List },
              { id: 'grid', nombre: <span className="sr-only">Cuadrícula</span>, icono: LayoutGrid },
            ]}
            actual={viewMode}
            onCambio={setViewMode}
            className="self-center"
          />
        )}
      </div>
      {products === null ? (
        <div className="flex flex-col gap-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-16 rounded-xl" />
          ))}
        </div>
      ) : !visibles.length ? (
        <Vacio
          icon={Package}
          titulo={lista.length ? 'No hay productos con ese filtro' : 'Todavía no cargaste productos'}
          texto={lista.length ? 'Probá con otra palabra o elegí "Todos".' : 'Cargá lo que vendés: después lo mandás a una charla con un toque y el agente también lo puede ofrecer.'}
          accion={
            !lista.length && (
              <Button onClick={openNew}>
                <Plus /> Nuevo producto
              </Button>
            )
          }
        />
      ) : !esCompu ? (
        listaCelular
      ) : vista === 'grid' ? (
        cuadricula
      ) : (
        <div className="overflow-x-auto rounded-xl border border-borde bg-panel">{tabla}</div>
      )}
    </div>
  );

  return (
    <div className="container-fluid flex flex-col gap-5 pt-5 pb-8 lg:gap-6 lg:pt-8">
      <header className="flex items-center justify-between gap-3 border-b border-line pb-5">
        <div className="min-w-0">
          <h1 className="sr-only">Productos</h1>
          <p className="text-sm text-ink-soft">{products === null ? 'Cargando…' : <><strong className="me-1 text-[2rem] leading-none font-semibold tracking-[-0.03em] text-ink tabular-nums">{products.length}</strong> productos</>}</p>
          <p className="mt-2 max-w-prose text-2xs text-ink-soft">Compartí tus servicios y productos en tus conversaciones.</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button variant="ghost" onClick={() => setSettingsOpen(true)} className="hidden lg:inline-flex">
            <Settings2 /> Categorías
          </Button>
          <Button onClick={openNew} aria-label="Nuevo producto">
            <Plus /> <span className="hidden sm:inline">Nuevo producto</span>
          </Button>
        </div>
      </header>

      {elegido ? (
        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_380px] 2xl:grid-cols-[minmax(0,1fr)_420px]">
          {contenido}
          <PanelProducto p={elegido} onCerrar={() => elegir(null)} onEditar={() => openEdit(elegido)} onMandar={puedeMandar ? () => setMandar(elegido) : undefined} />
        </div>
      ) : (
        contenido
      )}

      <MandarProducto producto={mandar} onOpenChange={(v) => !v && setMandar(null)} />
      <ProductModal
        open={modalOpen}
        onOpenChange={(o) => {
          setModalOpen(o);
          if (!o) setEditing(null);
        }}
        editing={editing}
        categories={categories}
        onSaved={handleSaved}
        onCategoryCreated={(cat) => setCategories((prev) => [...prev, cat])}
      />
      <InPageSettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} title="Categorías de productos" description="Gestioná las categorías que agrupan tu catálogo.">
        <ProductCategoriesTab onChange={loadAll} />
      </InPageSettingsDialog>
    </div>
  );
}
