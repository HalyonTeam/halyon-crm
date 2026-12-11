// Pedidos (CV-170, etapa 1): el gestor de pedidos de quien vende productos.
// Lo ve todo el equipo (es la cola de trabajo del local); para escribir hace
// falta un rol que escriba y la sección Proyectos en "editar" (accesos.js).
// Solo anda si la empresa lo tiene prendido (config.pedidos.usar).
import { fijarEmpresa } from '../lib/pais.js';
import { diaLocal, instanteLocal, sumarDias } from '../lib/hora.js';
import { puedeEscribir, requireRole, wsId } from '../auth.js';
import { camposPromo, canalDelPedido, promosDelPedido } from '../services/promociones.js';
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { textoOpcional, uuid, validar, z } from '../lib/validar.js';
import { registrarActividad } from '../services/actividad.js';
import { guardarConfig } from '../services/config-empresa.js';
import { contactoPorTelefono } from '../services/turnos.js';
import { normalizarTelefono } from './contacts.js';
import { armarRenglones, avisarEstado, avisarHorario, mandarComprobante, sincronizarStock, zonaDe, cambioValido, configPedidos, ENTREGAS, ESTADOS, estadosPara, FORMAS_DE_PAGO, IDS_AVISOS, IDS_ESTADOS, marcasDeEstado, monedaPedidos, nombreEstado, ORIGENES, TERMINADOS, totales } from '../services/pedidos.js';
import { dentroDelLimite } from '../lib/limite.js';
import { aplicarCupon, liberarCupon, sinElCupon } from '../services/cupones.js';
import { anularCargoDelPedido, cargarPedidoACuenta } from '../services/cuenta-corriente.js';
import { noIncluido } from '../services/planes.js';
import { ipParaLimite } from '../lib/ip.js';
import { colorDeTienda } from './tienda.js';

const CAMPOS =
  'id, workspace_id, numero, contact_id, conversacion_id, cliente_nombre, cliente_telefono, origen, tomado_por, estado, revisar_motivo, entrega, direccion, entrega_nota, costo_envio, para_cuando, pago_forma, pagado, subtotal, descuento, total, moneda, notas, token, assigned_to, created_by, avisos, estado_cambiado_at, confirmado_at, entregado_at, cancelado_at, cancelado_motivo, created_at, updated_at, mesa_id, pagado_at, stock_descontado, zona_envio, cupon_codigo, cupon_descuento, promo_descuento, promos, mesa:resources(id, name), contact:contacts(id, name, phone), items:pedido_items(id, product_id, variante_id, nombre, cantidad, precio, nota, opciones, orden)';

/** Los terminados se ven en el tablero por un tiempo y después quedan en la lista. */
const DIAS_TERMINADOS = 30;

const num = (v) => (v == null ? v : Number(v));
/** numeric llega como texto: lo paso a número para la app. */
function limpio(p) {
  if (!p) return p;
  return {
    ...p,
    costo_envio: num(p.costo_envio),
    subtotal: num(p.subtotal),
    descuento: num(p.descuento),
    total: num(p.total),
    items: (p.items ?? []).map((i) => ({ ...i, cantidad: num(i.cantidad), precio: num(i.precio) })).sort((a, b) => a.orden - b.orden),
  };
}

async function empresa(ws) {
  const { data } = await supabase.from('workspaces').select('id, name, commercial_name, slug, logo_url, brand_color, config, plantillas').eq('id', ws).maybeSingle();
  // 14/10: desde acá, la hora y el país de esta empresa (las páginas por link la encuentran acá)
  await fijarEmpresa(data);
  return data;
}

/** La empresa con Pedidos prendido, o responde 403. */
async function conPedidos(res, user) {
  const w = await empresa(wsId(user));
  if (!w || !configPedidos(w).usar) {
    json(res, 403, { ok: false, error: 'Tu empresa no tiene Pedidos prendido' });
    return null;
  }
  return w;
}

async function cargar(ws, id) {
  const { data, error } = await supabase.from('pedidos').select(CAMPOS).eq('id', id).eq('workspace_id', ws).is('deleted_at', null).maybeSingle();
  if (error) throw error;
  return limpio(data);
}

const renglon = z.object({
  product_id: uuid.nullish(),
  nombre: z.string().trim().max(200).nullish(),
  cantidad: z.coerce.number().positive().max(10000),
  precio: z.coerce.number().nonnegative().max(1e10).nullish(),
  nota: textoOpcional(300),
  // CV-190: la variante elegida (talle, tamaño)
  variante_id: uuid.nullish(),
  // Etapa 4: lo elegido de las opciones del producto
  opciones: z.array(z.object({ grupo: z.string().trim().min(1).max(60), opcion: z.string().trim().min(1).max(60) })).max(40).optional(),
});
const plata = z.coerce.number().nonnegative().max(1e10);
const campos = {
  contact_id: uuid.nullish(),
  conversacion_id: uuid.nullish(),
  mesa_id: uuid.nullish(),
  cliente_nombre: textoOpcional(200),
  cliente_telefono: textoOpcional(40),
  origen: z.enum(ORIGENES).optional(),
  entrega: z.enum(ENTREGAS).optional(),
  direccion: textoOpcional(300),
  zona_envio: textoOpcional(80),
  entrega_nota: textoOpcional(300),
  costo_envio: plata.optional(),
  para_cuando: z.string().datetime({ offset: true }).nullish(),
  pago_forma: z.enum(FORMAS_DE_PAGO).nullish(),
  pagado: z.boolean().optional(),
  descuento: plata.optional(),
  notas: textoOpcional(2000),
  assigned_to: uuid.nullish(),
  items: z.array(renglon).min(1, 'El pedido necesita al menos un producto').max(100),
};
// Etapa 3: la caja carga una venta de mostrador ya entregada (y cobrada)
// CV-186: `cupon`, el código de un cupón (se aplica en la base, junto con el uso)
// CV-189: `a_cuenta`, la venta va a la cuenta corriente del cliente (`forzar_limite`: el dueño o un admin la pasa igual)
const esquemaNuevo = z.object({ ...campos, estado: z.enum(['nuevo', 'confirmado', 'entregado']).optional(), avisar: z.boolean().optional(), cupon: z.string().trim().min(3).max(30).optional(), a_cuenta: z.boolean().optional(), forzar_limite: z.boolean().optional() });
const esquemaCambio = z
  .object(campos)
  .partial()
  .refine((d) => Object.keys(d).length > 0, { message: 'Nada para cambiar', path: ['notas'] });

async function revisarVinculos(ws, d) {
  for (const [tabla, id, error] of [
    ['contacts', d.contact_id, 'Contacto no encontrado'],
    ['team_members', d.assigned_to, 'Esa persona no es de tu equipo'],
    ['conversaciones', d.conversacion_id, 'Charla no encontrada'],
    ['resources', d.mesa_id, 'Esa mesa no existe'],
  ]) {
    if (!id) continue;
    let q = supabase.from(tabla).select('id').eq('id', id).eq('workspace_id', ws);
    if (tabla !== 'conversaciones') q = q.is('deleted_at', null);
    if (tabla === 'resources') q = q.eq('type', 'mesa');
    const { data } = await q.maybeSingle();
    if (!data) return error;
  }
  return null;
}

/** El contacto del pedido: el elegido, el de ese teléfono o uno nuevo con el nombre. */
async function contactoDelPedido(ws, d) {
  if (d.contact_id) return d.contact_id;
  const telefono = normalizarTelefono(d.cliente_telefono);
  if (telefono && String(telefono).replace(/\D/g, '').length >= 8) {
    const c = await contactoPorTelefono(ws, { nombre: d.cliente_nombre || telefono, telefono, origen: 'directo' });
    return c?.id ?? null;
  }
  return null;
}

// ─── Lectura ─────────────────────────────────────────────────────────────────

/** GET /api/pedidos?todos=1 — los abiertos y los terminados de los últimos días (todos=1: los 500 últimos). */
export const handleListar = async (_req, res, _params, url, user) => {
  const w = await conPedidos(res, user);
  if (!w) return;
  // CV-198 (12/10): la cocina pide solo lo suyo (para empezar, preparando y lo listo de las últimas 3 horas,
  // que es su historial, CV-221), no toda la lista: la pantalla se actualiza seguido y puede haber varias abiertas
  if (url.searchParams.get('cocina') === '1') {
    const hace15 = new Date(Date.now() - 3 * 60 * 60_000).toISOString();
    const { data, error } = await supabase.from('pedidos').select(CAMPOS).eq('workspace_id', w.id).is('deleted_at', null).or(`estado.in.(confirmado,preparando),and(estado.eq.listo,estado_cambiado_at.gte.${hace15})`).order('created_at').limit(100);
    if (error) return supaErr(res, error);
    return json(res, 200, { ok: true, pedidos: (data ?? []).map(limpio), estados: ESTADOS, config: configPedidos(w) });
  }
  const contacto = url.searchParams.get('contact_id');
  if (contacto && !uuid.safeParse(contacto).success) return json(res, 400, { ok: false, error: 'Contacto no válido' });
  // CV-191: la ficha del costado pide solo los últimos de ese cliente (`limite`)
  const limite = Math.min(Math.max(Number(url.searchParams.get('limite')) || 500, 1), 500);
  let q = supabase.from('pedidos').select(CAMPOS).eq('workspace_id', w.id).is('deleted_at', null).order('created_at', { ascending: false }).limit(limite);
  if (contacto) q = q.eq('contact_id', contacto);
  else if (url.searchParams.get('todos') !== '1') {
    const desde = new Date(Date.now() - DIAS_TERMINADOS * 86_400_000).toISOString();
    q = q.or(`estado.not.in.(entregado,cancelado),estado_cambiado_at.gte.${desde}`);
  }
  const { data, error } = await q;
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, pedidos: (data ?? []).map(limpio), estados: ESTADOS, config: configPedidos(w) });
};

/** GET /api/pedidos/:id */
export const handleVer = async (_req, res, { id }, _url, user) => {
  const w = await conPedidos(res, user);
  if (!w) return;
  try {
    const p = await cargar(w.id, id);
    if (!p) return json(res, 404, { ok: false, error: 'Pedido no encontrado' });
    json(res, 200, { ok: true, pedido: p });
  } catch (e) {
    supaErr(res, e);
  }
};

// ─── Escritura ───────────────────────────────────────────────────────────────

/** POST /api/pedidos — un pedido cargado por alguien del equipo (mostrador, teléfono, una charla). */
export const handleCrear = async (req, res, _params, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const w = await conPedidos(res, user);
  if (!w) return;
  const d = validar(res, esquemaNuevo, await readBody(req));
  if (!d) return;
  if (!d.contact_id && !d.cliente_nombre && !d.cliente_telefono && (d.origen ?? 'mostrador') !== 'mostrador') return json(res, 400, { ok: false, error: '¿De quién es el pedido? Elegí un cliente o escribí su nombre.' });
  const problema = await revisarVinculos(w.id, d);
  if (problema) return json(res, 404, { ok: false, error: problema });
  const entrega = d.entrega ?? 'retiro';
  if (entrega === 'envio' && !d.direccion) return json(res, 400, { ok: false, error: 'Falta la dirección del envío' });
  if (d.a_cuenta) {
    if (!d.contact_id) return json(res, 400, { ok: false, code: 'cuenta_sin_cliente', error: 'Para vender a cuenta hay que elegir el cliente.' });
    if (await noIncluido(res, json, w.id, 'cuenta_corriente')) return;
    if (d.forzar_limite && !['owner', 'admin'].includes(user.role)) return json(res, 403, { ok: false, error: 'Pasar el límite lo autoriza el dueño o un administrador' });
  }
  try {
    const r = await armarRenglones(w.id, d.items);
    if (r.error) return json(res, 400, { ok: false, error: r.error });
    const cfg = configPedidos(w);
    // Etapa 4: con zonas, el envío cuesta lo de su zona (salvo que se cargue otro costo a mano)
    const zona = entrega === 'envio' && d.zona_envio ? zonaDe(cfg, d.zona_envio) : null;
    if (entrega === 'envio' && d.zona_envio && !zona) return json(res, 400, { ok: false, error: 'Esa zona de envío no existe' });
    // CV-210: las promos automáticas que valen ahora (la caja, o un pedido que carga el equipo)
    const promo = await promosDelPedido(w.id, r.renglones, { canal: canalDelPedido({ origen: d.origen ?? 'mostrador', entrega }) });
    const t = totales(r.renglones, { costo_envio: d.costo_envio ?? zona?.costo ?? cfg.entrega.costo_envio, descuento: (d.descuento ?? 0) + promo.descuento, entrega });
    const contactId = await contactoDelPedido(w.id, d);
    // Lo carga una persona del equipo: entra confirmado (salvo que pida dejarlo en Nuevo)
    const estado = d.estado ?? 'confirmado';
    const { data: p, error } = await supabase
      .from('pedidos')
      .insert({
        workspace_id: w.id,
        contact_id: contactId,
        conversacion_id: d.conversacion_id ?? null,
        cliente_nombre: d.cliente_nombre ?? null,
        cliente_telefono: normalizarTelefono(d.cliente_telefono) ?? null,
        origen: d.origen ?? 'mostrador',
        tomado_por: 'persona',
        entrega,
        direccion: entrega === 'envio' ? d.direccion : null,
        zona_envio: zona?.nombre ?? null,
        entrega_nota: d.entrega_nota ?? null,
        para_cuando: d.para_cuando ?? null,
        pago_forma: d.pago_forma ?? null,
        pagado: d.pagado ?? false,
        pagado_at: d.pagado ? new Date().toISOString() : null,
        mesa_id: entrega === 'mesa' ? (d.mesa_id ?? null) : null,
        notas: d.notas ?? null,
        assigned_to: d.assigned_to ?? null,
        created_by: user.memberId ?? null,
        moneda: monedaPedidos(w),
        ...t,
        ...camposPromo(promo),
        ...marcasDeEstado(estado),
      })
      .select('id')
      .single();
    if (error) return supaErr(res, error);
    const { error: e2 } = await supabase.from('pedido_items').insert(r.renglones.map((x) => ({ ...x, pedido_id: p.id, workspace_id: w.id })));
    if (e2) {
      await supabase.from('pedidos').delete().eq('id', p.id);
      return supaErr(res, e2);
    }
    // CV-186: el cupón se aplica en la base junto con su uso; si no vale, el pedido no queda
    if (d.cupon) {
      const c = await aplicarCupon(w.id, p.id, d.cupon).catch(async (err) => {
        await supabase.from('pedidos').delete().eq('id', p.id);
        throw err;
      });
      if (!c.ok) {
        await supabase.from('pedidos').delete().eq('id', p.id);
        return json(res, 400, { ok: false, code: c.motivo, error: c.error });
      }
    }
    // CV-189: a la cuenta corriente, en la base y con el límite revisado; si no se puede, el pedido no queda
    if (d.a_cuenta) {
      // Si no se puede, el cupón que ya se aplicó vuelve (si no, su uso quedaba contado)
      const deshacer = async () => {
        if (d.cupon) await liberarCupon(w.id, p.id);
        await supabase.from('pedidos').delete().eq('id', p.id);
      };
      const c = await cargarPedidoACuenta(w.id, p.id, { forzar: !!d.forzar_limite, por: user.memberId ?? null }).catch(async (err) => {
        await deshacer();
        throw err;
      });
      if (!c.ok) {
        await deshacer();
        return json(res, 400, { ok: false, code: c.motivo, error: c.error });
      }
    }
    await sincronizarStock(w, { id: p.id, stock_descontado: false }, estado);
    let pedido = await cargar(w.id, p.id);
    await registrarActividad({ workspaceId: w.id, contactId, tipo: 'pedido', detalle: { id: p.id, numero: pedido.numero, total: pedido.total }, user });
    // Uno que llegó por un canal (WhatsApp, Instagram, teléfono) y entra confirmado: se le avisa (en el mostrador, no)
    const avisar = d.avisar ?? (estado === 'confirmado' && (d.origen ?? 'mostrador') !== 'mostrador');
    const aviso = avisar && estado === 'confirmado' ? await avisarEstado(w, pedido, 'confirmado') : null;
    if (aviso) pedido = await cargar(w.id, p.id);
    json(res, 201, { ok: true, pedido, aviso });
  } catch (e) {
    supaErr(res, e);
  }
};

/** PATCH /api/pedidos/:id — cambia datos o renglones (los de un pedido terminado no se tocan). */
export const handleCambiar = async (req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const w = await conPedidos(res, user);
  if (!w) return;
  const d = validar(res, esquemaCambio, await readBody(req));
  if (!d) return;
  try {
    const antes = await cargar(w.id, id);
    if (!antes) return json(res, 404, { ok: false, error: 'Pedido no encontrado' });
    const problema = await revisarVinculos(w.id, d);
    if (problema) return json(res, 404, { ok: false, error: problema });
    const tocaPlata = 'items' in d || 'costo_envio' in d || 'descuento' in d || 'entrega' in d;
    if (TERMINADOS.has(antes.estado) && tocaPlata) return json(res, 409, { ok: false, error: `El pedido está ${nombreEstado(antes.estado).toLowerCase()}: no se cambian sus productos` });
    // CV-189: lo que fue a la cuenta corriente se arregla en la cuenta (o cancelando el pedido)
    if (antes.pago_forma === 'cuenta' && (tocaPlata || 'pago_forma' in d || 'pagado' in d || 'contact_id' in d)) return json(res, 409, { ok: false, error: 'Este pedido está en la cuenta corriente del cliente: los pagos se anotan en su cuenta.' });
    const entrega = d.entrega ?? antes.entrega;
    const direccion = 'direccion' in d ? d.direccion : antes.direccion;
    if (entrega === 'envio' && !direccion) return json(res, 400, { ok: false, error: 'Falta la dirección del envío' });
    const cambio = {};
    for (const k of ['contact_id', 'cliente_nombre', 'entrega_nota', 'para_cuando', 'pago_forma', 'pagado', 'notas', 'assigned_to', 'origen']) if (k in d) cambio[k] = d[k] ?? null;
    if ('pagado' in d) cambio.pagado_at = d.pagado ? (antes.pagado_at ?? new Date().toISOString()) : null;
    if ('mesa_id' in d || 'entrega' in d) cambio.mesa_id = entrega === 'mesa' ? ('mesa_id' in d ? (d.mesa_id ?? null) : antes.mesa_id) : null;
    if ('cliente_telefono' in d) cambio.cliente_telefono = normalizarTelefono(d.cliente_telefono) ?? null;
    if ('entrega' in d) cambio.entrega = entrega;
    if ('direccion' in d || 'entrega' in d) cambio.direccion = entrega === 'envio' ? direccion : null;
    let zona = null;
    if ('zona_envio' in d || 'entrega' in d) {
      zona = entrega === 'envio' && ('zona_envio' in d ? d.zona_envio : antes.zona_envio) ? zonaDe(configPedidos(w), 'zona_envio' in d ? d.zona_envio : antes.zona_envio) : null;
      if (entrega === 'envio' && d.zona_envio && !zona) return json(res, 400, { ok: false, error: 'Esa zona de envío no existe' });
      cambio.zona_envio = zona?.nombre ?? null;
    }
    // Un envío que deja de ser envío no puede quedar "En camino"
    if (antes.estado === 'en_camino' && entrega !== 'envio') Object.assign(cambio, marcasDeEstado('listo'));
    let renglones = antes.items;
    if (d.items) {
      const r = await armarRenglones(w.id, d.items);
      if (r.error) return json(res, 400, { ok: false, error: r.error });
      renglones = r.renglones;
    }
    // Con cupón y cambiando la plata: se saca y se vuelve a aplicar sobre lo nuevo (el porcentaje y el mínimo cambian)
    const conCupon = !!antes.cupon_codigo && !!(tocaPlata || zona);
    let descuentoBase = d.descuento ?? (conCupon ? sinElCupon(antes).descuento : antes.descuento);
    // CV-210: con otros productos, las promos se vuelven a calcular (la de antes sale del descuento y entra la nueva)
    if (d.items) {
      const promo = await promosDelPedido(w.id, renglones, { canal: canalDelPedido({ origen: d.origen ?? antes.origen, entrega }) });
      const manual = d.descuento ?? Math.max(0, descuentoBase - Number(antes.promo_descuento ?? 0));
      descuentoBase = manual + promo.descuento;
      Object.assign(cambio, camposPromo(promo));
    }
    if (tocaPlata || zona) Object.assign(cambio, totales(renglones, { costo_envio: d.costo_envio ?? ('zona_envio' in d && zona ? zona.costo : antes.costo_envio), descuento: descuentoBase, entrega }));
    if (conCupon) {
      await liberarCupon(w.id, id);
      Object.assign(cambio, { cupon_id: null, cupon_codigo: null, cupon_descuento: 0 });
    }
    if (Object.keys(cambio).length) {
      const { error } = await supabase.from('pedidos').update(cambio).eq('id', id).eq('workspace_id', w.id);
      if (error) return supaErr(res, error);
    }
    if (d.items) {
      // Con el stock ya descontado: vuelve el de los renglones viejos y se descuenta el de los nuevos
      if (antes.stock_descontado) await sincronizarStock(w, antes, 'nuevo');
      const { error: e1 } = await supabase.from('pedido_items').delete().eq('pedido_id', id).eq('workspace_id', w.id);
      if (e1) return supaErr(res, e1);
      const { error: e2 } = await supabase.from('pedido_items').insert(renglones.map((x) => ({ ...x, pedido_id: id, workspace_id: w.id })));
      if (e2) return supaErr(res, e2);
      // Con el estado de ahora (si alguien lo movió mientras tanto)
      if (antes.stock_descontado) await sincronizarStock(w, antes, (await cargar(w.id, id))?.estado ?? antes.estado);
    }
    let cupon = null;
    if (conCupon) {
      const c = await aplicarCupon(w.id, id, antes.cupon_codigo);
      if (!c.ok) cupon = { codigo: antes.cupon_codigo, error: `El cupón ${antes.cupon_codigo} ya no vale para este pedido: ${c.error}` };
    }
    json(res, 200, { ok: true, pedido: await cargar(w.id, id), ...(cupon ? { cupon } : {}) });
  } catch (e) {
    supaErr(res, e);
  }
};

/** POST /api/pedidos/:id/estado { estado, motivo? } */
export const handleEstado = async (req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const w = await conPedidos(res, user);
  if (!w) return;
  const d = validar(res, z.object({ estado: z.enum(IDS_ESTADOS), motivo: textoOpcional(300), avisar: z.boolean().optional() }), await readBody(req));
  if (!d) return;
  try {
    const p = await cargar(w.id, id);
    if (!p) return json(res, 404, { ok: false, error: 'Pedido no encontrado' });
    if (p.estado === d.estado) {
      // Ya estaba: si el stock no le siguió (un error de antes), se acomoda acá
      if (await sincronizarStock(w, p, p.estado)) return json(res, 200, { ok: true, pedido: await cargar(w.id, id) });
      return json(res, 200, { ok: true, pedido: p });
    }
    const problema = cambioValido(p, d.estado);
    if (problema) return json(res, 400, { ok: false, error: problema });
    // Reabrir uno cancelado: el cupón y la cuenta corriente vuelven a contar (se liberaron al cancelarlo)
    let cupon = null;
    if (p.estado === 'cancelado') {
      if (p.cupon_codigo) {
        const { error: e0 } = await supabase.from('pedidos').update(sinElCupon(p)).eq('id', id).eq('workspace_id', w.id);
        if (e0) return supaErr(res, e0);
        const c = await aplicarCupon(w.id, id, p.cupon_codigo);
        if (!c.ok) cupon = { codigo: p.cupon_codigo, error: `El cupón ${p.cupon_codigo} ya no vale: el pedido quedó sin ese descuento (${c.error})` };
      }
      if (p.pago_forma === 'cuenta') {
        const c = await cargarPedidoACuenta(w.id, id, { por: user.memberId ?? null });
        if (!c.ok) {
          await liberarCupon(w.id, id);
          return json(res, 409, { ok: false, code: c.motivo, error: `No se puede reabrir: iba a la cuenta corriente y ${c.error.charAt(0).toLowerCase()}${c.error.slice(1)}` });
        }
      }
    }
    const cambio = { ...marcasDeEstado(d.estado), ...(d.estado === 'cancelado' ? { cancelado_motivo: d.motivo ?? null } : {}) };
    // Solo si sigue en el estado que se leyó: dos cambios a la vez no pisan uno al otro
    const { data: movido, error } = await supabase.from('pedidos').update(cambio).eq('id', id).eq('workspace_id', w.id).eq('estado', p.estado).select('id');
    if (error) return supaErr(res, error);
    if (!movido?.length) return json(res, 409, { ok: false, code: 'cambio_recien', error: 'Alguien movió este pedido recién: fijate cómo quedó.', pedido: await cargar(w.id, id) });
    await sincronizarStock(w, p, d.estado);
    // CV-186: cancelado, el cupón que usó vuelve a estar disponible
    if (d.estado === 'cancelado') {
      await liberarCupon(w.id, id);
      // CV-189: lo que había ido a la cuenta corriente deja de contar
      await anularCargoDelPedido(w.id, id);
    }
    await registrarActividad({ workspaceId: w.id, contactId: p.contact_id, tipo: 'pedido_estado', detalle: { id, numero: p.numero, de: p.estado, a: d.estado }, user });
    // El aviso al cliente (si está prendido para ese estado). Volver atrás no avisa.
    const adelante = IDS_ESTADOS.indexOf(d.estado) > IDS_ESTADOS.indexOf(p.estado) || d.estado === 'cancelado';
    const aviso = d.avisar !== false && adelante ? await avisarEstado(w, { ...p, estado: d.estado }, d.estado) : null;
    json(res, 200, { ok: true, pedido: await cargar(w.id, id), aviso, ...(cupon ? { cupon } : {}) });
  } catch (e) {
    supaErr(res, e);
  }
};

// ─── Ficha del pedido (12/10): horario, avisos, comprobante e historial ──────

/** POST /api/pedidos/:id/horario { para_cuando, avisar? } — confirma para cuándo está y le avisa al cliente. */
export const handleHorario = async (req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const w = await conPedidos(res, user);
  if (!w) return;
  const d = validar(res, z.object({ para_cuando: z.string().datetime({ offset: true }), avisar: z.boolean().optional() }), await readBody(req));
  if (!d) return;
  try {
    const p = await cargar(w.id, id);
    if (!p) return json(res, 404, { ok: false, error: 'Pedido no encontrado' });
    if (TERMINADOS.has(p.estado)) return json(res, 409, { ok: false, error: 'El pedido ya terminó' });
    const { error } = await supabase.from('pedidos').update({ para_cuando: d.para_cuando }).eq('id', id).eq('workspace_id', w.id);
    if (error) return supaErr(res, error);
    await registrarActividad({ workspaceId: w.id, contactId: p.contact_id, tipo: 'pedido_horario', detalle: { id, numero: p.numero, de: p.para_cuando, a: d.para_cuando }, user });
    const aviso = d.avisar !== false ? await avisarHorario(w, { ...p, para_cuando: d.para_cuando }) : null;
    json(res, 200, { ok: true, pedido: await cargar(w.id, id), aviso });
  } catch (e) {
    supaErr(res, e);
  }
};

/** POST /api/pedidos/:id/avisar { que: 'estado' | 'comprobante' } — reenvía el aviso del estado o manda el comprobante. */
export const handleAvisar = async (req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const w = await conPedidos(res, user);
  if (!w) return;
  const d = validar(res, z.object({ que: z.enum(['estado', 'comprobante']) }), await readBody(req));
  if (!d) return;
  try {
    const p = await cargar(w.id, id);
    if (!p) return json(res, 404, { ok: false, error: 'Pedido no encontrado' });
    const aviso = d.que === 'comprobante' ? await mandarComprobante(w, p) : await avisarEstado(w, p, p.estado, { manual: true });
    if (!aviso) return json(res, 409, { ok: false, error: 'Este estado no tiene un aviso para el cliente' });
    await registrarActividad({ workspaceId: w.id, contactId: p.contact_id, tipo: 'pedido_aviso', detalle: { id, numero: p.numero, que: d.que, estado: p.estado, enviado: aviso.enviado || false }, user });
    json(res, 200, { ok: true, pedido: await cargar(w.id, id), aviso });
  } catch (e) {
    supaErr(res, e);
  }
};

/** GET /api/pedidos/:id/historial — lo que pasó con el pedido, con quién lo hizo y cuándo. */
export const handleHistorial = async (_req, res, { id }, _url, user) => {
  const w = await conPedidos(res, user);
  if (!w) return;
  try {
    const p = await cargar(w.id, id);
    if (!p) return json(res, 404, { ok: false, error: 'Pedido no encontrado' });
    const { data, error } = await supabase
      .from('actividad')
      .select('tipo, detalle, autor_nombre, created_at')
      .eq('workspace_id', w.id)
      .in('tipo', ['pedido', 'pedido_estado', 'pedido_horario', 'pedido_aviso'])
      .eq('detalle->>id', id)
      .order('created_at')
      .limit(100);
    if (error) return supaErr(res, error);
    json(res, 200, { ok: true, eventos: data ?? [] });
  } catch (e) {
    supaErr(res, e);
  }
};

/** DELETE /api/pedidos/:id — solo dueños y administradores (queda borrado, no se pierde). */
export const handleBorrar = async (_req, res, { id }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const w = await conPedidos(res, user);
  if (!w) return;
  const { data, error } = await supabase.from('pedidos').update({ deleted_at: new Date().toISOString() }).eq('id', id).eq('workspace_id', w.id).is('deleted_at', null).select('id').maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'Pedido no encontrado' });
  await liberarCupon(w.id, id);
  await anularCargoDelPedido(w.id, id);
  // Lo que había tomado del stock vuelve
  await sincronizarStock(w, { id }, 'cancelado');
  json(res, 200, { ok: true });
};

// ─── Caja (etapa 3) ─────────────────────────────────────────────────────────

/** POST /api/pedidos/:id/cobrar { pago_forma } — se cobra y queda entregado (la cuenta de una mesa, una venta). */
export const handleCobrar = async (req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const w = await conPedidos(res, user);
  if (!w) return;
  const d = validar(res, z.object({ pago_forma: z.enum(FORMAS_DE_PAGO) }), await readBody(req));
  if (!d) return;
  try {
    const p = await cargar(w.id, id);
    if (!p) return json(res, 404, { ok: false, error: 'Pedido no encontrado' });
    if (p.estado === 'cancelado') return json(res, 409, { ok: false, error: 'El pedido está cancelado' });
    if (p.pago_forma === 'cuenta') return json(res, 409, { ok: false, error: 'Este pedido está en la cuenta corriente del cliente: el pago se anota en su cuenta.' });
    // CV-193: cobrar desde la caja es del POS (Negocio, o extra en Inicial)
    if (await noIncluido(res, json, w.id, 'pos')) return;
    const ahora = new Date().toISOString();
    const cambio = { pagado: true, pago_forma: d.pago_forma, pagado_at: p.pagado_at ?? ahora, ...(p.estado === 'entregado' ? {} : marcasDeEstado('entregado', ahora)) };
    const { data: cobrado, error } = await supabase.from('pedidos').update(cambio).eq('id', id).eq('workspace_id', w.id).eq('estado', p.estado).select('id');
    if (error) return supaErr(res, error);
    if (!cobrado?.length) return json(res, 409, { ok: false, code: 'cambio_recien', error: 'Alguien movió este pedido recién: fijate cómo quedó.' });
    await sincronizarStock(w, p, 'entregado');
    await registrarActividad({ workspaceId: w.id, contactId: p.contact_id, tipo: 'pedido_estado', detalle: { id, numero: p.numero, de: p.estado, a: 'entregado', cobrado: d.pago_forma }, user });
    json(res, 200, { ok: true, pedido: await cargar(w.id, id) });
  } catch (e) {
    supaErr(res, e);
  }
};

/** GET /api/pedidos/mesas — las mesas, cada una con su cuenta abierta (si tiene). */
export const handleMesas = async (_req, res, _params, _url, user) => {
  const w = await conPedidos(res, user);
  if (!w) return;
  const [{ data: mesas, error }, { data: abiertos }] = await Promise.all([
    supabase.from('resources').select('id, name, capacity, display_order').eq('workspace_id', w.id).eq('type', 'mesa').eq('active', true).is('deleted_at', null).order('display_order').order('name'),
    supabase.from('pedidos').select('id, numero, mesa_id, total, created_at').eq('workspace_id', w.id).eq('entrega', 'mesa').is('deleted_at', null).not('estado', 'in', '(entregado,cancelado)').not('mesa_id', 'is', null),
  ]);
  if (error) return supaErr(res, error);
  const porMesa = new Map();
  for (const p of abiertos ?? []) porMesa.set(p.mesa_id, [...(porMesa.get(p.mesa_id) ?? []), p]);
  json(res, 200, {
    ok: true,
    mesas: (mesas ?? []).map((m) => {
      const ps = porMesa.get(m.id) ?? [];
      return { id: m.id, nombre: m.name, lugares: m.capacity, pedidos: ps.map((p) => p.id), total: ps.reduce((s, p) => s + Number(p.total || 0), 0), desde: ps[0]?.created_at ?? null };
    }),
  });
};

/** PUT /api/pedidos/mesas { cantidad } — dueños y administradores: cuántas mesas hay (suma "Mesa N" o saca las últimas que no tienen cuenta abierta). */
export const handleCantidadMesas = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const w = await conPedidos(res, user);
  if (!w) return;
  const d = validar(res, z.object({ cantidad: z.coerce.number().int().min(0).max(200) }), await readBody(req));
  if (!d) return;
  const { data: mesas } = await supabase.from('resources').select('id, name, display_order').eq('workspace_id', w.id).eq('type', 'mesa').eq('active', true).is('deleted_at', null).order('display_order').order('created_at');
  const lista = mesas ?? [];
  if (d.cantidad > lista.length) {
    const nuevas = Array.from({ length: d.cantidad - lista.length }, (_, i) => ({ workspace_id: w.id, type: 'mesa', name: `Mesa ${lista.length + i + 1}`, capacity: 4, display_order: lista.length + i + 1 }));
    const { error } = await supabase.from('resources').insert(nuevas);
    if (error) return supaErr(res, error);
  } else if (d.cantidad < lista.length) {
    const sobran = lista.slice(d.cantidad).map((m) => m.id);
    const { data: ocupadas } = await supabase.from('pedidos').select('mesa_id').eq('workspace_id', w.id).in('mesa_id', sobran).is('deleted_at', null).not('estado', 'in', '(entregado,cancelado)');
    if ((ocupadas ?? []).length) return json(res, 409, { ok: false, error: 'Hay mesas con la cuenta abierta: cerralas antes de sacarlas.' });
    const { error } = await supabase.from('resources').update({ deleted_at: new Date().toISOString(), active: false }).in('id', sobran).eq('workspace_id', w.id);
    if (error) return supaErr(res, error);
  }
  return handleMesas(req, res, {}, null, user);
};

/** GET /api/pedidos/cierre?dia=AAAA-MM-DD — lo cobrado en el día, por forma de pago (hora del negocio). */
export const handleCierre = async (_req, res, _params, url, user) => {
  const w = await conPedidos(res, user);
  if (!w) return;
  if (await noIncluido(res, json, w.id, 'pos')) return;
  const dia = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('dia') ?? '') ? url.searchParams.get('dia') : diaLocal();
  // 14/10: el día en la zona de la empresa (con cambio de horario, un día puede tener 23 o 25 horas)
  const desde = instanteLocal(dia, 0);
  const hasta = instanteLocal(sumarDias(dia, 1), 0);
  const [{ data: cobrados, error }, { count: cancelados }, { data: sinCobrar }, { data: pagosCuenta }] = await Promise.all([
    supabase.from('pedidos').select('total, pago_forma, moneda').eq('workspace_id', w.id).is('deleted_at', null).eq('pagado', true).neq('estado', 'cancelado').gte('pagado_at', desde.toISOString()).lt('pagado_at', hasta.toISOString()).limit(5000),
    supabase.from('pedidos').select('id', { count: 'exact', head: true }).eq('workspace_id', w.id).is('deleted_at', null).eq('estado', 'cancelado').gte('cancelado_at', desde.toISOString()).lt('cancelado_at', hasta.toISOString()),
    supabase.from('pedidos').select('total, pago_forma').eq('workspace_id', w.id).is('deleted_at', null).eq('pagado', false).eq('estado', 'entregado').gte('entregado_at', desde.toISOString()).lt('entregado_at', hasta.toISOString()).limit(5000),
    // CV-189: lo que entró ese día por pagos de cuentas corrientes
    supabase.from('cuenta_movimientos').select('importe, forma_pago').eq('workspace_id', w.id).eq('tipo', 'pago').is('anulado_at', null).gte('created_at', desde.toISOString()).lt('created_at', hasta.toISOString()).limit(5000),
  ]);
  if (error) return supaErr(res, error);
  const porForma = { efectivo: 0, transferencia: 0, tarjeta: 0, otro: 0, sin_anotar: 0 };
  for (const p of cobrados ?? []) porForma[p.pago_forma ?? 'sin_anotar'] += Number(p.total || 0);
  for (const m of pagosCuenta ?? []) porForma[m.forma_pago ?? 'sin_anotar'] += -Number(m.importe || 0);
  const aCuenta = (sinCobrar ?? []).filter((p) => p.pago_forma === 'cuenta');
  const deVerdadSinCobrar = (sinCobrar ?? []).filter((p) => p.pago_forma !== 'cuenta');
  const cobradoCuentas = (pagosCuenta ?? []).reduce((s, m) => s - Number(m.importe || 0), 0);
  json(res, 200, {
    ok: true,
    dia,
    moneda: (cobrados ?? [])[0]?.moneda ?? monedaPedidos(w),
    cobrado: (cobrados ?? []).reduce((s, p) => s + Number(p.total || 0), 0) + cobradoCuentas,
    ventas: (cobrados ?? []).length,
    por_forma: porForma,
    cancelados: cancelados ?? 0,
    entregados_sin_cobrar: { cantidad: deVerdadSinCobrar.length, total: deVerdadSinCobrar.reduce((s, p) => s + Number(p.total || 0), 0) },
    // CV-189: vendido a cuenta ese día y cobrado de cuentas corrientes
    a_cuenta: { cantidad: aCuenta.length, total: aCuenta.reduce((s, p) => s + Number(p.total || 0), 0) },
    pagos_de_cuentas: { cantidad: (pagosCuenta ?? []).length, total: cobradoCuentas },
  });
};

// ─── Ajustes ─────────────────────────────────────────────────────────────────

const esquemaAjustes = z
  .object({
    usar: z.boolean(),
    confirmar_solos: z.boolean(),
    tope: plata.nullable(),
    pausados: z.boolean(),
    web: z.boolean(),
    caja: z.boolean(),
    cocina: z.boolean(),
    descontar_stock: z.boolean(),
    entrega: z.object({ retiro: z.boolean(), envio: z.boolean(), mesa: z.boolean(), costo_envio: plata, zonas: z.array(z.object({ nombre: z.string().trim().min(1).max(80), costo: plata })).max(30) }).partial(),
    pagos: z.object({ efectivo: z.boolean(), transferencia: z.boolean(), tarjeta: z.boolean(), otro: z.boolean(), alias: z.string().trim().max(120) }).partial(),
    avisos: z.partialRecord(z.enum(IDS_AVISOS), z.object({ activo: z.boolean(), texto: z.string().trim().max(600) }).partial()),
  })
  .partial()
  .refine((d) => Object.keys(d).length > 0, { message: 'Nada para cambiar', path: ['usar'] });

/** GET /api/pedidos/ajustes — anda aunque Pedidos esté apagado (para prenderlo). */
export const handleAjustes = async (_req, res, _params, _url, user) => {
  const w = await empresa(wsId(user));
  json(res, 200, { ok: true, config: configPedidos(w) });
};

/**
 * PUT /api/pedidos/ajustes — dueños y administradores. "Pausar pedidos" lo
 * puede usar cualquiera que escriba (es lo que se toca en medio del servicio).
 */
export const handleGuardarAjustes = async (req, res, _params, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const d = validar(res, esquemaAjustes, await readBody(req));
  if (!d) return;
  const soloPausa = Object.keys(d).length === 1 && 'pausados' in d;
  if (!soloPausa && !requireRole(user, res, ['owner', 'admin'])) return;
  const w = await empresa(wsId(user));
  if (!w) return json(res, 404, { ok: false, error: 'Empresa no encontrada' });
  const cfg = w.config ?? {};
  const actual = configPedidos(w);
  if (!actual.usar && !d.usar) return json(res, 403, { ok: false, error: 'Tu empresa no tiene Pedidos prendido' });
  // CV-193: prender el POS es del plan (Negocio, o extra en Inicial)
  if (d.caja === true && !actual.caja && (await noIncluido(res, json, w.id, 'pos'))) return;
  // Avisos: solo se guarda lo que la empresa cambió (un texto vacío vuelve al de siempre)
  const avisos = { ...(cfg.pedidos?.avisos ?? {}) };
  for (const [k, v] of Object.entries(d.avisos ?? {})) avisos[k] = { ...(avisos[k] ?? {}), ...v, ...(v.texto === '' ? { texto: undefined } : {}) };
  const nuevo = { ...(cfg.pedidos ?? {}), ...d, entrega: { ...actual.entrega, ...(d.entrega ?? {}) }, pagos: { ...actual.pagos, ...(d.pagos ?? {}) }, avisos: JSON.parse(JSON.stringify(avisos)) };
  if (!nuevo.entrega.retiro && !nuevo.entrega.envio && !nuevo.entrega.mesa) return json(res, 400, { ok: false, error: 'Dejá prendida al menos una forma de entrega' });
  const { error } = await guardarConfig(w.id, cfg, { ...cfg, pedidos: nuevo });
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, config: configPedidos({ config: { pedidos: nuevo } }) });
};

// ─── El link del cliente ─────────────────────────────────────────────────────

/** GET /api/public/pedido/:token — el cliente sigue su pedido (sin notas del equipo ni datos de otros). */
export const handlePublicoPedido = async (req, res, { token }) => {
  if (!dentroDelLimite(`pub-pedido:${ipParaLimite(req)}`, 120, 10 * 60_000)) return json(res, 429, { ok: false, error: 'Hiciste muchos pedidos seguidos. Esperá unos minutos y probá de nuevo.' });
  if (!/^[a-z0-9]{16,64}$/i.test(String(token))) return json(res, 404, { ok: false, error: 'No encontramos ese pedido.' });
  const { data: p } = await supabase.from('pedidos').select(CAMPOS).eq('token', token).is('deleted_at', null).maybeSingle();
  const w = p && (await empresa(p.workspace_id));
  if (!p || !w) return json(res, 404, { ok: false, error: 'No encontramos ese pedido.' });
  const x = limpio(p);
  const cfg = configPedidos(w);
  const pasos = estadosPara(x.entrega)
    .filter((e) => e.id !== 'cancelado' && e.id !== 'nuevo')
    .map((e) => ({ id: e.id, nombre: e.id === 'listo' ? (x.entrega === 'envio' ? 'Listo para salir' : x.entrega === 'mesa' ? 'Listo para servir' : 'Listo para retirar') : e.nombre }));
  res.setHeader('Cache-Control', 'no-store');
  json(res, 200, {
    ok: true,
    // 13/10 (CV-208): con el color de la tienda, igual que la tienda
    empresa: { nombre: w.commercial_name || w.name, slug: w.slug, logo_url: w.logo_url, color: colorDeTienda(w) },
    pedido: {
      numero: x.numero,
      // Auditoría 14/10: primero el nombre que escribió quien pidió (si no, con el teléfono de
      // otra persona se veía el nombre que el negocio tiene guardado para ella)
      nombre: (x.cliente_nombre || x.contact?.name || '').split(' ')[0] || null,
      estado: x.estado,
      pasos,
      entrega: x.entrega,
      direccion: x.direccion,
      para_cuando: x.para_cuando,
      items: x.items.map((i) => ({ nombre: i.nombre, cantidad: i.cantidad, precio: i.precio, nota: i.nota, opciones: (i.opciones ?? []).map((o) => o.opcion) })),
      subtotal: x.subtotal,
      costo_envio: x.costo_envio,
      descuento: x.descuento,
      total: x.total,
      moneda: x.moneda,
      pago_forma: x.pago_forma,
      pagado: x.pagado,
      alias: x.pago_forma === 'transferencia' && !x.pagado ? cfg.pagos.alias || null : null,
      creado_at: x.created_at,
      estado_at: x.estado_cambiado_at,
    },
  });
};

export const rutasPublicas = [['GET', '/api/public/pedido/:token', handlePublicoPedido]];

export const rutas = [
  ['GET', '/api/pedidos/ajustes', handleAjustes],
  ['PUT', '/api/pedidos/ajustes', handleGuardarAjustes],
  ['GET', '/api/pedidos/mesas', handleMesas],
  ['PUT', '/api/pedidos/mesas', handleCantidadMesas],
  ['GET', '/api/pedidos/cierre', handleCierre],
  ['GET', '/api/pedidos', handleListar],
  ['POST', '/api/pedidos', handleCrear],
  ['GET', '/api/pedidos/:id', handleVer],
  ['PATCH', '/api/pedidos/:id', handleCambiar],
  ['POST', '/api/pedidos/:id/estado', handleEstado],
  ['POST', '/api/pedidos/:id/cobrar', handleCobrar],
  ['POST', '/api/pedidos/:id/horario', handleHorario],
  ['POST', '/api/pedidos/:id/avisar', handleAvisar],
  ['GET', '/api/pedidos/:id/historial', handleHistorial],
  ['DELETE', '/api/pedidos/:id', handleBorrar],
];
