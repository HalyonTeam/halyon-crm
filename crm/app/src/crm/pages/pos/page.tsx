/**
 * CV-192 (Maxi, 12/10): el POS, con su entrada en el menú, para tenerlo
 * abierto todo el día en el local. Un punto de venta con nuestro
 * estilo: el catálogo en tarjetas con foto y la cantidad marcada, el ticket
 * al costado (abajo en el celular), para quién es (mostrador, retira, envío o
 * mesa), el cliente, cobrar con vuelto y los atajos para no salir de acá.
 *
 * CV-186: con el cliente elegido se ve su tarjeta de fidelidad (se suma sola
 * al cobrar y el premio se canjea ahí) y una gift card descuenta su saldo.
 *
 * No es una caja fiscal: no hace facturas. Las ventas de mostrador quedan
 * entregadas y cobradas; los de retiro o envío entran a Pedidos para
 * prepararlos; lo de una mesa se suma a su cuenta hasta que se cobra.
 */
import { CampoDireccion } from '@/crm/components/campo-direccion';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Segmentado } from '@/components/halyon/pestanas';
import { CLASE_CAMPO } from '@/components/halyon/ventana-crear';
import { Banknote, CalendarPlus, Gift, Minus, Plus, Receipt, Search, ShoppingBag, Sparkles, Stamp, Store, TicketPercent, Trash2, Truck, UtensilsCrossed, X } from '@/components/iconos';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { CLIENTE_VACIO, ElegirCliente, telefonoParaGuardar, type ClienteElegido } from '@/crm/components/elegir-cliente';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { useWorkspaceFeatures } from '@/crm/hooks/use-workspace-features';
import { NOMBRE_PAGO } from '@/crm/lib/pedidos';
import { paisDelNegocio } from '@/crm/lib/telefono-pais';
import { cuentaCorrienteApi, cuponesApi, fidelidadApi, pedidosApi, productsApi, promosApi, type CuentaPromos, type ApiPedido, type ApiProduct, type ConfigFidelidad, type ConfigPedidos, type EntregaPedido, type FormaDePago, type GiftCard, type MesaCaja, type TarjetaFidelidad } from '@/lib/crm-api';
import { monto } from '@/lib/formato';
import { tituloDePagina } from '@/lib/marca';
import { useEsCompu } from '@/lib/pantalla';
import { useAlCambiar } from '@/lib/tiempo-real';
import { cn } from '@/lib/utils';
import { preguntar } from '@/lib/preguntar';
import { leerImpresion } from '@/lib/impresora';
import { imprimirPedido } from '@/crm/pages/pedidos/comanda';
import { contarAviso } from '../pedidos/aviso';
import { Cierre, Cobrar } from '../pedidos/caja';
import { VentanaCupon } from '../pedidos/cupones';
import { ElegirOpciones, hayQueElegir, type OpcionElegida, type VarianteElegible } from '../pedidos/elegir-opciones';
import { VentanaPedido } from '../pedidos/nuevo';

type Para = 'mostrador' | EntregaPedido;
// CV-190: la variante (talle, tamaño) va en el renglón, con su precio
type Linea = { clave: string; producto: ApiProduct; cantidad: number; opciones: OpcionElegida[]; variante: VarianteElegible | null };
const claveDe = (p: ApiProduct, o: OpcionElegida[], v: VarianteElegible | null = null) => `${p.id}|${v?.id ?? ''}|${o.map((x) => `${x.grupo}:${x.opcion}`).sort().join(',')}`;
const precioDe = (l: Pick<Linea, 'producto' | 'opciones' | 'variante'>) => (l.variante?.precio ?? l.producto.precio ?? 0) + l.opciones.reduce((s, o) => s + o.precio, 0);
/** Sin stock: el producto, o todas sus variantes. */
const sinStock = (p: ApiProduct) => (p.variantes?.length ? p.variantes.every((v) => v.stock != null && v.stock <= 0) : p.stock != null && p.stock <= 0);

/** Una tarjeta del catálogo: foto cuadrada, nombre, precio y la cantidad que ya está en el ticket. */
function TarjetaProducto({ p, cantidad, onSumar, retraso }: { p: ApiProduct; cantidad: number; onSumar: () => void; retraso: number }) {
  const agotado = sinStock(p);
  return (
    <li className="listo-entra" style={{ '--retraso': `${retraso}ms` } as React.CSSProperties}>
      <button
        type="button"
        onClick={onSumar}
        disabled={agotado}
        className={cn(
          'group relative flex h-full w-full flex-col overflow-hidden rounded-xl border bg-panel text-left shadow-apoyado transition-[border-color,box-shadow,scale] duration-(--dur-toque) hover:border-borde-fuerte hover:shadow-flotante active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100',
          cantidad ? 'border-ink/50 ring-1 ring-ink/20' : 'border-borde-suave',
        )}
        data-producto-pos={p.name}
      >
        <span className="relative aspect-square w-full overflow-hidden bg-paper-2">
          {p.image_url ? (
            <img src={p.image_url} alt="" loading="lazy" className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
          ) : (
            <span className="flex size-full items-center justify-center text-2xl font-semibold text-ink-faint">{p.name.slice(0, 1).toUpperCase()}</span>
          )}
          {cantidad > 0 && <span className="absolute top-2 right-2 flex size-7 items-center justify-center rounded-full bg-tinta text-2sm font-semibold text-panel tabular-nums shadow-flotante">{cantidad}</span>}
          {agotado && <span className="absolute inset-x-0 bottom-0 bg-ink/70 py-1 text-center text-2xs font-medium text-panel">Sin stock</span>}
        </span>
        <span className="flex flex-1 flex-col gap-1 p-2.5">
          <span className="line-clamp-2 text-2sm leading-snug font-medium">{p.name}</span>
          <span className="mt-auto flex items-center justify-between gap-2">
            <span className="text-sm font-semibold tabular-nums">{monto(p.precio ?? 0, p.moneda)}</span>
            <span className="flex size-6 items-center justify-center rounded-full bg-paper-2 text-ink-soft transition-colors group-hover:bg-tinta group-hover:text-panel" aria-hidden="true">
              <Plus className="size-3.5" />
            </span>
          </span>
        </span>
      </button>
    </li>
  );
}

export function PosPage() {
  const { workspace, role } = useWorkspace();
  const { hasAppointments } = useWorkspaceFeatures();
  const esCompu = useEsCompu();
  const moneda = workspace?.moneda ?? 'ARS';
  const soloLectura = role === 'viewer';
  const gestion = role === 'owner' || role === 'admin';
  const [config, setConfig] = useState<ConfigPedidos | null>(null);
  const [productos, setProductos] = useState<ApiProduct[] | null>(null);
  const [mesas, setMesas] = useState<MesaCaja[]>([]);
  const [buscar, setBuscar] = useState('');
  const [categoria, setCategoria] = useState<string | null>(null);
  const [ticket, setTicket] = useState<Linea[]>([]);
  const [eligiendo, setEligiendo] = useState<ApiProduct | null>(null);
  const [para, setPara] = useState<Para>('mostrador');
  const [mesa, setMesa] = useState<string | null>(null);
  const [cliente, setCliente] = useState<ClienteElegido>(CLIENTE_VACIO);
  const [direccion, setDireccion] = useState('');
  const [zona, setZona] = useState<string | null>(null);
  const [nota, setNota] = useState('');
  const [pagado, setPagado] = useState(false);
  const [forma, setForma] = useState<FormaDePago | null>(null);
  const [cobrar, setCobrar] = useState<null | 'venta' | 'mesa'>(null);
  const [cierre, setCierre] = useState(false);
  const [nuevo, setNuevo] = useState(false);
  const [verTicket, setVerTicket] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [fidelidad, setFidelidad] = useState<{ config: ConfigFidelidad; tarjeta: TarjetaFidelidad | null } | null>(null);
  const [gift, setGift] = useState<GiftCard | null>(null);
  const [promo, setPromo] = useState<CuentaPromos | null>(null);
  // Un número de operación por gift card aplicada: si la venta falla y se reintenta, no se descuenta dos veces
  const operacionGift = useRef('');
  const [codigoGift, setCodigoGift] = useState<string | null>(null);
  // CV-186: el cupón (vista previa; el uso se marca en el servidor al crear la venta)
  const [cupon, setCupon] = useState<{ codigo: string; descuento: number } | null>(null);
  const [codigoCupon, setCodigoCupon] = useState<string | null>(null);
  const [crearCupon, setCrearCupon] = useState(false);
  const buscador = useRef<HTMLInputElement>(null);

  // CV-186: la tarjeta de fidelidad del cliente elegido (una consulta por cliente, no al cargar)
  const idCliente = cliente.contacto?.id ?? null;
  useEffect(() => {
    setFidelidad(null);
    if (!idCliente) return;
    let vivo = true;
    fidelidadApi
      .cliente(idCliente)
      .then((r) => vivo && r.config.activa && setFidelidad({ config: r.config, tarjeta: r.tarjeta }))
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [idCliente]);

  // CV-189: si el cliente compra a cuenta, su saldo y su límite (una consulta por cliente)
  const [cuenta, setCuenta] = useState<{ saldo: number; limite: number | null } | null>(null);
  useEffect(() => {
    setCuenta(null);
    if (!idCliente) return;
    let vivo = true;
    cuentaCorrienteApi
      .ver(idCliente)
      .then((r) => vivo && r.habilitada && setCuenta({ saldo: r.saldo, limite: r.limite }))
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [idCliente]);

  useEffect(() => {
    document.title = tituloDePagina('POS');
    pedidosApi
      .ajustes()
      .then(setConfig)
      .catch(() => setConfig(null));
    productsApi
      .list({ active: true })
      .then((ps) => setProductos(ps.filter((p) => p.precio != null)))
      .catch(() => setProductos([]));
  }, []);
  const cargarMesas = useCallback(() => {
    pedidosApi
      .mesas()
      .then(setMesas)
      .catch(() => setMesas([]));
  }, []);
  useEffect(cargarMesas, [cargarMesas]);
  useAlCambiar(['pedidos'], cargarMesas);

  // F2 busca (como en las cajas de los locales); Ctrl/⌘ + Enter cobra
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        buscador.current?.focus();
        buscador.current?.select();
      }
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, []);

  const pagos = useMemo(() => (config ? (['efectivo', 'transferencia', 'tarjeta', 'otro'] as FormaDePago[]).filter((f) => config.pagos[f]) : []), [config]);
  const paras = useMemo(() => {
    const ops: { id: Para; nombre: string; icono: typeof Store }[] = [{ id: 'mostrador', nombre: 'Mostrador', icono: Banknote }];
    if (config?.entrega.retiro) ops.push({ id: 'retiro', nombre: 'Retira', icono: Store });
    if (config?.entrega.envio) ops.push({ id: 'envio', nombre: 'Envío', icono: Truck });
    if (config?.entrega.mesa && mesas.length) ops.push({ id: 'mesa', nombre: 'Mesa', icono: UtensilsCrossed });
    return ops;
  }, [config, mesas.length]);

  const categorias = useMemo(() => [...new Set((productos ?? []).map((p) => p.category?.name).filter((c): c is string => !!c))], [productos]);
  const q = buscar.trim().toLowerCase();
  const visibles = (productos ?? []).filter((p) => (!categoria || p.category?.name === categoria) && (!q || [p.name, p.sku].some((x) => x?.toLowerCase().includes(q))));
  const cuantos = (id: string) => ticket.filter((l) => l.producto.id === id).reduce((s, l) => s + l.cantidad, 0);
  const subtotal = ticket.reduce((s, l) => s + precioDe(l) * l.cantidad, 0);
  const zonaElegida = config?.entrega.zonas.find((z) => z.nombre === zona) ?? null;
  const envio = para === 'envio' ? (zonaElegida?.costo ?? config?.entrega.costo_envio ?? 0) : 0;
  const total = subtotal + envio;
  // CV-210: las promos automáticas van primero (las calcula la API; al cobrar se aplican solas)
  const porPromo = Math.min(promo?.descuento ?? 0, total);
  // Gift card: la de monto descuenta su saldo (hasta el total); la de concepto ("una picada") se usa entera
  const porGift = gift && gift.monto != null ? Math.min(Number(gift.saldo ?? 0), Math.max(0, total - porPromo)) : 0;
  const porCupon = cupon ? Math.min(cupon.descuento, Math.max(0, total - porPromo - porGift)) : 0;
  const aCobrar = Math.max(0, total - porPromo - porGift - porCupon);
  const unidades = ticket.reduce((s, l) => s + l.cantidad, 0);
  const mesaElegida = mesas.find((m) => m.id === mesa) ?? null;

  function sumar(p: ApiProduct, opciones: OpcionElegida[] = [], variante: VarianteElegible | null = null) {
    if (sinStock(p)) return;
    // Con opciones (tamaño, gustos) o variantes (talle), primero se eligen
    if (hayQueElegir(p) && !opciones.length && !variante && eligiendo !== p) return setEligiendo(p);
    const k = claveDe(p, opciones, variante);
    setTicket((t) => (t.some((l) => l.clave === k) ? t.map((l) => (l.clave === k ? { ...l, cantidad: l.cantidad + 1 } : l)) : [...t, { clave: k, producto: p, cantidad: 1, opciones, variante }]));
  }
  const cambiar = (clave: string, n: number) => setTicket((t) => (n <= 0 ? t.filter((l) => l.clave !== clave) : t.map((l) => (l.clave === clave ? { ...l, cantidad: n } : l))));
  // CV-210: cuánto descuentan las promos de ahora sobre el ticket (con una pausa corta mientras se carga)
  const firmaTicket = ticket.map((l) => `${l.clave}:${l.cantidad}`).join('|');
  useEffect(() => {
    if (!ticket.length) return setPromo(null);
    const t = window.setTimeout(() => {
      promosApi
        .calcular(ticket.map((l) => ({ product_id: l.producto.id, ...(l.variante ? { variante_id: l.variante.id } : {}), cantidad: l.cantidad, ...(l.opciones.length ? { opciones: l.opciones.map(({ grupo, opcion }) => ({ grupo, opcion })) } : {}) })), 'pos')
        .then((r) => setPromo(r.descuento > 0 ? r : null), () => setPromo(null));
    }, 300);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firmaTicket]);
  const items = () => ticket.map((l) => ({ product_id: l.producto.id, ...(l.variante ? { variante_id: l.variante.id } : {}), cantidad: l.cantidad, precio: precioDe(l), ...(l.opciones.length ? { opciones: l.opciones.map(({ grupo, opcion }) => ({ grupo, opcion })) } : {}) }));
  const datosCliente = () => ({
    contact_id: cliente.contacto?.id ?? null,
    cliente_nombre: cliente.contacto ? (cliente.contacto.name ?? null) : cliente.nombre.trim() || null,
    cliente_telefono: telefonoParaGuardar(cliente, paisDelNegocio(workspace)),
  });
  function limpiar() {
    setTicket([]);
    setCliente(CLIENTE_VACIO);
    setDireccion('');
    setZona(null);
    setNota('');
    setPagado(false);
    setForma(null);
    setVerTicket(false);
    setGift(null);
    setCodigoGift(null);
    setCupon(null);
    setCodigoCupon(null);
  }

  async function aplicarCupon(codigo = codigoCupon ?? '', callado = false) {
    if (!codigo.trim()) return;
    try {
      const r = await cuponesApi.revisar(codigo.trim(), subtotal, idCliente);
      if (!r.ok) {
        setCupon(null);
        return toast.error(r.error);
      }
      setCupon({ codigo: r.codigo, descuento: r.descuento });
      setCodigoCupon(null);
      if (!callado) toast.success(`Cupón ${r.codigo}: −${monto(r.descuento, moneda)}`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  // Si cambia el ticket o el cliente, el cupón se vuelve a revisar (mínimo, clientes elegidos)
  const codigoAplicado = cupon?.codigo;
  useEffect(() => {
    if (codigoAplicado) void aplicarCupon(codigoAplicado, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subtotal, idCliente]);

  async function aplicarGift() {
    const codigo = (codigoGift ?? '').trim();
    if (!codigo) return;
    try {
      const g = await fidelidadApi.buscarGiftCard(codigo);
      if (g.estado !== 'activa') return toast.error(`Esa gift card está ${g.estado}.`);
      operacionGift.current = crypto.randomUUID();
      setGift(g);
      setCodigoGift(null);
      toast.success(g.monto == null ? `Gift card: ${g.concepto ?? 'regalo'}` : `Gift card con ${monto(Number(g.saldo ?? 0), g.moneda)} de saldo`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  /** Después de cobrar: suma a la tarjeta del cliente (si la fidelidad está prendida). */
  async function sumarFidelidad(numero: number) {
    if (!idCliente || !fidelidad) return;
    try {
      const t = await fidelidadApi.sumar(idCliente, { sin_turno: true, motivo: `Compra #${numero}` });
      const u = fidelidad.config.tipo === 'puntos' ? 'puntos' : 'sellos';
      toast.success(t.premio_listo ? `¡${cliente.contacto?.name ?? 'El cliente'} completó la tarjeta! Ya puede canjear: ${fidelidad.config.premio}` : `Sumó ${fidelidad.config.por_visita} ${fidelidad.config.por_visita === 1 ? u.slice(0, -1) : u} · le faltan ${t.faltan}`);
    } catch {
      /* si no se pudo sumar, la venta igual quedó */
    }
  }

  async function canjear() {
    if (!idCliente || !fidelidad) return;
    try {
      const r = await fidelidadApi.canjear(idCliente, crypto.randomUUID());
      setFidelidad({ ...fidelidad, tarjeta: r.tarjeta });
      toast.success(`Premio entregado: ${r.premio}`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function venderMostrador(f: FormaDePago) {
    // CV-186: con gift card y cupón, el cupón se revisa justo antes (si ya no vale, no se toca la gift card)
    if (cupon && gift) {
      const r = await cuponesApi.revisar(cupon.codigo, subtotal, idCliente);
      if (!r.ok) {
        setCupon(null);
        throw new Error(r.error);
      }
    }
    // La gift card se descuenta primero (con número de operación: un reintento no la descuenta dos veces)
    if (gift) await fidelidadApi.usarGiftCard(gift.id, { monto: gift.monto == null ? null : porGift, nota: 'POS', operacion: operacionGift.current });
    const notaGift = gift ? `Gift card ${gift.codigo}${gift.monto == null ? ` (${gift.concepto ?? 'regalo'})` : ''}` : '';
    const r = await pedidosApi.create({ ...datosCliente(), entrega: 'retiro', origen: 'mostrador', estado: 'entregado', pagado: true, pago_forma: f, descuento: porGift, ...(cupon ? { cupon: cupon.codigo } : {}), notas: [nota.trim(), notaGift].filter(Boolean).join(' · ') || null, items: items(), avisar: false });
    avisarVenta(`Venta #${r.pedido.numero} cobrada: ${monto(r.pedido.total, r.pedido.moneda)}`, r.pedido);
    await sumarFidelidad(r.pedido.numero);
    limpiar();
  }

  /** CV-187: el ticket de una venta: sale solo si está prendido "al cobrar"; si no, a un toque desde el aviso. */
  function avisarVenta(texto: string, pedido: ApiPedido) {
    const negocio = workspace?.commercial_name || workspace?.name || '';
    const imprimir = () => void imprimirPedido(pedido, negocio).then((r) => !r.ok && toast.error(r.error));
    if (leerImpresion().alCobrar) {
      toast.success(texto);
      imprimir();
    } else toast.success(texto, { action: { label: 'Imprimir ticket', onClick: imprimir } });
  }

  /** CV-189: la venta va a la cuenta corriente del cliente (si pasa el límite, el dueño puede autorizarla). */
  async function venderACuenta() {
    if (!idCliente || !cuenta) return;
    const pasa = cuenta.limite != null && cuenta.saldo + aCobrar > cuenta.limite;
    let forzar = false;
    if (pasa) {
      const quien = cliente.contacto?.name ?? 'El cliente';
      if (!(role === 'owner' || role === 'admin')) return toast.error(`${quien} pasaría el límite de su cuenta (${monto(cuenta.limite!, moneda)}). Lo puede autorizar el dueño.`);
      if (!(await preguntar(`${quien} debe ${monto(cuenta.saldo, moneda)} y su límite es ${monto(cuenta.limite!, moneda)}. Con esta compra lo pasa. ¿La cargás igual?`, { si: 'Cargar igual' }))) return;
      forzar = true;
    }
    setGuardando(true);
    try {
      const r = await pedidosApi.create({ ...datosCliente(), entrega: 'retiro', origen: 'mostrador', estado: 'entregado', a_cuenta: true, ...(forzar ? { forzar_limite: true } : {}), ...(cupon ? { cupon: cupon.codigo } : {}), notas: nota.trim() || null, items: items(), avisar: false });
      avisarVenta(`Venta #${r.pedido.numero} a cuenta: ${monto(r.pedido.total, r.pedido.moneda)}`, r.pedido);
      await sumarFidelidad(r.pedido.numero);
      limpiar();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  /** Retira o envío: entra a Pedidos para prepararlo (y le avisa al cliente si tiene teléfono). */
  async function cargarPedido() {
    if (para === 'envio' && !direccion.trim()) return toast.error('Falta la dirección del envío.');
    setGuardando(true);
    try {
      const r = await pedidosApi.create({
        ...datosCliente(),
        entrega: para as EntregaPedido,
        origen: 'mostrador',
        estado: 'confirmado',
        direccion: para === 'envio' ? direccion.trim() : null,
        zona_envio: para === 'envio' ? zona : null,
        costo_envio: envio,
        pagado,
        pago_forma: forma,
        notas: nota.trim() || null,
        ...(cupon ? { cupon: cupon.codigo } : {}),
        items: items(),
      });
      contarAviso(`Pedido #${r.pedido.numero} cargado`, r.aviso);
      limpiar();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  async function sumarALaMesa() {
    if (!mesa || !ticket.length) return;
    setGuardando(true);
    try {
      await pedidosApi.create({ ...datosCliente(), entrega: 'mesa', mesa_id: mesa, origen: 'mostrador', estado: 'confirmado', notas: nota.trim() || null, items: items(), avisar: false });
      toast.success(`Sumado a ${mesaElegida?.nombre ?? 'la mesa'}`);
      limpiar();
      cargarMesas();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  async function cobrarMesa(f: FormaDePago) {
    if (!mesaElegida) return;
    for (const id of mesaElegida.pedidos) await pedidosApi.cobrar(id, f);
    toast.success(`${mesaElegida.nombre} cobrada: ${monto(mesaElegida.total, moneda)}`);
    cargarMesas();
  }

  if (config && !config.caja) {
    return (
      <div className="container-fluid flex flex-col items-center gap-3 py-16 text-center">
        <p className="text-lg font-semibold">El POS está apagado</p>
        <p className="max-w-md text-sm text-ink-soft">Se prende en Pedidos → Configurar → Usar el POS.</p>
        <Button variant="outline" asChild>
          <Link to="/crm/pedidos">Ir a Pedidos</Link>
        </Button>
      </div>
    );
  }

  const elTicket = (
    <div className="flex flex-col gap-4" data-ticket-pos>
      {paras.length > 1 && <Segmentado etiqueta="Para" ancho className="sm:w-auto sm:self-stretch sm:[&>button]:flex-1" actual={para} onCambio={setPara} opciones={paras.map((x) => ({ id: x.id, nombre: x.nombre, icono: x.icono, datos: { 'data-para': x.id } }))} />}

      {para === 'mesa' && (
        <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Mesa">
          {mesas.map((m) => (
            <button key={m.id} type="button" role="radio" aria-checked={mesa === m.id} onClick={() => setMesa(m.id)} className={cn('flex h-14 flex-col items-center justify-center rounded-lg border text-2xs transition-colors', mesa === m.id ? 'opcion-elegida border-transparent' : m.total ? 'border-ambar-punto/60 bg-ambar-bg text-ambar' : 'border-borde-suave text-ink-soft hover:text-ink')}>
              <span className="text-sm font-semibold">{m.nombre.replace(/^Mesa\s*/i, '')}</span>
              <span className="tabular-nums">{m.total ? monto(m.total, moneda) : 'libre'}</span>
            </button>
          ))}
        </div>
      )}

      <ElegirCliente valor={cliente} onCambio={setCliente} compacto sinTelefono={para === 'mostrador' || para === 'mesa'} />
      {cuenta && (
        <p className={cn('-mt-1 text-2sm', cuenta.limite != null && cuenta.saldo > cuenta.limite ? 'text-rojo' : 'text-ink-soft')} data-cuenta-pos>
          Cuenta corriente: {cuenta.saldo > 0 ? `debe ${monto(cuenta.saldo, moneda)}` : cuenta.saldo < 0 ? `a favor ${monto(-cuenta.saldo, moneda)}` : 'al día'}
          {cuenta.limite != null ? ` · límite ${monto(cuenta.limite, moneda)}` : ''}
        </p>
      )}
      {fidelidad && (
        <div className={cn('flex items-center gap-2.5 rounded-xl px-3 py-2 text-2sm', fidelidad.tarjeta?.premio_listo ? 'bg-verde-bg text-verde' : 'bg-violeta-bg text-violeta-estado')} data-fidelidad-pos>
          <Stamp className="size-4 shrink-0" />
          <span className="min-w-0 flex-1">
            {fidelidad.tarjeta?.premio_listo
              ? `Tiene el premio listo: ${fidelidad.config.premio}`
              : `${fidelidad.tarjeta?.saldo ?? 0} de ${fidelidad.config.meta} ${fidelidad.config.tipo === 'puntos' ? 'puntos' : 'sellos'} · al cobrar suma ${fidelidad.config.por_visita}`}
          </span>
          {fidelidad.tarjeta?.premio_listo && !soloLectura && (
            <Button size="sm" variant="outline" onClick={canjear} data-canjear-pos>
              Canjear
            </Button>
          )}
        </div>
      )}

      {para === 'envio' && (
        <div className="flex flex-col gap-2">
          {(config?.entrega.zonas.length ?? 0) > 0 && (
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Zona del envío">
              {config!.entrega.zonas.map((z) => (
                <button key={z.nombre} type="button" role="radio" aria-checked={zona === z.nombre} onClick={() => setZona(z.nombre)} className={cn('inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-2sm font-medium transition-colors', zona === z.nombre ? 'pastilla-elegida' : 'bg-paper-2 text-ink-soft hover:text-ink')}>
                  {z.nombre} <span className="font-normal tabular-nums opacity-70">{z.costo ? monto(z.costo, moneda) : 'gratis'}</span>
                </button>
              ))}
            </div>
          )}
          <CampoDireccion value={direccion} onChange={setDireccion} data-pos-direccion />
        </div>
      )}

      {ticket.length ? (
        <ul className="flex flex-col divide-y divide-line-soft" data-renglones-pos>
          {ticket.map((l) => (
            <li key={l.clave} className="animar-entrada flex items-center gap-2.5 py-2">
              {l.producto.image_url ? <img src={l.producto.image_url} alt="" className="size-9 shrink-0 rounded-lg object-cover" /> : <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-paper-2 text-2sm font-semibold text-ink-faint">{l.producto.name.slice(0, 1)}</span>}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{l.producto.name}</span>
                <span className="block truncate text-2xs text-ink-soft tabular-nums">
                  {monto(precioDe(l), l.producto.moneda)}
                  {l.variante && <span className="font-medium text-ink"> · {l.variante.nombre}</span>}
                  {l.opciones.length > 0 && ` · ${l.opciones.map((o) => o.opcion).join(', ')}`}
                </span>
              </span>
              <div className="flex h-8 shrink-0 items-center rounded-full border border-borde-suave">
                <button type="button" onClick={() => cambiar(l.clave, l.cantidad - 1)} aria-label={`Uno menos de ${l.producto.name}`} className="flex size-8 items-center justify-center text-ink-soft hover:text-ink">
                  <Minus className="size-3.5" />
                </button>
                <span className="w-5 text-center text-sm font-medium tabular-nums">{l.cantidad}</span>
                <button type="button" onClick={() => cambiar(l.clave, l.cantidad + 1)} aria-label={`Uno más de ${l.producto.name}`} className="flex size-8 items-center justify-center text-ink-soft hover:text-ink">
                  <Plus className="size-3.5" />
                </button>
              </div>
              <span className="w-20 shrink-0 text-right text-sm font-medium tabular-nums">{monto(precioDe(l) * l.cantidad, l.producto.moneda)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-xl border border-dashed border-borde-suave py-6 text-center text-2sm text-ink-soft">Tocá los productos para armar el ticket.</p>
      )}

      {ticket.length > 0 && <input value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Nota (ej: sin cebolla, para regalo)" maxLength={300} aria-label="Nota" className={cn(CLASE_CAMPO, 'h-9 text-2sm')} />}

      <dl className="flex flex-col gap-1 rounded-xl bg-paper-2 px-3.5 py-3 text-sm">
        {envio > 0 && (
          <>
            <div className="flex justify-between text-ink-soft">
              <dt>Subtotal</dt>
              <dd className="tabular-nums">{monto(subtotal, moneda)}</dd>
            </div>
            <div className="flex justify-between text-ink-soft">
              <dt>Envío</dt>
              <dd className="tabular-nums">{monto(envio, moneda)}</dd>
            </div>
          </>
        )}
        {/* CV-210: las promos que se aplican solas */}
        {promo?.detalle.map((x) => (
          <div key={x.id} className="flex items-center justify-between gap-2 text-verde" data-promo-pos>
            <dt className="flex items-center gap-1.5">
              <Sparkles className="size-3.5" /> {x.nombre}
            </dt>
            <dd className="tabular-nums">−{monto(x.descuento, moneda)}</dd>
          </div>
        ))}
        {gift && (
          <div className="flex items-center justify-between gap-2 text-verde" data-gift-pos>
            <dt className="flex items-center gap-1.5">
              <Gift className="size-3.5" /> Gift card {gift.codigo}
              <button type="button" onClick={() => setGift(null)} aria-label="Sacar la gift card" className="text-ink-faint hover:text-ink">
                <X className="size-3.5" />
              </button>
            </dt>
            <dd className="tabular-nums">{gift.monto == null ? gift.concepto : `−${monto(porGift, moneda)}`}</dd>
          </div>
        )}
        {cupon && (
          <div className="flex items-center justify-between gap-2 text-verde" data-cupon-pos>
            <dt className="flex items-center gap-1.5">
              <TicketPercent className="size-3.5" /> Cupón {cupon.codigo}
              <button type="button" onClick={() => setCupon(null)} aria-label="Sacar el cupón" className="text-ink-faint hover:text-ink">
                <X className="size-3.5" />
              </button>
            </dt>
            <dd className="tabular-nums">−{monto(porCupon, moneda)}</dd>
          </div>
        )}
        <div className="flex items-baseline justify-between">
          <dt className="text-ink-soft">{(gift && porGift) || cupon || porPromo ? 'A cobrar' : 'Total'}</dt>
          <dd className="text-2xl font-semibold tracking-tight tabular-nums" data-total-pos>
            {monto(aCobrar, moneda)}
          </dd>
        </div>
      </dl>
      {para === 'mostrador' && ticket.length > 0 && !gift && !soloLectura && (
        codigoGift === null ? (
          <button type="button" onClick={() => setCodigoGift('')} className="-mt-2 flex w-fit items-center gap-1.5 text-2sm text-ink-soft hover:text-ink" data-usar-gift>
            <Gift className="size-3.5" /> Usar una gift card
          </button>
        ) : (
          <form
            className="-mt-1 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void aplicarGift();
            }}
          >
            <input value={codigoGift} onChange={(e) => setCodigoGift(e.target.value.toUpperCase())} placeholder="Código (GC-XXXX-XXXX)" autoFocus aria-label="Código de la gift card" className={cn(CLASE_CAMPO, 'h-9 text-2sm uppercase')} />
            <Button type="submit" size="sm" variant="outline" className="h-9">
              Aplicar
            </Button>
          </form>
        )
      )}

      {/* CV-186: un cupón de descuento (en el mostrador y en los pedidos para retirar o enviar) */}
      {para !== 'mesa' && ticket.length > 0 && !cupon && !soloLectura && (
        codigoCupon === null ? (
          <div className="-mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
            <button type="button" onClick={() => setCodigoCupon('')} className="flex w-fit items-center gap-1.5 text-2sm text-ink-soft hover:text-ink" data-usar-cupon>
              <TicketPercent className="size-3.5" /> Usar un cupón
            </button>
            {/* CV-209: crear uno en el momento (una promo para este cliente) y aplicarlo; lo hacen dueños y administradores */}
            {gestion && (
              <button type="button" onClick={() => setCrearCupon(true)} className="flex w-fit items-center gap-1.5 text-2sm text-ink-soft hover:text-ink" data-crear-cupon-pos>
                <Plus className="size-3.5" /> Crear un cupón
              </button>
            )}
          </div>
        ) : (
          <form
            className="-mt-1 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void aplicarCupon();
            }}
          >
            <input value={codigoCupon} onChange={(e) => setCodigoCupon(e.target.value.toUpperCase().replace(/\s/g, ''))} placeholder="Código del cupón" autoFocus aria-label="Código del cupón" className={cn(CLASE_CAMPO, 'h-9 text-2sm uppercase')} data-cupon-codigo-pos />
            <Button type="submit" size="sm" variant="outline" className="h-9">
              Aplicar
            </Button>
          </form>
        )
      )}

      {(para === 'retiro' || para === 'envio') && pagos.length > 0 && (
        <div className="flex items-center justify-between gap-3">
          <span className="flex flex-wrap gap-1.5">
            {pagos.map((f) => (
              <button key={f} type="button" onClick={() => setForma(forma === f ? null : f)} aria-pressed={forma === f} className={cn('inline-flex h-8 items-center rounded-full px-3 text-2sm font-medium transition-colors', forma === f ? 'pastilla-elegida' : 'bg-paper-2 text-ink-soft hover:text-ink')}>
                {NOMBRE_PAGO[f]}
              </button>
            ))}
          </span>
          <label className="flex shrink-0 items-center gap-2 text-2sm text-ink-soft">
            Ya pagó
            <Switch checked={pagado} onCheckedChange={setPagado} aria-label="Ya pagó" />
          </label>
        </div>
      )}

      {!soloLectura && (
        <div className="flex flex-col gap-2">
          {para === 'mostrador' && (
            <Button
              size="lg"
              disabled={!ticket.length || (!pagos.length && aCobrar > 0) || guardando}
              onClick={async () => {
                if (aCobrar > 0 || !gift) return setCobrar('venta');
                // La gift card cubre todo: se cobra sin elegir forma de pago
                setGuardando(true);
                try {
                  await venderMostrador('otro');
                } catch (e) {
                  toast.error((e as Error).message);
                } finally {
                  setGuardando(false);
                }
              }}
              data-cobrar-venta
            >
              <Banknote /> {gift && aCobrar === 0 ? 'Cobrar con la gift card' : `Cobrar ${ticket.length ? monto(aCobrar, moneda) : ''}`}
            </Button>
          )}
          {/* CV-189: con un cliente que compra a cuenta (sin gift card: se paga aparte) */}
          {para === 'mostrador' && cuenta && !gift && (
            <Button variant="outline" size="lg" disabled={!ticket.length || guardando} onClick={() => void venderACuenta()} data-vender-a-cuenta>
              A su cuenta
            </Button>
          )}
          {(para === 'retiro' || para === 'envio') && (
            <Button size="lg" disabled={!ticket.length || guardando} onClick={cargarPedido} data-cargar-pedido-pos>
              <ShoppingBag /> {guardando ? 'Cargando…' : 'Cargar pedido'}
            </Button>
          )}
          {para === 'mesa' && (
            <>
              <Button size="lg" disabled={!mesa || !ticket.length || guardando} onClick={sumarALaMesa} data-sumar-mesa>
                <Plus /> {mesaElegida ? `Sumar a ${mesaElegida.nombre}` : 'Elegí la mesa'}
              </Button>
              {mesaElegida && mesaElegida.total > 0 && (
                <Button variant="outline" size="lg" disabled={!pagos.length} onClick={() => setCobrar('mesa')} data-cobrar-mesa>
                  <Banknote /> Cobrar la cuenta ({monto(mesaElegida.total, moneda)})
                </Button>
              )}
            </>
          )}
          {ticket.length > 0 && (
            <Button variant="ghost" size="sm" onClick={limpiar}>
              <Trash2 /> Vaciar
            </Button>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="flex w-full flex-col gap-4 px-4 pt-4 pb-28 sm:px-6 lg:px-8 lg:pt-6 lg:pb-8" data-pos>
      {/* Arriba: los atajos para no salir del POS */}
      {/* CV-202: sin título a la vista (el menú ya dice dónde estás); los atajos a la derecha */}
      <header className="flex flex-wrap items-center justify-end gap-3">
        <h1 className="sr-only">POS</h1>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" asChild>
            <Link to="/crm/pedidos">
              <ShoppingBag /> <span className="max-sm:sr-only">Pedidos</span>
            </Link>
          </Button>
          {hasAppointments && !soloLectura && (
            <Button variant="outline" asChild>
              <Link to="/crm/turnos?nuevo=1">
                <CalendarPlus /> <span className="max-sm:sr-only">Reserva</span>
              </Link>
            </Button>
          )}
          <Button variant="outline" onClick={() => setCierre(true)} data-cierre-del-dia>
            <Receipt /> <span className="max-sm:sr-only">Cobrado hoy</span>
          </Button>
          {!soloLectura && config && (
            <Button onClick={() => setNuevo(true)} data-nuevo-pedido-pos>
              <Plus /> Pedido
            </Button>
          )}
        </div>
      </header>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        {/* El catálogo */}
        <section className="flex min-w-0 flex-col gap-3" aria-label="Productos">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-faint" />
            <input
              ref={buscador}
              value={buscar}
              onChange={(e) => setBuscar(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && visibles[0]) {
                  e.preventDefault();
                  sumar(visibles[0]);
                  setBuscar('');
                }
              }}
              placeholder="Buscar producto"
              aria-label="Buscar producto"
              className={cn(CLASE_CAMPO, 'pr-12 pl-9')}
              data-buscar-pos
            />
            {esCompu && <kbd className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 rounded-md border border-borde-suave bg-paper-2 px-1.5 text-2xs text-ink-soft">F2</kbd>}
          </div>
          {categorias.length > 1 && (
            <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-0.5 sm:mx-0 sm:flex-wrap sm:px-0" data-categorias-pos>
              {[null, ...categorias].map((c) => (
                <button key={c ?? 'todo'} type="button" onClick={() => setCategoria(categoria === c ? null : c)} aria-pressed={categoria === c} className={cn('inline-flex h-9 shrink-0 items-center rounded-full px-3.5 text-sm font-medium transition-colors lg:h-8', categoria === c ? 'pastilla-elegida' : 'bg-paper-2 text-ink-soft hover:text-ink')}>
                  {c ?? 'Todo'}
                </button>
              ))}
            </div>
          )}
          {productos === null ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
              {Array.from({ length: 10 }).map((_, i) => (
                <Skeleton key={i} className="aspect-[4/5] rounded-xl" />
              ))}
            </div>
          ) : !visibles.length ? (
            <p className="py-10 text-center text-2sm text-ink-soft">{productos.length ? 'No hay productos con ese nombre.' : 'Cargá productos con precio en Productos para vender desde el POS.'}</p>
          ) : (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5" data-catalogo-pos>
              {visibles.map((p, i) => (
                <TarjetaProducto key={p.id} p={p} cantidad={cuantos(p.id)} onSumar={() => sumar(p)} retraso={Math.min(i, 16) * 20} />
              ))}
            </ul>
          )}
        </section>

        {/* El ticket: al costado en la compu; abajo, en una hoja, en el celular */}
        {esCompu ? (
          <aside className="self-start rounded-xl border border-borde-suave bg-panel p-4 shadow-apoyado lg:sticky lg:top-4" aria-label="Ticket">
            {elTicket}
          </aside>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setVerTicket(true)}
              className="fixed inset-x-4 z-30 flex h-14 items-center justify-between rounded-full bg-tinta px-5 text-panel shadow-flotante transition-transform active:scale-[0.98]"
              style={{ bottom: 'calc(env(safe-area-inset-bottom) + 5.5rem)' }}
              data-ver-ticket
            >
              <span className="flex items-center gap-2 text-sm font-medium">
                <Receipt className="size-4" /> Ver ticket{unidades ? ` · ${unidades}` : ''}
              </span>
              <span className="text-base font-semibold tabular-nums">{monto(total, moneda)}</span>
            </button>
            <Sheet open={verTicket} onOpenChange={setVerTicket}>
              <SheetContent side="bottom" className="max-h-[88dvh] gap-0 overflow-y-auto rounded-t-2xl p-4">
                <SheetTitle className="mb-3 text-base font-semibold">Ticket</SheetTitle>
                <SheetDescription className="sr-only">Lo que lleva, para quién es y cobrar.</SheetDescription>
                {elTicket}
              </SheetContent>
            </Sheet>
          </>
        )}
      </div>

      <Cobrar
        open={!!cobrar}
        onOpenChange={(v) => !v && setCobrar(null)}
        total={cobrar === 'mesa' ? (mesaElegida?.total ?? 0) : aCobrar}
        moneda={moneda}
        pagos={pagos}
        onCobrar={async (f) => {
          try {
            if (cobrar === 'mesa') await cobrarMesa(f);
            else await venderMostrador(f);
          } catch (e) {
            toast.error((e as Error).message);
            throw e;
          }
        }}
      />
      <Cierre open={cierre} onOpenChange={setCierre} />
      <VentanaCupon
        open={crearCupon}
        onOpenChange={setCrearCupon}
        cupon={null}
        // Se crea y queda aplicado a este ticket
        onGuardado={(c) => void aplicarCupon(c.codigo)}
      />
      {config && <VentanaPedido open={nuevo} onOpenChange={setNuevo} config={config} onGuardado={() => undefined} />}
      <ElegirOpciones
        producto={eligiendo ? { nombre: eligiendo.name, precio: eligiendo.precio ?? 0, moneda: eligiendo.moneda, opciones: eligiendo.opciones ?? [], variantes: (eligiendo.variantes ?? []).filter((v) => v.activa), variantesTitulo: eligiendo.variantes_titulo } : null}
        onCerrar={() => setEligiendo(null)}
        onElegir={(o, v) => {
          const p = eligiendo!;
          sumar(p, o, v);
          setEligiendo(null);
        }}
      />
    </div>
  );
}
