/**
 * CV-170 · etapa 2: la tienda o el menú del negocio en la web
 * (negocio.tudominio.com o /tienda/:empresa). El cliente elige del catálogo, arma
 * el pedido y lo manda con sus datos; después lo sigue con su link. Sin login.
 * El carrito queda guardado en este navegador por si se va y vuelve.
 *
 * CV-200 (Maxi, 12/10: "tan profesional como la de propiedades"): portada con
 * el logo, título y bienvenida, abierto o cerrado, cómo entrega y horarios,
 * WhatsApp y redes; buscador y categorías fijos arriba; destacados; el
 * catálogo en grilla por categoría con la ficha de cada producto en una
 * ventana; y el contacto al pie. Lo de la portada y los textos sale de
 * Configuración → Tu tienda; los destacados, de Productos.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, Check, Clock, Copy, LayoutGrid, Loader2, Mail, MapPin, Minus, Phone, Plus, Search, ShoppingBag, Star, Store, Tag, Truck, X } from '@/components/iconos';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { tiendaPublicaApi, urlApi, type CuentaPromos, type FormaDePago, type TiendaPublica } from '@/lib/crm-api';
import { IconoWhatsapp } from '@/propiedades/piezas';
import { carritoVigente } from '@/lib/carrito-tienda';
import { colores } from '@/lib/color-marca';
import { monto } from '@/lib/formato';
import { usarIconoDelNegocio } from '@/lib/icono-del-negocio';
import { cn } from '@/lib/utils';
import { CargandoOError, MandarWhatsapp, MarcaDelNegocio, RedesDelNegocio } from './publica';
import { HalyonFirma } from '@/components/brand';
import { ElegirOpciones, hayQueElegir, type OpcionElegida } from '@/crm/pages/pedidos/elegir-opciones';

/** Cada renglón: el producto con sus opciones (la clave junta las dos cosas). */
// CV-190: la variante (talle, tamaño), con su nombre y su precio para mostrarla
type Linea = { product_id: string; cantidad: number; nota: string; opciones: OpcionElegida[]; variante?: { id: string; nombre: string; precio: number | null } | null };
type Carrito = Record<string, Linea>;
const claveDe = (id: string, o: OpcionElegida[], variante: string | null = null) => (o.length || variante ? `${id}|${variante ?? ''}|${o.map((x) => `${x.grupo}:${x.opcion}`).sort().join(',')}` : id);
type Hecho = NonNullable<Awaited<ReturnType<typeof tiendaPublicaApi.pedir>>>;

const NOMBRE_PAGO: Record<FormaDePago, string> = { efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta: 'Tarjeta', otro: 'Otro' };
const CAMPO = 'h-12 w-full rounded-xl border border-line-strong bg-sheet px-3.5 text-base outline-none focus:border-ink focus-visible:ring-[3px] focus-visible:ring-ring/30';

function leerCarrito(slug: string): Carrito {
  try {
    const x = JSON.parse(localStorage.getItem(`tienda:${slug}`) ?? '{}');
    if (!x || typeof x !== 'object') return {};
    // Los carritos guardados antes de las opciones: { [producto]: { cantidad, nota } }
    return Object.fromEntries(Object.entries(x as Record<string, Partial<Linea>>).filter(([, l]) => l && Number(l.cantidad) > 0).map(([k, l]) => [k, { product_id: l.product_id ?? k, cantidad: Number(l.cantidad), nota: l.nota ?? '', opciones: Array.isArray(l.opciones) ? l.opciones : [] }]));
  } catch {
    return {};
  }
}
function guardarCarrito(slug: string, c: Carrito) {
  try {
    if (Object.keys(c).length) localStorage.setItem(`tienda:${slug}`, JSON.stringify(c));
    else localStorage.removeItem(`tienda:${slug}`);
  } catch {
    /* sin almacenamiento: el carrito vive mientras la página esté abierta */
  }
}

function Cantidad({ valor, onCambio, nombre, color, compacta = false }: { valor: number; onCambio: (n: number) => void; nombre: string; color: { fondo: string; texto: string }; compacta?: boolean }) {
  if (!valor) {
    return (
      <button type="button" onClick={() => onCambio(1)} aria-label={`Agregar ${nombre}`} className={cn('flex shrink-0 items-center justify-center rounded-full shadow-apoyado transition-[scale] duration-(--dur-toque) active:scale-[0.92]', compacta ? 'size-9' : 'size-10')} style={{ background: color.fondo, color: color.texto }} data-agregar-producto={nombre}>
        <Plus className="size-5" />
      </button>
    );
  }
  return (
    <div className={cn('flex shrink-0 items-center rounded-full border border-line-strong bg-sheet', compacta ? 'h-9' : 'h-10')}>
      <button type="button" onClick={() => onCambio(valor - 1)} aria-label={`Uno menos de ${nombre}`} className={cn('flex items-center justify-center rounded-full text-ink-soft hover:text-ink', compacta ? 'size-9' : 'size-10')}>
        <Minus className="size-4" />
      </button>
      <span className={cn('text-center font-semibold tabular-nums', compacta ? 'w-5 text-2sm' : 'w-6 text-base')}>{valor}</span>
      <button type="button" onClick={() => onCambio(valor + 1)} aria-label={`Uno más de ${nombre}`} className={cn('flex items-center justify-center rounded-full text-ink-soft hover:text-ink', compacta ? 'size-9' : 'size-10')}>
        <Plus className="size-4" />
      </button>
    </div>
  );
}

type Producto = TiendaPublica['productos'][number];
type Marca = { fondo: string; texto: string };

/** Un tono suave del color del negocio (fondos de lo elegido, etiquetas, productos sin foto). */
const tonoDe = (marca: Marca, cuanto = 14) => `color-mix(in srgb, ${marca.fondo} ${cuanto}%, var(--sheet))`;

/** Un producto sin foto: su inicial sobre un tono suave del color del negocio (antes, un cuadro gris vacío). */
function SinFoto({ nombre, marca, className, tamano = 'normal' }: { nombre: string; marca: Marca; className?: string; tamano?: 'chica' | 'normal' | 'grande' }) {
  return (
    <span className={cn('flex w-full items-center justify-center', className)} style={{ background: tonoDe(marca), color: marca.fondo }} aria-hidden="true">
      <span className={cn('font-bold tracking-[-0.04em]', tamano === 'chica' ? 'text-xl' : tamano === 'grande' ? 'text-7xl' : 'text-5xl')}>{nombre.trim().charAt(0).toUpperCase()}</span>
    </span>
  );
}

/** "− 2 +" chiquito, para la columna del pedido. */
function CantidadChica({ valor, onCambio, nombre }: { valor: number; onCambio: (n: number) => void; nombre: string }) {
  return (
    <div className="flex h-8 shrink-0 items-center rounded-full border border-line-soft bg-paper">
      <button type="button" onClick={() => onCambio(valor - 1)} aria-label={`Uno menos de ${nombre}`} className="flex size-8 items-center justify-center rounded-full text-ink-soft hover:text-ink">
        <Minus className="size-3.5" />
      </button>
      <span className="w-5 text-center text-2sm font-semibold tabular-nums">{valor}</span>
      <button type="button" onClick={() => onCambio(valor + 1)} aria-label={`Uno más de ${nombre}`} className="flex size-8 items-center justify-center rounded-full text-ink-soft hover:text-ink">
        <Plus className="size-3.5" />
      </button>
    </div>
  );
}

/** Un dato del negocio (estado, entrega, horarios): su ícono en un cuadradito y el texto al lado, con aire. */
function DatoTienda({ marca, icono, titulo, detalle, aviso = false, className }: { marca: Marca; icono: React.ReactNode; titulo: string; detalle: string; aviso?: boolean; className?: string }) {
  return (
    <li className={cn('flex min-w-0 items-start gap-3', className)} {...(aviso ? { role: 'status', 'data-tienda-pausada': true } : {})}>
      <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-xl', aviso && 'bg-ambar-bg text-ambar')} style={aviso ? undefined : { background: tonoDe(marca, 12), color: marca.fondo }}>
        {icono}
      </span>
      <span className="min-w-0 pt-0.5">
        <span className={cn('block text-base leading-tight font-semibold', aviso && 'text-ambar')}>{titulo}</span>
        <span className="mt-1 block text-2sm leading-snug text-ink-soft">{detalle}</span>
      </span>
    </li>
  );
}

/** Un bloque del paso de los datos, con su número en un circulito del color del negocio. */
function PasoDatos({ numero, titulo, marca, children }: { numero: number; titulo: string; marca: Marca; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-[22px] border border-line-soft bg-sheet p-5 shadow-apoyado sm:p-6">
      <h2 className="flex items-center gap-3 text-lg font-bold tracking-[-0.01em]">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-full text-2sm font-bold tabular-nums" style={{ background: marca.fondo, color: marca.texto }}>
          {numero}
        </span>
        {titulo}
      </h2>
      {children}
    </section>
  );
}

/** La etiqueta de la promo sobre la foto ("2x1", "20% off"). */
function EtiquetaPromo({ texto, marca }: { texto: string; marca: Marca }) {
  return (
    <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.6875rem] font-bold tracking-wide uppercase shadow-apoyado sm:top-2.5 sm:left-2.5 sm:px-2.5 sm:py-1 sm:text-2xs" style={{ background: marca.fondo, color: marca.texto }} data-promo-producto>
      <Tag className="size-3" /> {texto}
    </span>
  );
}

/**
 * Un producto del catálogo. 13/10 noche (Maxi: "las tarjetas son re altas"):
 * en el celular es un renglón (foto chica a la izquierda); desde tablet, una
 * tarjeta con la foto apaisada, el nombre en un renglón y precio y "+" juntos.
 */
function TarjetaTienda({ p, cantidad, marca, cerrada, retraso, onVer, onCantidad }: { p: Producto; cantidad: number; marca: Marca; cerrada: boolean; retraso: number; onVer: () => void; onCantidad: (n: number) => void }) {
  return (
    <li className={cn('listo-entra group flex gap-3 rounded-[20px] bg-sheet p-2.5 shadow-apoyado transition-shadow sm:flex-col sm:gap-0 sm:rounded-[22px] sm:p-2 [@media(hover:hover)]:hover:shadow-flotante', p.sin_stock && 'opacity-60')} style={{ '--retraso': `${retraso}ms` } as React.CSSProperties} data-producto-tienda={p.nombre}>
      <button type="button" onClick={onVer} className="relative block size-[104px] shrink-0 overflow-hidden rounded-2xl bg-paper-2 text-left sm:aspect-[16/10] sm:size-auto sm:w-full sm:rounded-[16px]" aria-label={`Ver ${p.nombre}`}>
        {p.foto ? <img src={p.foto} alt="" loading="lazy" className="size-full object-cover transition-transform duration-500 motion-safe:group-hover:scale-[1.04]" /> : <SinFoto nombre={p.nombre} marca={marca} className="size-full" />}
        {p.promo && !p.sin_stock && <EtiquetaPromo texto={p.promo} marca={marca} />}
        {cantidad > 0 && <span className="absolute top-2 right-2 hidden size-8 items-center justify-center rounded-full text-sm font-bold tabular-nums shadow-flotante sm:flex" style={{ background: marca.fondo, color: marca.texto }}>{cantidad}</span>}
        {p.sin_stock && <span className="absolute inset-x-0 bottom-0 bg-ink/70 py-1 text-center text-2xs font-medium text-paper sm:py-1.5 sm:text-2sm">Sin stock</span>}
      </button>
      <div className="flex min-w-0 flex-1 flex-col py-0.5 pr-0.5 sm:px-2 sm:pt-3 sm:pb-1">
        <button type="button" onClick={onVer} className="text-left">
          <p className="line-clamp-2 text-base leading-snug font-semibold sm:line-clamp-1">{p.nombre}</p>
          {p.descripcion && <p className="mt-0.5 line-clamp-1 text-2sm text-ink-soft">{p.descripcion}</p>}
        </button>
        <div className="mt-auto flex items-center justify-between gap-2 pt-2">
          <span className="text-base font-bold tracking-[-0.01em] tabular-nums sm:text-lg">{monto(p.precio, p.moneda)}</span>
          {!p.sin_stock && !cerrada && <Cantidad valor={cantidad} onCambio={onCantidad} nombre={p.nombre} color={marca} compacta />}
        </div>
      </div>
    </li>
  );
}

/** La ficha del producto, en una ventana: foto grande, descripción, precio y sumar. */
function DetalleProducto({ p, cantidad, marca, cerrada, onCerrar, onCantidad }: { p: Producto | null; cantidad: number; marca: Marca; cerrada: boolean; onCerrar: () => void; onCantidad: (n: number) => void }) {
  return (
    <Dialog open={!!p} onOpenChange={(v) => !v && onCerrar()}>
      <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-lg" data-detalle-producto>
        {p && (
          <>
            {p.foto ? <img src={p.foto} alt="" className="aspect-[4/3] w-full object-cover" /> : <SinFoto nombre={p.nombre} marca={marca} className="aspect-[4/3]" tamano="grande" />}
            <div className="flex flex-col gap-3 p-5">
              {(p.categoria || p.promo) && (
                <span className="flex flex-wrap items-center gap-2 text-2sm font-medium text-ink-soft">
                  {p.categoria}
                  {p.promo && !p.sin_stock && (
                    <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-2xs font-bold tracking-wide uppercase" style={{ background: marca.fondo, color: marca.texto }}>
                      <Tag className="size-3" /> {p.promo}
                    </span>
                  )}
                </span>
              )}
              <DialogTitle className="text-xl leading-tight font-semibold">{p.nombre}</DialogTitle>
              <DialogDescription className="text-base whitespace-pre-line text-ink-soft">{p.descripcion || ' '}</DialogDescription>
              <div className="flex items-center justify-between gap-3 pt-1">
                <span className="text-xl font-semibold tabular-nums">{monto(p.precio, p.moneda)}</span>
                {p.sin_stock ? <span className="text-base text-ink-soft">Sin stock</span> : !cerrada && <Cantidad valor={cantidad} onCambio={onCantidad} nombre={p.nombre} color={marca} />}
              </div>
              {p.opciones.length > 0 && <p className="text-2sm text-ink-soft">Al sumarlo elegís {p.opciones.map((g) => g.nombre.toLowerCase()).join(', ')}.</p>}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function TiendaPublicaPage({ slugPropio }: { slugPropio?: string }) {
  const params = useParams<{ empresa: string }>();
  const slug = slugPropio ?? params.empresa ?? '';
  const [d, setD] = useState<TiendaPublica | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [carrito, setCarrito] = useState<Carrito>(() => leerCarrito(slug));
  const [categoria, setCategoria] = useState<string | null>(null);
  const [paso, setPaso] = useState<'elegir' | 'datos'>('elegir');
  const [entrega, setEntrega] = useState<'retiro' | 'envio'>('retiro');
  const [direccion, setDireccion] = useState('');
  const [zona, setZona] = useState<string | null>(null);
  const [pago, setPago] = useState<FormaDePago | null>(null);
  const [nombre, setNombre] = useState('');
  const [telefono, setTelefono] = useState('');
  const [nota, setNota] = useState('');
  const [trampa, setTrampa] = useState('');
  const [mandando, setMandando] = useState(false);
  const [problema, setProblema] = useState<string | null>(null);
  const [hecho, setHecho] = useState<Hecho | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [eligiendo, setEligiendo] = useState<TiendaPublica['productos'][number] | null>(null);
  const [buscar, setBuscar] = useState('');
  const [viendo, setViendo] = useState<Producto | null>(null);
  // CV-186: el cupón (se ve el descuento antes; se usa al mandar el pedido)
  const [cupon, setCupon] = useState<{ codigo: string; descuento: number } | null>(null);
  const [codigoCupon, setCodigoCupon] = useState<string | null>(null);
  const [revisandoCupon, setRevisandoCupon] = useState(false);

  useEffect(() => {
    tiendaPublicaApi
      .ver(slug)
      .then((x) => {
        setD(x);
        document.title = `Pedí online · ${x.empresa.nombre}`;
        usarIconoDelNegocio(x.empresa.logo_url);
        if (!x.tienda.entrega.retiro && x.tienda.entrega.envio) setEntrega('envio');
        // Lo que ya no se puede pedir (producto, opción o talle borrado, o sin stock) sale del carrito
        setCarrito((c) => carritoVigente(c, x.productos));
      })
      .catch((e) => setError((e as Error).message));
  }, [slug]);
  useEffect(() => guardarCarrito(slug, carrito), [slug, carrito]);

  const categorias = useMemo(() => [...new Set((d?.productos ?? []).map((p) => p.categoria).filter((c): c is string => !!c))], [d]);
  const lineas = useMemo(
    () =>
      Object.entries(carrito)
        .map(([clave, l]) => ({ clave, l, p: (d?.productos ?? []).find((x) => x.id === l.product_id) }))
        .filter((x): x is { clave: string; l: Linea; p: TiendaPublica['productos'][number] } => !!x.p && x.l.cantidad > 0),
    [d, carrito],
  );
  const precioDe = (x: { l: Linea; p: { precio: number } }) => (x.l.variante?.precio ?? x.p.precio) + x.l.opciones.reduce((s, o) => s + o.precio, 0);
  const cantidad = lineas.reduce((s, x) => s + x.l.cantidad, 0);
  const subtotal = lineas.reduce((s, x) => s + precioDe(x) * x.l.cantidad, 0);
  const deProducto = (id: string) => lineas.filter((x) => x.p.id === id).reduce((s, x) => s + x.l.cantidad, 0);
  const zonaElegida = d?.tienda.entrega.zonas.find((z) => z.nombre === zona) ?? null;
  const envio = entrega === 'envio' ? (zonaElegida?.costo ?? (d?.tienda.entrega.zonas.length ? 0 : (d?.tienda.entrega.costo_envio ?? 0))) : 0;
  const moneda = d?.productos[0]?.moneda ?? 'ARS';
  // CV-210: las promos automáticas (las calcula la API; al pedir se aplican solas)
  const [promo, setPromo] = useState<CuentaPromos | null>(null);
  const firmaCarrito = lineas.map((x) => `${x.clave}:${x.l.cantidad}`).join('|');
  useEffect(() => {
    if (!slug || !lineas.length) return setPromo(null);
    const t = window.setTimeout(() => {
      tiendaPublicaApi
        .promos(slug, lineas.map(({ l }) => ({ product_id: l.product_id, ...(l.variante ? { variante_id: l.variante.id } : {}), cantidad: l.cantidad, ...(l.opciones.length ? { opciones: l.opciones.map(({ grupo, opcion }) => ({ grupo, opcion })) } : {}) })))
        .then((r) => setPromo(r.descuento > 0 ? r : null), () => setPromo(null));
    }, 300);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firmaCarrito, slug]);
  const porPromo = Math.min(promo?.descuento ?? 0, subtotal);
  const porCupon = cupon ? Math.min(cupon.descuento, Math.max(0, subtotal - porPromo)) : 0;

  // Si cambia el carrito, el cupón se vuelve a revisar (por el monto mínimo)
  const codigoAplicado = cupon?.codigo;
  useEffect(() => {
    if (!codigoAplicado || !slug) return;
    tiendaPublicaApi
      .cupon(slug, { codigo: codigoAplicado, subtotal, telefono: telefono.trim() || null })
      .then((r) => setCupon({ codigo: r.codigo, descuento: r.descuento }))
      .catch((err) => {
        setCupon(null);
        setProblema((err as Error).message);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subtotal]);

  if (!d) return <CargandoOError error={error} />;
  const e = d.empresa;
  const marca = colores(e.color);
  const cerrada = d.tienda.pausada;

  function cambiar(clave: string, n: number) {
    setCarrito((c) => {
      const x = { ...c };
      if (n <= 0) delete x[clave];
      else if (x[clave]) x[clave] = { ...x[clave]!, cantidad: Math.min(200, n) };
      return x;
    });
  }
  /** Desde la lista: con opciones, primero se eligen; sin opciones, suma o resta del renglón del producto. */
  function tocarProducto(p: TiendaPublica['productos'][number], n: number) {
    if (hayQueElegir(p)) {
      if (n > deProducto(p.id)) return setEligiendo(p);
      // Restar: del último renglón de ese producto
      const ultima = [...lineas].reverse().find((x) => x.p.id === p.id);
      if (ultima) cambiar(ultima.clave, ultima.l.cantidad - 1);
      return;
    }
    setCarrito((c) => {
      const x = { ...c };
      if (n <= 0) delete x[p.id];
      else x[p.id] = { product_id: p.id, cantidad: Math.min(200, n), nota: c[p.id]?.nota ?? '', opciones: [] };
      return x;
    });
  }

  async function aplicarCupon() {
    const codigo = (codigoCupon ?? '').trim();
    if (!codigo || revisandoCupon) return;
    setRevisandoCupon(true);
    setProblema(null);
    try {
      const r = await tiendaPublicaApi.cupon(slug, { codigo, subtotal, telefono: telefono.trim() || null });
      setCupon({ codigo: r.codigo, descuento: r.descuento });
      setCodigoCupon(null);
    } catch (err) {
      setProblema((err as Error).message);
    } finally {
      setRevisandoCupon(false);
    }
  }

  async function pedir(ev: React.FormEvent) {
    ev.preventDefault();
    setProblema(null);
    if (!lineas.length) return setProblema('Tu pedido está vacío.');
    if (entrega === 'envio' && d!.tienda.entrega.zonas.length && !zona) return setProblema('Elegí la zona del envío.');
    if (entrega === 'envio' && direccion.trim().length < 4) return setProblema('Escribí la dirección para el envío.');
    if (d!.tienda.pagos.length && !pago) return setProblema('Elegí cómo vas a pagar.');
    // CV-193: con Pedidos básico, el pedido le llega al negocio por WhatsApp (ya escrito)
    if (d!.tienda.solo_menu) {
      if (!d!.whatsapp?.numero) return setProblema('Este negocio todavía no cargó su WhatsApp. Escribile por sus redes.');
      const renglones = lineas.map(({ l, p }) => `• ${l.cantidad} × ${p.nombre}${l.variante ? ` (${l.variante.nombre})` : ''}${l.opciones.length ? ` (${l.opciones.map((o) => o.opcion).join(', ')})` : ''}${l.nota.trim() ? ` — ${l.nota.trim()}` : ''}`);
      const texto = [
        `Hola ${d!.empresa.nombre}, quiero hacer un pedido:`,
        ...renglones,
        `Total: ${monto(subtotal + envio, moneda)}`,
        entrega === 'envio' ? `Envío a: ${direccion.trim()}${zona ? ` (${zona})` : ''}` : 'Lo retiro',
        ...(pago ? [`Pago con ${NOMBRE_PAGO[pago].toLowerCase()}`] : []),
        ...(nota.trim() ? [`Nota: ${nota.trim()}`] : []),
        ...(nombre.trim() ? [`Soy ${nombre.trim()}`] : []),
      ].join('\n');
      window.location.href = `https://wa.me/${d!.whatsapp.numero}?text=${encodeURIComponent(texto)}`;
      return;
    }
    setMandando(true);
    try {
      const r = await tiendaPublicaApi.pedir(slug, {
        nombre: nombre.trim(),
        telefono: telefono.trim(),
        entrega,
        direccion: entrega === 'envio' ? direccion.trim() : null,
        zona: entrega === 'envio' ? zona : null,
        pago,
        nota: nota.trim() || null,
        cupon: cupon?.codigo ?? null,
        items: lineas.map(({ l }) => ({ product_id: l.product_id, ...(l.variante ? { variante_id: l.variante.id } : {}), cantidad: l.cantidad, nota: l.nota.trim() || null, ...(l.opciones.length ? { opciones: l.opciones.map(({ grupo, opcion }) => ({ grupo, opcion })) } : {}) })),
        sitio: trampa,
      });
      if (r) {
        setHecho(r);
        setCarrito({});
        window.scrollTo({ top: 0 });
      }
    } catch (err) {
      setProblema((err as Error).message);
    } finally {
      setMandando(false);
    }
  }

  // ─── Listo ──────────────────────────────────────────────────────────────
  if (hecho) {
    return (
      <main className="min-h-dvh bg-paper">
        <div className="mx-auto flex max-w-[560px] flex-col gap-6 px-5 pt-10 pb-12 sm:pt-16" data-pedido-hecho>
          <MarcaDelNegocio e={e} />
          <section className="animar-entrada flex flex-col gap-4 rounded-2xl border border-line-soft bg-sheet p-6 shadow-apoyado">
            <span className="flex size-12 items-center justify-center rounded-full" style={{ background: marca.fondo, color: marca.texto }}>
              <Check className="size-6" />
            </span>
            <h1 className="text-2xl leading-tight font-semibold">{hecho.confirmado ? `¡Listo! Tu pedido #${hecho.numero} está confirmado` : `Recibimos tu pedido #${hecho.numero}`}</h1>
            <p className="text-base text-ink-soft">{hecho.confirmado ? 'Te avisamos por WhatsApp cuando esté listo.' : `En un rato te lo confirman desde ${e.nombre}.`} Total: <strong className="text-ink">{hecho.total}</strong>.</p>
            {hecho.alias && (
              <div className="flex flex-col gap-2 rounded-xl bg-paper-2 p-4">
                <p className="text-base">Para pagar por transferencia, el alias es:</p>
                <button
                  type="button"
                  onClick={() =>
                    void navigator.clipboard?.writeText(hecho.alias!).then(() => {
                      setCopiado(true);
                      window.setTimeout(() => setCopiado(false), 2000);
                    })
                  }
                  className="inline-flex h-11 items-center justify-between gap-3 rounded-xl border border-line-strong bg-sheet px-4 text-base font-semibold"
                >
                  {hecho.alias}
                  <span className="inline-flex items-center gap-1 text-2sm font-medium text-ink-soft">{copiado ? <><Check className="size-4" /> Copiado</> : <><Copy className="size-4" /> Copiar</>}</span>
                </button>
              </div>
            )}
            <Link to={`/pedido/${hecho.token}`} className="inline-flex h-12 items-center justify-center rounded-xl px-5 text-base font-semibold" style={{ background: marca.fondo, color: marca.texto }} data-seguir-pedido>
              Seguir mi pedido
            </Link>
          </section>
          {hecho.whatsapp && <MandarWhatsapp whatsapp={hecho.whatsapp} negocio={e.nombre} confirmada={hecho.confirmado} />}
          <HalyonFirma />
        </div>
      </main>
    );
  }

  const q = buscar.trim().toLowerCase();
  const visibles = d.productos.filter((p) => (!categoria || p.categoria === categoria) && (!q || [p.nombre, p.descripcion, p.categoria].some((x) => x?.toLowerCase().includes(q))));
  const destacados = !q && !categoria ? d.productos.filter((p) => p.destacado && !p.sin_stock) : [];
  // Sin filtro: el catálogo agrupado por categoría (lo que no tiene, al final)
  const grupos = !q && !categoria && categorias.length > 1 ? [...categorias.map((c) => ({ c, ps: visibles.filter((p) => p.categoria === c) })), { c: 'Otros', ps: visibles.filter((p) => !p.categoria) }].filter((g) => g.ps.length) : [{ c: null, ps: visibles }];
  const pg = d.pagina;
  const portada = pg?.portada ? urlApi(pg.portada) : null;
  const bienvenida = pg?.bienvenida || d.tienda.descripcion;
  const direccionLocal = pg?.direccion || d.tienda.direccion;
  const waLink = d.whatsapp?.link ?? (pg?.whatsapp ? `https://wa.me/${pg.whatsapp}?text=${encodeURIComponent(`Hola ${e.nombre}, quiero hacer un pedido.`)}` : null);
  const entregaTexto = d.tienda.entrega.envio && d.tienda.entrega.retiro ? 'Retirás o te lo mandamos' : d.tienda.entrega.envio ? 'Te lo mandamos' : 'Retirás en el local';
  const entregaTitulo = d.tienda.entrega.envio && d.tienda.entrega.retiro ? 'Retiro o envío' : d.tienda.entrega.envio ? 'Envío a domicilio' : 'Retiro en el local';
  const entregaDetalle = d.tienda.entrega.envio
    ? d.tienda.entrega.zonas.length
      ? 'El envío depende de la zona'
      : d.tienda.entrega.costo_envio
        ? `Envío ${monto(d.tienda.entrega.costo_envio, moneda)}`
        : 'Envío gratis'
    : (direccionLocal ?? 'En el local');
  const tarjeta = (p: Producto, i: number) => <TarjetaTienda key={p.id} p={p} cantidad={deProducto(p.id)} marca={marca} cerrada={cerrada} retraso={Math.min(i, 12) * 30} onVer={() => setViendo(p)} onCantidad={(n) => tocarProducto(p, n)} />;

  // Para las tarjetas de categorías: la foto de un producto de cada una
  const fotoDeCategoria = new Map<string, string>();
  for (const p of d.productos) if (p.categoria && p.foto && !fotoDeCategoria.has(p.categoria)) fotoDeCategoria.set(p.categoria, p.foto);
  const fotosTodo = d.productos.map((p) => p.foto).filter((f): f is string => !!f).slice(0, 4);
  const totalSinEnvio = Math.max(0, subtotal - porPromo);
  const irAlPedido = () => {
    setPaso('datos');
    window.scrollTo({ top: 0 });
  };

  /** La columna "Tu pedido" (en computadora, siempre a la vista; en el celular, la barra de abajo). */
  const panelPedido = (
    <section className="flex max-h-[calc(100dvh-3rem)] flex-col overflow-hidden rounded-[28px] border border-line-soft bg-sheet shadow-apoyado" aria-label="Tu pedido" data-panel-pedido>
      <header className="flex items-center justify-between gap-3 px-6 pt-6 pb-4">
        <h2 className="text-xl font-bold tracking-[-0.02em]">Tu pedido</h2>
        {cantidad > 0 && (
          <span className="rounded-full px-2.5 py-1 text-2sm font-semibold tabular-nums" style={{ background: tonoDe(marca), color: marca.fondo }}>
            {cantidad} {cantidad === 1 ? 'producto' : 'productos'}
          </span>
        )}
      </header>
      {!lineas.length ? (
        <div className="flex flex-col items-center gap-3 px-6 pt-6 pb-10 text-center">
          <span className="flex size-16 items-center justify-center rounded-full" style={{ background: tonoDe(marca), color: marca.fondo }}>
            <ShoppingBag className="size-7" />
          </span>
          <p className="text-base font-semibold">Todavía no elegiste nada</p>
          <p className="max-w-[26ch] text-2sm text-ink-soft">{cerrada ? 'Hoy no estamos tomando pedidos por acá.' : 'Tocá el + de un producto y va apareciendo acá.'}</p>
        </div>
      ) : (
        <>
          <ul className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-6 pb-4">
            {lineas.map((x) => (
              <li key={x.clave} className="flex items-center gap-3" data-renglon-pedido={x.p.nombre}>
                <span className="size-14 shrink-0 overflow-hidden rounded-2xl bg-paper-2">
                  {x.p.foto ? <img src={x.p.foto} alt="" className="size-full object-cover" /> : <SinFoto nombre={x.p.nombre} marca={marca} className="size-full" tamano="chica" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-base leading-snug font-medium">{x.p.nombre}</span>
                  {(x.l.variante || x.l.opciones.length > 0) && <span className="block truncate text-2xs text-ink-soft">{[x.l.variante?.nombre, ...x.l.opciones.map((o) => o.opcion)].filter(Boolean).join(' · ')}</span>}
                  <span className="block text-2sm font-semibold tabular-nums">{monto(precioDe(x) * x.l.cantidad, x.p.moneda)}</span>
                </span>
                <CantidadChica valor={x.l.cantidad} onCambio={(n) => cambiar(x.clave, n)} nombre={x.p.nombre} />
              </li>
            ))}
          </ul>
          <div className="flex flex-col gap-3 border-t border-dashed border-line-strong px-6 pt-4 pb-6">
            <div className="flex items-center gap-3 rounded-2xl px-3.5 py-3" style={{ background: tonoDe(marca, 10) }}>
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-sheet" style={{ color: marca.fondo }}>
                {d.tienda.entrega.envio ? <Truck className="size-5" /> : <Store className="size-5" />}
              </span>
              <span className="min-w-0 flex-1 text-2sm leading-snug">
                <span className="block font-semibold">{entregaTexto}</span>
                <span className="text-ink-soft">{d.tienda.entrega.envio ? (d.tienda.entrega.zonas.length ? 'El envío depende de la zona' : d.tienda.entrega.costo_envio ? `Envío ${monto(d.tienda.entrega.costo_envio, moneda)}` : 'Envío gratis') : (direccionLocal ?? 'En el local')}</span>
              </span>
            </div>
            {promo?.detalle.map((x) => (
              <div key={x.id} className="flex items-center justify-between gap-2 text-2sm text-verde" data-panel-promo>
                <span>{x.nombre}</span>
                <span className="tabular-nums">−{monto(x.descuento, moneda)}</span>
              </div>
            ))}
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-base font-semibold">Total</span>
              <span className="text-2xl font-bold tracking-[-0.02em] tabular-nums">{monto(totalSinEnvio, moneda)}</span>
            </div>
            {cerrada && <p className="rounded-xl bg-ambar-bg px-3.5 py-2.5 text-2sm text-ambar">Hoy no estamos tomando pedidos por acá.{waLink ? ' Escribinos por WhatsApp y te ayudamos.' : ' Probá más tarde.'}</p>}
            <button type="button" onClick={irAlPedido} disabled={cerrada} className="inline-flex h-14 items-center justify-center gap-2 rounded-2xl px-5 text-base font-semibold shadow-apoyado transition-[scale] duration-(--dur-toque) active:scale-[0.98] disabled:opacity-60" style={{ background: marca.fondo, color: marca.texto }} data-panel-continuar>
              Continuar con el pedido <ArrowRight className="size-5" />
            </button>
          </div>
        </>
      )}
      {waLink && (
        <a href={waLink} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-2 border-t border-line-soft px-6 py-3.5 text-2sm font-medium text-ink-soft hover:text-ink" data-panel-whatsapp>
          <IconoWhatsapp className="size-4 text-[#25D366]" /> ¿Dudas? Escribinos por WhatsApp
        </a>
      )}
    </section>
  );

  return (
    <main className="min-h-dvh bg-paper pb-28 lg:pb-10">
      {paso === 'elegir' ? (
        // Rediseño 13/10 (Maxi: "linda, copada, con el giro"): el catálogo a la izquierda y, en computadora, el pedido siempre a la vista a la derecha
        <div className="mx-auto w-full max-w-[1320px] lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start lg:gap-6 lg:px-6 lg:pt-6 xl:grid-cols-[minmax(0,1fr)_370px] xl:gap-7">
          <div className="min-w-0">
            <header className="relative" data-tienda-portada>
              {/* 13/10 noche (Maxi): la portada es del negocio, sin tarjetas de productos encima */}
              <div className="relative overflow-hidden lg:rounded-[28px]" style={portada ? undefined : { background: marca.fondo }}>
                {portada ? (
                  <>
                    <img src={portada} alt="" className="absolute inset-0 size-full object-cover" />
                    <div className="absolute inset-0 bg-gradient-to-r from-black/75 via-black/45 to-black/15" />
                  </>
                ) : (
                  <>
                    {/* Una textura de puntitos y un brillo suave, con el color del negocio */}
                    <div className="pointer-events-none absolute inset-0 opacity-[0.12] [background-image:radial-gradient(currentColor_1px,transparent_1.6px)] [background-size:20px_20px]" style={{ color: marca.texto }} aria-hidden="true" />
                    <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(80%_120%_at_100%_0%,rgba(255,255,255,0.22),transparent_62%)]" aria-hidden="true" />
                  </>
                )}
                {/* En computadora, el logo grande a la derecha, con un anillo que gira muy lento */}
                <div className="pointer-events-none absolute top-1/2 right-[7%] hidden size-[260px] -translate-y-1/2 items-center justify-center xl:flex" aria-hidden="true">
                  <span className="absolute inset-0 rounded-full border border-white/20" />
                  <span className="tienda-anillo absolute inset-5 rounded-full border-2 border-dashed border-white/30" />
                  <span className="flex size-36 items-center justify-center overflow-hidden rounded-full bg-white shadow-[0_24px_60px_rgba(0,0,0,0.28)]">
                    {e.logo_url ? <img src={e.logo_url} alt="" className="size-[76%] object-contain" /> : <span className="text-6xl font-bold" style={{ color: marca.fondo }}>{e.nombre.charAt(0).toUpperCase()}</span>}
                  </span>
                </div>
                <div className="relative flex flex-col gap-4 px-5 pt-7 pb-16 sm:px-8 sm:pt-10 lg:px-10 lg:pt-12 lg:pb-20 xl:max-w-[62%]" style={{ color: portada ? '#fff' : marca.texto }}>
                  <div className="flex items-center gap-3 xl:hidden">
                    {e.logo_url ? (
                      <img src={e.logo_url} alt="" className="size-14 shrink-0 rounded-2xl bg-white object-contain p-1 shadow-apoyado" />
                    ) : (
                      <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-white text-2xl font-bold shadow-apoyado" style={{ color: marca.fondo }}>
                        {e.nombre.charAt(0).toUpperCase()}
                      </span>
                    )}
                    {pg?.titulo && <span className="text-base leading-tight font-semibold">{e.nombre}</span>}
                  </div>
                  {pg?.titulo && <p className="hidden text-sm font-semibold tracking-wide uppercase opacity-85 xl:block">{e.nombre}</p>}
                  <h1 className="max-w-[18ch] text-[2.1rem] leading-[1.04] font-bold tracking-[-0.035em] text-balance sm:text-[3rem]">{pg?.titulo || e.nombre}</h1>
                  {bienvenida && <p className="max-w-[56ch] text-base leading-relaxed opacity-90 sm:text-lg">{bienvenida}</p>}
                </div>
              </div>
              {/* Los datos del negocio, en una tarjeta apoyada sobre la portada, cada uno en su lugar */}
              <div className="relative z-10 mx-4 -mt-9 rounded-[22px] border border-line-soft bg-sheet p-4 shadow-apoyado sm:mx-6 sm:p-5 lg:mx-8" data-tienda-datos>
                <ul className="grid gap-4 sm:grid-cols-2 sm:gap-x-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)_minmax(0,1.25fr)]">
                  <DatoTienda
                    marca={marca}
                    icono={<span className={cn('size-2.5 rounded-full', cerrada ? 'bg-ambar' : d.tienda.abierta ? 'bg-verde' : 'bg-ink-faint')} />}
                    titulo={cerrada ? 'Hoy no tomamos pedidos' : d.tienda.abierta ? 'Abierto ahora' : 'Cerrado ahora'}
                    detalle={cerrada ? (waLink ? 'Escribinos por WhatsApp' : 'Probá más tarde') : d.tienda.abierta ? 'Hacé tu pedido cuando quieras' : 'Dejá tu pedido y te lo confirmamos cuando abramos'}
                    aviso={cerrada}
                  />
                  <DatoTienda marca={marca} icono={d.tienda.entrega.envio ? <Truck className="size-5" /> : <Store className="size-5" />} titulo={entregaTitulo} detalle={entregaDetalle} />
                  {pg?.horarios && <DatoTienda marca={marca} icono={<Clock className="size-5" />} titulo="Horarios" detalle={pg.horarios} className="sm:col-span-2 xl:col-span-1" />}
                  {waLink && (
                    <li className={cn('min-w-0 lg:hidden', pg?.horarios ? 'sm:col-span-2' : '')}>
                      <a href={waLink} target="_blank" rel="noopener noreferrer" className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#25D366] px-5 text-base font-semibold whitespace-nowrap text-white shadow-apoyado transition-[scale] duration-(--dur-toque) active:scale-[0.98]" data-tienda-whatsapp-arriba>
                        <IconoWhatsapp className="size-5" /> Escribinos
                      </a>
                    </li>
                  )}
                </ul>
              </div>
            </header>

            <div className="flex flex-col gap-7 px-5 pt-5 lg:px-0">
              {/* El buscador, siempre a mano */}
              <div className="sticky top-0 z-10 -mx-5 bg-paper/95 px-5 py-3 backdrop-blur lg:mx-0 lg:px-0" data-tienda-barra>
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-ink-faint" />
                  <input value={buscar} onChange={(x) => setBuscar(x.target.value)} type="search" placeholder="¿Qué tenés ganas de pedir?" aria-label="Buscar en la tienda" className={cn(CAMPO, 'h-13 rounded-2xl border-line-soft pl-12 shadow-apoyado')} data-tienda-buscar />
                </div>
              </div>

              {/* Las categorías, en tarjetas con la foto de un producto de cada una */}
              {categorias.length > 1 && (
                <div className="-mx-5 -mt-3 flex gap-3 overflow-x-auto px-5 pt-1 pb-2 [scrollbar-width:none] lg:mx-0 lg:px-0" role="tablist" aria-label="Categorías" data-tienda-categorias>
                  {[null, ...categorias].map((c) => {
                    const activa = categoria === c;
                    const foto = c ? fotoDeCategoria.get(c) : null;
                    return (
                      <button
                        key={c ?? 'todo'}
                        type="button"
                        role="tab"
                        aria-selected={activa}
                        onClick={() => setCategoria(c)}
                        className={cn('flex w-[96px] shrink-0 flex-col items-center gap-2 rounded-[22px] border-2 px-2 pt-3 pb-2.5 lg:w-[112px] transition-[border-color,background-color,box-shadow] duration-200', activa ? 'shadow-apoyado' : 'border-transparent bg-sheet shadow-apoyado [@media(hover:hover)]:hover:border-line-strong')}
                        style={activa ? { borderColor: marca.fondo, background: tonoDe(marca, 10) } : undefined}
                        data-categoria-tienda={c ?? 'Todo'}
                      >
                        <span className="flex size-14 items-center justify-center overflow-hidden rounded-full bg-paper-2 lg:size-16">
                          {c === null ? (
                            fotosTodo.length >= 4 ? (
                              <span className="grid size-full grid-cols-2 grid-rows-2">
                                {fotosTodo.map((f) => <img key={f} src={f} alt="" className="size-full object-cover" />)}
                              </span>
                            ) : (
                              <LayoutGrid className="size-6" style={{ color: marca.fondo }} />
                            )
                          ) : foto ? (
                            <img src={foto} alt="" className="size-full object-cover" />
                          ) : (
                            <SinFoto nombre={c} marca={marca} className="size-full" tamano="chica" />
                          )}
                        </span>
                        <span className={cn('line-clamp-2 flex min-h-[2.5em] w-full items-start justify-center text-center text-2sm leading-tight', activa ? 'font-semibold' : 'font-medium text-ink-soft')}>{c ?? 'Todo'}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {destacados.length > 0 && (
                <section className="flex flex-col gap-3" aria-label="Destacados" data-tienda-destacados>
                  <h2 className="flex items-center gap-2 text-xl font-bold tracking-[-0.02em]">
                    <Star className="size-5 fill-current" style={{ color: marca.fondo }} /> Destacados
                  </h2>
                  <ul className="-mx-5 flex snap-x gap-3 overflow-x-auto px-5 pb-2 [scrollbar-width:none] lg:mx-0 lg:px-0">
                    {destacados.map((p, i) => (
                      <li key={p.id} className="listo-entra w-[72%] shrink-0 snap-start sm:w-[320px]" style={{ '--retraso': `${i * 40}ms` } as React.CSSProperties}>
                        <button type="button" onClick={() => setViendo(p)} className="group relative block w-full overflow-hidden rounded-[22px] text-left shadow-apoyado">
                          {p.foto ? <img src={p.foto} alt="" loading="lazy" className="aspect-[16/10] w-full object-cover transition-transform duration-500 motion-safe:group-hover:scale-[1.04]" /> : <SinFoto nombre={p.nombre} marca={marca} className="aspect-[16/10]" tamano="grande" />}
                          {p.promo && <EtiquetaPromo texto={p.promo} marca={marca} />}
                          <span className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 bg-gradient-to-t from-black/75 to-transparent p-4 pt-12 text-white">
                            <span className="line-clamp-2 text-base leading-snug font-semibold">{p.nombre}</span>
                            <span className="shrink-0 text-base font-bold tabular-nums">{monto(p.precio, p.moneda)}</span>
                          </span>
                          {deProducto(p.id) > 0 && <span className="absolute top-3 right-3 flex size-8 items-center justify-center rounded-full text-sm font-bold tabular-nums" style={{ background: marca.fondo, color: marca.texto }}>{deProducto(p.id)}</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {!visibles.length ? (
                <p className="py-10 text-center text-base text-ink-soft">{q ? 'No encontramos nada con ese nombre.' : 'Todavía no hay productos para pedir.'}</p>
              ) : (
                grupos.map((g) => (
                  <section key={g.c ?? 'todo'} className="flex flex-col gap-3" aria-label={g.c ?? 'Productos'}>
                    {g.c && <h2 className="text-xl font-bold tracking-[-0.02em]">{g.c}</h2>}
                    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 md:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3" data-productos-tienda>
                      {g.ps.map(tarjeta)}
                    </ul>
                  </section>
                ))
              )}

            {/* El contacto, al pie */}
            {(direccionLocal || pg?.horarios || pg?.telefono || pg?.mail || (e.redes ?? pg?.redes)?.length || e.web || pg?.web) && (
              <section className="mt-4 flex flex-col gap-3 rounded-2xl border border-line-soft bg-sheet p-5 shadow-apoyado" aria-label="Contacto" data-tienda-contacto>
                <h2 className="text-lg font-semibold">{e.nombre}</h2>
                {/* CV-208: las redes van acá abajo, con el contacto */}
                <RedesDelNegocio redes={e.redes ?? pg?.redes} web={e.web ?? pg?.web} />
                <ul className="grid gap-2 text-base text-ink-soft sm:grid-cols-2">
                  {direccionLocal && (
                    <li className="flex items-start gap-2">
                      <MapPin className="mt-0.5 size-5 shrink-0" /> {direccionLocal}
                    </li>
                  )}
                  {pg?.horarios && (
                    <li className="flex items-start gap-2">
                      <Clock className="mt-0.5 size-5 shrink-0" /> {pg.horarios}
                    </li>
                  )}
                  {pg?.telefono && (
                    <li>
                      <a href={`tel:${pg.telefono.replace(/[^\d+]/g, '')}`} className="flex items-center gap-2 hover:text-ink">
                        <Phone className="size-5 shrink-0" /> {pg.telefono}
                      </a>
                    </li>
                  )}
                  {pg?.mail && (
                    <li>
                      <a href={`mailto:${pg.mail}`} className="flex items-center gap-2 hover:text-ink">
                        <Mail className="size-5 shrink-0" /> {pg.mail}
                      </a>
                    </li>
                  )}
                </ul>
              </section>
            )}
              <HalyonFirma />
            </div>
          </div>
          <aside className="hidden lg:sticky lg:top-6 lg:block">{panelPedido}</aside>
        </div>
      ) : (
        // 13/10 noche: el paso de los datos con el mismo estilo; en computadora, los datos a la izquierda y el resumen con el botón a la derecha
        <div className="mx-auto w-full max-w-[1120px] px-5 pt-8 pb-6 sm:pt-12 lg:px-6">
          <MarcaDelNegocio e={e} bajada={entregaTexto} />
          <button type="button" onClick={() => setPaso('elegir')} className="mt-6 inline-flex items-center gap-1.5 text-2sm font-medium text-ink-soft hover:text-ink">
            ← Seguir eligiendo
          </button>
          <h1 className="mt-1.5 text-[1.75rem] leading-tight font-bold tracking-[-0.03em] sm:text-[2.25rem]">Terminá tu pedido</h1>
          <form onSubmit={pedir} className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start lg:gap-7" data-datos-pedido>
            <div className="flex min-w-0 flex-col gap-5">
              {(d.tienda.entrega.retiro && d.tienda.entrega.envio) || entrega === 'envio' ? (
                <PasoDatos numero={1} titulo="¿Cómo lo recibís?" marca={marca}>
                  {d.tienda.entrega.retiro && d.tienda.entrega.envio && (
                    <div className="grid grid-cols-2 gap-3">
                      {(['retiro', 'envio'] as const).map((x) => (
                        <button
                          key={x}
                          type="button"
                          onClick={() => setEntrega(x)}
                          aria-pressed={entrega === x}
                          className={cn('flex flex-col items-start gap-1.5 rounded-2xl border-2 px-4 py-3.5 text-left transition-[border-color,background-color]', entrega === x ? '' : 'border-line-soft bg-sheet hover:border-line-strong')}
                          style={entrega === x ? { borderColor: marca.fondo, background: tonoDe(marca, 8) } : undefined}
                        >
                          <span className="flex size-9 items-center justify-center rounded-xl" style={{ background: tonoDe(marca, 14), color: marca.fondo }}>
                            {x === 'retiro' ? <Store className="size-5" /> : <Truck className="size-5" />}
                          </span>
                          <span className="text-base font-semibold">{x === 'retiro' ? 'Retiro' : 'Envío'}</span>
                          <span className="text-2sm text-ink-soft">{x === 'retiro' ? (d.tienda.direccion ?? 'En el local') : d.tienda.entrega.zonas.length ? 'Según la zona' : d.tienda.entrega.costo_envio ? monto(d.tienda.entrega.costo_envio, moneda) : 'Gratis'}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  {entrega === 'envio' && d.tienda.entrega.zonas.length > 0 && (
                    <fieldset className="flex flex-col gap-2">
                      <legend className="mb-2 text-base font-medium">¿En qué zona?</legend>
                      <div className="flex flex-wrap gap-2">
                        {d.tienda.entrega.zonas.map((z) => (
                          <button key={z.nombre} type="button" onClick={() => setZona(z.nombre)} aria-pressed={zona === z.nombre} className={cn('inline-flex h-11 items-center gap-2 rounded-xl border-2 px-4 text-base font-medium transition-colors', zona === z.nombre ? '' : 'border-line-soft bg-sheet hover:border-line-strong')} style={zona === z.nombre ? { borderColor: marca.fondo, background: tonoDe(marca, 8) } : undefined}>
                            {z.nombre} <span className="font-normal text-ink-soft tabular-nums">{z.costo ? monto(z.costo, moneda) : 'gratis'}</span>
                          </button>
                        ))}
                      </div>
                    </fieldset>
                  )}
                  {entrega === 'envio' && (
                    <label className="flex flex-col gap-1.5">
                      <span className="text-base font-medium">Dirección</span>
                      <input value={direccion} onChange={(x) => setDireccion(x.target.value)} maxLength={300} autoComplete="street-address" placeholder="Calle, número, piso" className={CAMPO} data-tienda-direccion />
                    </label>
                  )}
                </PasoDatos>
              ) : null}
              {d.tienda.pagos.length > 0 && (
                <PasoDatos numero={(d.tienda.entrega.retiro && d.tienda.entrega.envio) || entrega === 'envio' ? 2 : 1} titulo="¿Cómo pagás?" marca={marca}>
                  <div className="flex flex-wrap gap-2">
                    {d.tienda.pagos.map((f) => (
                      <button key={f} type="button" onClick={() => setPago(f)} aria-pressed={pago === f} className={cn('inline-flex h-11 items-center rounded-xl border-2 px-4 text-base font-medium transition-colors', pago === f ? '' : 'border-line-soft bg-sheet hover:border-line-strong')} style={pago === f ? { borderColor: marca.fondo, background: tonoDe(marca, 8) } : undefined}>
                        {NOMBRE_PAGO[f]}
                      </button>
                    ))}
                  </div>
                </PasoDatos>
              )}
              <PasoDatos numero={1 + ((d.tienda.entrega.retiro && d.tienda.entrega.envio) || entrega === 'envio' ? 1 : 0) + (d.tienda.pagos.length ? 1 : 0)} titulo="Tus datos" marca={marca}>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-base font-medium">Tu nombre</span>
                    <input value={nombre} onChange={(x) => setNombre(x.target.value)} required minLength={2} maxLength={120} autoComplete="name" className={CAMPO} data-tienda-nombre />
                  </label>
                  {/* CV-193: en modo menú el pedido sale desde su WhatsApp: no hace falta el número */}
                  {!d.tienda.solo_menu && (
                    <label className="flex flex-col gap-1.5">
                      <span className="text-base font-medium">Tu WhatsApp</span>
                      <input value={telefono} onChange={(x) => setTelefono(x.target.value)} required inputMode="tel" autoComplete="tel" placeholder="Para avisarte cómo va" className={CAMPO} data-tienda-telefono />
                    </label>
                  )}
                </div>
                <label className="flex flex-col gap-1.5">
                  <span className="text-base font-medium">
                    ¿Algo más? <span className="font-normal text-ink-soft">(opcional)</span>
                  </span>
                  <textarea value={nota} onChange={(x) => setNota(x.target.value)} rows={2} maxLength={500} className="rounded-xl border border-line-strong bg-sheet px-3.5 py-2.5 text-base outline-none focus:border-ink focus-visible:ring-[3px] focus-visible:ring-ring/30" />
                </label>
              </PasoDatos>
              <input type="text" tabIndex={-1} autoComplete="off" value={trampa} onChange={(x) => setTrampa(x.target.value)} className="absolute -left-[9999px] h-0 w-0 opacity-0" aria-hidden="true" />
            </div>

            <aside className="lg:sticky lg:top-6">
              <section className="flex flex-col rounded-[28px] border border-line-soft bg-sheet shadow-apoyado" aria-label="Resumen del pedido">
                <header className="flex items-center justify-between gap-3 px-5 pt-5 pb-3 sm:px-6 sm:pt-6">
                  <h2 className="text-xl font-bold tracking-[-0.02em]">Tu pedido</h2>
                  <span className="rounded-full px-2.5 py-1 text-2sm font-semibold tabular-nums" style={{ background: tonoDe(marca), color: marca.fondo }}>
                    {cantidad} {cantidad === 1 ? 'producto' : 'productos'}
                  </span>
                </header>
                <ul className="flex flex-col gap-4 px-5 pb-4 sm:px-6">
                  {lineas.map((x) => (
                    <li key={x.clave} className="flex flex-col gap-1.5">
                      <div className="flex items-center gap-3">
                        <span className="size-12 shrink-0 overflow-hidden rounded-xl bg-paper-2">
                          {x.p.foto ? <img src={x.p.foto} alt="" className="size-full object-cover" /> : <SinFoto nombre={x.p.nombre} marca={marca} className="size-full" tamano="chica" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="line-clamp-2 text-base leading-snug font-medium">{x.p.nombre}</span>
                          {(x.l.variante || x.l.opciones.length > 0) && <span className="block truncate text-2xs text-ink-soft">{[x.l.variante?.nombre, ...x.l.opciones.map((o) => o.opcion)].filter(Boolean).join(' · ')}</span>}
                          <span className="block text-2sm font-semibold tabular-nums">{monto(precioDe(x) * x.l.cantidad, x.p.moneda)}</span>
                        </span>
                        <CantidadChica valor={x.l.cantidad} onCambio={(n) => cambiar(x.clave, n)} nombre={x.p.nombre} />
                      </div>
                      <input value={x.l.nota} onChange={(ev) => setCarrito((c) => ({ ...c, [x.clave]: { ...c[x.clave]!, nota: ev.target.value } }))} maxLength={200} placeholder="+ Aclaración (opcional)" aria-label={`Aclaración de ${x.p.nombre}`} className="ms-[3.75rem] bg-transparent text-2sm text-ink-soft placeholder:text-ink-faint focus:text-ink focus:outline-none" />
                    </li>
                  ))}
                </ul>
                <div className="flex flex-col gap-3 border-t border-dashed border-line-strong px-5 pt-4 pb-5 sm:px-6 sm:pb-6">
                  <dl className="flex flex-col gap-1.5 text-base">
                    <div className="flex justify-between text-ink-soft">
                      <dt>Productos</dt>
                      <dd className="tabular-nums">{monto(subtotal, moneda)}</dd>
                    </div>
                    {entrega === 'envio' && (
                      <div className="flex justify-between text-ink-soft">
                        <dt>Envío</dt>
                        <dd className="tabular-nums">{envio ? monto(envio, moneda) : 'Gratis'}</dd>
                      </div>
                    )}
                    {promo?.detalle.map((x) => (
                      <div key={x.id} className="flex items-center justify-between gap-2 text-verde" data-tienda-promo>
                        <dt>{x.nombre}</dt>
                        <dd className="tabular-nums">−{monto(x.descuento, moneda)}</dd>
                      </div>
                    ))}
                    {cupon && (
                      <div className="flex items-center justify-between gap-2 text-verde" data-tienda-cupon>
                        <dt className="flex items-center gap-1.5">
                          Cupón {cupon.codigo}
                          <button type="button" onClick={() => setCupon(null)} aria-label="Sacar el cupón" className="text-ink-faint hover:text-ink">
                            <X className="size-4" />
                          </button>
                        </dt>
                        <dd className="tabular-nums">−{monto(porCupon, moneda)}</dd>
                      </div>
                    )}
                    <div className="mt-1 flex items-baseline justify-between">
                      <dt className="text-base font-semibold">Total</dt>
                      <dd className="text-2xl font-bold tracking-[-0.02em] tabular-nums">{monto(Math.max(0, subtotal + envio - porPromo - porCupon), moneda)}</dd>
                    </div>
                  </dl>
                  {/* CV-186: ¿tenés un cupón? */}
                  {!cupon &&
                    !d.tienda.solo_menu &&
                    (codigoCupon === null ? (
                      <button type="button" onClick={() => setCodigoCupon('')} className="w-fit text-2sm text-ink-soft underline decoration-line-strong underline-offset-4 hover:text-ink" data-tienda-usar-cupon>
                        ¿Tenés un cupón?
                      </button>
                    ) : (
                      <div className="flex gap-2">
                        <input
                          value={codigoCupon}
                          onChange={(x) => setCodigoCupon(x.target.value.toUpperCase().replace(/\s/g, ''))}
                          onKeyDown={(x) => {
                            if (x.key === 'Enter') {
                              x.preventDefault();
                              void aplicarCupon();
                            }
                          }}
                          maxLength={30}
                          autoFocus
                          placeholder="Código del cupón"
                          aria-label="Código del cupón"
                          className={cn(CAMPO, 'h-11 flex-1 uppercase')}
                          data-tienda-cupon-codigo
                        />
                        <button type="button" onClick={() => void aplicarCupon()} disabled={revisandoCupon} className="inline-flex h-11 shrink-0 items-center rounded-xl border border-line-strong bg-sheet px-4 text-base font-medium hover:border-ink disabled:opacity-60">
                          Aplicar
                        </button>
                      </div>
                    ))}
                  {problema && (
                    <p role="alert" className="flex items-start gap-2 rounded-xl bg-rojo-bg px-4 py-3 text-base text-rojo">
                      <X className="mt-1 size-4 shrink-0" /> {problema}
                    </p>
                  )}
                  <button type="submit" disabled={mandando || cerrada} className="inline-flex h-14 items-center justify-center gap-2 rounded-2xl px-5 text-base font-semibold shadow-apoyado transition-[scale] duration-(--dur-toque) active:scale-[0.98] disabled:opacity-60" style={{ background: marca.fondo, color: marca.texto }} data-hacer-pedido>
                    {mandando ? <Loader2 className="size-5 animate-spin" /> : d.tienda.solo_menu ? <IconoWhatsapp className="size-5" /> : <Check className="size-5" />} {d.tienda.solo_menu ? 'Pedir por WhatsApp' : 'Hacer el pedido'}
                  </button>
                </div>
              </section>
            </aside>
          </form>
          <div className="mt-10">
            <HalyonFirma />
          </div>
        </div>
      )}

      <DetalleProducto
        p={viendo}
        cantidad={viendo ? deProducto(viendo.id) : 0}
        marca={marca}
        cerrada={cerrada}
        onCerrar={() => setViendo(null)}
        onCantidad={(n) => {
          // Con opciones se eligen en su ventana: esta se cierra
          if (viendo!.opciones.length && n > deProducto(viendo!.id)) setViendo(null);
          tocarProducto(viendo!, n);
        }}
      />
      <ElegirOpciones
        producto={eligiendo ? { nombre: eligiendo.nombre, precio: eligiendo.precio, moneda: eligiendo.moneda, opciones: eligiendo.opciones, variantes: eligiendo.variantes ?? [], variantesTitulo: eligiendo.variantes_titulo } : null}
        onCerrar={() => setEligiendo(null)}
        onElegir={(o, v) => {
          const p = eligiendo!;
          const k = claveDe(p.id, o, v?.id ?? null);
          setCarrito((c) => ({ ...c, [k]: { product_id: p.id, cantidad: Math.min(200, (c[k]?.cantidad ?? 0) + 1), nota: c[k]?.nota ?? '', opciones: o, variante: v ? { id: v.id, nombre: v.nombre, precio: v.precio } : null } }));
          setEligiendo(null);
        }}
      />
      {paso === 'elegir' && cantidad > 0 && !cerrada && (
        <div className="fixed inset-x-0 bottom-0 z-20 px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] lg:hidden">
          {/* Con un pedido armado, WhatsApp va al lado de la barra (no flota encima de los productos) */}
          <div className="animar-entrada mx-auto flex w-full max-w-[680px] items-center gap-2.5">
            {waLink && (
              <a href={waLink} target="_blank" rel="noopener noreferrer" aria-label={`Escribile a ${e.nombre} por WhatsApp`} title="Escribinos por WhatsApp" className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-[#25D366] text-white shadow-pop transition-[scale] duration-(--dur-toque) active:scale-[0.94]" data-tienda-whatsapp>
                <IconoWhatsapp className="size-7" />
              </a>
            )}
            <button type="button" onClick={() => { setPaso('datos'); window.scrollTo({ top: 0 }); }} className="flex h-14 min-w-0 flex-1 items-center justify-between gap-3 rounded-2xl px-5 text-base font-semibold shadow-pop transition-[scale] duration-(--dur-toque) active:scale-[0.98]" style={{ background: marca.fondo, color: marca.texto }} data-ver-pedido>
              <span className="inline-flex min-w-0 items-center gap-2">
                <ShoppingBag className="size-5 shrink-0" /> <span className="truncate">Ver mi pedido · {cantidad}</span>
              </span>
              <span className="shrink-0 tabular-nums">{monto(totalSinEnvio, moneda)}</span>
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
