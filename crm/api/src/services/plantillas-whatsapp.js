// Plantillas de WhatsApp: las prearmadas de cada rubro, su estado en Meta y
// el pedido de una nueva. Una plantilla es un mensaje aprobado por Meta: hace
// falta para escribirle primero a alguien o después de 24 h sin respuesta.
//
// Cada WhatsApp conectado tiene sus plantillas (su cuenta de WhatsApp
// Business): se piden y se listan por la capa de canales, sea el proveedor
// que sea. Sin decir cuál, se usa el WhatsApp principal de la empresa.
import { PAGINAS_URL } from '../config.js';
import { supabase } from '../db.js';
import { crearPlantillaEn, cuentasDe, plantillasDe, whatsappPrincipal } from '../canales/index.js';
import { perfilDe } from './plantillas.js';
import { anotarPlantillas, estadoDe, revisarPlantillasDe } from './plantillas-estado.js';

/**
 * Catálogo. `rubros`: ventas | inmobiliaria | turnos (o todos). `tipos` (CV-67,
 * solo turnos): para qué tipo de negocio sirve (servicios, clases,
 * gastronomia); sin `tipos`, para todos. `funcion` (13/10): la plantilla va
 * con lo que la empresa tiene prendido (pedidos, fidelidad), sea del rubro que
 * sea, en lugar de ir por el rubro. Formato
 * posicional ({{1}}…) con un ejemplo por variable. Los nombres de
 * recordatorio_turno y recordatorio_reunion ya los usa el CRM al mandar.
 */
export const CATALOGO = [
  {
    nombre: 'recordatorio_turno',
    titulo: 'Recordatorio de turno',
    para_que: 'Sale sola antes de cada turno (Configuración → Turnos). Baja las ausencias.',
    categoria: 'UTILITY',
    rubros: ['turnos'],
    tipos: ['servicios', 'clases'],
    texto: 'Hola {{1}}, te recordamos tu turno de {{2}} el {{3}} en {{4}}. Si no podés venir, cancelalo desde este link: {{5}} ¡Te esperamos!',
    variables: ['nombre del cliente', 'servicio', 'día y hora', 'negocio', 'link para cancelar'],
    ejemplos: ['Sofía', 'corte de pelo', 'martes 14 a las 10:00', 'Estudio Sol', `${PAGINAS_URL}/turno/abc123`],
  },
  // Bloque 17 bis (AU-45): el recordatorio de un turno que todavía falta confirmar, sin "¡Te esperamos!"
  {
    nombre: 'recordatorio_turno_pendiente',
    titulo: 'Recordatorio de turno para confirmar',
    para_que: 'Sale sola antes de un turno que todavía está para confirmar, pasadas las 24 horas de su último mensaje. No dice que está confirmado.',
    categoria: 'UTILITY',
    rubros: ['turnos'],
    tipos: ['servicios', 'clases'],
    texto: 'Hola {{1}}, te recordamos que pediste un turno de {{2}} para el {{3}} en {{4}}. Todavía falta que te lo confirmemos: te avisamos por acá. Si ya no lo necesitás, cancelalo desde este link: {{5}} Gracias.',
    variables: ['nombre del cliente', 'servicio', 'día y hora', 'negocio', 'link para cancelar'],
    ejemplos: ['Sofía', 'corte de pelo', 'martes 14 a las 10:00', 'Estudio Sol', `${PAGINAS_URL}/turno/abc123`],
  },
  {
    nombre: 'confirmacion_turno',
    titulo: 'Turno confirmado',
    para_que: 'Para confirmarle a un cliente el turno que sacó (por teléfono, por la web o por el agente).',
    categoria: 'UTILITY',
    rubros: ['turnos'],
    tipos: ['servicios', 'clases'],
    texto: 'Hola {{1}}, tu turno de {{2}} quedó confirmado para el {{3}} en {{4}}. Si necesitás cambiarlo, respondé este mensaje.',
    variables: ['nombre del cliente', 'servicio', 'día y hora', 'negocio'],
    ejemplos: ['Sofía', 'corte de pelo', 'martes 14 a las 10:00', 'Estudio Sol'],
  },
  // CV-67: las de clases y mesas hablan de "tu clase" y "tu reserva", no de un turno
  {
    nombre: 'recordatorio_clase',
    titulo: 'Recordatorio de clase',
    para_que: 'Sale sola antes de cada clase a la que se anotó (Configuración → Clases). Baja las ausencias y libera lugares.',
    categoria: 'UTILITY',
    rubros: ['turnos'],
    tipos: ['clases'],
    texto: 'Hola {{1}}, te recordamos tu clase de {{2}} el {{3}} en {{4}}. Si no podés venir, liberá tu lugar desde este link: {{5}} ¡Te esperamos!',
    variables: ['nombre del alumno', 'clase', 'día y hora', 'negocio', 'link para liberar el lugar'],
    ejemplos: ['Sofía', 'yoga', 'martes 14 a las 19:00', 'Estudio Sol', `${PAGINAS_URL}/turno/abc123`],
  },
  {
    nombre: 'confirmacion_clase',
    titulo: 'Lugar en la clase confirmado',
    para_que: 'Para confirmarle a un alumno su lugar en una clase.',
    categoria: 'UTILITY',
    rubros: ['turnos'],
    tipos: ['clases'],
    texto: 'Hola {{1}}, tu lugar en {{2}} quedó confirmado para el {{3}} en {{4}}. Si no podés venir, respondé este mensaje.',
    variables: ['nombre del alumno', 'clase', 'día y hora', 'negocio'],
    ejemplos: ['Sofía', 'yoga', 'martes 14 a las 19:00', 'Estudio Sol'],
  },
  {
    nombre: 'confirmacion_reserva',
    titulo: 'Reserva confirmada',
    para_que: 'Para confirmarle a un cliente su reserva de mesa, pasadas las 24 horas de su último mensaje.',
    categoria: 'UTILITY',
    rubros: ['turnos'],
    tipos: ['gastronomia'],
    texto: 'Hola {{1}}, tu reserva para {{2}} personas quedó confirmada para el {{3}} en {{4}}. Si necesitás cambiar algo, respondé este mensaje.',
    variables: ['nombre del cliente', 'cuántas personas', 'día y hora', 'negocio'],
    ejemplos: ['Sofía', '4', 'sábado 18 a las 21:00', 'Bodegón Sol'],
  },
  // Bloque 15 (T15 y T5): respaldo para avisar pasadas las 24 h de su último mensaje
  {
    nombre: 'turno_cambiado',
    titulo: 'Turno o reserva cambiada',
    para_que: 'Para avisarle a un cliente que cambió el día o la hora de su turno o su reserva, pasadas las 24 horas.',
    categoria: 'UTILITY',
    rubros: ['turnos'],
    texto: 'Hola {{1}}, te escribimos de {{2}}: cambiamos {{3}}, ahora es {{4}}. Si no te queda bien, respondé este mensaje y lo vemos.',
    variables: ['nombre del cliente', 'negocio', 'qué (tu turno de…, tu reserva para…)', 'día y hora'],
    ejemplos: ['Sofía', 'Estudio Sol', 'tu turno de corte', 'el jueves 16 a las 10:00'],
  },
  {
    nombre: 'turno_cancelado',
    titulo: 'Turno o reserva cancelada',
    para_que: 'Para avisarle a un cliente que se canceló su turno, su clase o su reserva, pasadas las 24 horas.',
    categoria: 'UTILITY',
    rubros: ['turnos'],
    texto: 'Hola {{1}}, te escribimos de {{2}}: se canceló {{3}}, que era {{4}}. Si querés otro día, respondé este mensaje.',
    variables: ['nombre del cliente', 'negocio', 'qué (tu turno de…, tu reserva para…)', 'día y hora'],
    ejemplos: ['Sofía', 'Estudio Sol', 'tu turno de corte', 'el jueves 16 a las 10:00'],
  },
  {
    nombre: 'fidelidad_sumo',
    titulo: 'Sumó en su tarjeta',
    para_que: 'Para contarle al cliente que sumó un sello o puntos en su tarjeta, cuando pasaron más de 24 horas de su último mensaje.',
    categoria: 'MARKETING',
    funcion: 'fidelidad',
    texto: '¡Gracias por venir, {{1}}! Sumaste {{2}} en tu tarjeta de {{3}}: tenés {{4}}. Mirala acá: {{5}} ¡Te esperamos!',
    variables: ['nombre del cliente', 'lo que sumó (1 sello, 10 puntos)', 'negocio', 'cuánto tiene (4 de 10)', 'link de la tarjeta'],
    ejemplos: ['Sofía', '1 sello', 'Estudio Sol', '4 de 10', `${PAGINAS_URL}/tarjeta/abc123`],
  },
  {
    nombre: 'recordatorio_reunion',
    titulo: 'Recordatorio de reunión',
    para_que: 'Para recordarle a un cliente la reunión agendada, con el link de Meet.',
    categoria: 'UTILITY',
    rubros: ['ventas'],
    texto: 'Hola {{1}}, te recuerdo nuestra reunión del {{2}}. Te dejo el link para entrar: {{3}} ¡Nos vemos!',
    variables: ['nombre del cliente', 'día y hora', 'link de la reunión'],
    ejemplos: ['Carla', 'jueves 16 a las 11:00', 'https://meet.google.com/abc-defg-hij'],
  },
  {
    nombre: 'presupuesto_enviado',
    titulo: 'Presupuesto enviado',
    para_que: 'Para avisar que le mandaste el presupuesto que pidió.',
    categoria: 'UTILITY',
    rubros: ['ventas'],
    texto: 'Hola {{1}}, te enviamos el presupuesto de {{2}} que nos pediste. Cualquier duda, respondé este mensaje.',
    variables: ['nombre del cliente', 'qué se presupuestó'],
    ejemplos: ['Carla', 'la página web de tu pet shop'],
  },
  // CV-170: el aviso de un pedido fuera de las 24 h (para quien tiene Pedidos, sea del rubro que sea)
  {
    nombre: 'pedido_estado',
    titulo: 'Cómo va tu pedido',
    para_que: 'Sale sola cuando un pedido cambia de estado (confirmado, listo, en camino) y pasaron más de 24 horas desde el último mensaje del cliente.',
    categoria: 'UTILITY',
    funcion: 'pedidos',
    texto: 'Hola {{1}}, te escribimos para contarte cómo va tu pedido número {{2}}: {{3}}. Podés ver el detalle y seguirlo cuando quieras desde este link: {{4}} ¡Gracias por tu compra!',
    variables: ['nombre del cliente', 'número de pedido', 'cómo va', 'link del pedido'],
    ejemplos: ['Carla', '12', 'ya salió y va en camino', `${PAGINAS_URL}/pedido/abc123`],
  },
  {
    nombre: 'retomar_consulta',
    titulo: 'Retomar una consulta',
    para_que: 'Para volver a escribirle a alguien que consultó y no respondió en más de 24 horas.',
    categoria: 'MARKETING',
    rubros: ['ventas', 'inmobiliaria', 'turnos'],
    texto: 'Hola {{1}}, te escribo por tu consulta sobre {{2}}. ¿Querés que sigamos por acá?',
    variables: ['nombre del cliente', 'qué consultó'],
    ejemplos: ['Carla', 'la página web'],
  },
  {
    nombre: 'recordatorio_visita',
    titulo: 'Recordatorio de visita',
    para_que: 'Para recordarle a un interesado la visita a una propiedad.',
    categoria: 'UTILITY',
    rubros: ['inmobiliaria'],
    texto: 'Hola {{1}}, te recordamos la visita a {{2}} el {{3}}. Si no podés, avisanos respondiendo este mensaje.',
    variables: ['nombre del interesado', 'propiedad', 'día y hora'],
    ejemplos: ['Martín', 'el departamento de Av. España 1234', 'sábado 18 a las 11:00'],
  },
  {
    nombre: 'propiedad_nueva',
    titulo: 'Propiedad que te puede interesar',
    para_que: 'Para avisarle a un interesado que entró una propiedad que coincide con lo que busca.',
    categoria: 'MARKETING',
    rubros: ['inmobiliaria'],
    texto: 'Hola {{1}}, entró una propiedad que coincide con lo que buscás: {{2}}. ¿Querés que te pase más datos o coordinamos una visita?',
    variables: ['nombre del interesado', 'la propiedad'],
    ejemplos: ['Martín', 'casa de 3 ambientes en Tandil con patio'],
  },
];

/** Lo que la empresa tiene prendido y trae sus propias plantillas. */
const FUNCIONES = {
  pedidos: (cfg) => cfg.pedidos?.usar === true,
  fidelidad: (cfg) => cfg.fidelidad?.activa === true,
};

/** Las básicas de la empresa: las de su rubro y las de lo que tiene prendido. */
export function catalogoPara(w) {
  // Las plantillas del CRM se llaman como los rubros: ventas, inmobiliaria, turnos
  const perfil = perfilDe(w);
  const rubros = new Set(perfil.plantillas);
  const cfg = w?.config ?? {};
  return CATALOGO.filter((p) => (p.funcion ? FUNCIONES[p.funcion]?.(cfg) === true : p.rubros.some((r) => rubros.has(r)) && (!p.tipos || p.tipos.includes(perfil.tipoNegocio))));
}

const CATEGORIA = { UTILITY: 'utilidad', MARKETING: 'marketing', AUTHENTICATION: 'autenticación' };

const cuerpoDe = (p) => (p.components || []).find((c) => String(c.type).toUpperCase() === 'BODY')?.text || '';

async function empresa(ws) {
  const { data } = await supabase.from('workspaces').select('id, plantillas, config').eq('id', ws).maybeSingle();
  return data;
}

/** El WhatsApp del que se habla: el pedido (si es de la empresa y está conectado) o el principal. */
export async function cuentaWhatsapp(ws, cuentaId = null) {
  if (cuentaId) {
    const c = (await cuentasDe(ws, { canal: 'whatsapp' })).find((x) => x.id === cuentaId || x.clave === cuentaId);
    if (!c) throw Object.assign(new Error('Ese WhatsApp no es de la empresa.'), { status: 404 });
    return c.estado === 'conectada' ? c : null;
  }
  const c = await whatsappPrincipal(ws);
  return c?.estado === 'conectada' ? c : null;
}

/** Estado de las plantillas de un WhatsApp: las recomendadas del rubro y las propias de la cuenta. */
export async function estadoPlantillas(ws, { cuenta: cuentaId = null } = {}) {
  const w = await empresa(ws);
  const recomendadas = catalogoPara(w ?? {});
  const cuenta = w ? await cuentaWhatsapp(ws, cuentaId) : null;
  if (!cuenta) {
    return { conectado: false, cuenta: null, recomendadas: recomendadas.map((p) => ({ ...publica(p), estado: 'no_enviada', motivo: null, categoria_meta: null })), propias: [] };
  }
  const enMeta = await plantillasDe(cuenta, { todas: true });
  // Lo que se ve se anota (y si alguna cambió desde la última vez, se avisa)
  await revisarPlantillasDe(cuenta, { lista: enMeta }).catch((err) => console.warn('[plantillas] anotar:', err.message));
  const porNombre = new Map(enMeta.map((p) => [p.name, p]));
  return {
    conectado: true,
    cuenta: { id: cuenta.id, nombre: cuenta.nombre },
    recomendadas: recomendadas.map((p) => {
      const m = porNombre.get(p.nombre);
      return { ...publica(p), estado: m ? estadoDe(m.status) : 'no_enviada', motivo: m?.rejected_reason && m.rejected_reason !== 'NONE' ? m.rejected_reason : null, categoria_meta: m ? CATEGORIA[m.category] ?? m.category : null };
    }),
    propias: enMeta
      .filter((m) => !CATALOGO.some((p) => p.nombre === m.name))
      .map((m) => ({ nombre: m.name, texto: cuerpoDe(m), estado: estadoDe(m.status), motivo: m.rejected_reason && m.rejected_reason !== 'NONE' ? m.rejected_reason : null, categoria_meta: CATEGORIA[m.category] ?? m.category })),
  };
}

const publica = (p) => ({ nombre: p.nombre, titulo: p.titulo, para_que: p.para_que, texto: p.texto, variables: p.variables, categoria: CATEGORIA[p.categoria] });

/**
 * CV-92: el motivo real de un rechazo de Zernio o Meta, dicho en simple (antes
 * la pantalla solo veía "Zernio 400" o el nombre de la plantilla).
 */
export function motivoPlantilla(err) {
  const st = err?.status ?? 0;
  const crudo = String(err?.body?.error ?? err?.body?.message ?? err?.message ?? '').trim();
  const t = crudo.toLowerCase();
  if (st === 503 || st === 504 || /timeout|no respondi/.test(t)) return 'WhatsApp no respondió. Probá de nuevo en un rato.';
  if (/already exists|ya existe|duplicate/.test(t)) return 'Ya hay una plantilla con ese nombre en tu WhatsApp.';
  if (/payment|billing|pago/.test(t) || st === 402) return 'Tu cuenta de WhatsApp Business no tiene un medio de pago cargado en Meta.';
  if (/too many (variables|parameters)|parameter.*ratio|variable.*length/.test(t)) return 'Meta pide más texto fijo: hay demasiados datos variables para lo corto del mensaje.';
  if (/example|sample/.test(t)) return 'Falta un ejemplo para algún dato variable.';
  if (/rate limit|too many requests/.test(t) || st === 429) return 'Se pidieron muchas plantillas seguidas. Probá de nuevo en un rato.';
  if (/limit/.test(t) && /template/.test(t)) return 'Tu WhatsApp llegó al máximo de plantillas que permite Meta.';
  if (err?.name === 'CuentaNoConectada' || /no (est[aá]|is) conectad|not connected/.test(t)) return 'El WhatsApp no está conectado.';
  return crudo && !/^zernio \d+/i.test(crudo) ? `WhatsApp no la aceptó: ${crudo}` : 'WhatsApp no aceptó el pedido. Probá de nuevo en un rato.';
}

/** Manda a aprobar las recomendadas que todavía no están en Meta. Devuelve cuántas mandó. */
export async function enviarRecomendadas(ws, soloEstas = null, { cuenta: cuentaId = null } = {}) {
  const w = await empresa(ws);
  const cuenta = w ? await cuentaWhatsapp(ws, cuentaId) : null;
  if (!cuenta) throw Object.assign(new Error('Primero conectá el WhatsApp de la empresa.'), { status: 409 });
  const enMeta = new Set((await plantillasDe(cuenta, { todas: true })).map((p) => p.name));
  const basicas = catalogoPara(w);
  const faltan = basicas.filter((p) => !enMeta.has(p.nombre) && (!soloEstas || soloEstas.includes(p.nombre)));
  const errores = [];
  const pedidas = [];
  for (const p of faltan) {
    try {
      await crearPlantillaEn(cuenta, { nombre: p.nombre, categoria: p.categoria, texto: p.texto, ejemplos: p.ejemplos });
      pedidas.push({ nombre: p.nombre, estado: 'en_revision' });
    } catch (err) {
      console.warn('[plantillas]', p.nombre, err?.status ?? '', String(err?.body?.error ?? err?.message ?? '').slice(0, 200));
      errores.push({ nombre: p.nombre, titulo: p.titulo, error: motivoPlantilla(err) });
    }
  }
  // Quedan "en revisión": cuando Meta conteste, se avisa
  await anotarPlantillas(cuenta.id, pedidas).catch((err) => console.warn('[plantillas] anotar:', err.message));
  return { enviadas: pedidas.length, errores, basicas: basicas.map((p) => p.nombre) };
}

/**
 * Anota cuándo se pidieron las básicas de una cuenta y cuáles eran (para no
 * repetir el pedido más de una vez por día, salvo que aparezca una nueva).
 */
async function anotarPedido(cuentaId, basicas = []) {
  const { data } = await supabase.from('cuentas_canal').select('datos').eq('id', cuentaId).maybeSingle();
  await supabase.from('cuentas_canal').update({ datos: { ...(data?.datos ?? {}), plantillas_pedidas_at: new Date().toISOString(), plantillas_basicas: basicas } }).eq('id', cuentaId);
}

const pidiendoBasicas = new Set();
/**
 * Al conectar un WhatsApp (por cualquier proveedor), se piden solas las
 * plantillas del rubro que todavía no están en Meta. No frena la conexión: si
 * falla, queda anotado y el dueño las puede pedir con "Pedir las que faltan".
 */
export async function pedirBasicasAlConectar(ws, cuentaId) {
  if (pidiendoBasicas.has(cuentaId)) return null;
  pidiendoBasicas.add(cuentaId);
  try {
    const r = await enviarRecomendadas(ws, null, { cuenta: cuentaId });
    await anotarPedido(cuentaId, r.basicas).catch(() => {});
    if (r.errores.length) console.warn('[plantillas] al conectar, no salieron:', JSON.stringify(r.errores).slice(0, 300));
    return r;
  } catch (err) {
    console.warn('[plantillas] al conectar:', err.message);
    return null;
  } finally {
    pidiendoBasicas.delete(cuentaId);
  }
}

/**
 * Revisa una plantilla nueva con las reglas de Meta antes de mandarla:
 * variables {{1}}, {{2}}… en orden, que no empiece ni termine con una
 * variable, largo, y un ejemplo por variable. Devuelve el problema o null.
 */
export function revisarTexto(texto, ejemplos = []) {
  const t = String(texto || '').trim();
  if (t.length < 10) return 'El mensaje es muy corto.';
  if (t.length > 1024) return 'El mensaje puede tener hasta 1024 letras.';
  const vars = [...t.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => Number(m[1]));
  const distintas = [...new Set(vars)].sort((a, b) => a - b);
  if (distintas.some((n, i) => n !== i + 1)) return 'Los datos variables tienen que ir en orden: {{1}}, {{2}}, {{3}}…';
  if (/^\{\{\s*\d+\s*\}\}/.test(t) || /\{\{\s*\d+\s*\}\}[.!?\s]*$/.test(t)) return 'El mensaje no puede empezar ni terminar con un dato variable: agregá una palabra antes o después.';
  if (distintas.length > 10) return 'Como mucho 10 datos variables.';
  if (/\{\{\s*\d+\s*\}\}\s*\{\{\s*\d+\s*\}\}/.test(t)) return 'Dos datos variables no pueden ir pegados.';
  if (ejemplos.length < distintas.length || ejemplos.slice(0, distintas.length).some((e) => !String(e || '').trim())) return 'Poné un ejemplo para cada dato variable (Meta lo pide para revisarla).';
  // Meta rechaza las que tienen muchos datos variables para poco texto fijo
  const fijas = t.replace(/\{\{\s*\d+\s*\}\}/g, ' ').split(/\s+/).filter((x) => /\p{L}/u.test(x)).length;
  if (distintas.length && fijas < distintas.length * 2 + 3) return 'Agregá más texto fijo: Meta rechaza los mensajes con muchos datos variables y pocas palabras.';
  return null;
}

/** Nombre técnico a partir del título: minúsculas, sin acentos, con guiones bajos. */
export function nombreTecnico(titulo) {
  return (
    String(titulo || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 60) || 'plantilla'
  );
}

/** Pedido de una plantilla nueva (guiado): la manda a Meta y queda en revisión. */
export async function pedirPlantilla(ws, { titulo, tipo, texto, ejemplos, cuenta: cuentaId = null }) {
  const problema = revisarTexto(texto, ejemplos);
  if (problema) throw Object.assign(new Error(problema), { status: 400 });
  const cuenta = await cuentaWhatsapp(ws, cuentaId);
  if (!cuenta) throw Object.assign(new Error('Primero conectá el WhatsApp de la empresa.'), { status: 409 });
  const existentes = new Set((await plantillasDe(cuenta, { todas: true })).map((p) => p.name));
  let nombre = nombreTecnico(titulo);
  for (let n = 2; existentes.has(nombre); n++) nombre = `${nombreTecnico(titulo).slice(0, 56)}_${n}`;
  const cantidad = new Set([...String(texto).matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => m[1])).size;
  try {
    await crearPlantillaEn(cuenta, {
      nombre,
      categoria: tipo === 'promocion' ? 'MARKETING' : 'UTILITY',
      texto: String(texto).trim(),
      ejemplos: ejemplos.slice(0, cantidad).map((e) => String(e).trim()),
    });
  } catch (err) {
    console.warn('[plantillas] pedir', nombre, err?.status ?? '', String(err?.body?.error ?? err?.message ?? '').slice(0, 200));
    throw Object.assign(new Error(motivoPlantilla(err)), { status: 400 });
  }
  await anotarPlantillas(cuenta.id, [{ nombre, estado: 'en_revision' }]).catch((err) => console.warn('[plantillas] anotar:', err.message));
  return { nombre };
}

/**
 * 13/10: las básicas de todos los WhatsApp conectados de una empresa, ya (al
 * prender Pedidos, Fidelización o cambiar el tipo de negocio). Solo pide las
 * que no están en Meta.
 */
export async function pedirBasicasDeEmpresa(ws) {
  const { data: cuentas } = await supabase
    .from('cuentas_canal')
    .select('id')
    .eq('workspace_id', ws)
    .eq('canal', 'whatsapp')
    .eq('estado', 'conectada')
    .eq('proveedor', 'zernio');
  let pedidas = 0;
  for (const c of cuentas ?? []) pedidas += (await pedirBasicasAlConectar(ws, c.id))?.enviadas ?? 0;
  return pedidas;
}

/**
 * 13/10: si la empresa ahora tiene alguna básica nueva (prendió Pedidos o
 * Fidelización, cambió el tipo de negocio), se piden en el momento. Lo llama
 * el guardado de la configuración; no frena nada si falla.
 */
export async function alCambiarConfig(ws, antes, despues) {
  const { data: w } = await supabase.from('workspaces').select('plantillas').eq('id', ws).maybeSingle();
  if (!w) return 0;
  const previas = new Set(catalogoPara({ plantillas: w.plantillas, config: antes ?? {} }).map((p) => p.nombre));
  const nuevas = catalogoPara({ plantillas: w.plantillas, config: despues ?? {} }).filter((p) => !previas.has(p.nombre));
  if (!nuevas.length) return 0;
  return pedirBasicasDeEmpresa(ws);
}

/** Si a una cuenta le toca el pedido de las básicas: pasó un día del último o la empresa tiene una nueva desde entonces. */
export function tocaPedir(cuenta, w, limite) {
  const ultima = Date.parse(cuenta.datos?.plantillas_pedidas_at ?? '') || 0;
  if (ultima <= limite) return true;
  const yaPedidas = new Set(Array.isArray(cuenta.datos?.plantillas_basicas) ? cuenta.datos.plantillas_basicas : []);
  return catalogoPara(w).some((p) => !yaPedidas.has(p.nombre));
}

/**
 * CV-92: las básicas se piden solas en todos los WhatsApp conectados a los
 * que les falte alguna (también los que se reconectaron solos o los asignó
 * Super Admin, y si un pedido anterior falló). Como mucho una vez por día por
 * número, para no insistirle a Meta, salvo que la empresa tenga una básica
 * nueva desde el último pedido (13/10: prendió Pedidos, cambió el plan…).
 */
export async function pedirBasicasQueFaltan({ cadaHoras = 24 } = {}) {
  const { data: cuentas } = await supabase
    .from('cuentas_canal')
    .select('id, workspace_id, estado, proveedor, datos')
    .eq('canal', 'whatsapp')
    .eq('estado', 'conectada')
    .eq('proveedor', 'zernio');
  const ids = [...new Set((cuentas ?? []).map((c) => c.workspace_id))];
  const { data: empresas } = ids.length ? await supabase.from('workspaces').select('id, plantillas, config').in('id', ids) : { data: [] };
  const porId = new Map((empresas ?? []).map((w) => [w.id, w]));
  const limite = Date.now() - cadaHoras * 3600_000;
  let pedidas = 0;
  for (const c of cuentas ?? []) {
    const w = porId.get(c.workspace_id);
    if (!w || !tocaPedir(c, w, limite)) continue;
    const r = await pedirBasicasAlConectar(c.workspace_id, c.id);
    pedidas += r?.enviadas ?? 0;
  }
  return pedidas;
}

export function empezarPedidoDeBasicas({ cadaMs = Number(process.env.PLANTILLAS_BASICAS_MS || 60 * 60_000), primeraEnMs = 3 * 60_000 } = {}) {
  const correr = () => pedirBasicasQueFaltan().catch((err) => console.error('[plantillas] básicas:', err.message));
  const t = setTimeout(correr, primeraEnMs);
  const i = setInterval(correr, cadaMs);
  return () => { clearTimeout(t); clearInterval(i); };
}
