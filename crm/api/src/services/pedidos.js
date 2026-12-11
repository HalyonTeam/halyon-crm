// Pedidos (CV-170, etapa 1): las reglas del gestor de pedidos, sin HTTP, para
// que las usen la pantalla, el agente y Pipo por igual. Un pedido tiene
// renglones (producto, cantidad, precio), cómo se entrega y cómo paga (solo se
// anota: Halyon no cobra). Se prende por empresa en config.pedidos.usar.
import { formateador } from '../lib/hora.js';
import { nombreConVariante } from './variantes.js';
import { planIncluye } from './planes.js';
import { PAGINAS_URL } from '../config.js';
import { supabase } from '../db.js';
import { monedaDeLaEmpresa, textoPrecio } from '../lib/monedas.js';
import { avisarAlCliente } from './aviso-cliente.js';

/** Los estados, en orden. "en_camino" solo vale para los envíos. */
export const ESTADOS = [
  { id: 'nuevo', nombre: 'Nuevo', ayuda: 'Entró y espera que alguien lo confirme.' },
  { id: 'confirmado', nombre: 'Confirmado', ayuda: 'Aceptado: falta prepararlo.' },
  { id: 'preparando', nombre: 'En preparación', ayuda: 'Se está armando.' },
  { id: 'listo', nombre: 'Listo', ayuda: 'Para retirar o para que salga.' },
  { id: 'en_camino', nombre: 'En camino', ayuda: 'Salió el envío.' },
  { id: 'entregado', nombre: 'Entregado', ayuda: 'Ya lo tiene el cliente.' },
  { id: 'cancelado', nombre: 'Cancelado', ayuda: 'No se hace.' },
];
export const IDS_ESTADOS = ESTADOS.map((e) => e.id);
export const TERMINADOS = new Set(['entregado', 'cancelado']);
export const ENTREGAS = ['retiro', 'envio', 'mesa'];
export const FORMAS_DE_PAGO = ['efectivo', 'transferencia', 'tarjeta', 'otro'];
export const ORIGENES = ['mostrador', 'whatsapp', 'instagram', 'facebook', 'web', 'telefono', 'otro'];

export const nombreEstado = (id) => ESTADOS.find((e) => e.id === id)?.nombre ?? id;

/** Los estados que recorre un pedido según cómo se entrega (sin "En camino" si no hay envío). */
export const estadosPara = (entrega) => ESTADOS.filter((e) => e.id !== 'en_camino' || entrega === 'envio');

/**
 * Los avisos al cliente en cada estado (12/10). Los textos se pueden cambiar;
 * {nombre}, {numero}, {negocio}, {total}, {link} y {alias} se completan solos.
 */
export const AVISOS_DE_SIEMPRE = {
  confirmado: { activo: true, texto: '¡Hola {nombre}! Recibimos tu pedido #{numero} en {negocio}. Total: {total}. Te avisamos cuando esté listo. Lo seguís acá: {link}' },
  preparando: { activo: false, texto: 'Hola {nombre}, ya estamos preparando tu pedido #{numero}.' },
  listo_retiro: { activo: true, texto: '¡{nombre}, tu pedido #{numero} está listo! Ya podés pasar a retirarlo por {negocio}.' },
  listo_envio: { activo: false, texto: 'Hola {nombre}, tu pedido #{numero} está listo y sale en un rato.' },
  en_camino: { activo: true, texto: '¡Hola {nombre}! Tu pedido #{numero} ya salió y va en camino. Lo seguís acá: {link}' },
  entregado: { activo: false, texto: '¡Gracias por tu compra, {nombre}! Si querés contarnos qué tal estuvo, respondé este mensaje.' },
  cancelado: { activo: true, texto: 'Hola {nombre}, te escribimos de {negocio}: tu pedido #{numero} se canceló. Si querés, respondé este mensaje y lo vemos.' },
};
export const IDS_AVISOS = Object.keys(AVISOS_DE_SIEMPRE);

/** Qué aviso corresponde a un estado (el de "Listo" depende de cómo se entrega). */
export function avisoDelEstado(estado, entrega) {
  if (estado === 'listo') return entrega === 'envio' ? 'listo_envio' : entrega === 'mesa' ? null : 'listo_retiro';
  return IDS_AVISOS.includes(estado) ? estado : null;
}

/** Lo que la empresa eligió para Pedidos, con los valores de siempre donde no eligió nada. */
export function configPedidos(workspace) {
  const c = workspace?.config?.pedidos ?? {};
  const entrega = c.entrega ?? {};
  const pagos = c.pagos ?? {};
  const n = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
  return {
    usar: c.usar === true,
    // Maxi (12/10): se recomienda que se confirmen solos, con control (8 bis de la propuesta)
    confirmar_solos: c.confirmar_solos !== false,
    tope: n(c.tope),
    pausados: c.pausados === true,
    // Etapa 2: la tienda o el menú en la web (negocio.tudominio.com)
    web: c.web === true,
    // Etapa 3: la caja (venta de mostrador, mesas y cierre del día)
    caja: c.caja === true,
    // CV-198 (12/10): la pantalla de la cocina, con su entrada en el menú. Viene prendida si atiende mesas.
    cocina: typeof c.cocina === 'boolean' ? c.cocina : entrega.mesa === true,
    // Etapa 4: al confirmar se descuenta el stock de los productos que lo llevan (y vuelve si se cancela)
    descontar_stock: c.descontar_stock !== false,
    entrega: {
      retiro: entrega.retiro !== false,
      envio: entrega.envio === true,
      mesa: entrega.mesa === true,
      costo_envio: n(entrega.costo_envio) ?? 0,
      // Etapa 4: zonas de envío con su costo (si hay, el envío se elige por zona)
      zonas: (Array.isArray(entrega.zonas) ? entrega.zonas : [])
        .filter((z) => z && typeof z.nombre === 'string' && z.nombre.trim())
        .slice(0, 30)
        .map((z) => ({ nombre: z.nombre.trim().slice(0, 80), costo: n(z.costo) ?? 0 })),
    },
    pagos: { efectivo: pagos.efectivo !== false, transferencia: pagos.transferencia !== false, tarjeta: pagos.tarjeta === true, otro: pagos.otro === true, alias: typeof pagos.alias === 'string' ? pagos.alias.slice(0, 120) : '' },
    avisos: Object.fromEntries(
      IDS_AVISOS.map((k) => {
        const propio = c.avisos?.[k] ?? {};
        return [k, { activo: typeof propio.activo === 'boolean' ? propio.activo : AVISOS_DE_SIEMPRE[k].activo, texto: typeof propio.texto === 'string' && propio.texto.trim() ? propio.texto.slice(0, 600) : AVISOS_DE_SIEMPRE[k].texto }];
      }),
    ),
  };
}

export const linkDelPedido = (token) => `${PAGINAS_URL}/pedido/${token}`;

const primerNombre = (n) => String(n || '').trim().split(/\s+/)[0] || '';

/** El texto del aviso con los datos del pedido. */
export function textoAviso(plantilla, { pedido, negocio, alias = '' }) {
  const datos = {
    nombre: primerNombre(pedido.contact?.name || pedido.cliente_nombre),
    numero: pedido.numero,
    negocio,
    total: textoPrecio(pedido.total, pedido.moneda),
    link: linkDelPedido(pedido.token),
    alias: alias || '',
  };
  return plantilla
    .replace(/\{(nombre|numero|negocio|total|link|alias)\}/g, (_, k) => String(datos[k] ?? ''))
    .replace(/¡Hola !/g, '¡Hola!')
    .replace(/Hola ,/g, 'Hola,')
    .replace(/\s+([,.!])/g, '$1')
    .replace(/^[,¡!\s]+(?=[A-ZÁÉÍÓÚa-z])/, (m) => (m.includes('¡') ? '¡' : ''))
    .trim()
    // Sin nombre, "¡tu pedido…" arranca con mayúscula
    .replace(/^(¡?)(\p{Ll})/u, (_, a, b) => a + b.toUpperCase());
}

/**
 * Le avisa al cliente que su pedido cambió de estado (si ese aviso está
 * prendido). Usa el mismo camino que los avisos de turnos: dentro de las 24 h
 * por texto; fuera, con la plantilla "pedido_estado" si está aprobada.
 * Devuelve el resultado (o null si no corresponde avisar) y lo anota en el pedido.
 */
export async function avisarEstado(w, pedido, estado, { manual = false } = {}) {
  const clave = avisoDelEstado(estado, pedido.entrega);
  if (!clave) return null;
  const cfg = configPedidos(w);
  const aviso = cfg.avisos[clave];
  // A mano ("Reenviar el aviso" en la ficha) sale aunque ese aviso esté apagado
  if (!aviso?.activo && !manual) return null;
  // CV-193: los avisos automáticos son de Pedidos completo (Pedidos básico los manda a mano)
  if (!manual && w.config && !planIncluye(w.config, 'pedidos_completo')) return null;
  // Ese aviso ya salió (por ejemplo, volvió a Nuevo y se confirmó de nuevo): no se repite solo
  if (!manual && pedido.avisos?.[clave]?.enviado) return null;
  const telefono = pedido.contact?.phone || pedido.cliente_telefono;
  // Sin teléfono: a mano queda anotado ("no salió"); solo (una venta de mostrador) no ensucia el historial
  if (!pedido.contact_id && !telefono) return manual ? sinTelefono(w, pedido, clave) : { enviado: false, motivo: 'sin_telefono', explicacion: 'No tiene un teléfono cargado.' };
  const negocio = w.commercial_name || w.name || 'el negocio';
  const texto = textoAviso(aviso.texto, { pedido, negocio, alias: cfg.pagos.alias });
  const estadoTexto = { confirmado: 'lo recibimos y está confirmado', preparando: 'lo estamos preparando', listo_retiro: 'está listo para retirar', listo_envio: 'está listo y sale en un rato', en_camino: 'ya salió y va en camino', entregado: 'fue entregado', cancelado: 'se canceló' }[clave];
  const r = await avisarAlCliente({
    ws: w.id,
    contactId: pedido.contact_id,
    telefono,
    texto,
    plantilla: { nombre: 'pedido_estado', parametros: [primerNombre(pedido.contact?.name || pedido.cliente_nombre) || 'cliente', String(pedido.numero), estadoTexto, linkDelPedido(pedido.token)] },
    detalle: { pedido: pedido.id, tipo: clave },
    idempotencia: `pedido:${pedido.id}:${clave}${manual ? `:${Date.now()}` : ''}`,
  });
  await anotarAviso(w, pedido, clave, r);
  return r;
}

/** Anota en el pedido cuándo salió cada aviso (y si llegó), para la ficha. */
async function anotarAviso(w, pedido, clave, r, extra = {}) {
  const avisos = { ...(pedido.avisos ?? {}), [clave]: { at: new Date().toISOString(), enviado: r.enviado || false, ...(r.enviado ? {} : { motivo: r.motivo }), ...extra } };
  pedido.avisos = avisos;
  await supabase.from('pedidos').update({ avisos }).eq('id', pedido.id).eq('workspace_id', w.id);
}

/** Sin teléfono no sale, pero queda anotado (la ficha muestra "no salió" y por qué). */
async function sinTelefono(w, pedido, clave, extra = {}) {
  const r = { enviado: false, motivo: 'sin_telefono', explicacion: 'No tiene un teléfono cargado.', texto: '' };
  await anotarAviso(w, pedido, clave, r, extra);
  return r;
}
const fechaAR = (d) => formateador('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

/** Para el cliente: "hoy a las 21:30", "mañana a las 13:00" o "el jueves a las 13:00". */
export function cuandoParaElCliente(iso, ahora = new Date()) {
  const f = new Date(iso);
  const hora = formateador('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false }).format(f);
  const dias = Math.round((new Date(fechaAR(f)) - new Date(fechaAR(ahora))) / 86_400_000);
  if (dias === 0) return `hoy a las ${hora}`;
  if (dias === 1) return `mañana a las ${hora}`;
  return `el ${formateador('es-AR', { weekday: 'long' }).format(f)} a las ${hora}`;
}

/**
 * Ficha del pedido (12/10): le avisa al cliente para cuándo está su pedido,
 * al confirmar o cambiar el horario. Mismo camino que los avisos de estado.
 */
export async function avisarHorario(w, pedido) {
  if (!pedido.para_cuando) return null;
  const telefono = pedido.contact?.phone || pedido.cliente_telefono;
  if (!pedido.contact_id && !telefono) return sinTelefono(w, pedido, 'horario', { para: pedido.para_cuando });
  const negocio = w.commercial_name || w.name || 'el negocio';
  const nombre = primerNombre(pedido.contact?.name || pedido.cliente_nombre);
  const cuando = cuandoParaElCliente(pedido.para_cuando);
  const queva = pedido.entrega === 'envio' ? `te llega ${cuando}` : pedido.entrega === 'mesa' ? `sale ${cuando}` : `va a estar listo para retirar ${cuando}`;
  const texto = `${nombre ? `¡Hola ${nombre}! ` : '¡Hola! '}Tu pedido #${pedido.numero} de ${negocio} ${queva}. Lo seguís acá: ${linkDelPedido(pedido.token)}`;
  const r = await avisarAlCliente({
    ws: w.id,
    contactId: pedido.contact_id,
    telefono,
    texto,
    plantilla: { nombre: 'pedido_estado', parametros: [nombre || 'cliente', String(pedido.numero), queva, linkDelPedido(pedido.token)] },
    detalle: { pedido: pedido.id, tipo: 'horario' },
    idempotencia: `pedido:${pedido.id}:horario:${pedido.para_cuando}`,
  });
  await anotarAviso(w, pedido, 'horario', r, { para: pedido.para_cuando });
  return r;
}

/** El comprobante en texto: qué lleva, el total y cómo paga (no es una factura). */
export function textoComprobante(pedido, negocio) {
  const p = (v) => textoPrecio(v, pedido.moneda);
  const renglones = (pedido.items ?? []).map((i) => `${Number(i.cantidad)} × ${i.nombre}${i.opciones?.length ? ` (${i.opciones.map((o) => o.opcion).join(', ')})` : ''}: ${p(Number(i.precio || 0) * Number(i.cantidad || 0))}`);
  const formas = { efectivo: 'efectivo', transferencia: 'transferencia', tarjeta: 'tarjeta', otro: 'otro medio' };
  return [
    `${negocio} · Pedido #${pedido.numero}`,
    '',
    ...renglones,
    ...(Number(pedido.costo_envio) > 0 ? [`Envío: ${p(pedido.costo_envio)}`] : []),
    ...(Number(pedido.descuento) > 0 ? [`Descuento: −${p(pedido.descuento)}`] : []),
    `Total: ${p(pedido.total)}`,
    ...(pedido.pago_forma === 'cuenta' ? ['Quedó en tu cuenta corriente'] : pedido.pago_forma ? [`${pedido.pagado ? 'Pagado con' : 'Paga con'} ${formas[pedido.pago_forma] ?? pedido.pago_forma}`] : []),
    '',
    `Lo seguís acá: ${linkDelPedido(pedido.token)}`,
    'Este comprobante no es una factura.',
  ].join('\n');
}

/** Ficha del pedido (12/10): le manda el comprobante por WhatsApp (a mano, cada vez que se toca). */
export async function mandarComprobante(w, pedido) {
  const telefono = pedido.contact?.phone || pedido.cliente_telefono;
  if (!pedido.contact_id && !telefono) return sinTelefono(w, pedido, 'comprobante');
  const negocio = w.commercial_name || w.name || 'el negocio';
  const r = await avisarAlCliente({
    ws: w.id,
    contactId: pedido.contact_id,
    telefono,
    texto: textoComprobante(pedido, negocio),
    // Fuera de las 24 h no se puede mandar el detalle: va la plantilla con el link, que lo muestra entero
    plantilla: { nombre: 'pedido_estado', parametros: [primerNombre(pedido.contact?.name || pedido.cliente_nombre) || 'cliente', String(pedido.numero), 'tiene su comprobante en este link', linkDelPedido(pedido.token)] },
    detalle: { pedido: pedido.id, tipo: 'comprobante' },
    idempotencia: `pedido:${pedido.id}:comprobante:${Date.now()}`,
  });
  await anotarAviso(w, pedido, 'comprobante', r);
  return r;
}

const redondo = (v) => Math.round(Number(v) * 100) / 100;

/** Subtotal, envío, descuento y total de un pedido (nunca negativo). */
export function totales(items, { costo_envio = 0, descuento = 0, entrega = 'retiro' } = {}) {
  const subtotal = redondo((items ?? []).reduce((s, i) => s + Number(i.cantidad || 0) * Number(i.precio || 0), 0));
  const envio = entrega === 'envio' ? redondo(costo_envio || 0) : 0;
  const total = Math.max(0, redondo(subtotal + envio - Number(descuento || 0)));
  return { subtotal, costo_envio: envio, descuento: redondo(descuento || 0), total };
}

/**
 * Etapa 4: las opciones de un producto, limpias para guardar. Cada grupo:
 * { nombre, tipo: 'una' | 'varias', obligatoria, max (para "varias"),
 *   opciones: [{ nombre, precio }] } (el precio se suma al del producto).
 * Devuelve { opciones } o { error }.
 */
export function limpiarOpciones(crudo) {
  if (crudo == null) return { opciones: [] };
  if (!Array.isArray(crudo) || crudo.length > 12) return { error: 'Las opciones no son válidas (hasta 12 grupos)' };
  const out = [];
  for (const g of crudo) {
    const nombre = String(g?.nombre ?? '').trim().slice(0, 60);
    if (!nombre) return { error: 'A un grupo de opciones le falta el nombre (ej: Tamaño)' };
    const opciones = (Array.isArray(g?.opciones) ? g.opciones : [])
      .map((o) => ({ nombre: String(o?.nombre ?? '').trim().slice(0, 60), precio: Math.max(0, Math.round(Number(o?.precio || 0) * 100) / 100) }))
      .filter((o) => o.nombre)
      .slice(0, 40);
    if (!opciones.length) return { error: `"${nombre}" no tiene opciones para elegir` };
    if (new Set(opciones.map((o) => o.nombre.toLowerCase())).size !== opciones.length) return { error: `En "${nombre}" hay opciones repetidas` };
    const tipo = g?.tipo === 'varias' ? 'varias' : 'una';
    const max = tipo === 'varias' && Number.isInteger(Number(g?.max)) && Number(g.max) > 0 ? Math.min(Number(g.max), opciones.length) : null;
    out.push({ nombre, tipo, obligatoria: g?.obligatoria === true, ...(max ? { max } : {}), opciones });
  }
  if (new Set(out.map((g) => g.nombre.toLowerCase())).size !== out.length) return { error: 'Hay dos grupos de opciones con el mismo nombre' };
  return { opciones: out };
}

const igual = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();

/**
 * Lo elegido de las opciones de un producto, revisado contra lo que el
 * producto ofrece. elegidas: [{ grupo, opcion }]. Devuelve { opciones, extra } o { error }.
 */
export function elegirOpciones(producto, elegidas) {
  const grupos = Array.isArray(producto?.opciones) ? producto.opciones : [];
  const lista = Array.isArray(elegidas) ? elegidas : [];
  const out = [];
  for (const e of lista) {
    const g = grupos.find((x) => igual(x.nombre, e?.grupo));
    if (!g) return { error: `"${producto.name}" no tiene la opción "${e?.grupo}"` };
    const o = g.opciones.find((x) => igual(x.nombre, e?.opcion));
    if (!o) return { error: `En "${g.nombre}" de "${producto.name}" no está "${e?.opcion}" (hay: ${g.opciones.map((x) => x.nombre).join(', ')})` };
    if (!out.some((x) => x.grupo === g.nombre && x.opcion === o.nombre)) out.push({ grupo: g.nombre, opcion: o.nombre, precio: o.precio });
  }
  for (const g of grupos) {
    const n = out.filter((x) => x.grupo === g.nombre).length;
    if (g.obligatoria && !n) return { error: `Falta elegir ${g.nombre.toLowerCase()} de "${producto.name}" (${g.opciones.map((x) => x.nombre).join(', ')})` };
    if (g.tipo === 'una' && n > 1) return { error: `En "${g.nombre}" de "${producto.name}" se elige una sola` };
    if (g.max && n > g.max) return { error: `En "${g.nombre}" de "${producto.name}" se eligen hasta ${g.max}` };
  }
  return { opciones: out, extra: out.reduce((s, x) => s + x.precio, 0) };
}

/**
 * Los renglones listos para guardar. Los que vienen de un producto toman su
 * nombre (y su precio, si no mandaron otro) del catálogo de la empresa; un
 * producto de otra empresa o borrado no se acepta (y, con soloActivos, uno pausado).
 */
export async function armarRenglones(ws, items, { soloActivos = false } = {}) {
  const ids = [...new Set(items.map((i) => i.product_id).filter(Boolean))];
  let productos = new Map();
  // CV-190: las variantes activas de esos productos (para saber cuáles hay que elegir)
  const variantesDe = new Map();
  if (ids.length) {
    const [{ data, error }, { data: vs, error: ev }] = await Promise.all([
      supabase.from('products').select('id, name, precio, moneda, active, opciones, variantes_titulo').eq('workspace_id', ws).is('deleted_at', null).in('id', ids),
      supabase.from('product_variantes').select('id, product_id, nombre, precio, stock').eq('workspace_id', ws).in('product_id', ids).is('deleted_at', null).eq('activa', true),
    ]);
    if (error) throw error;
    if (ev) throw ev;
    productos = new Map((data ?? []).map((p) => [p.id, p]));
    for (const v of vs ?? []) variantesDe.set(v.product_id, [...(variantesDe.get(v.product_id) ?? []), v]);
  }
  const out = [];
  for (const [orden, i] of items.entries()) {
    const p = i.product_id ? productos.get(i.product_id) : null;
    if (i.product_id && !p) return { error: 'Uno de los productos ya no está en el catálogo' };
    // Lo que entra de afuera (el agente, la tienda) no puede llevar un producto pausado
    if (soloActivos && p && p.active === false) return { error: `"${p.name}" no está disponible ahora` };
    const vs = p ? (variantesDe.get(p.id) ?? []) : [];
    const v = i.variante_id ? vs.find((x) => x.id === i.variante_id) : null;
    if (i.variante_id && !v) return { error: `Esa variante de "${p?.name ?? 'un producto'}" ya no está` };
    // Con variantes, se elige cuál (salvo que se cargue el precio a mano)
    if (p && vs.length && !v && i.precio == null) return { error: `Elegí ${p.variantes_titulo ? `el ${p.variantes_titulo.toLowerCase()}` : 'cuál'} de "${p.name}" (${vs.map((x) => x.nombre).join(', ')})` };
    const nombre = (i.nombre || (p && v ? nombreConVariante(p.name, v.nombre) : p?.name) || '').trim();
    if (!nombre) return { error: 'Falta el nombre de un producto' };
    // Etapa 4: las opciones elegidas (tamaño, gustos, agregados) suman su precio al del producto
    let elegidas = { opciones: [], extra: 0 };
    if (p && (p.opciones?.length || i.opciones?.length)) {
      elegidas = elegirOpciones(p, i.opciones);
      if (elegidas.error) return { error: elegidas.error };
    }
    const base = v?.precio != null ? Number(v.precio) : p?.precio != null ? Number(p.precio) : null;
    const precio = i.precio ?? (base != null ? base + elegidas.extra : null);
    if (precio == null) return { error: `"${nombre}" no tiene precio: cargalo en el pedido` };
    out.push({ product_id: p?.id ?? null, variante_id: v?.id ?? null, nombre: nombre.slice(0, 200), cantidad: redondo(i.cantidad), precio: redondo(precio), nota: i.nota?.trim() || null, opciones: elegidas.opciones, orden });
  }
  return { renglones: out };
}

/** La moneda de los pedidos: la de la empresa. */
export const monedaPedidos = (workspace) => monedaDeLaEmpresa(workspace ?? {});

/** Las marcas de tiempo que cambian con el estado. */
export function marcasDeEstado(estado, ahora = new Date().toISOString()) {
  const m = { estado, estado_cambiado_at: ahora, revisar_motivo: null };
  if (estado === 'confirmado') m.confirmado_at = ahora;
  if (estado === 'entregado') m.entregado_at = ahora;
  if (estado === 'cancelado') m.cancelado_at = ahora;
  return m;
}

/** El costo de envío de una zona (por nombre, sin importar mayúsculas ni tildes), o null si no existe. */
export function zonaDe(cfg, nombre) {
  const t = (x) => String(x ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  return cfg.entrega.zonas.find((z) => t(z.nombre) === t(nombre)) ?? null;
}

/** Los estados en los que el pedido ya "tomó" su stock. */
const CON_STOCK = new Set(['confirmado', 'preparando', 'listo', 'en_camino', 'entregado']);

/**
 * Etapa 4: el stock sigue al estado. Al pasar a confirmado (o más adelante) se
 * descuenta una vez; al cancelarlo (o volverlo a Nuevo) vuelve. Solo los
 * productos que llevan stock. La base cambia la marca y mueve el stock en el
 * mismo paso (0092): dos cambios al mismo tiempo no descuentan dos veces.
 * Con el descuento apagado no se toma más, pero lo ya tomado vuelve igual.
 * Devuelve true si movió el stock.
 */
export async function sincronizarStock(w, pedido, estado) {
  const toma = CON_STOCK.has(estado);
  if (toma && !configPedidos(w).descontar_stock) return false;
  const { data, error } = await supabase.rpc('pedidos_tomar_stock', { p_pedido: pedido.id, p_toma: toma });
  if (error) {
    // No frena el cambio de estado: el próximo toque al pedido lo vuelve a intentar
    console.warn('[pedidos] stock:', error.message);
    return false;
  }
  return !!data;
}

/** ¿Se puede pasar de un estado a otro? (Uno terminado solo vuelve a abrirse a mano.) */
export function cambioValido(pedido, destino) {
  if (!IDS_ESTADOS.includes(destino)) return 'Ese estado no existe';
  if (destino === 'en_camino' && pedido.entrega !== 'envio') return 'Solo los envíos pasan por "En camino"';
  return null;
}
