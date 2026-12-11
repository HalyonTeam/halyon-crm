// Pedidos (CV-170, etapa 1): lo que hace el agente que atiende a los clientes
// con los pedidos. Ve el catálogo, toma el pedido (y lo confirma solo si la
// empresa lo dejó y pasa el control) y cuenta cómo va uno. Nunca inventa
// productos ni precios: todo sale del catálogo.
import { desfaseTexto } from '../lib/hora.js';
import { aplicarCupon } from './cupones.js';
import { camposPromo, canalDelPedido, promosDelPedido } from './promociones.js';
import { conVariantes } from './variantes.js';
import { supabase } from '../db.js';
import { dentroDelLimite } from '../lib/limite.js';
import { textoPrecio } from '../lib/monedas.js';
import { claveDeTelefono } from './telefono.js';
import { normalizarTelefono } from '../routes/contacts.js';
import { herramienta } from './ia.js';
import { avisar } from './notificaciones.js';
import { dentroDelHorario, horarioDelNegocio } from './bot-numero.js';
import { armarRenglones, avisarEstado, sincronizarStock, zonaDe, configPedidos, linkDelPedido, marcasDeEstado, monedaPedidos, nombreEstado, TERMINADOS, totales } from './pedidos.js';

export const HERRAMIENTAS_PEDIDOS = new Set(['ver_catalogo', 'tomar_pedido', 'mis_pedidos']);

export function herramientasPedidos(cfg) {
  const entregas = ['retiro', 'envio', 'mesa'].filter((e) => cfg.entrega[e] && e !== 'mesa');
  const pagos = ['efectivo', 'transferencia', 'tarjeta', 'otro'].filter((f) => cfg.pagos[f]);
  return [
    herramienta('ver_catalogo', 'Los productos que se pueden pedir, con su id y su precio (y sus variantes: talle, tamaño, cada una con su id y su precio). Usala antes de ofrecer o anotar productos.', { buscar: { type: 'string', description: 'Qué busca el cliente (ej. "empanadas", "alfajores"), si lo dijo' } }),
    herramienta(
      'tomar_pedido',
      'Carga el pedido cuando el cliente ya confirmó qué lleva, cómo lo recibe y cómo paga (después de repetirle el pedido con el total).',
      {
        items: {
          type: 'array',
          description: 'Lo que lleva, con el id del producto de ver_catalogo',
          items: {
            type: 'object',
            properties: {
              producto_id: { type: 'string' },
              variante_id: { type: 'string', description: 'Si el producto tiene variantes (talle, tamaño), el id de la que eligió (de ver_catalogo). Si no dijo cuál, preguntale.' },
              cantidad: { type: 'integer' },
              aclaracion: { type: 'string', description: 'Ej. "sin cebolla", si la dijo' },
              opciones: { type: 'array', description: 'Lo que eligió de las opciones del producto (de ver_catalogo)', items: { type: 'object', properties: { grupo: { type: 'string' }, opcion: { type: 'string' } }, required: ['grupo', 'opcion'] } },
            },
            required: ['producto_id', 'cantidad'],
          },
        },
        entrega: { type: 'string', enum: entregas.length ? entregas : ['retiro'] },
        direccion: { type: 'string', description: 'Dirección del envío (calle, número y lo que haga falta)' },
        ...(cfg.entrega.zonas.length ? { zona: { type: 'string', enum: cfg.entrega.zonas.map((z) => z.nombre), description: 'Zona del envío (cada una tiene su costo)' } } : {}),
        pago: { type: 'string', enum: pagos.length ? pagos : ['efectivo'] },
        para_cuando: { type: 'string', description: `Si lo quiere para una hora: ISO con ${desfaseTexto()} (la hora del negocio)` },
        nombre: { type: 'string', description: 'A nombre de quién, si lo dijo' },
      },
      ['items', 'entrega'],
    ),
    herramienta('mis_pedidos', 'Los últimos pedidos de este cliente y en qué están (para "¿ya salió lo mío?").', {}),
  ];
}

/** Las líneas para el prompt del agente cuando la empresa tiene Pedidos. */
export function pasosPedidos(cfg) {
  const costoEnvio = cfg.entrega.zonas.length ? `; el envío cuesta según la zona: ${cfg.entrega.zonas.map((z) => `${z.nombre} ${z.costo ? textoPrecio(z.costo) : 'gratis'}`).join(', ')}` : cfg.entrega.costo_envio ? ` (envío ${textoPrecio(cfg.entrega.costo_envio)})` : '';
  const entrega = [cfg.entrega.retiro && 'retira en el local', cfg.entrega.envio && `envío a domicilio${costoEnvio}`].filter(Boolean).join(' o ');
  return [
    '- Si quiere hacer un pedido, mirá los productos con ver_catalogo y ofrecé solo esos, con su precio. Si pide algo que no está, decile que no lo tenemos y ofrecé lo más parecido.',
    `- Para cargarlo hace falta: qué lleva y cuántos, cómo lo recibe (${entrega || 'retira en el local'})${cfg.entrega.envio ? ', la dirección si es envío' : ''} y cómo paga. Preguntá de a una cosa lo que falte.`,
    '- Si un producto tiene opciones (tamaño, gustos, agregados), preguntá las obligatorias antes de cargarlo y ofrecé las otras solo si viene al caso; cada opción puede sumar al precio.',
    '- Antes de cargarlo, repetile el pedido con el total (sumando el envío si corresponde) y preguntale si está bien. Recién cuando dice que sí, cargalo con tomar_pedido. Nunca digas que quedó hecho antes.',
    '- Después de tomar_pedido, decile lo que devuelve: si quedó confirmado o si lo confirma alguien del equipo en un rato, el número y el link para seguirlo. Si paga por transferencia y hay alias, pasáselo.',
    '- Si en esta charla ya cargaste un pedido, no lo cargues de nuevo (un "gracias" no es otro pedido). Si quiere cambiar algo de un pedido ya hecho, pasá la charla a una persona.',
    '- Si pregunta cómo va su pedido, usá mis_pedidos.',
  ];
}

const CANALES = new Set(['whatsapp', 'instagram', 'facebook']);

/** ¿Lo confirma solo? Devuelve null si sí, o el motivo para dejarlo en Nuevo. */
/** Auditoría 14/10: más de esto de un producto con stock, por la tienda web, lo revisa una persona. */
export const MAX_WEB_POR_PRODUCTO = 10;

/** Auditoría 14/10: pedidos web confirmados solos por teléfono y por día (los siguientes los revisa una persona). */
export const MAX_WEB_CONFIRMADOS_DIA = 3;

export function motivoParaRevisar(w, cfg, { total, faltaStock = null, ahora = new Date(), webGrande = false, webRepetido = false }) {
  if (!cfg.confirmar_solos) return 'Lo confirma una persona (la confirmación automática está apagada)';
  if (faltaStock) return `Falta stock de ${faltaStock}`;
  // Auditoría 14/10: un pedido web (sin login ni pago) no se lleva solo el stock de golpe
  if (webGrande) return 'Pedido web grande sobre productos con stock: lo confirma una persona';
  if (webRepetido) return 'Varios pedidos web del mismo teléfono hoy: lo confirma una persona';
  if (cfg.tope != null && total > cfg.tope) return `Pasa el tope de ${textoPrecio(cfg.tope)} para confirmar solo`;
  if (!dentroDelHorario({ modo: 'dentro' }, horarioDelNegocio(w), ahora)) return 'Entró con el local cerrado';
  return null;
}

/**
 * Crea un pedido que tomó el agente (o la web): revisa que se pueda, aplica el
 * control y avisa al equipo. ctx: { ws, w, conv, contacto }.
 */
export async function crearPedidoDeAfuera(ctx, args, { tomadoPor = 'agente', origen = null } = {}) {
  const { ws, w, conv, contacto } = ctx;
  const cfg = configPedidos(w);
  if (!cfg.usar) return { ok: false, error: 'Este negocio no toma pedidos por acá.' };
  if (cfg.pausados) return { ok: false, error: 'pausados', nota: 'Hoy no estamos tomando pedidos nuevos: decíselo con amabilidad y, si quiere, que vuelva a escribir más tarde.' };
  const entrega = ['retiro', 'envio', 'mesa'].includes(args.entrega) ? args.entrega : 'retiro';
  if (!cfg.entrega[entrega]) return { ok: false, error: `No hacemos ${entrega === 'envio' ? 'envíos' : 'retiro en el local'}.` };
  const direccion = typeof args.direccion === 'string' ? args.direccion.trim().slice(0, 300) : '';
  if (entrega === 'envio' && direccion.length < 4) return { ok: false, error: 'Falta la dirección del envío: pedísela.' };
  // Etapa 4: con zonas de envío, cada una con su costo
  const zona = entrega === 'envio' && cfg.entrega.zonas.length ? zonaDe(cfg, args.zona) : null;
  if (entrega === 'envio' && cfg.entrega.zonas.length && !zona) return { ok: false, error: `Falta la zona del envío (${cfg.entrega.zonas.map((z) => z.nombre).join(', ')}): preguntale dónde es.` };
  const items = (Array.isArray(args.items) ? args.items : []).slice(0, 50).map((i) => ({ product_id: i?.producto_id ?? i?.product_id ?? null, variante_id: typeof i?.variante_id === 'string' && /^[0-9a-f-]{36}$/i.test(i.variante_id) ? i.variante_id : null, cantidad: Number(i?.cantidad), nota: typeof i?.aclaracion === 'string' ? i.aclaracion.slice(0, 300) : null, opciones: Array.isArray(i?.opciones) ? i.opciones.slice(0, 40) : undefined }));
  if (!items.length || items.some((i) => !i.product_id || !(i.cantidad > 0) || !Number.isInteger(i.cantidad) || i.cantidad > 1000)) return { ok: false, error: 'Faltan los productos (con el id de ver_catalogo) o una cantidad (un número entero).' };
  const r = await armarRenglones(ws, items, { soloActivos: true });
  if (r.error) return { ok: false, error: `${r.error}. Revisá con ver_catalogo.` };

  // Lo mismo en esta charla hace un rato: ya estaba (el agente no lo carga dos veces)
  if (conv?.id) {
    const { data: previo } = await supabase.from('pedidos').select('id, numero, estado, total, moneda, token, items:pedido_items(product_id, variante_id, cantidad, opciones)').eq('workspace_id', ws).eq('conversacion_id', conv.id).is('deleted_at', null).gte('created_at', new Date(Date.now() - 30 * 60_000).toISOString()).order('created_at', { ascending: false }).limit(1).maybeSingle();
    const firma = (xs) => xs.map((x) => `${x.product_id}:${x.variante_id ?? ''}:${Number(x.cantidad)}:${(x.opciones ?? []).map((o) => o.opcion).sort().join(',')}`).sort().join('|');
    if (previo && firma(previo.items ?? []) === firma(r.renglones)) {
      return { ok: true, ya_estaba: true, numero: previo.numero, estado: nombreEstado(previo.estado), total: textoPrecio(previo.total, previo.moneda), link: linkDelPedido(previo.token), nota: 'Este pedido ya estaba cargado: no se hizo otro.' };
    }
  }

  // Stock (si lo lleva): lo que falta no se confirma solo. CV-190: con variante, el de la variante
  const ids = [...new Set(r.renglones.filter((x) => !x.variante_id).map((x) => x.product_id))];
  const idsVar = [...new Set(r.renglones.map((x) => x.variante_id).filter(Boolean))];
  const [{ data: prods }, { data: vars }] = await Promise.all([
    ids.length ? supabase.from('products').select('id, name, stock').in('id', ids).eq('workspace_id', ws) : { data: [] },
    idsVar.length ? supabase.from('product_variantes').select('id, nombre, stock, product:products(name)').in('id', idsVar).eq('workspace_id', ws) : { data: [] },
  ]);
  const pedidoPor = new Map();
  for (const x of r.renglones) pedidoPor.set(x.variante_id ?? x.product_id, (pedidoPor.get(x.variante_id ?? x.product_id) ?? 0) + x.cantidad);
  const faltaProducto = (prods ?? []).find((p) => p.stock != null && Number(p.stock) < (pedidoPor.get(p.id) ?? 0));
  const faltaVariante = (vars ?? []).find((v) => v.stock != null && Number(v.stock) < (pedidoPor.get(v.id) ?? 0));
  const faltante = faltaProducto ?? (faltaVariante ? { name: `${faltaVariante.product?.name ?? ''} (${faltaVariante.nombre})`.trim() } : null);

  // CV-210: las promos automáticas (la tienda web o un pedido por el agente)
  const promo = await promosDelPedido(ws, r.renglones, { canal: canalDelPedido({ origen: origen ?? (CANALES.has(conv?.canal) ? conv.canal : 'otro'), entrega }) });
  const t = totales(r.renglones, { costo_envio: zona?.costo ?? cfg.entrega.costo_envio, descuento: promo.descuento, entrega });
  // Auditoría 14/10: por la web, mucho de un producto con stock (o más de la mitad de lo que queda) espera a una persona
  const stockDe = new Map([...(prods ?? []).map((p) => [p.id, p.stock]), ...(vars ?? []).map((v) => [v.id, v.stock])]);
  const webGrande = origen === 'web' && [...pedidoPor].some(([id, cant]) => stockDe.get(id) != null && (cant > MAX_WEB_POR_PRODUCTO || cant > Number(stockDe.get(id)) / 2));
  let motivo = motivoParaRevisar(w, cfg, { total: t.total, faltaStock: faltante?.name ?? null, webGrande });
  // Auditoría 14/10: muchos pedidos chicos seguidos desde el mismo teléfono tampoco se llevan el stock solos
  if (!motivo && origen === 'web' && !dentroDelLimite(`web-confirmados:${ws}:${claveDeTelefono(contacto?.phone) || 'sin-telefono'}`, MAX_WEB_CONFIRMADOS_DIA, 86_400_000)) {
    motivo = motivoParaRevisar(w, cfg, { total: t.total, webRepetido: true });
  }
  const estado = motivo ? 'nuevo' : 'confirmado';
  const paraCuando = typeof args.para_cuando === 'string' && !Number.isNaN(Date.parse(args.para_cuando)) ? new Date(args.para_cuando).toISOString() : null;
  const nombre = (typeof args.nombre === 'string' && args.nombre.trim()) || contacto?.name || null;
  const { data: p, error } = await supabase
    .from('pedidos')
    .insert({
      workspace_id: ws,
      contact_id: contacto?.id ?? conv?.contact_id ?? null,
      conversacion_id: conv?.id ?? null,
      cliente_nombre: nombre?.slice(0, 200) ?? null,
      cliente_telefono: normalizarTelefono(contacto?.phone ?? null),
      origen: origen ?? (CANALES.has(conv?.canal) ? conv.canal : 'otro'),
      tomado_por: tomadoPor,
      entrega,
      direccion: entrega === 'envio' ? direccion : null,
      zona_envio: zona?.nombre ?? null,
      para_cuando: paraCuando,
      pago_forma: ['efectivo', 'transferencia', 'tarjeta', 'otro'].includes(args.pago) && cfg.pagos[args.pago] ? args.pago : null,
      moneda: monedaPedidos(w),
      ...t,
      ...camposPromo(promo),
      ...marcasDeEstado(estado),
      revisar_motivo: motivo,
      // El agente se lo dice en la charla: no hace falta el aviso aparte
      avisos: estado === 'confirmado' && tomadoPor === 'agente' ? { confirmado: { at: new Date().toISOString(), enviado: 'texto', por: tomadoPor } } : {},
    })
    .select('id, numero, token, total, moneda')
    .single();
  if (error) throw new Error(`No se pudo cargar el pedido: ${error.message}`);
  const { error: e2 } = await supabase.from('pedido_items').insert(r.renglones.map((x) => ({ ...x, pedido_id: p.id, workspace_id: ws })));
  if (e2) {
    await supabase.from('pedidos').delete().eq('id', p.id);
    throw new Error(`No se pudo cargar el pedido: ${e2.message}`);
  }
  // CV-186: el cupón de la tienda, en la base y junto con su uso; si no vale, el pedido no queda
  if (args.cupon) {
    const c = await aplicarCupon(ws, p.id, args.cupon).catch(async (err) => {
      await supabase.from('pedidos').delete().eq('id', p.id);
      throw err;
    });
    if (!c.ok) {
      await supabase.from('pedidos').delete().eq('id', p.id);
      return { ok: false, error: c.error, motivo: c.motivo };
    }
    const { data: conCupon } = await supabase.from('pedidos').select('total').eq('id', p.id).single();
    p.total = conCupon?.total ?? p.total;
  }
  await sincronizarStock(w, { id: p.id, stock_descontado: false }, estado);
  // Desde la web, la confirmación le llega por WhatsApp (en la charla se la dice el agente)
  if (estado === 'confirmado' && tomadoPor !== 'agente') {
    const { data: completo } = await supabase.from('pedidos').select('id, numero, token, total, moneda, entrega, avisos, contact_id, cliente_nombre, cliente_telefono, contact:contacts(name, phone)').eq('id', p.id).single();
    await avisarEstado(w, completo, 'confirmado').catch((err) => console.warn('[pedidos] aviso al cliente:', err.message));
  }
  const quien = nombre || 'Un cliente';
  await avisar({
    workspaceId: ws,
    tipo: 'pedido',
    titulo: estado === 'nuevo' ? `Pedido #${p.numero} para confirmar` : `Pedido #${p.numero} confirmado`,
    cuerpo: `${quien} · ${textoPrecio(p.total, p.moneda)}${motivo ? ` · ${motivo}` : ''}`,
    link: `/crm/pedidos?pedido=${p.id}`,
  }).catch((err) => console.warn('[pedidos] aviso al equipo:', err.message));
  return {
    ok: true,
    numero: p.numero,
    estado: estado === 'confirmado' ? 'confirmado' : 'recibido, lo confirma alguien del equipo en un rato',
    total: textoPrecio(p.total, p.moneda),
    link: linkDelPedido(p.token),
    // CV-210: el agente puede contarle la promo que se aplicó
    ...(promo.detalle.length ? { promos_aplicadas: promo.detalle.map((x) => `${x.nombre}: -${textoPrecio(x.descuento, p.moneda)}`) } : {}),
    ...(args.pago === 'transferencia' && cfg.pagos.alias ? { alias_para_transferir: cfg.pagos.alias } : {}),
  };
}

/** Ejecuta una herramienta de pedidos del agente. */
export async function ejecutarPedidos(nombre, args, ctx) {
  const { ws, w } = ctx;
  const cfg = configPedidos(w);
  if (nombre === 'ver_catalogo') {
    let q = supabase.from('products').select('id, name, precio, moneda, stock, description, opciones, variantes_titulo, category:product_categories(name)').eq('workspace_id', ws).eq('active', true).is('deleted_at', null).order('name').limit(200);
    const { data, error } = await q;
    if (error) return { ok: false, error: error.message };
    const buscar = String(args?.buscar ?? '').trim().toLowerCase();
    const sinTilde = (t) => String(t ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    let lista = data ?? [];
    if (buscar) {
      // Sin el plural: "empanadas" encuentra "Empanada de carne"
      const palabras = sinTilde(buscar).split(/\s+/).filter((x) => x.length > 2).map((x) => (x.length > 4 ? x.replace(/(es|s)$/, '') : x));
      const coinciden = lista.filter((p) => palabras.some((x) => sinTilde(`${p.name} ${p.category?.name ?? ''} ${p.description ?? ''}`).includes(x)));
      if (coinciden.length) lista = coinciden;
    }
    // CV-190: las variantes de los que se muestran (una consulta)
    lista = await conVariantes(ws, lista.slice(0, 40), { soloActivas: true });
    return {
      ok: true,
      pausados: cfg.pausados || undefined,
      productos: lista.map((p) => ({
        id: p.id,
        nombre: p.name,
        precio: p.precio != null ? textoPrecio(p.precio, p.moneda) : 'a consultar (no se puede pedir por acá)',
        ...(p.category?.name ? { categoria: p.category.name } : {}),
        ...(p.stock != null && Number(p.stock) <= 0 && !p.variantes.length ? { sin_stock: true } : {}),
        ...(p.variantes.length
          ? {
              variantes: {
                que_se_elige: p.variantes_titulo || 'variante',
                opciones: p.variantes.map((v) => ({ id: v.id, nombre: v.nombre, precio: textoPrecio(v.precio ?? p.precio ?? 0, p.moneda), ...(v.stock != null && Number(v.stock) <= 0 ? { sin_stock: true } : {}) })),
              },
            }
          : {}),
        ...(p.opciones?.length
          ? { opciones: p.opciones.map((g) => ({ grupo: g.nombre, elegir: g.tipo === 'una' ? 'una' : g.max ? `hasta ${g.max}` : 'varias', obligatoria: g.obligatoria, opciones: g.opciones.map((o) => (o.precio ? `${o.nombre} (+${textoPrecio(o.precio, p.moneda)})` : o.nombre)) })) }
          : {}),
      })),
      entrega: {
        retiro: cfg.entrega.retiro,
        envio: cfg.entrega.envio,
        ...(cfg.entrega.envio ? (cfg.entrega.zonas.length ? { zonas: cfg.entrega.zonas.map((z) => ({ zona: z.nombre, costo: z.costo ? textoPrecio(z.costo) : 'gratis' })) } : { costo_envio: cfg.entrega.costo_envio ? textoPrecio(cfg.entrega.costo_envio) : 'gratis' }) : {}),
      },
      pagos: ['efectivo', 'transferencia', 'tarjeta', 'otro'].filter((f) => cfg.pagos[f]),
    };
  }
  if (nombre === 'tomar_pedido') return crearPedidoDeAfuera(ctx, args ?? {});
  if (nombre === 'mis_pedidos') {
    const contactId = ctx.contacto?.id ?? ctx.conv?.contact_id ?? null;
    if (!contactId && !ctx.conv?.id) return { ok: true, pedidos: [] };
    let q = supabase.from('pedidos').select('numero, estado, entrega, total, moneda, token, created_at, para_cuando').eq('workspace_id', ws).is('deleted_at', null);
    q = contactId ? q.eq('contact_id', contactId) : q.eq('conversacion_id', ctx.conv.id);
    const { data } = await q.order('created_at', { ascending: false }).limit(3);
    return {
      ok: true,
      pedidos: (data ?? []).map((p) => ({
        numero: p.numero,
        estado: p.estado === 'listo' ? (p.entrega === 'envio' ? 'listo, sale en un rato' : 'listo para retirar') : nombreEstado(p.estado).toLowerCase(),
        terminado: TERMINADOS.has(p.estado),
        total: textoPrecio(p.total, p.moneda),
        link: linkDelPedido(p.token),
      })),
    };
  }
  return { ok: false, error: 'herramienta desconocida' };
}
