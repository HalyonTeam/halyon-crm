// Pedidos (CV-170, etapa 2): la tienda o el menú en la web. El cliente elige
// del catálogo, pone sus datos y manda el pedido, que entra a Pedidos con el
// mismo control que los del agente (se confirma solo si la empresa lo dejó y
// pasa el control). Sin login. Se prende en config.pedidos.web.
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { ipParaLimite } from '../lib/ip.js';
import { dentroDelLimite } from '../lib/limite.js';
import { nombreDeAfuera, validar, z } from '../lib/validar.js';
import { whatsappParaReservar } from '../services/aviso-cliente.js';
import { dentroDelHorario, horarioDelNegocio } from '../services/bot-numero.js';
import { redesPublicas } from '../services/datos-negocio.js';
import { empresaPorDireccion } from '../services/empresas.js';
import { crearPedidoDeAfuera } from '../services/pedidos-agente.js';
import { configPedidos } from '../services/pedidos.js';
import { perfilDe } from '../services/plantillas.js';
import { contactoPorTelefono } from '../services/turnos.js';
import { CUPON_POR_PERSONA, revisarCupon } from '../services/cupones.js';
import { conVariantes } from '../services/variantes.js';
import { etiquetaPromo, promosVigentes } from '../services/promociones.js';
import { planIncluye } from '../services/planes.js';
import { conFotos } from './productos-ventas.js';
import { paginaPublica } from './propiedades-pagina.js';
import { normalizarTelefono } from './contacts.js';

const CAMPOS_EMPRESA = 'id, name, slug, commercial_name, logo_url, brand_color, config, plantillas, suspendida_at, archivada_at';
const NO_ENCONTRADA = 'No encontramos esa tienda.';

function limitar(req, res, clave, maximo, ventanaMs) {
  if (dentroDelLimite(`${clave}:${ipParaLimite(req)}`, maximo, ventanaMs)) return true;
  json(res, 429, { ok: false, error: 'Hiciste muchos pedidos seguidos. Esperá unos minutos y probá de nuevo.' });
  return false;
}

const COLOR = /^#[0-9a-fA-F]{6}$/;
/** El color de la tienda: el propio (Tu tienda) o el de la marca. */
export const colorDeTienda = (w) => (COLOR.test(w.config?.pagina?.color ?? '') ? w.config.pagina.color : w.brand_color);

/** La empresa con la tienda web prendida, o null. */
export async function tiendaPublica(slug) {
  const w = await empresaPorDireccion(slug, CAMPOS_EMPRESA);
  if (!w || w.suspendida_at || w.archivada_at) return null;
  const cfg = configPedidos(w);
  // CV-176: cualquier negocio con Pedidos y la tienda prendida (un restaurante de reservas también), menos la inmobiliaria
  if (!cfg.usar || !cfg.web || perfilDe(w).principal === 'inmobiliaria') return null;
  return w;
}

/** GET /api/public/tienda/:empresa — el catálogo para pedir. */
export const handleTienda = async (req, res, { empresa: slug }) => {
  if (!limitar(req, res, 'pub-tienda', 240, 10 * 60_000)) return;
  const w = await tiendaPublica(slug);
  if (!w) return json(res, 404, { ok: false, error: NO_ENCONTRADA });
  const cfg = configPedidos(w);
  const { data, error } = await supabase
    .from('products')
    .select('id, name, description, precio, moneda, stock, image_url, image_path, opciones, destacado, variantes_titulo, category:product_categories(id, name)')
    .eq('workspace_id', w.id)
    .eq('active', true)
    .is('deleted_at', null)
    .not('precio', 'is', null)
    .gt('precio', 0)
    .order('name')
    .limit(300);
  if (error) return supaErr(res, error);
  // CV-190: con sus variantes activas (talle, tamaño)
  const productos = await conVariantes(w.id, await conFotos(data ?? []), { soloActivas: true });
  // 13/10 (rediseño de la tienda): la etiqueta de la promo de cada producto ("2x1", "20% off")
  const promos = await promosVigentes(w.id, { canal: 'tienda' }).catch((err) => (console.warn('[tienda] promos:', err.message), []));
  const promoDe = (p) => {
    const x = promos.find((pr) => pr.alcance === 'todo' || (pr.alcance === 'productos' && (pr.product_ids ?? []).includes(p.id)) || (pr.alcance === 'categorias' && !!p.category?.id && (pr.category_ids ?? []).includes(p.category.id)));
    return x ? etiquetaPromo(x) : null;
  };
  const nombre = w.commercial_name || w.name;
  res.setHeader('Cache-Control', 'no-store');
  json(res, 200, {
    ok: true,
    // 13/10 (CV-208): la tienda puede tener su color (Configuración → Tu tienda); si no, el de la marca
    empresa: { nombre, slug: w.slug, logo_url: w.logo_url, color: colorDeTienda(w), ...redesPublicas(w) },
    // CV-200: portada, título, bienvenida, contacto y horarios (los mismos de "Tu tienda" en Configuración)
    pagina: paginaPublica(w),
    tienda: {
      pausada: cfg.pausados,
      abierta: dentroDelHorario({ modo: 'dentro' }, horarioDelNegocio(w)),
      // CV-193: con Pedidos básico (plan Gratis) la tienda es un menú: el pedido se manda por WhatsApp
      solo_menu: !planIncluye(w.config, 'pedidos_completo'),
      entrega: { retiro: cfg.entrega.retiro, envio: cfg.entrega.envio, costo_envio: cfg.entrega.costo_envio, zonas: cfg.entrega.zonas },
      pagos: ['efectivo', 'transferencia', 'tarjeta', 'otro'].filter((f) => cfg.pagos[f]),
      descripcion: w.config?.negocio?.descripcion ?? null,
      direccion: w.config?.negocio?.dar_direccion === false ? null : (w.config?.negocio?.direccion ?? null),
    },
    productos: productos.map((p) => ({
      id: p.id,
      nombre: p.name,
      descripcion: p.description ? String(p.description).slice(0, 300) : null,
      precio: Number(p.precio),
      moneda: p.moneda,
      foto: p.image_url ?? null,
      categoria: p.category?.name ?? null,
      // Con variantes, sin stock es cuando ninguna tiene
      sin_stock: p.variantes.length ? p.variantes.every((v) => v.stock != null && Number(v.stock) <= 0) : p.stock != null && Number(p.stock) <= 0,
      opciones: p.opciones ?? [],
      variantes_titulo: p.variantes_titulo ?? null,
      variantes: p.variantes.map((v) => ({ id: v.id, nombre: v.nombre, precio: v.precio ?? (p.precio != null ? Number(p.precio) : null), sin_stock: v.stock != null && Number(v.stock) <= 0 })),
      destacado: p.destacado === true,
      promo: promoDe(p),
    })),
    whatsapp: await whatsappParaReservar(w, { texto: `Hola ${nombre}, quiero hacer un pedido.` }),
  });
};

const esquemaPedido = z.object({
  nombre: nombreDeAfuera(2, 120),
  telefono: z.string().trim().min(6).max(40),
  entrega: z.enum(['retiro', 'envio']),
  direccion: z.string().trim().max(300).nullish(),
  zona: z.string().trim().max(80).nullish(),
  pago: z.enum(['efectivo', 'transferencia', 'tarjeta', 'otro']).nullish(),
  para_cuando: z.string().datetime({ offset: true }).nullish(),
  nota: z.string().trim().max(500).nullish(),
  // CV-186: el código de un cupón
  cupon: z.string().trim().min(3).max(30).nullish(),
  items: z
    .array(z.object({ product_id: z.guid(), variante_id: z.guid().nullish(), cantidad: z.coerce.number().int().positive().max(200), nota: z.string().trim().max(200).nullish(), opciones: z.array(z.object({ grupo: z.string().trim().min(1).max(60), opcion: z.string().trim().min(1).max(60) })).max(40).optional() }))
    .min(1)
    .max(60),
  // Campo trampa: una persona no lo ve ni lo completa
  sitio: z.string().max(200).optional(),
});

/** POST /api/public/tienda/:empresa/pedido — el cliente manda su pedido. */
export const handlePedidoWeb = async (req, res, { empresa: slug }) => {
  if (!limitar(req, res, 'pub-tienda-pedido', 8, 30 * 60_000)) return;
  const w = await tiendaPublica(slug);
  if (!w) return json(res, 404, { ok: false, error: NO_ENCONTRADA });
  const d = validar(res, esquemaPedido, await readBody(req, { limite: 50_000 }));
  if (!d) return;
  if (d.sitio) return json(res, 200, { ok: true, pedido: null });
  // CV-193: con Pedidos básico, el pedido se manda por WhatsApp (la página lo arma)
  if (!planIncluye(w.config, 'pedidos_completo')) return json(res, 403, { ok: false, code: 'solo_menu', error: 'Este negocio toma los pedidos por WhatsApp: tocá "Pedir por WhatsApp".' });
  const telefono = normalizarTelefono(d.telefono);
  if (String(telefono ?? '').replace(/\D/g, '').length < 8) return json(res, 400, { ok: false, error: 'Revisá el teléfono: lo necesitamos para avisarte cómo va tu pedido.' });
  // Los que no están (o no tienen stock) no se piden
  const ids = [...new Set(d.items.map((i) => i.product_id))];
  const { data: prods } = await supabase.from('products').select('id, name, stock, active, precio').eq('workspace_id', w.id).in('id', ids).is('deleted_at', null);
  const porId = new Map((prods ?? []).map((p) => [p.id, p]));
  const falta = d.items.find((i) => !porId.get(i.product_id)?.active || porId.get(i.product_id)?.precio == null);
  if (falta) return json(res, 409, { ok: false, error: 'Uno de los productos ya no está disponible. Actualizá la página y volvé a armar el pedido.' });
  // CV-190: con variante, el stock es el de la variante
  const idsVar = [...new Set(d.items.map((i) => i.variante_id).filter(Boolean))];
  const { data: vars } = idsVar.length ? await supabase.from('product_variantes').select('id, nombre, stock, product_id').eq('workspace_id', w.id).in('id', idsVar).is('deleted_at', null).eq('activa', true) : { data: [] };
  const varPorId = new Map((vars ?? []).map((v) => [v.id, v]));
  if (d.items.some((i) => i.variante_id && varPorId.get(i.variante_id)?.product_id !== i.product_id)) return json(res, 409, { ok: false, error: 'Una de las opciones elegidas ya no está. Actualizá la página y volvé a armar el pedido.' });
  const sinStock = d.items.find((i) => {
    const x = i.variante_id ? varPorId.get(i.variante_id) : porId.get(i.product_id);
    return x.stock != null && Number(x.stock) <= 0;
  });
  if (sinStock) return json(res, 409, { ok: false, error: `${porId.get(sinStock.product_id).name}${sinStock.variante_id ? ` (${varPorId.get(sinStock.variante_id).nombre})` : ''} se quedó sin stock. Sacalo del pedido.` });
  let contacto;
  try {
    contacto = await contactoPorTelefono(w.id, { nombre: d.nombre, telefono, origen: 'landing' });
  } catch (e) {
    return supaErr(res, e);
  }
  try {
    const r = await crearPedidoDeAfuera(
      { ws: w.id, w, conv: null, contacto: { ...contacto, name: contacto.name || d.nombre, phone: telefono } },
      { items: d.items.map((i) => ({ producto_id: i.product_id, variante_id: i.variante_id ?? null, cantidad: i.cantidad, aclaracion: i.nota ?? null, opciones: i.opciones })), entrega: d.entrega, direccion: d.direccion ?? '', zona: d.zona ?? null, pago: d.pago ?? null, para_cuando: d.para_cuando ?? null, nombre: d.nombre, cupon: d.cupon ?? null },
      { tomadoPor: 'web', origen: 'web' },
    );
    // Auditoría 14/10: un cupón que no vale para esa persona, sin decir por qué (como en turnos)
    if (!r.ok && CUPON_POR_PERSONA.includes(r.motivo)) return json(res, 400, { ok: false, code: 'cupon', error: 'Ese cupón no se puede usar con estos datos.' });
    if (!r.ok) return json(res, r.error === 'pausados' ? 409 : 400, { ok: false, error: r.error === 'pausados' ? 'Hoy no estamos tomando pedidos. Probá más tarde.' : r.error.replace(/\. Revisá con ver_catalogo\.$/, '.').replace(': pedísela', '').replace(': preguntale dónde es', '') });
    if (d.nota) {
      const { data: p } = await supabase.from('pedidos').select('id').eq('workspace_id', w.id).eq('numero', r.numero).maybeSingle();
      if (p) await supabase.from('pedidos').update({ notas: `Nota del cliente: ${d.nota}` }).eq('id', p.id);
    }
    const token = r.link.split('/pedido/')[1];
    const nombre = w.commercial_name || w.name;
    json(res, 201, {
      ok: true,
      pedido: {
        numero: r.numero,
        token,
        confirmado: r.estado === 'confirmado',
        total: r.total,
        alias: r.alias_para_transferir ?? null,
        whatsapp: await whatsappParaReservar(w, { texto: `Hola ${nombre}, hice el pedido #${r.numero} por la web.` }),
      },
    });
  } catch (e) {
    supaErr(res, e);
  }
};

/**
 * POST /api/public/tienda/:empresa/cupon { codigo, subtotal, telefono? } —
 * CV-186: el carrito muestra cuánto descuenta el cupón antes de pedir (no lo
 * usa: se usa al mandar el pedido). Con límite, para que no se prueben códigos.
 */
export const handleCuponWeb = async (req, res, { empresa: slug }) => {
  if (!limitar(req, res, 'pub-tienda-cupon', 15, 15 * 60_000)) return;
  const w = await tiendaPublica(slug);
  if (!w) return json(res, 404, { ok: false, error: NO_ENCONTRADA });
  const d = validar(res, z.object({ codigo: z.string().trim().min(1).max(30), subtotal: z.coerce.number().nonnegative().max(1e10), telefono: z.string().trim().max(40).nullish() }), await readBody(req, { limite: 2_000 }));
  if (!d) return;
  try {
    // Auditoría 14/10: la vista previa no mira a quién es el teléfono (con uno cualquiera se
    // averiguaba si era cliente, si el cupón era suyo o si ya lo usó). Eso se revisa al pedir.
    const r = await revisarCupon(w.id, { codigo: d.codigo, subtotal: d.subtotal, contactId: null, clienteNuevo: true });
    if (!r.ok && CUPON_POR_PERSONA.includes(r.motivo)) return json(res, 200, { ok: false, code: 'personal', error: 'Ese cupón se revisa con tu WhatsApp al mandar el pedido.' });
    json(res, 200, r.ok ? { ok: true, codigo: r.cupon.codigo, descuento: r.descuento } : { ok: false, error: r.error });
  } catch (e) {
    supaErr(res, e);
  }
};

export const rutasPublicas = [
  ['GET', '/api/public/tienda/:empresa', handleTienda],
  ['POST', '/api/public/tienda/:empresa/pedido', handlePedidoWeb],
  ['POST', '/api/public/tienda/:empresa/cupon', handleCuponWeb],
];

