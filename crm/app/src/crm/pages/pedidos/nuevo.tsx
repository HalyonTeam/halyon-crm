/**
 * CV-170 · la ventana para cargar (o cambiar) un pedido, con el estilo de las
 * ventanas de crear (CV-156): a nombre de quién, los productos del catálogo
 * con su cantidad, cómo se entrega y cómo paga. El total se calcula solo.
 *
 * CV-197 (Maxi, 12/10): la entrega va arriba de todo (decide el resto), el
 * cliente se busca entre los contactos o se carga con el código del país, y
 * los productos se eligen por categoría o buscándolos, en tarjetas.
 */
import { CampoDireccion } from '@/crm/components/campo-direccion';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Eleccion } from '@/components/halyon/eleccion';
import { ElegirFechaHora } from '@/components/halyon/fecha';
import { Segmentado } from '@/components/halyon/pestanas';
import { Agregar, Campo, CLASE_CAMPO, VentanaCrear } from '@/components/halyon/ventana-crear';
import { Clock, MessageSquare, Minus, Plus, Search, ShoppingBag, Store, Trash2, Truck, UtensilsCrossed } from '@/components/iconos';
import { Switch } from '@/components/ui/switch';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { NOMBRE_ORIGEN, NOMBRE_PAGO, totalesDe } from '@/crm/lib/pedidos';
import { pedidosApi, productsApi, type ApiPedido, type ApiProduct, type ConfigPedidos, type EntregaPedido, type FormaDePago, type OrigenPedido } from '@/lib/crm-api';
import { monto } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { CLIENTE_VACIO, ElegirCliente, telefonoParaGuardar, type ClienteElegido } from '@/crm/components/elegir-cliente';
import { paisDelNegocio } from '@/crm/lib/telefono-pais';
import { contarAviso } from './aviso';
import { ElegirOpciones, hayQueElegir, type OpcionElegida, type VarianteElegible } from './elegir-opciones';
import { MARCA } from '@/lib/marca';

type Renglon = { clave: string; product_id: string | null; variante_id: string | null; nombre: string; cantidad: number; precio: number | null; nota: string; opciones: OpcionElegida[] };

const firmaOpciones = (o: OpcionElegida[]) => o.map((x) => `${x.grupo}:${x.opcion}`).sort().join('|');

let siguienteClave = 0;
const clave = () => `r${++siguienteClave}`;

/** 'YYYY-MM-DDTHH:mm' (hora local) ⇄ ISO. */
function aLocal(iso: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
const aISO = (local: string) => (local ? new Date(local).toISOString() : null);

const ORIGENES: OrigenPedido[] = ['mostrador', 'whatsapp', 'instagram', 'facebook', 'telefono', 'otro'];

function Cantidad({ valor, onCambio, nombre }: { valor: number; onCambio: (n: number) => void; nombre: string }) {
  return (
    <div className="flex h-8 shrink-0 items-center rounded-full border border-borde-suave bg-panel">
      <button type="button" onClick={() => onCambio(Math.max(0, valor - 1))} aria-label={`Uno menos de ${nombre}`} className="flex size-8 items-center justify-center rounded-full text-ink-soft hover:bg-paper-2 hover:text-ink">
        <Minus className="size-3.5" />
      </button>
      <input
        value={valor}
        inputMode="decimal"
        aria-label={`Cantidad de ${nombre}`}
        onChange={(e) => {
          const n = Number(e.target.value.replace(',', '.'));
          if (Number.isFinite(n) && n >= 0) onCambio(n);
        }}
        className="w-9 bg-transparent text-center text-sm font-medium tabular-nums focus:outline-none"
      />
      <button type="button" onClick={() => onCambio(valor + 1)} aria-label={`Uno más de ${nombre}`} className="flex size-8 items-center justify-center rounded-full text-ink-soft hover:bg-paper-2 hover:text-ink">
        <Plus className="size-3.5" />
      </button>
    </div>
  );
}

export function VentanaPedido({
  open,
  onOpenChange,
  config,
  pedido = null,
  inicial = null,
  onGuardado,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  config: ConfigPedidos;
  /** Si viene, se edita ese pedido. */
  pedido?: ApiPedido | null;
  /** Desde una charla: el cliente, la charla y por dónde vino ya puestos. */
  inicial?: { contacto?: { id: string; name: string | null; phone: string | null } | null; conversacion_id?: string | null; origen?: OrigenPedido; /** CV-191: "Repetir" un pedido anterior (los mismos productos y la misma entrega). */ repetir?: ApiPedido | null } | null;
  onGuardado: (p: ApiPedido) => void;
}) {
  const { workspace } = useWorkspace();
  const moneda = workspace?.moneda ?? 'ARS';
  const [catalogo, setCatalogo] = useState<ApiProduct[] | null>(null);
  const [cliente, setCliente] = useState<ClienteElegido>(CLIENTE_VACIO);
  const [buscar, setBuscar] = useState('');
  const [categoria, setCategoria] = useState<string | null>(null);
  const [renglones, setRenglones] = useState<Renglon[]>([]);
  const [entrega, setEntrega] = useState<EntregaPedido>('retiro');
  const [direccion, setDireccion] = useState('');
  const [costoEnvio, setCostoEnvio] = useState('');
  const [zona, setZona] = useState<string | null>(null);
  const [paraCuando, setParaCuando] = useState('');
  const [pago, setPago] = useState<FormaDePago | ''>('');
  const [pagado, setPagado] = useState(false);
  const [notas, setNotas] = useState('');
  const [origen, setOrigen] = useState<OrigenPedido>('mostrador');
  const [extras, setExtras] = useState<Set<string>>(new Set());
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const buscador = useRef<HTMLInputElement>(null);
  const [eligiendo, setEligiendo] = useState<ApiProduct | null>(null);

  const entregas = useMemo(
    () =>
      (['retiro', 'envio', 'mesa'] as EntregaPedido[])
        .filter((e) => config.entrega[e] || pedido?.entrega === e)
        .map((e) => ({ id: e, nombre: e === 'retiro' ? 'Retira' : e === 'envio' ? 'Envío' : 'Mesa', icono: e === 'retiro' ? Store : e === 'envio' ? Truck : UtensilsCrossed })),
    [config.entrega, pedido?.entrega],
  );
  const pagos = (['efectivo', 'transferencia', 'tarjeta', 'otro'] as FormaDePago[]).filter((f) => config.pagos[f] || pedido?.pago_forma === f);

  useEffect(() => {
    if (!open) return;
    setError('');
    setBuscar('');
    setGuardando(false);
    if (pedido) {
      setCliente({ contacto: pedido.contact ?? null, nombre: pedido.contact ? '' : (pedido.cliente_nombre ?? ''), telefono: pedido.contact ? '' : (pedido.cliente_telefono ?? '') });
      setRenglones(pedido.items.map((i) => ({ clave: clave(), product_id: i.product_id, variante_id: i.variante_id ?? null, nombre: i.nombre, cantidad: i.cantidad, precio: i.precio, nota: i.nota ?? '', opciones: i.opciones ?? [] })));
      setEntrega(pedido.entrega);
      setDireccion(pedido.direccion ?? '');
      setCostoEnvio(pedido.entrega === 'envio' ? String(pedido.costo_envio) : '');
      setZona(pedido.zona_envio ?? null);
      setParaCuando(aLocal(pedido.para_cuando));
      setPago(pedido.pago_forma === 'cuenta' ? '' : (pedido.pago_forma ?? ''));
      setPagado(pedido.pagado);
      setNotas(pedido.notas ?? '');
      setOrigen(pedido.origen);
      setExtras(new Set([...(pedido.para_cuando ? ['cuando'] : []), ...(pedido.notas ? ['notas'] : []), ...(pedido.origen !== 'mostrador' ? ['origen'] : [])]));
    } else {
      setCliente({ ...CLIENTE_VACIO, contacto: inicial?.contacto ?? null });
      const base = inicial?.repetir ?? null;
      setRenglones(base ? base.items.map((i) => ({ clave: clave(), product_id: i.product_id, variante_id: i.variante_id ?? null, nombre: i.nombre, cantidad: i.cantidad, precio: i.precio, nota: i.nota ?? '', opciones: i.opciones ?? [] })) : []);
      setEntrega(base && entregas.some((e) => e.id === base.entrega) ? base.entrega : (entregas[0]?.id ?? 'retiro'));
      setDireccion(base?.entrega === 'envio' ? (base.direccion ?? '') : '');
      setCostoEnvio(base?.entrega === 'envio' ? String(base.costo_envio) : config.entrega.costo_envio ? String(config.entrega.costo_envio) : '');
      setZona(base?.entrega === 'envio' ? (base.zona_envio ?? null) : null);
      setParaCuando('');
      setPago('');
      setPagado(false);
      setNotas('');
      setOrigen(inicial?.origen ?? 'mostrador');
      setExtras(new Set(inicial?.origen && inicial.origen !== 'mostrador' ? ['origen'] : []));
    }
    productsApi
      .list({ active: true })
      .then((lista) => {
        setCatalogo(lista);
        // CV-191: al repetir, cada producto va con su precio de hoy (si cambió desde el pedido anterior)
        if (!pedido && inicial?.repetir) {
          const precioHoy = new Map(lista.map((p) => [p.id, p.precio]));
          // CV-190: con variante, el precio de la variante (o el del producto)
          const varianteHoy = new Map(lista.flatMap((p) => (p.variantes ?? []).map((v) => [v.id, v.precio ?? p.precio] as const)));
          setRenglones((rs) =>
            rs.map((r) => {
              if (!r.product_id || r.opciones.length) return r;
              const hoy = r.variante_id ? varianteHoy.get(r.variante_id) : precioHoy.get(r.product_id);
              return hoy != null ? { ...r, precio: hoy } : r;
            }),
          );
        }
      })
      .catch(() => setCatalogo([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pedido?.id]);

  const q = buscar.trim().toLowerCase();
  const categorias = useMemo(() => [...new Set((catalogo ?? []).map((p) => p.category?.name).filter((c): c is string => !!c))], [catalogo]);
  const encontrados = useMemo(() => {
    const lista = (catalogo ?? []).filter((p) => !categoria || p.category?.name === categoria);
    if (!q) return lista.slice(0, 24);
    return lista.filter((p) => [p.name, p.sku, p.category?.name].some((x) => x?.toLowerCase().includes(q))).slice(0, 24);
  }, [catalogo, q, categoria]);
  const enTicket = (id: string) => renglones.filter((r) => r.product_id === id).reduce((s, r) => s + r.cantidad, 0);

  const t = totalesDe(renglones.map((r) => ({ cantidad: r.cantidad, precio: r.precio })), { entrega, costoEnvio: Number(costoEnvio) || 0 });
  const sinPrecio = renglones.some((r) => r.precio == null);
  const validos = renglones.filter((r) => r.cantidad > 0);

  function sumar(p: ApiProduct, opciones: OpcionElegida[] = [], variante: VarianteElegible | null = null) {
    // Etapa 4: con opciones (tamaño, gustos) o variantes (CV-190: talle), primero se eligen
    if (hayQueElegir({ opciones: p.opciones, variantes: p.variantes?.filter((v) => v.activa) }) && (p.precio != null || p.variantes?.length) && !opciones.length && !variante && !eligiendo) {
      setEligiendo(p);
      return;
    }
    const base = variante?.precio ?? p.precio;
    const precio = base != null ? base + opciones.reduce((s, o) => s + o.precio, 0) : null;
    const nombre = variante ? `${p.name} (${variante.nombre})` : p.name;
    setRenglones((rs) => {
      const ya = rs.find((r) => r.product_id === p.id && r.variante_id === (variante?.id ?? null) && !r.nota && firmaOpciones(r.opciones) === firmaOpciones(opciones));
      if (ya) return rs.map((r) => (r === ya ? { ...r, cantidad: r.cantidad + 1 } : r));
      return [...rs, { clave: clave(), product_id: p.id, variante_id: variante?.id ?? null, nombre, cantidad: 1, precio, nota: '', opciones }];
    });
    setBuscar('');
    buscador.current?.focus();
  }
  function sumarLibre() {
    const n = buscar.trim();
    if (!n) return;
    setRenglones((rs) => [...rs, { clave: clave(), product_id: null, variante_id: null, nombre: n, cantidad: 1, precio: null, nota: '', opciones: [] }]);
    setBuscar('');
  }
  const cambiarRenglon = (k: string, c: Partial<Renglon>) => setRenglones((rs) => rs.map((r) => (r.clave === k ? { ...r, ...c } : r)));

  async function guardar() {
    if (guardando) return;
    setError('');
    if (!validos.length) return setError('Sumá al menos un producto.');
    if (validos.some((r) => r.precio == null)) return setError('Hay un producto sin precio: escribilo en su renglón.');
    if (entrega === 'envio' && !direccion.trim()) return setError('Falta la dirección del envío.');
    setGuardando(true);
    const datos = {
      contact_id: cliente.contacto?.id ?? null,
      ...(!pedido && inicial?.conversacion_id ? { conversacion_id: inicial.conversacion_id } : {}),
      cliente_nombre: cliente.contacto ? (cliente.contacto.name ?? null) : cliente.nombre.trim() || null,
      cliente_telefono: telefonoParaGuardar(cliente, paisDelNegocio(workspace)),
      origen,
      entrega,
      direccion: entrega === 'envio' ? direccion.trim() : null,
      zona_envio: entrega === 'envio' ? zona : null,
      costo_envio: entrega === 'envio' ? Number(costoEnvio) || 0 : 0,
      para_cuando: extras.has('cuando') ? aISO(paraCuando) : null,
      // CV-189: lo que está en la cuenta corriente no se cambia desde acá
      ...(pedido?.pago_forma === 'cuenta' ? {} : { pago_forma: pago || null, pagado }),
      notas: extras.has('notas') ? notas.trim() || null : null,
      items: validos.map((r) => ({ product_id: r.product_id, ...(r.variante_id ? { variante_id: r.variante_id } : {}), nombre: r.nombre, cantidad: r.cantidad, precio: r.precio, nota: r.nota.trim() || null, ...(r.opciones.length ? { opciones: r.opciones.map(({ grupo, opcion }) => ({ grupo, opcion })) } : {}) })),
    };
    try {
      if (pedido) {
        const { pedido: p, cupon } = await pedidosApi.update(pedido.id, datos);
        if (cupon) toast.warning(cupon.error, { duration: 9000 });
        else toast.success(`Pedido #${p.numero} guardado`);
        onGuardado(p);
      } else {
        const r = await pedidosApi.create(datos);
        contarAviso(`Pedido #${r.pedido.numero} cargado`, r.aviso);
        onGuardado(r.pedido);
      }
      onOpenChange(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  const opcionesExtra = [
    ...(!extras.has('cuando') ? [{ k: 'cuando', nombre: 'Para cuándo', icono: Clock }] : []),
    ...(!extras.has('notas') ? [{ k: 'notas', nombre: 'Nota', icono: MessageSquare }] : []),
    ...(!extras.has('origen') ? [{ k: 'origen', nombre: 'De dónde vino', icono: ShoppingBag }] : []),
  ];
  const sacar = (k: string) => setExtras((s) => new Set([...s].filter((x) => x !== k)));

  return (
    <VentanaCrear
      open={open}
      onOpenChange={onOpenChange}
      icono={ShoppingBag}
      titulo={pedido ? `Pedido #${pedido.numero}` : 'Pedido nuevo'}
      descripcion="A nombre de quién, qué lleva, cómo se entrega y cómo paga."
      onGuardar={guardar}
      guardando={guardando}
      textoBoton={pedido ? 'Guardar' : 'Cargar pedido'}
      editando={!!pedido}
      deshabilitado={!validos.length || sinPrecio}
      error={error}
      ancho="sm:max-w-2xl"
      pie={
        <p className="text-sm text-ink-soft" data-total-pedido>
          Total <strong className="text-base font-semibold text-ink tabular-nums">{monto(t.total, moneda)}</strong>
        </p>
      }
      data-ventana-pedido
    >
      {/* Cómo se entrega: arriba de todo, porque decide el resto (CV-197) */}
      {entregas.length > 1 && <Segmentado opciones={entregas} actual={entrega} onCambio={setEntrega} etiqueta="Cómo se entrega" ancho data-pedido-entrega />}
      {entrega === 'envio' && config.entrega.zonas.length > 0 && (
        <Campo label="Zona">
          <Eleccion
            valor={zona}
            vacio="Elegí la zona"
            etiqueta="Zona del envío"
            opciones={config.entrega.zonas.map((z) => ({ valor: z.nombre, nombre: `${z.nombre} · ${z.costo ? monto(z.costo, moneda) : 'gratis'}` }))}
            onCambio={(v) => {
              setZona(v);
              const z = config.entrega.zonas.find((x) => x.nombre === v);
              if (z) setCostoEnvio(String(z.costo));
            }}
          />
        </Campo>
      )}
      {entrega === 'envio' && (
        <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
          <Campo id="pedido-direccion" label="Dirección">
            <CampoDireccion id="pedido-direccion" value={direccion} onChange={setDireccion} placeholder="Ej: San Martín 450, depto 2" data-pedido-direccion />
          </Campo>
          <Campo id="pedido-envio" label="Costo del envío">
            <input id="pedido-envio" value={costoEnvio} onChange={(e) => setCostoEnvio(e.target.value.replace(/[^\d.,]/g, ''))} inputMode="decimal" placeholder="0" className={cn(CLASE_CAMPO, 'tabular-nums')} />
          </Campo>
        </div>
      )}
      {/* A nombre de quién (CV-197: se busca entre los contactos o se carga con el código del país) */}
      <Campo label="Cliente" opcional>
        <ElegirCliente valor={cliente} onCambio={setCliente} />
      </Campo>

      {/* Qué lleva */}
      <div className="flex flex-col gap-2">
        <label htmlFor="pedido-buscar" className="text-2sm font-medium text-ink">
          Productos
        </label>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-faint" />
          <input
            id="pedido-buscar"
            ref={buscador}
            value={buscar}
            onChange={(e) => setBuscar(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !(e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                if (encontrados[0] && q) sumar(encontrados[0]);
                else sumarLibre();
              }
            }}
            placeholder={catalogo?.length ? 'Buscá en tus productos…' : 'Escribí qué lleva y tocá Enter'}
            autoComplete="off"
            className={cn(CLASE_CAMPO, 'pl-9')}
            data-pedido-buscar
          />
        </div>
        {categorias.length > 1 && (
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5" data-pedido-categorias>
            {[null, ...categorias].map((c) => (
              <button key={c ?? 'todo'} type="button" onClick={() => setCategoria(c)} aria-pressed={categoria === c} className={cn('inline-flex h-8 shrink-0 items-center rounded-full px-3 text-2sm font-medium transition-colors lg:h-7', categoria === c ? 'pastilla-elegida' : 'bg-paper-2 text-ink-soft hover:text-ink')}>
                {c ?? 'Todo'}
              </button>
            ))}
          </div>
        )}
        {(catalogo?.length ?? 0) > 0 && (
          <ul className="grid max-h-60 grid-cols-2 gap-2 overflow-y-auto p-0.5 sm:grid-cols-3" data-pedido-sugeridos>
            {encontrados.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => sumar(p)} className={cn('relative flex h-full w-full items-center gap-2.5 rounded-xl border bg-panel p-2 text-left transition-[border-color,scale] duration-(--dur-toque) hover:border-borde-fuerte active:scale-[0.98]', enTicket(p.id) ? 'border-ink/40' : 'border-borde-suave')} data-sumar-producto={p.name}>
                  {p.image_url ? <img src={p.image_url} alt="" className="size-10 shrink-0 rounded-lg object-cover" loading="lazy" /> : <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-paper-2 text-ink-faint"><ShoppingBag className="size-4" /></span>}
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 text-2sm leading-snug font-medium">{p.name}</span>
                    <span className="block text-2xs text-ink-soft tabular-nums">{p.precio != null ? monto(p.precio, p.moneda) : 'a consultar'}</span>
                  </span>
                  {enTicket(p.id) > 0 && <span className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full bg-tinta text-2xs font-semibold text-panel tabular-nums">{enTicket(p.id)}</span>}
                </button>
              </li>
            ))}
            {q && !encontrados.some((p) => p.name.toLowerCase() === q) && (
              <li>
                <button type="button" onClick={sumarLibre} className="flex h-full min-h-14 w-full items-center gap-1.5 rounded-xl border border-dashed border-borde-suave px-3 text-2sm text-ink-soft hover:bg-paper-2 hover:text-ink">
                  <Plus className="size-3.5" /> “{buscar.trim()}” (sin catálogo)
                </button>
              </li>
            )}
          </ul>
        )}
        {q && !(catalogo?.length ?? 0) && (
          <button type="button" onClick={sumarLibre} className="inline-flex h-8 w-fit items-center gap-1.5 rounded-full border border-dashed border-borde-suave px-3 text-2sm text-ink-soft hover:bg-paper-2 hover:text-ink">
            <Plus className="size-3.5" /> Sumar “{buscar.trim()}”
          </button>
        )}

        {renglones.length > 0 && (
          <ul className="flex flex-col rounded-xl border border-borde-suave bg-panel" data-pedido-renglones>
            {renglones.map((r) => (
              <li key={r.clave} className={cn('animar-entrada flex flex-col gap-1.5 border-t border-line-soft px-3 py-2.5 first:border-0', r.cantidad === 0 && 'opacity-50')}>
                <div className="flex items-center gap-2.5">
                  <Cantidad valor={r.cantidad} nombre={r.nombre} onCambio={(n) => cambiarRenglon(r.clave, { cantidad: n })} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{r.nombre}</span>
                    {r.opciones.length > 0 && <span className="block truncate text-2xs text-ink-soft">{r.opciones.map((o) => o.opcion).join(', ')}</span>}
                  </span>
                  <label className="flex items-center gap-1 text-2sm text-ink-soft">
                    <span className="sr-only">Precio de {r.nombre}</span>$
                    <input
                      value={r.precio ?? ''}
                      inputMode="decimal"
                      placeholder="Precio"
                      onChange={(e) => {
                        const v = e.target.value.replace(/\./g, '').replace(',', '.');
                        cambiarRenglon(r.clave, { precio: v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : r.precio });
                      }}
                      className={cn('h-8 w-24 rounded-md border bg-panel px-2 text-right text-sm text-ink tabular-nums focus:outline-none focus:ring-2 focus:ring-ink/10', r.precio == null ? 'border-ambar-punto' : 'border-borde-suave')}
                    />
                  </label>
                  <span className="hidden w-24 text-right text-sm font-medium tabular-nums sm:block">{r.precio != null ? monto(r.precio * r.cantidad, moneda) : '—'}</span>
                  <button type="button" onClick={() => setRenglones((rs) => rs.filter((x) => x.clave !== r.clave))} aria-label={`Sacar ${r.nombre}`} className="flex size-8 items-center justify-center rounded-md text-ink-faint hover:bg-paper-2 hover:text-rojo">
                    <Trash2 className="size-4" />
                  </button>
                </div>
                <input value={r.nota} onChange={(e) => cambiarRenglon(r.clave, { nota: e.target.value })} placeholder="Aclaración (ej: sin cebolla)" maxLength={300} aria-label={`Aclaración de ${r.nombre}`} className="ms-[6.6rem] bg-transparent text-2sm text-ink-soft placeholder:text-ink-faint focus:text-ink focus:outline-none" />
              </li>
            ))}
          </ul>
        )}
      </div>

      {pagos.length > 0 && (
        <Campo label="Paga con" opcional>
          <Eleccion valor={pago || null} vacio="Todavía no sé" etiqueta="Forma de pago" opciones={pagos.map((f) => ({ valor: f, nombre: NOMBRE_PAGO[f] }))} onCambio={(v) => setPago(v ?? '')} />
        </Campo>
      )}
      <label className="flex items-center justify-between gap-4">
        <span>
          <span className="block text-sm font-medium">Ya pagó</span>
          <span className="block text-2sm text-ink-soft">{config.pagos.alias ? `Si paga por transferencia, el alias es ${config.pagos.alias}.` : `Se anota nomás: ${MARCA.nombre} no cobra.`}</span>
        </span>
        <Switch checked={pagado} onCheckedChange={setPagado} aria-label="Ya pagó" />
      </label>

      {extras.has('cuando') && (
        <Campo label="Para cuándo" onSacar={() => sacar('cuando')}>
          <ElegirFechaHora value={paraCuando} onChange={setParaCuando} aria-label="Para cuándo" />
        </Campo>
      )}
      {extras.has('origen') && (
        <Campo label="De dónde vino" onSacar={() => sacar('origen')}>
          <Eleccion valor={origen} etiqueta="De dónde vino" opciones={ORIGENES.map((o) => ({ valor: o, nombre: NOMBRE_ORIGEN[o] }))} onCambio={(v) => v && setOrigen(v)} />
        </Campo>
      )}
      {extras.has('notas') && (
        <Campo id="pedido-notas" label="Nota" onSacar={() => sacar('notas')}>
          <textarea id="pedido-notas" value={notas} onChange={(e) => setNotas(e.target.value)} rows={2} maxLength={2000} placeholder="Algo para el equipo (el cliente no lo ve)" className={cn(CLASE_CAMPO, 'h-auto py-2')} />
        </Campo>
      )}
      <Agregar opciones={opcionesExtra} onSumar={(k) => setExtras((s) => new Set([...s, k]))} />
      <ElegirOpciones
        producto={eligiendo ? { nombre: eligiendo.name, precio: eligiendo.precio ?? 0, moneda: eligiendo.moneda, opciones: eligiendo.opciones ?? [], variantes: (eligiendo.variantes ?? []).filter((v) => v.activa), variantesTitulo: eligiendo.variantes_titulo } : null}
        onCerrar={() => setEligiendo(null)}
        onElegir={(o, v) => {
          const p = eligiendo!;
          setEligiendo(null);
          sumar(p, o, v);
        }}
      />
    </VentanaCrear>
  );
}
