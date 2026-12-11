/**
 * CV-210 (Maxi, 13/10) · Promos automáticas (Fidelización → Promos). Se aplican
 * solas, sin código, en el POS, la tienda y los pedidos: "20% en bebidas",
 * "2x1 en empanadas" o "Picada a $25.000"; para todo, algunos productos o
 * una categoría; con días, horario y fechas opcionales. A cada producto le
 * toca la que más le conviene al cliente (no se suman).
 */
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Plus, Sparkles, Trash2 } from '@/components/iconos';
import { Estado } from '@/components/halyon/piezas';
import { ElegirFecha, ElegirHora } from '@/components/halyon/fecha';
import { Segmentado } from '@/components/halyon/pestanas';
import { CLASE_CAMPO } from '@/components/halyon/ventana-crear';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { preguntar } from '@/lib/preguntar';
import { productCategoriesApi, productsApi, promosApi, type ApiProduct, type ApiProductCategory, type CanalPromo, type DatosPromo, type Promo, type TipoPromo } from '@/lib/crm-api';
import { monto } from '@/lib/formato';
import { cn } from '@/lib/utils';

const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const CANALES: { id: CanalPromo; nombre: string }[] = [
  { id: 'pos', nombre: 'POS' },
  { id: 'tienda', nombre: 'Tienda' },
  { id: 'pedidos', nombre: 'Pedidos' },
];
const soloNumero = (t: string) => t.replace(/[^\d]/g, '');

/** "Lun a Vie · 18:00 a 20:00 · hasta el 31/10", o "Siempre". */
export function cuandoValePromo(p: Pick<Promo, 'dias' | 'hora_desde' | 'hora_hasta' | 'desde' | 'hasta'>) {
  const partes: string[] = [];
  if (p.dias?.length) partes.push(p.dias.map((d) => DIAS[d]).join(', '));
  if (p.hora_desde || p.hora_hasta) partes.push(`${p.hora_desde ?? '00:00'} a ${p.hora_hasta ?? '24:00'}`);
  if (p.desde) partes.push(`desde el ${p.desde.slice(8, 10)}/${p.desde.slice(5, 7)}`);
  if (p.hasta) partes.push(`hasta el ${p.hasta.slice(8, 10)}/${p.hasta.slice(5, 7)}`);
  return partes.length ? partes.join(' · ') : 'Siempre';
}

function VentanaPromo({ open, onOpenChange, promo, onGuardada }: { open: boolean; onOpenChange: (v: boolean) => void; promo: Promo | null; onGuardada: (p: Promo) => void }) {
  const { workspace } = useWorkspace();
  const moneda = workspace?.moneda ?? 'ARS';
  const [nombre, setNombre] = useState('');
  const [tipo, setTipo] = useState<TipoPromo>('nxm');
  const [valor, setValor] = useState('');
  const [lleva, setLleva] = useState('2');
  const [paga, setPaga] = useState('1');
  const [alcance, setAlcance] = useState<Promo['alcance']>('productos');
  const [productos, setProductos] = useState<string[]>([]);
  const [categorias, setCategorias] = useState<string[]>([]);
  const [dias, setDias] = useState<number[]>([]);
  const [horaDesde, setHoraDesde] = useState('');
  const [horaHasta, setHoraHasta] = useState('');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [canales, setCanales] = useState<CanalPromo[]>(['pos', 'tienda', 'pedidos']);
  const [catalogo, setCatalogo] = useState<ApiProduct[]>([]);
  const [cats, setCats] = useState<ApiProductCategory[]>([]);
  const [buscar, setBuscar] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (!open) return;
    setNombre(promo?.nombre ?? '');
    setTipo(promo?.tipo ?? 'nxm');
    setValor(promo?.valor != null ? String(promo.valor) : '');
    setLleva(String(promo?.lleva ?? 2));
    setPaga(String(promo?.paga ?? 1));
    setAlcance(promo?.alcance ?? 'productos');
    setProductos(promo?.product_ids ?? []);
    setCategorias(promo?.category_ids ?? []);
    setDias(promo?.dias ?? []);
    setHoraDesde(promo?.hora_desde ?? '');
    setHoraHasta(promo?.hora_hasta ?? '');
    setDesde(promo?.desde ?? '');
    setHasta(promo?.hasta ?? '');
    setCanales(promo?.canales ?? ['pos', 'tienda', 'pedidos']);
    setBuscar('');
    setGuardando(false);
    productsApi.list({ active: true }).then(setCatalogo, () => setCatalogo([]));
    productCategoriesApi.list().then(setCats, () => setCats([]));
  }, [open, promo]);

  const visibles = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    return catalogo.filter((p) => !q || p.name.toLowerCase().includes(q)).slice(0, 60);
  }, [catalogo, buscar]);

  async function guardar() {
    if (guardando) return;
    if (nombre.trim().length < 2) return toast.error('Ponele un nombre (ej: 2x1 en empanadas).');
    if (tipo === 'porcentaje' && !(Number(valor) > 0 && Number(valor) <= 100)) return toast.error('El porcentaje va de 1 a 100.');
    if (tipo === 'precio' && !Number(valor)) return toast.error('Escribí el precio especial.');
    if (tipo === 'nxm' && !(Number(paga) >= 1 && Number(paga) < Number(lleva))) return toast.error('"Paga" tiene que ser menos que "lleva" (por ejemplo, lleva 2 y paga 1).');
    if (alcance === 'productos' && !productos.length) return toast.error('Elegí al menos un producto.');
    if (alcance === 'categorias' && !categorias.length) return toast.error('Elegí al menos una categoría.');
    if (!canales.length) return toast.error('Elegí dónde vale (POS, tienda o pedidos).');
    const datos: DatosPromo = {
      nombre: nombre.trim(),
      tipo,
      valor: tipo === 'nxm' ? null : Number(valor),
      lleva: tipo === 'nxm' ? Number(lleva) : null,
      paga: tipo === 'nxm' ? Number(paga) : null,
      alcance,
      product_ids: alcance === 'productos' ? productos : [],
      category_ids: alcance === 'categorias' ? categorias : [],
      dias: dias.length && dias.length < 7 ? dias : null,
      hora_desde: horaDesde || null,
      hora_hasta: horaHasta || null,
      desde: desde || null,
      hasta: hasta || null,
      canales,
    };
    setGuardando(true);
    try {
      const p = promo ? await promosApi.cambiar(promo.id, datos) : await promosApi.crear(datos);
      onGuardada(p);
      toast.success(promo ? 'Promo guardada' : `Listo: "${p.nombre}" ya se aplica sola`);
      onOpenChange(false);
    } catch (e) {
      toast.error((e as Error).message);
      setGuardando(false);
    }
  }

  const alternar = <T,>(xs: T[], x: T) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);
  const chip = (on: boolean) => cn('inline-flex h-8 items-center rounded-full border px-3 text-2sm transition-colors', on ? 'border-ink bg-ink text-sheet' : 'border-line-strong hover:border-ink-faint');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-[560px]" data-ventana-promo>
        <DialogHeader>
          <DialogTitle>{promo ? promo.nombre : 'Nueva promo'}</DialogTitle>
          <DialogDescription>Se aplica sola, sin código. Si a un producto le tocan dos promos, va la que más le conviene al cliente.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-5">
          <label className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">Nombre</span>
            <input value={nombre} onChange={(e) => setNombre(e.target.value.slice(0, 80))} placeholder="Ej: 2x1 en empanadas" className={CLASE_CAMPO} data-promo-nombre />
          </label>

          <div className="flex flex-col gap-2">
            <span className="text-2sm font-medium">Qué hace</span>
            <Segmentado
              etiqueta="Tipo de promo"
              ancho
              opciones={[
                { id: 'nxm', nombre: 'Lleva X, paga Y' },
                { id: 'porcentaje', nombre: 'Porcentaje' },
                { id: 'precio', nombre: 'Precio especial' },
              ]}
              actual={tipo}
              onCambio={setTipo}
            />
            {tipo === 'nxm' && (
              <p className="flex flex-wrap items-center gap-2 text-sm">
                Lleva
                <input value={lleva} onChange={(e) => setLleva(soloNumero(e.target.value).slice(0, 2))} inputMode="numeric" aria-label="Lleva" className={cn(CLASE_CAMPO, 'w-16 text-center')} data-promo-lleva />
                y paga
                <input value={paga} onChange={(e) => setPaga(soloNumero(e.target.value).slice(0, 2))} inputMode="numeric" aria-label="Paga" className={cn(CLASE_CAMPO, 'w-16 text-center')} data-promo-paga />
                <span className="text-ink-soft">(las gratis son las más baratas)</span>
              </p>
            )}
            {tipo === 'porcentaje' && (
              <p className="flex items-center gap-2 text-sm">
                <input value={valor} onChange={(e) => setValor(soloNumero(e.target.value).slice(0, 3))} inputMode="numeric" placeholder="20" aria-label="Porcentaje" className={cn(CLASE_CAMPO, 'w-20 text-right')} data-promo-valor />% de descuento
              </p>
            )}
            {tipo === 'precio' && (
              <p className="flex items-center gap-2 text-sm">
                Queda a $
                <input value={valor} onChange={(e) => setValor(soloNumero(e.target.value))} inputMode="numeric" placeholder="25000" aria-label="Precio especial" className={cn(CLASE_CAMPO, 'w-32 text-right tabular-nums')} data-promo-valor />
                {Number(valor) > 0 && <span className="text-ink-soft">({monto(Number(valor), moneda)})</span>}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-2sm font-medium">Para qué</span>
            <Segmentado
              etiqueta="Para qué productos"
              ancho
              opciones={[
                { id: 'productos', nombre: 'Algunos productos' },
                { id: 'categorias', nombre: 'Categorías' },
                { id: 'todo', nombre: 'Todo' },
              ]}
              actual={alcance}
              onCambio={setAlcance}
            />
            {alcance === 'productos' && (
              <div className="flex flex-col gap-2">
                <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar producto" className={CLASE_CAMPO} aria-label="Buscar producto" />
                <div className="flex max-h-44 flex-wrap gap-1.5 overflow-y-auto" data-promo-productos>
                  {visibles.map((p) => (
                    <button key={p.id} type="button" onClick={() => setProductos((xs) => alternar(xs, p.id))} className={chip(productos.includes(p.id))}>
                      {p.name}
                    </button>
                  ))}
                  {!visibles.length && <p className="text-2sm text-ink-soft">No hay productos con ese nombre.</p>}
                </div>
                {productos.length > 0 && <p className="text-2xs text-ink-soft">{productos.length === 1 ? '1 producto elegido' : `${productos.length} productos elegidos`}</p>}
              </div>
            )}
            {alcance === 'categorias' && (
              <div className="flex flex-wrap gap-1.5">
                {cats.map((c) => (
                  <button key={c.id} type="button" onClick={() => setCategorias((xs) => alternar(xs, c.id))} className={chip(categorias.includes(c.id))}>
                    {c.name}
                  </button>
                ))}
                {!cats.length && <p className="text-2sm text-ink-soft">Todavía no hay categorías: se arman en Productos.</p>}
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-2sm font-medium">
              Cuándo <span className="font-normal text-ink-soft">(opcional: sin elegir, vale siempre)</span>
            </span>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Días">
              {DIAS.map((d, i) => (
                <button key={d} type="button" aria-pressed={dias.includes(i)} onClick={() => setDias((xs) => alternar(xs, i).sort())} className={chip(dias.includes(i))}>
                  {d}
                </button>
              ))}
            </div>
            <p className="flex flex-wrap items-center gap-2 text-sm">
              De
              <ElegirHora paso={30} desde="00:00" hasta="23:30" value={horaDesde} onChange={setHoraDesde} aria-label="Desde la hora" className="w-28" />a
              <ElegirHora paso={30} desde="00:00" hasta="23:30" value={horaHasta} onChange={setHoraHasta} aria-label="Hasta la hora" className="w-28" />
              {(horaDesde || horaHasta) && (
                <button type="button" onClick={() => (setHoraDesde(''), setHoraHasta(''))} className="text-2sm text-ink-soft underline decoration-line-strong underline-offset-2 hover:text-ink">
                  Todo el día
                </button>
              )}
              <span className="text-ink-soft">(happy hour)</span>
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <ElegirFecha value={desde} onChange={setDesde} placeholder="Desde hoy" borrable aria-label="Desde" />
              <ElegirFecha value={hasta} onChange={setHasta} placeholder="Sin fecha de fin" borrable aria-label="Hasta" />
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-2sm font-medium">Dónde vale</span>
            <div className="flex flex-wrap gap-1.5">
              {CANALES.map((c) => (
                <button key={c.id} type="button" aria-pressed={canales.includes(c.id)} onClick={() => setCanales((xs) => alternar(xs, c.id))} className={chip(canales.includes(c.id))}>
                  {c.nombre}
                </button>
              ))}
            </div>
          </div>
        </div>
        <DialogFooter className="mt-5 gap-2 sm:gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button onClick={() => void guardar()} disabled={guardando} data-promo-guardar>
            {promo ? 'Guardar' : 'Crear promo'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Fidelización → Promos: la lista, con si vale ahora. */
export function PromosPedidos() {
  const [promos, setPromos] = useState<Promo[] | null>(null);
  const [editando, setEditando] = useState<{ promo: Promo | null } | null>(null);

  const cargar = () => promosApi.lista().then(setPromos, () => setPromos([]));
  useEffect(() => {
    void cargar();
  }, []);

  async function pausar(p: Promo, activa: boolean) {
    try {
      await promosApi.cambiar(p.id, { activa });
      void cargar();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  async function borrar(p: Promo) {
    if (!(await preguntar(`¿Borrar la promo "${p.nombre}"? Deja de aplicarse; los pedidos que la usaron la siguen mostrando.`, { si: 'Borrar' }))) return;
    try {
      await promosApi.borrar(p.id);
      setPromos((xs) => (xs ?? []).filter((x) => x.id !== p.id));
      toast.success('Promo borrada');
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <section className="flex flex-col gap-4" data-promos>
      <div className="flex items-center justify-end gap-3">
        <Button size="sm" variant="outline" onClick={() => setEditando({ promo: null })} data-nueva-promo>
          <Plus /> Nueva promo
        </Button>
      </div>
      <div className="flex flex-col rounded-xl border border-borde-suave bg-panel shadow-apoyado">
        {promos === null ? (
          <p className="px-4 py-4 text-2sm text-ink-soft">Cargando…</p>
        ) : !promos.length ? (
          <div className="flex items-center gap-3 px-4 py-4 sm:px-5">
            <Sparkles className="size-5 shrink-0 text-ink-soft" />
            <p className="text-2sm text-ink-soft">Todavía no hay promos. Armá un 2x1, un descuento en una categoría o un happy hour: se aplican solos en el POS, la tienda y los pedidos.</p>
          </div>
        ) : (
          <ul className="flex flex-col divide-y divide-line-soft">
            {promos.map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-4 py-3 sm:px-5" data-promo={p.nombre}>
                <button type="button" onClick={() => setEditando({ promo: p })} className="flex min-w-0 flex-1 flex-col items-start gap-0.5 text-left">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold">{p.nombre}</span>
                    <span className="rounded-full bg-paper-2 px-2 py-0.5 text-2xs font-medium">{p.etiqueta}</span>
                    <Estado tono={!p.activa ? 'gris' : p.vale_ahora ? 'verde' : 'ambar'} className="text-2xs">
                      {!p.activa ? 'Pausada' : p.vale_ahora ? 'Vale ahora' : 'Fuera de horario'}
                    </Estado>
                  </span>
                  <span className="text-2xs text-ink-soft">
                    {[cuandoValePromo(p), p.alcance === 'todo' ? 'todo el catálogo' : p.alcance === 'productos' ? `${p.product_ids.length} ${p.product_ids.length === 1 ? 'producto' : 'productos'}` : `${p.category_ids.length} ${p.category_ids.length === 1 ? 'categoría' : 'categorías'}`, p.canales.length < 3 ? `solo en ${p.canales.map((c) => CANALES.find((x) => x.id === c)?.nombre).join(' y ')}` : null]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </button>
                <Switch checked={p.activa} onCheckedChange={(v) => void pausar(p, v)} aria-label={`Promo ${p.nombre} activa`} />
                <button type="button" onClick={() => void borrar(p)} aria-label={`Borrar la promo ${p.nombre}`} className="flex size-8 items-center justify-center rounded-md text-ink-faint hover:bg-paper-2 hover:text-rojo">
                  <Trash2 className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <VentanaPromo open={!!editando} onOpenChange={(v) => !v && setEditando(null)} promo={editando?.promo ?? null} onGuardada={() => void cargar()} />
    </section>
  );
}
