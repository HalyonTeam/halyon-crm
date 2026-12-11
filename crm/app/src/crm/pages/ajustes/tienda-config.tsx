/**
 * Configuración → Tu tienda (CV-208, 13/10 noche). Maxi: "que se demuestre
 * que es una página de ellos, que se puedan cambiar los colores, el banner y
 * los productos destacados". Todo en una pantalla, con la tienda al costado
 * cambiando mientras se edita: el color, la portada (color con textura o su
 * foto), el título y la bienvenida, qué productos van destacados y los datos
 * de contacto. Los destacados se guardan al tocarlos; lo demás, con "Guardar".
 */
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Check, Clock, ExternalLink, ImagePlus, Star, Store, Truck } from '@/components/iconos';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { productsApi, propiedadesPaginaApi, urlApi, type ApiProduct, type DatosPaginaPropiedades, type PaginaPropiedades } from '@/lib/crm-api';
import { colores } from '@/lib/color-marca';
import { monto } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { achicar, CambiarDireccion, Enlace } from './turnos-pagina';
import { DOMINIO_PAGINAS } from '@/lib/pagina-propia';

const CAMPOS = ['titulo', 'bienvenida', 'direccion', 'whatsapp', 'instagram', 'telefono', 'mail', 'mostrar_horarios', 'color'] as const;

/** Colores que quedan bien con texto blanco encima (y el negro, para los que no quieren color). */
export const COLORES_TIENDA = [
  { hex: '#7A3B2E', nombre: 'Terracota' },
  { hex: '#B5452D', nombre: 'Ladrillo' },
  { hex: '#C2782B', nombre: 'Mostaza' },
  { hex: '#1E6B52', nombre: 'Verde' },
  { hex: '#1F4E8C', nombre: 'Azul' },
  { hex: '#5B3B8C', nombre: 'Violeta' },
  { hex: '#A8456B', nombre: 'Frambuesa' },
  { hex: '#1A1712', nombre: 'Negro' },
] as const;

const MAX_DESTACADOS = 8;
const tono = (hex: string, cuanto = 14) => `color-mix(in srgb, ${hex} ${cuanto}%, var(--sheet))`;

export function ConfigTienda({ d, alCambiar }: { d: DatosPaginaPropiedades; alCambiar: (x: DatosPaginaPropiedades) => void }) {
  const { workspace } = useWorkspace();
  const [p, setP] = useState<PaginaPropiedades>({ ...d.pagina, color: d.pagina.color ?? '' });
  const [guardando, setGuardando] = useState(false);
  const [subiendo, setSubiendo] = useState(false);
  const [productos, setProductos] = useState<ApiProduct[] | null>(null);
  const archivo = useRef<HTMLInputElement>(null);
  const cambio = CAMPOS.some((k) => JSON.stringify(p[k] ?? '') !== JSON.stringify(d.pagina[k] ?? ''));

  useEffect(() => {
    productsApi
      .list({ active: true })
      .then((x) => setProductos(x.filter((y) => Number(y.precio) > 0)))
      .catch(() => setProductos([]));
  }, []);

  const colorMarca = workspace?.brand_color ?? null;
  const colorElegido = p.color || colorMarca || '#1A1712';
  const portadaUrl = p.portada ? urlApi(`/api/public/negocio/${d.slug}/portada?v=${p.portada_version ?? 1}`) : null;
  const destacados = (productos ?? []).filter((x) => x.destacado);

  async function guardar() {
    setGuardando(true);
    try {
      const x = await propiedadesPaginaApi.guardar({
        titulo: p.titulo.trim(),
        bienvenida: p.bienvenida.trim(),
        direccion: p.direccion.trim(),
        whatsapp: p.whatsapp.trim(),
        instagram: p.instagram.trim(),
        telefono: p.telefono.trim(),
        mail: p.mail.trim(),
        mostrar_horarios: p.mostrar_horarios,
        color: p.color ?? '',
      });
      alCambiar(x);
      setP({ ...x.pagina, color: x.pagina.color ?? '' });
      toast.success('Tu tienda quedó guardada');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  async function portada(nueva: File | null) {
    setSubiendo(true);
    try {
      const x = await propiedadesPaginaApi.portada(nueva ? await achicar(nueva) : null);
      alCambiar(x);
      setP((v) => ({ ...v, portada: x.pagina.portada, portada_version: x.pagina.portada_version }));
      toast.success(nueva ? 'Portada lista' : 'Ahora la portada usa el color de tu tienda');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSubiendo(false);
      if (archivo.current) archivo.current.value = '';
    }
  }

  async function destacar(x: ApiProduct) {
    const destacado = !x.destacado;
    if (destacado && destacados.length >= MAX_DESTACADOS) return toast.error(`Hasta ${MAX_DESTACADOS} destacados: sacá uno para sumar otro.`);
    setProductos((v) => v?.map((y) => (y.id === x.id ? { ...y, destacado } : y)) ?? v);
    try {
      await productsApi.update(x.id, { destacado });
    } catch (e) {
      setProductos((v) => v?.map((y) => (y.id === x.id ? { ...y, destacado: !destacado } : y)) ?? v);
      toast.error((e as Error).message);
    }
  }

  const cuantos = d.publicadas === 1 ? '1 producto a la venta' : `${d.publicadas} productos a la venta`;
  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="flex min-w-0 flex-col gap-7">
        <div className="flex flex-col gap-3">
          <Enlace titulo={`Tu dirección (para la bio de Instagram y WhatsApp) · ${cuantos}`} link={d.link} />
          <CambiarDireccion actual={d.slug} dominio={d.dominio ?? DOMINIO_PAGINAS} guardar={propiedadesPaginaApi.cambiarDireccion} onCambio={() => propiedadesPaginaApi.ver().then(alCambiar).catch(() => {})} />
        </div>

        {/* El color */}
        <Parte titulo="El color de tu tienda" ayuda="Pinta la portada, los botones y lo que el cliente elige.">
          <div className="flex flex-wrap gap-2.5" role="radiogroup" aria-label="Color de la tienda" data-colores-tienda>
            {colorMarca && (
              <MuestraColor hex={colorMarca} nombre="El de tu marca" elegido={!p.color} onClick={() => setP({ ...p, color: '' })} />
            )}
            {COLORES_TIENDA.filter((c) => c.hex.toLowerCase() !== colorMarca?.toLowerCase()).map((c) => (
              <MuestraColor key={c.hex} hex={c.hex} nombre={c.nombre} elegido={p.color?.toLowerCase() === c.hex.toLowerCase()} onClick={() => setP({ ...p, color: c.hex })} />
            ))}
            <label className="relative flex size-11 cursor-pointer items-center justify-center rounded-full border-2 border-dashed border-line-strong text-2xs font-semibold text-ink-soft hover:border-ink" title="Otro color">
              Otro
              <input type="color" value={colorElegido} onChange={(e) => setP({ ...p, color: e.target.value })} className="absolute inset-0 cursor-pointer opacity-0" aria-label="Elegir otro color" />
            </label>
          </div>
        </Parte>

        {/* La portada */}
        <Parte titulo="La portada" ayuda="Lo primero que ven. Con el color queda prolija; una foto del local o de tus productos le da más vida.">
          <div className="grid gap-3 sm:grid-cols-2">
            <button type="button" onClick={() => p.portada && void portada(null)} disabled={subiendo} aria-pressed={!p.portada} className={cn('flex flex-col overflow-hidden rounded-2xl border-2 text-left transition-colors', !p.portada ? 'border-ink' : 'border-line-soft hover:border-line-strong')} data-portada-color>
              <span className="relative h-24 w-full" style={{ background: colorElegido }}>
                <span className="absolute inset-0 opacity-[0.14] [background-image:radial-gradient(#fff_1px,transparent_1.6px)] [background-size:14px_14px]" />
              </span>
              <span className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-sm font-medium">
                El color de tu tienda {!p.portada && <Check className="size-4" />}
              </span>
            </button>
            <button type="button" onClick={() => archivo.current?.click()} disabled={subiendo} aria-pressed={!!p.portada} className={cn('flex flex-col overflow-hidden rounded-2xl border-2 text-left transition-colors', p.portada ? 'border-ink' : 'border-line-soft hover:border-line-strong')} data-portada-foto>
              <span className="flex h-24 w-full items-center justify-center bg-paper-2 text-ink-soft">{portadaUrl ? <img src={portadaUrl} alt="" className="size-full object-cover" /> : <ImagePlus className="size-7" />}</span>
              <span className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-sm font-medium">
                {subiendo ? 'Subiendo…' : p.portada ? 'Tu foto (tocá para cambiarla)' : 'Subir una foto'} {p.portada && <Check className="size-4" />}
              </span>
            </button>
          </div>
          <input ref={archivo} type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && portada(e.target.files[0])} />
        </Parte>

        {/* Los textos */}
        <Parte titulo="Lo que dice arriba">
          <label className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">Título</span>
            <Input value={p.titulo} maxLength={80} onChange={(e) => setP({ ...p, titulo: e.target.value })} placeholder="Ej.: Picadas y productos de campo, con envío en Tandil" />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">Bienvenida</span>
            <Textarea rows={3} value={p.bienvenida} maxLength={600} onChange={(e) => setP({ ...p, bienvenida: e.target.value })} placeholder="Ej.: Elegí lo que quieras y te lo llevamos a tu casa, o pasalo a retirar por el local." />
          </label>
        </Parte>

        {/* Los destacados */}
        <Parte titulo="Destacados" ayuda={`Van arriba de todo, en una fila que se desliza. Tocá un producto para sumarlo o sacarlo (hasta ${MAX_DESTACADOS}). Se guarda al tocarlo.`}>
          {productos === null ? (
            <div className="h-28 animate-pulse rounded-2xl bg-paper-2" />
          ) : !productos.length ? (
            <p className="rounded-xl bg-paper-2 px-4 py-3 text-2sm text-ink-soft">Todavía no hay productos activos con precio. Cargalos en Productos y aparecen acá.</p>
          ) : (
            <>
              <p className="text-2sm font-medium text-ink-soft" data-cuantos-destacados>
                {destacados.length ? `Elegiste ${destacados.length} de ${MAX_DESTACADOS}` : 'Todavía no elegiste ninguno'}
              </p>
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2.5">
                {productos.slice(0, 60).map((x) => (
                  <li key={x.id}>
                    <button type="button" onClick={() => void destacar(x)} aria-pressed={!!x.destacado} className={cn('group flex w-full flex-col overflow-hidden rounded-2xl border-2 bg-sheet text-left transition-colors', x.destacado ? '' : 'border-line-soft hover:border-line-strong')} style={x.destacado ? { borderColor: colorElegido } : undefined} data-destacar-en-tienda={x.name}>
                      <span className="relative aspect-square w-full bg-paper-2">
                        {x.image_url ? <img src={x.image_url} alt="" loading="lazy" className="size-full object-cover" /> : <span className="flex size-full items-center justify-center text-2xl font-bold" style={{ background: tono(colorElegido), color: colorElegido }}>{x.name.charAt(0).toUpperCase()}</span>}
                        <span className={cn('absolute top-1.5 right-1.5 flex size-7 items-center justify-center rounded-full shadow-apoyado transition-colors', x.destacado ? 'text-white' : 'bg-sheet/90 text-ink-faint')} style={x.destacado ? { background: colorElegido } : undefined}>
                          <Star className={cn('size-4', x.destacado && 'fill-current')} />
                        </span>
                      </span>
                      <span className="px-2 py-1.5"><span className="line-clamp-2 text-2xs leading-tight font-medium">{x.name}</span></span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Parte>

        {/* El contacto */}
        <Parte titulo="Contacto y horarios" ayuda="Se ven en la tarjeta de datos, debajo de la portada, y al pie de la tienda.">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 sm:col-span-2">
              <span className="text-2sm font-medium">Dirección del local</span>
              <Input value={p.direccion} maxLength={160} onChange={(e) => setP({ ...p, direccion: e.target.value })} placeholder="Ej.: Pinto 540, Tandil" />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-2sm font-medium">WhatsApp para consultas</span>
              <Input value={p.whatsapp} maxLength={40} inputMode="tel" onChange={(e) => setP({ ...p, whatsapp: e.target.value })} placeholder="Ej.: 54 9 249 412 3456" data-whatsapp-pagina />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-2sm font-medium">Instagram</span>
              <Input value={p.instagram} maxLength={60} onChange={(e) => setP({ ...p, instagram: e.target.value })} placeholder="@tunegocio" />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-2sm font-medium">Teléfono</span>
              <Input value={p.telefono} maxLength={40} inputMode="tel" onChange={(e) => setP({ ...p, telefono: e.target.value })} placeholder="Ej.: 249 442 1234" />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-2sm font-medium">Mail para consultas</span>
              <Input value={p.mail} maxLength={200} type="email" onChange={(e) => setP({ ...p, mail: e.target.value })} placeholder="hola@tunegocio.com" />
            </label>
          </div>
          <label className="flex items-center justify-between gap-3 text-sm">
            Mostrar los horarios de atención
            <Switch checked={p.mostrar_horarios} onCheckedChange={(v) => setP({ ...p, mostrar_horarios: v })} />
          </label>
        </Parte>

        {/* Con cambios sin guardar, la barra queda a mano abajo; si no, va al final sin tapar nada */}
        <div className={cn('z-10 flex flex-wrap items-center gap-3 rounded-2xl border p-3', cambio ? 'sticky bottom-3 border-line-soft bg-sheet/95 shadow-flotante backdrop-blur sm:bottom-4' : 'border-transparent')}>
          <Button disabled={!cambio || guardando} onClick={guardar} data-guardar-tienda>
            {guardando ? 'Guardando…' : cambio ? 'Guardar mi tienda' : 'Tienda guardada'}
          </Button>
          <a href={d.link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-soft hover:text-ink">
            <ExternalLink className="size-4" /> Ver mi tienda
          </a>
          {cambio && <span className="text-2sm text-ink-soft">Tenés cambios sin guardar.</span>}
        </div>
      </div>

      <aside className="hidden xl:sticky xl:top-[calc(var(--carteles-arriba,0px)+1.5rem)] xl:block">
        <p className="mb-2 text-center text-2xs font-medium text-ink-soft">Así la ven tus clientes</p>
        <VistaTienda p={p} color={colorElegido} portada={portadaUrl} productos={productos ?? []} />
      </aside>
    </div>
  );
}

function Parte({ titulo, ayuda, children }: { titulo: string; ayuda?: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h3 className="text-base font-semibold">{titulo}</h3>
        {ayuda && <p className="mt-0.5 text-2sm text-ink-soft">{ayuda}</p>}
      </div>
      {children}
    </section>
  );
}

function MuestraColor({ hex, nombre, elegido, onClick }: { hex: string; nombre: string; elegido: boolean; onClick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={elegido} onClick={onClick} title={nombre} aria-label={nombre} className={cn('flex size-11 items-center justify-center rounded-full ring-offset-2 ring-offset-sheet transition-[box-shadow,scale] active:scale-95', elegido ? 'ring-2 ring-ink' : 'hover:scale-105')} style={{ background: hex, color: colores(hex).texto }} data-color-tienda={hex}>
      {elegido && <Check className="size-5" />}
    </button>
  );
}

/** La tienda en chiquito, con lo que se está editando (antes de guardar): portada, datos, categorías, destacados y productos. */
function VistaTienda({ p, color, portada, productos }: { p: PaginaPropiedades; color: string; portada: string | null; productos: ApiProduct[] }) {
  const { workspace } = useWorkspace();
  const nombre = workspace?.commercial_name || workspace?.name || 'Tu tienda';
  const c = colores(color);
  const destacados = productos.filter((x) => x.destacado).slice(0, 4);
  const categorias = [...new Map(productos.filter((x) => x.category?.name).map((x) => [x.category!.name, x.image_url])).entries()].slice(0, 3);
  const logo = workspace?.logo_url;
  return (
    <div className="mx-auto w-full max-w-[340px] overflow-hidden rounded-[32px] border-[7px] border-ink/85 bg-paper shadow-pop" data-vista-tienda>
      <div className="max-h-[620px] overflow-y-auto pb-6 [scrollbar-width:thin]">
        <div className="relative overflow-hidden" style={portada ? undefined : { background: c.fondo }}>
          {portada ? (
            <>
              <img src={portada} alt="" className="absolute inset-0 size-full object-cover" />
              <div className="absolute inset-0 bg-gradient-to-r from-black/75 via-black/45 to-black/15" />
            </>
          ) : (
            <div className="absolute inset-0 opacity-[0.12] [background-image:radial-gradient(currentColor_1px,transparent_1.6px)] [background-size:14px_14px]" style={{ color: c.texto }} />
          )}
          <div className="relative flex flex-col gap-2 px-4 pt-5 pb-10" style={{ color: portada ? '#fff' : c.texto }}>
            <div className="flex items-center gap-2">
              {logo ? <img src={logo} alt="" className="size-9 rounded-xl bg-white object-contain p-0.5" /> : <span className="flex size-9 items-center justify-center rounded-xl bg-white text-base font-bold" style={{ color: c.fondo }}>{nombre.charAt(0).toUpperCase()}</span>}
              {p.titulo && <span className="text-2xs font-semibold">{nombre}</span>}
            </div>
            <p className="text-xl leading-tight font-bold tracking-[-0.03em]">{p.titulo || nombre}</p>
            {p.bienvenida && <p className="line-clamp-3 text-2xs leading-snug opacity-90">{p.bienvenida}</p>}
          </div>
        </div>
        <div className="relative z-10 mx-3 -mt-6 flex flex-col gap-2.5 rounded-2xl border border-line-soft bg-sheet p-3 shadow-apoyado">
          <DatoChico color={color} icono={<Store className="size-3.5" />} titulo="Abierto ahora" />
          <DatoChico color={color} icono={<Truck className="size-3.5" />} titulo="Retiro o envío" />
          {p.mostrar_horarios && <DatoChico color={color} icono={<Clock className="size-3.5" />} titulo="Horarios" />}
          {p.whatsapp && <span className="flex h-8 items-center justify-center rounded-xl bg-[#25D366] text-2xs font-semibold text-white">Escribinos</span>}
        </div>
        <div className="mt-4 flex gap-2 px-3">
          {categorias.map(([nombreCat, foto], i) => (
            <span key={nombreCat} className="flex w-[30%] flex-col items-center gap-1 rounded-xl border-2 bg-sheet px-1 py-2" style={i === 0 ? { borderColor: c.fondo, background: tono(color, 10) } : { borderColor: 'transparent' }}>
              <span className="size-8 overflow-hidden rounded-full bg-paper-2">{foto && <img src={foto} alt="" className="size-full object-cover" />}</span>
              <span className="w-full truncate text-center text-[0.625rem] font-medium">{nombreCat}</span>
            </span>
          ))}
        </div>
        {destacados.length > 0 && (
          <div className="mt-4 px-3">
            <p className="flex items-center gap-1 text-2sm font-bold">
              <Star className="size-3.5 fill-current" style={{ color: c.fondo }} /> Destacados
            </p>
            <div className="mt-2 flex gap-2 overflow-hidden">
              {destacados.map((x) => (
                <span key={x.id} className="relative w-[70%] shrink-0 overflow-hidden rounded-xl">
                  {x.image_url ? <img src={x.image_url} alt="" className="aspect-[16/10] w-full object-cover" /> : <span className="block aspect-[16/10] w-full" style={{ background: tono(color) }} />}
                  <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-2 pt-5 pb-1.5 text-[0.625rem] font-semibold text-white">{x.name}</span>
                </span>
              ))}
            </div>
          </div>
        )}
        <div className="mt-4 flex flex-col gap-2 px-3">
          {productos.filter((x) => !x.destacado).slice(0, 3).map((x) => (
            <span key={x.id} className="flex items-center gap-2 rounded-xl bg-sheet p-1.5 shadow-apoyado">
              <span className="size-11 shrink-0 overflow-hidden rounded-lg bg-paper-2">{x.image_url ? <img src={x.image_url} alt="" className="size-full object-cover" /> : null}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-2xs font-semibold">{x.name}</span>
                <span className="block text-2xs font-bold tabular-nums">{monto(Number(x.precio), x.moneda)}</span>
              </span>
              <span className="flex size-6 items-center justify-center rounded-full text-sm leading-none" style={{ background: c.fondo, color: c.texto }}>+</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function DatoChico({ color, icono, titulo }: { color: string; icono: React.ReactNode; titulo: string }) {
  return (
    <span className="flex items-center gap-2 text-2xs font-semibold">
      <span className="flex size-6 items-center justify-center rounded-lg" style={{ background: tono(color, 12), color }}>
        {icono}
      </span>
      {titulo}
    </span>
  );
}
