// Acciones de Pipo con "Confirmar" (P3, Bloque 17 de la etapa 5).
//
// Pipo nunca hace nada solo: propone y la persona toca Confirmar. Estas
// herramientas NO escriben en la base: revisan que la acción se pueda hacer
// (permisos del rol, que el contacto y la oportunidad sean de la empresa y los
// vea, que el horario esté libre y no sea feriado) y devuelven una
// "propuesta" con los datos listos para la pantalla. La tarjeta los muestra
// editables y, al confirmar, la app los manda a la MISMA ruta que usa la
// pantalla de siempre (tareas, notas, oportunidades, agenda, turnos,
// reservas, contactos). Así cada acción tiene exactamente los permisos del
// rol, y si la IA falla a mitad de camino no queda nada creado (AU-16).
//
// Cada acción pide su sección en "editar" (y nunca a solo lectura); se ofrece
// solo a quien la puede hacer y se vuelve a revisar al ejecutarla, aunque el
// modelo la pida sin que se la ofrezcan.
import { formateador, instanteLocal } from '../lib/hora.js';
import { randomUUID } from 'node:crypto';
import { supabase } from '../db.js';
import { herramienta } from './ia.js';
import { puedeVerFila, soloLoSuyo } from './permisos.js';
import { rubrosDe } from './pipo-rubro.js';
import { servicioPorNombreConDudas } from './bot-agenda.js';
import { horariosConMesa } from './salon.js';
import { cerradoEl, configTurnos, diaLocal, esClase, horariosLibres, horaLocal } from './turnos.js';
import { contactoConTelefono } from './telefono.js';
import { configPedidos, elegirOpciones, estadosPara, IDS_ESTADOS, nombreEstado, totales, zonaDe } from './pedidos.js';
import { nombreConVariante } from './variantes.js';
import { textoPrecio } from '../lib/monedas.js';
const cuandoLindo = formateador('es-AR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hour12: false });
export const enPalabras = (iso) => cuandoLindo.format(new Date(iso));

/** "2026-09-26T10:00" (hora de la empresa) → Date. Sin hora, a las 10. */
export function fechaLocal(v) {
  if (!v) return null;
  const t = String(v).trim();
  if (/[zZ]|[+-]\d\d:?\d\d$/.test(t)) {
    const d = new Date(t);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{1,2}):(\d{2}))?/.exec(t);
  if (!m) return null;
  const d = instanteLocal(m[1], m[2] ? Number(m[2]) * 60 + Number(m[3]) : 600);
  return Number.isNaN(d.getTime()) ? null : d;
}

const sinAcentos = (t) =>
  String(t ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim();

/** Qué acciones hay y qué sección piden. */
export const ACCIONES = {
  proponer_tarea: { seccion: 'tareas' },
  proponer_nota: { seccion: 'contactos' },
  proponer_etapa: { seccion: 'embudo' },
  proponer_proximo_paso: { seccion: 'embudo' },
  proponer_cita: { seccion: 'agenda' },
  proponer_turno: { seccion: 'turnos' },
  proponer_contacto: { seccion: 'contactos' },
  proponer_respuesta: { seccion: 'charlas' },
  // CV-170
  proponer_pedido: { seccion: 'proyectos' },
  proponer_estado_pedido: { seccion: 'proyectos' },
};
export const NOMBRES_ACCIONES = new Set(Object.keys(ACCIONES));

const edita = (accesos, s) => !accesos || accesos[s] === 'editar';

/**
 * ¿Esta persona puede esta acción? ctx: { user, accesos, perfil, conv }.
 * Solo lectura no puede ninguna; cada una pide su sección en "editar" y lo que
 * la empresa usa (embudo, citas, turnos).
 */
export function accionPermitida(nombre, { user, accesos, perfil, conv = null }) {
  const a = ACCIONES[nombre];
  if (!a || user?.role === 'viewer') return false;
  if (!edita(accesos, a.seccion)) return false;
  const r = rubrosDe(perfil);
  if (nombre === 'proponer_etapa' || nombre === 'proponer_proximo_paso') return !!(r.ventas || r.inmobiliaria) && (perfil?.embudo?.etapas?.length ?? 0) > 0;
  if (nombre === 'proponer_cita') return !!perfil?.bot?.cita;
  if (nombre === 'proponer_turno') return r.turnos;
  if (nombre === 'proponer_respuesta') return !!conv;
  if (nombre === 'proponer_pedido' || nombre === 'proponer_estado_pedido') return !!(perfil?.pedidos && r.ventas);
  return true;
}

/** Las herramientas de acciones que se le ofrecen al modelo. */
export function herramientasDeAcciones(ctx) {
  const { perfil } = ctx;
  const r = rubrosDe(perfil);
  const cita = perfil?.bot?.cita === 'visita' ? 'visita' : 'reunión';
  const turno = r.tipo === 'gastronomia' ? 'reserva de mesa' : r.tipo === 'clases' ? 'lugar en una clase' : 'turno';
  const oportunidad = (perfil?.textos?.oportunidad || 'oportunidad').toLowerCase();
  const contacto = (perfil?.textos?.contacto || 'contacto').toLowerCase();
  const fecha = { type: 'string', description: 'Cuándo, en la hora del negocio, formato AAAA-MM-DDTHH:MM.' };
  const defs = {
    proponer_tarea: herramienta('proponer_tarea', 'Propone una tarea para la persona. NO la crea: la persona la revisa y toca Confirmar. Usala solo si te la pide.', {
      titulo: { type: 'string', description: 'Qué hay que hacer, en infinitivo. Ej: Llamar a Sofía por la propuesta' },
      fecha_hora: { ...fecha, description: `${fecha.description} Si no dice hora, 10:00.` },
      contacto_id: { type: 'string', description: `Id del ${contacto} si se sabe (de buscar_contacto o del contexto).` },
    }, ['titulo']),
    proponer_nota: herramienta('proponer_nota', `Propone una nota interna en un ${contacto}. NO la guarda: la persona toca Confirmar. Usala solo si te lo pide.`, {
      texto: { type: 'string' },
      contacto_id: { type: 'string' },
    }, ['texto']),
    proponer_etapa: herramienta('proponer_etapa', `Propone mover una ${oportunidad} a otra etapa del embudo. NO la mueve: la persona toca Confirmar.`, {
      etapa: { type: 'string', description: `Nombre de la etapa (${(perfil?.embudo?.etapas ?? []).map((e) => e.nombre).join(', ')})` },
      oportunidad_id: { type: 'string', description: `Id de la ${oportunidad}, si se sabe (del contexto o de buscar_contacto).` },
      contacto_id: { type: 'string', description: `Id del ${contacto}, si no se sabe la ${oportunidad}.` },
      motivo: { type: 'string', description: 'Solo si se descarta o se pierde: por qué.' },
    }, ['etapa']),
    proponer_proximo_paso: herramienta('proponer_proximo_paso', `Propone el próximo paso de una ${oportunidad}. NO lo guarda: la persona toca Confirmar.`, {
      texto: { type: 'string', description: 'La próxima acción, en infinitivo. Ej: Mandarle las opciones que pidió' },
      fecha_hora: fecha,
      oportunidad_id: { type: 'string' },
      contacto_id: { type: 'string' },
    }, ['texto']),
    proponer_cita: herramienta('proponer_cita', `Propone agendar una ${cita} con un ${contacto}. NO la agenda: revisa feriados y lo ocupado, y la persona toca Confirmar.`, {
      fecha_hora: fecha,
      duracion_minutos: { type: 'integer', description: 'Cuánto dura (si no dice, 30).' },
      titulo: { type: 'string' },
      contacto_id: { type: 'string' },
    }, ['fecha_hora']),
    proponer_turno: herramienta(
      'proponer_turno',
      `Propone un ${turno} para un ${contacto}. NO lo saca: revisa que el horario esté libre (y no sea feriado) y la persona toca Confirmar. Si no está libre, te dice qué horarios hay.`,
      r.tipo === 'gastronomia'
        ? { fecha_hora: fecha, personas: { type: 'integer', description: 'Cuántas personas son' }, contacto_id: { type: 'string' }, nombre: { type: 'string', description: 'A nombre de quién, si no hay contacto' } }
        : { servicio: { type: 'string', description: r.tipo === 'clases' ? 'Nombre de la clase' : 'Nombre del servicio' }, fecha_hora: fecha, contacto_id: { type: 'string' }, nombre: { type: 'string', description: 'Nombre de la persona, si no hay contacto' } },
      r.tipo === 'gastronomia' ? ['fecha_hora', 'personas'] : ['servicio', 'fecha_hora'],
    ),
    proponer_contacto: herramienta('proponer_contacto', `Propone cargar un ${contacto} nuevo. NO lo crea: revisa que no exista y la persona toca Confirmar.`, {
      nombre: { type: 'string' },
      telefono: { type: 'string' },
      email: { type: 'string' },
      empresa: { type: 'string', description: 'Negocio o empresa, si lo dijo' },
    }, ['nombre']),
    proponer_respuesta: herramienta(
      'proponer_respuesta',
      `Deja lista una respuesta para ${ctx.conv?.canal === 'email' ? 'el mail abierto' : 'la charla abierta'}. NO la manda: la persona la pasa al cuadro para escribir, la revisa y la manda ella.`,
      { texto: { type: 'string', description: 'El mensaje, listo para mandar, sin comillas' } },
      ['texto'],
    ),
    proponer_pedido: herramienta(
      'proponer_pedido',
      `Propone cargar un pedido. NO lo carga: busca los productos en el catálogo, calcula el total y la persona toca Confirmar.${ctx.conv ? ' Si lo armás desde la charla abierta, usá lo que pidió el cliente ahí.' : ''}`,
      {
        productos: {
          type: 'array',
          description: 'Lo que lleva',
          items: {
            type: 'object',
            properties: {
              nombre: { type: 'string', description: 'Nombre del producto como está en el catálogo (o parecido)' },
              cantidad: { type: 'integer' },
              variante: { type: 'string', description: 'Si el producto tiene variantes (talle, tamaño, color): cuál' },
              aclaracion: { type: 'string' },
              opciones: { type: 'array', description: 'Si el producto tiene opciones (tamaño, gustos): lo elegido', items: { type: 'object', properties: { grupo: { type: 'string' }, opcion: { type: 'string' } }, required: ['grupo', 'opcion'] } },
            },
            required: ['nombre', 'cantidad'],
          },
        },
        contacto_id: { type: 'string', description: `Id del ${contacto}, si se sabe` },
        nombre: { type: 'string', description: 'A nombre de quién, si no hay contacto' },
        telefono: { type: 'string' },
        entrega: { type: 'string', enum: ['retiro', 'envio', 'mesa'] },
        direccion: { type: 'string', description: 'Si es envío' },
        zona: { type: 'string', description: 'Si es envío y el negocio tiene zonas: cuál' },
        pago: { type: 'string', enum: ['efectivo', 'transferencia', 'tarjeta', 'otro'] },
        para_cuando: { ...fecha, description: `${fecha.description} Solo si lo quiere para una hora.` },
      },
      ['productos'],
    ),
    proponer_estado_pedido: herramienta('proponer_estado_pedido', 'Propone pasar un pedido a otro estado (confirmado, en preparación, listo, en camino, entregado o cancelado). NO lo mueve: la persona toca Confirmar y al cliente le llega su aviso.', {
      numero: { type: 'integer', description: 'Número del pedido (#)' },
      estado: { type: 'string', enum: ['confirmado', 'preparando', 'listo', 'en_camino', 'entregado', 'cancelado'] },
      motivo: { type: 'string', description: 'Solo si se cancela' },
    }, ['numero', 'estado']),
  };
  return Object.keys(defs).filter((n) => accionPermitida(n, ctx)).map((n) => defs[n]);
}

// ─── Qué contacto y qué oportunidad ────────────────────────────────────────

async function contactoDe(ctx, id) {
  const cid = id || ctx.contactoCtx;
  if (!cid || ctx.accesos?.contactos === 'no') return null;
  const { data } = await supabase.from('contacts').select('id, name, email, phone').eq('id', cid).eq('workspace_id', ctx.ws).is('deleted_at', null).maybeSingle();
  return data ?? null;
}

/** La oportunidad pedida, o la abierta del contacto; solo si la persona la ve. */
async function oportunidadDe(ctx, { oportunidad_id, contacto_id }) {
  let lead = null;
  const id = oportunidad_id || ctx.leadCtx;
  const campos = 'id, title, stage, contact_id, assigned_to, proxima_accion, proxima_accion_at, cerrada_at';
  if (id) {
    const { data } = await supabase.from('leads').select(campos).eq('id', id).eq('workspace_id', ctx.ws).is('deleted_at', null).maybeSingle();
    lead = data;
  }
  const cid = contacto_id || ctx.contactoCtx;
  if (!lead && cid) {
    const { data } = await supabase.from('leads').select(campos).eq('workspace_id', ctx.ws).eq('contact_id', cid).is('deleted_at', null).is('cerrada_at', null).order('created_at', { ascending: false }).limit(1).maybeSingle();
    lead = data;
  }
  if (!lead || !(await puedeVerFila(ctx.user, lead.assigned_to))) return null;
  return lead;
}

function etapaPorNombre(perfil, pedido) {
  const t = sinAcentos(pedido);
  const etapas = perfil.embudo.etapas;
  return etapas.find((e) => e.id === pedido) ?? etapas.find((e) => sinAcentos(e.nombre) === t) ?? etapas.find((e) => sinAcentos(e.nombre).includes(t) || t.includes(sinAcentos(e.nombre))) ?? null;
}

const propuesta = (tipo, resumen, datos, extra = {}) => ({ ok: true, propuesta: { id: randomUUID(), tipo, resumen, datos, extra } });
const error = (e) => ({ ok: false, error: e });

// ─── Cada acción ──────────────────────────────────────────────────────────

async function tarea(ctx, a) {
  const titulo = String(a.titulo ?? '').trim().slice(0, 300);
  if (!titulo) return error('Falta qué hay que hacer.');
  const c = await contactoDe(ctx, a.contacto_id);
  const cuando = fechaLocal(a.fecha_hora);
  const lead = ctx.accesos?.embudo === 'no' ? null : ctx.leadCtx ? await oportunidadDe(ctx, {}) : null;
  return propuesta(
    'tarea',
    `Anotar la tarea "${titulo}"${cuando ? ` para el ${enPalabras(cuando)}` : ''}`,
    { title: titulo, due_date: cuando?.toISOString() ?? null, contact_id: c?.id ?? null, lead_id: lead?.id ?? null, assigned_to: ctx.user.memberId ?? null, status: 'pendiente', priority: 'media' },
    { contacto: c?.name ?? null },
  );
}

async function nota(ctx, a) {
  const texto = String(a.texto ?? '').trim().slice(0, 5000);
  if (!texto) return error('Falta el texto de la nota.');
  const c = await contactoDe(ctx, a.contacto_id);
  if (!c) return error('No encontré ese contacto: buscalo primero con buscar_contacto.');
  return propuesta('nota', `Guardar una nota en ${c.name}`, { texto, contact_id: c.id }, { contacto: c.name });
}

async function etapa(ctx, a) {
  const lead = await oportunidadDe(ctx, a);
  const nombre = (ctx.perfil.textos.oportunidad || 'oportunidad').toLowerCase();
  if (!lead) return error(`No encontré esa ${nombre} (o no la podés ver). Buscá el contacto primero.`);
  const destino = etapaPorNombre(ctx.perfil, String(a.etapa ?? ''));
  const etapas = ctx.perfil.embudo.etapas.map((e) => ({ id: e.id, nombre: e.nombre, tipo: e.tipo }));
  if (!destino) return error(`Esa etapa no está en el embudo. Las etapas son: ${etapas.map((e) => e.nombre).join(', ')}.`);
  const actual = ctx.perfil.embudo.etapas.find((e) => e.id === lead.stage);
  if (destino.id === lead.stage) return error(`Ya está en ${destino.nombre}.`);
  const datos = { stage: destino.id, ...(destino.tipo === 'perdida' ? { motivo_descarte: String(a.motivo ?? '').trim().slice(0, 300) } : {}) };
  return propuesta('etapa', `Mover "${lead.title}" de ${actual?.nombre ?? lead.stage} a ${destino.nombre}`, datos, { oportunidad_id: lead.id, oportunidad: lead.title, de: actual?.nombre ?? lead.stage, etapas });
}

async function proximoPaso(ctx, a) {
  const lead = await oportunidadDe(ctx, a);
  const nombre = (ctx.perfil.textos.oportunidad || 'oportunidad').toLowerCase();
  if (!lead) return error(`No encontré esa ${nombre} (o no la podés ver). Buscá el contacto primero.`);
  const texto = String(a.texto ?? '').trim().slice(0, 200);
  if (!texto) return error('Falta cuál es el próximo paso.');
  const cuando = fechaLocal(a.fecha_hora);
  return propuesta(
    'proximo_paso',
    `Poner como próximo paso de "${lead.title}": ${texto}${cuando ? ` (${enPalabras(cuando)})` : ''}`,
    { proxima_accion: texto, proxima_accion_at: cuando?.toISOString() ?? null },
    { oportunidad_id: lead.id, oportunidad: lead.title, antes: lead.proxima_accion ?? null },
  );
}

async function cita(ctx, a) {
  const inicio = fechaLocal(a.fecha_hora);
  if (!inicio) return error('Falta cuándo (día y hora).');
  if (inicio.getTime() < Date.now()) return error('Ese horario ya pasó: proponé otro.');
  const nombreCita = ctx.perfil.bot.cita === 'visita' ? 'visita' : 'reunión';
  const cerrado = cerradoEl(configTurnos(ctx.w), diaLocal(inicio));
  if (cerrado) return error(`Ese día no se trabaja (${cerrado.motivo}). Proponé otro día.`);
  const minutos = Math.min(480, Math.max(15, Number(a.duracion_minutos) || 30));
  const fin = new Date(inicio.getTime() + minutos * 60_000);
  const { data: pisa } = await supabase
    .from('reuniones')
    .select('titulo, inicio')
    .eq('workspace_id', ctx.ws)
    .neq('estado', 'cancelada')
    .is('deleted_at', null)
    .lt('inicio', fin.toISOString())
    .gt('fin', inicio.toISOString())
    .limit(1);
  // Con "solo lo suyo" no se dice el título: puede ser la reunión de otro vendedor con su cliente
  if (pisa?.length) return error(`A esa hora ya hay otra ${nombreCita}${(await soloLoSuyo(ctx.user)) ? '' : ` ("${pisa[0].titulo}")`}. Proponé otro horario.`);
  const c = await contactoDe(ctx, a.contacto_id);
  const lead = ctx.accesos?.embudo === 'no' ? null : await oportunidadDe(ctx, { contacto_id: c?.id });
  const titulo = String(a.titulo ?? '').trim().slice(0, 200) || `${nombreCita.charAt(0).toUpperCase()}${nombreCita.slice(1)}${c ? ` con ${c.name}` : ''}`;
  return propuesta(
    'cita',
    `Agendar "${titulo}" el ${enPalabras(inicio)}`,
    { titulo, inicio: inicio.toISOString(), fin: fin.toISOString(), contact_id: c?.id ?? null, lead_id: lead?.id ?? null, origen: ctx.conv ? 'charla' : lead ? 'oportunidad' : 'manual' },
    { contacto: c?.name ?? null, cita: nombreCita, minutos },
  );
}

async function turno(ctx, a) {
  const r = rubrosDe(ctx.perfil);
  const inicio = fechaLocal(a.fecha_hora);
  if (!inicio) return error('Falta cuándo (día y hora).');
  if (inicio.getTime() < Date.now()) return error('Ese horario ya pasó: proponé otro.');
  const cfg = configTurnos(ctx.w);
  const dia = diaLocal(inicio);
  const cerrado = cerradoEl(cfg, dia);
  if (cerrado) return error(`Ese día está cerrado (${cerrado.motivo}). Proponé otro día.`);
  const c = await contactoDe(ctx, a.contacto_id);
  const nombre = c ? null : String(a.nombre ?? '').trim().slice(0, 120) || null;
  if (!c && !nombre) return error('Falta para quién es: buscá el contacto o preguntá el nombre.');
  if (r.tipo === 'gastronomia') {
    const personas = Math.max(1, Math.min(50, Number(a.personas) || 2));
    const libres = await horariosConMesa({ ws: ctx.ws, cfg, dia, personas });
    if (!libres.some((h) => h.inicio === inicio.toISOString())) {
      return error(libres.length ? `A esa hora no hay mesa para ${personas}. Ese día hay lugar a las ${libres.slice(0, 6).map((h) => h.hora).join(', ')}.` : `Ese día no hay mesa para ${personas}. Proponé otro día.`);
    }
    return propuesta(
      'reserva',
      `Reservar una mesa para ${personas} el ${enPalabras(inicio)}${c ? ` a nombre de ${c.name}` : nombre ? ` a nombre de ${nombre}` : ''}`,
      { inicio: inicio.toISOString(), personas, contacto_id: c?.id ?? null, ...(nombre ? { nombre } : {}) },
      { contacto: c?.name ?? nombre, libres: libres.slice(0, 12).map((h) => ({ inicio: h.inicio, texto: h.hora })) },
    );
  }
  const elegido = await servicioPorNombreConDudas(ctx.ws, String(a.servicio ?? ''));
  if (elegido.varios?.length) return error(`Hay más de uno con ese nombre: ${elegido.varios.map((x) => x.name).join(' o ')}. Preguntá cuál.`);
  const servicio = elegido.uno;
  if (!servicio) return error('No encontré ese servicio (o no tiene turno online). Preguntá cuál.');
  const libres = await horariosLibres({ ws: ctx.ws, cfg, servicio, dia });
  if (!libres.some((h) => h.inicio === inicio.toISOString())) {
    return error(libres.length ? `A esa hora no hay lugar en ${servicio.name}. Ese día queda lugar a las ${libres.slice(0, 6).map((h) => horaLocal(new Date(h.inicio))).join(', ')}.` : `Ese día no queda lugar en ${servicio.name}. Proponé otro día.`);
  }
  const clase = esClase(servicio);
  return propuesta(
    clase ? 'clase' : 'turno',
    `${clase ? 'Anotar' : 'Dar un turno'}${c ? ` a ${c.name}` : nombre ? ` a ${nombre}` : ''} ${clase ? 'en' : 'de'} ${servicio.name} el ${enPalabras(inicio)}`,
    { servicio_id: servicio.id, inicio: inicio.toISOString(), contacto_id: c?.id ?? null, ...(nombre ? { nombre } : {}) },
    { contacto: c?.name ?? nombre, servicio: servicio.name, libres: libres.slice(0, 12).map((h) => ({ inicio: h.inicio, texto: horaLocal(new Date(h.inicio)) })) },
  );
}

async function contacto(ctx, a) {
  const nombre = String(a.nombre ?? '').trim().slice(0, 200);
  if (!nombre) return error('Falta el nombre.');
  const telefono = String(a.telefono ?? '').trim().slice(0, 40) || null;
  const email = String(a.email ?? '').trim().toLowerCase().slice(0, 200) || null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return error('Ese mail no parece válido: preguntalo de nuevo.');
  if (telefono) {
    const ya = await contactoConTelefono(ctx.ws, telefono, 'id, name', { conDichos: true });
    if (ya) return error(`Ya existe un contacto con ese teléfono: ${ya.name} (id ${ya.id}). No hace falta cargarlo.`);
  }
  if (email) {
    const { data: ya } = await supabase.from('contacts').select('id, name').eq('workspace_id', ctx.ws).is('deleted_at', null).ilike('email', email).limit(1).maybeSingle();
    if (ya) return error(`Ya existe un contacto con ese mail: ${ya.name} (id ${ya.id}). No hace falta cargarlo.`);
  }
  const empresa = String(a.empresa ?? '').trim().slice(0, 200) || null;
  return propuesta('contacto', `Cargar a ${nombre} como ${(ctx.perfil.textos.contacto || 'contacto').toLowerCase()}`, { name: nombre, phone: telefono, email, company: empresa, source: 'directo' });
}

async function respuesta(ctx, a) {
  const texto = String(a.texto ?? '').trim().slice(0, 4000);
  if (!texto) return error('Falta el texto.');
  return propuesta('respuesta', ctx.conv?.canal === 'email' ? 'Respuesta para el mail' : 'Respuesta para la charla', { texto }, { conversacion_id: ctx.conv.id, canal: ctx.conv.canal });
}

// ─── Pedidos (CV-170) ───────────────────────────────────────────────────────

const parecido = (a, b) => {
  const x = sinAcentos(a);
  const y = sinAcentos(b);
  return x === y || x.includes(y) || y.includes(x) || y.split(/\s+/).filter((p) => p.length > 3).every((p) => x.includes(p.replace(/(es|s)$/, '')));
};

async function pedido(ctx, a) {
  const cfg = configPedidos(ctx.w);
  const pedidos = Array.isArray(a.productos) ? a.productos.slice(0, 40) : [];
  if (!pedidos.length) return error('Faltan los productos: preguntá qué lleva.');
  const { data: catalogo } = await supabase.from('products').select('id, name, precio, moneda, opciones, variantes_titulo').eq('workspace_id', ctx.ws).eq('active', true).is('deleted_at', null).limit(500);
  const items = [];
  for (const x of pedidos) {
    const cantidad = Number(x.cantidad);
    if (!(cantidad > 0) || !Number.isInteger(cantidad) || cantidad > 1000) return error(`Falta la cantidad de ${x.nombre} (un número entero).`);
    const opciones = (catalogo ?? []).filter((p) => parecido(p.name, x.nombre ?? ''));
    const exacto = opciones.find((p) => sinAcentos(p.name) === sinAcentos(x.nombre ?? ''));
    const p = exacto ?? (opciones.length === 1 ? opciones[0] : null);
    if (!p) return error(opciones.length ? `"${x.nombre}" puede ser ${opciones.slice(0, 4).map((o) => o.name).join(' o ')}: preguntá cuál.` : `No encontré "${x.nombre}" en el catálogo. Preguntá qué producto es o usá buscar_productos.`);
    // CV-190: con variantes (talle, tamaño), se elige cuál; su precio manda
    const { data: variantes } = await supabase.from('product_variantes').select('id, nombre, precio').eq('workspace_id', ctx.ws).eq('product_id', p.id).is('deleted_at', null).eq('activa', true).order('orden').limit(100);
    const v = (variantes ?? []).find((y) => sinAcentos(y.nombre) === sinAcentos(x.variante ?? '')) ?? null;
    if (variantes?.length && !v) return error(`"${p.name}" se elige por ${(p.variantes_titulo || 'variante').toLowerCase()}: ${variantes.map((y) => y.nombre).join(', ')}. Preguntá cuál.`);
    const base = v?.precio != null ? Number(v.precio) : p.precio;
    if (base == null) return error(`"${p.name}" no tiene precio en el catálogo: decile que lo cargue a mano desde Pedidos.`);
    // Etapa 4: las opciones (tamaño, gustos) suman al precio; si falta una obligatoria, se pregunta
    const elegidas = p.opciones?.length || x.opciones?.length ? elegirOpciones(p, x.opciones) : { opciones: [], extra: 0 };
    if (elegidas.error) return error(`${elegidas.error}. Preguntá cuál.`);
    items.push({ product_id: p.id, variante_id: v?.id ?? null, nombre: v ? nombreConVariante(p.name, v.nombre) : p.name, cantidad, precio: Number(base) + elegidas.extra, opciones: elegidas.opciones.map(({ grupo, opcion }) => ({ grupo, opcion })), nota: typeof x.aclaracion === 'string' && x.aclaracion.trim() ? x.aclaracion.trim().slice(0, 300) : null });
  }
  const entrega = ['retiro', 'envio', 'mesa'].includes(a.entrega) ? a.entrega : cfg.entrega.retiro ? 'retiro' : cfg.entrega.envio ? 'envio' : 'mesa';
  const direccion = String(a.direccion ?? '').trim().slice(0, 300) || null;
  if (entrega === 'envio' && !direccion) return error('Es un envío: falta la dirección.');
  // Etapa 4: con zonas de envío, el costo es el de la zona
  const zona = entrega === 'envio' && cfg.entrega.zonas.length ? zonaDe(cfg, a.zona) : null;
  if (entrega === 'envio' && cfg.entrega.zonas.length && !zona) return error(`Es un envío: falta la zona (${cfg.entrega.zonas.map((z) => z.nombre).join(', ')}).`);
  const c = await contactoDe(ctx, a.contacto_id ?? (ctx.conv?.contact_id || null));
  const nombre = c ? null : String(a.nombre ?? '').trim().slice(0, 200) || null;
  const t = totales(items, { costo_envio: zona?.costo ?? cfg.entrega.costo_envio, entrega });
  const cuando = fechaLocal(a.para_cuando);
  const moneda = (catalogo ?? [])[0]?.moneda ?? 'ARS';
  return propuesta(
    'pedido',
    `Cargar el pedido${c ? ` de ${c.name}` : nombre ? ` de ${nombre}` : ''}: ${items.map((i) => `${i.cantidad} × ${i.nombre}`).join(', ')} (${textoPrecio(t.total, moneda)})`,
    {
      contact_id: c?.id ?? null,
      conversacion_id: ctx.conv?.canal && ctx.conv.canal !== 'email' ? ctx.conv.id : null,
      cliente_nombre: nombre,
      cliente_telefono: c ? null : String(a.telefono ?? '').trim().slice(0, 40) || null,
      origen: ctx.conv?.canal && ['whatsapp', 'instagram', 'facebook'].includes(ctx.conv.canal) ? ctx.conv.canal : 'mostrador',
      entrega,
      direccion: entrega === 'envio' ? direccion : null,
      ...(zona ? { zona_envio: zona.nombre } : {}),
      costo_envio: t.costo_envio,
      pago_forma: ['efectivo', 'transferencia', 'tarjeta', 'otro'].includes(a.pago) ? a.pago : null,
      para_cuando: cuando?.toISOString() ?? null,
      items: items.map(({ product_id, variante_id, nombre: n, cantidad, precio, nota: aclaracion, opciones }) => ({ product_id, ...(variante_id ? { variante_id } : {}), nombre: n, cantidad, precio, nota: aclaracion, ...(opciones.length ? { opciones } : {}) })),
    },
    { contacto: c?.name ?? nombre, total: t.total, moneda, conversacion_id: ctx.conv?.id ?? null },
  );
}

async function estadoPedido(ctx, a) {
  const numero = Number(a.numero);
  if (!Number.isInteger(numero) || numero < 1) return error('Falta el número del pedido.');
  const { data: p } = await supabase.from('pedidos').select('id, numero, estado, entrega, cliente_nombre, contact:contacts(name)').eq('workspace_id', ctx.ws).eq('numero', numero).is('deleted_at', null).maybeSingle();
  if (!p) return error(`No encontré el pedido #${numero}.`);
  if (!IDS_ESTADOS.includes(a.estado)) return error('Ese estado no existe.');
  if (!estadosPara(p.entrega).some((e) => e.id === a.estado)) return error('Solo los envíos pasan por "En camino".');
  if (p.estado === a.estado) return error(`El pedido #${numero} ya está ${nombreEstado(a.estado).toLowerCase()}.`);
  const quien = p.contact?.name || p.cliente_nombre;
  return propuesta('estado_pedido', `Pasar el pedido #${numero}${quien ? ` de ${quien}` : ''} a ${nombreEstado(a.estado)}`, { estado: a.estado, motivo: a.estado === 'cancelado' ? String(a.motivo ?? '').trim().slice(0, 300) || null : null }, { pedido_id: p.id, numero, de: nombreEstado(p.estado), a: nombreEstado(a.estado) });
}

const PROPONER = {
  proponer_tarea: tarea,
  proponer_nota: nota,
  proponer_etapa: etapa,
  proponer_proximo_paso: proximoPaso,
  proponer_cita: cita,
  proponer_turno: turno,
  proponer_contacto: contacto,
  proponer_respuesta: respuesta,
  proponer_pedido: pedido,
  proponer_estado_pedido: estadoPedido,
};

/**
 * Arma la propuesta (sin escribir nada). null si no es una acción. Si la
 * persona no la puede hacer, no se arma aunque el modelo la pida.
 */
export async function proponerAccion(nombre, args, ctx) {
  if (!NOMBRES_ACCIONES.has(nombre)) return null;
  if (!accionPermitida(nombre, ctx)) return error('Sin permiso: tu rol no puede hacer eso (o tu empresa no lo usa). No lo propongas: decile que eso lo hace quien administra.');
  return PROPONER[nombre](ctx, args ?? {});
}
