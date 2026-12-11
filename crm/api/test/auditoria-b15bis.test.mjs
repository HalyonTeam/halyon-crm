// Bloque 15 bis · arreglos de la auditoría del 29/09 que bloquean la beta
// (docs/crm-auditorias-consolidado-2026-09-29.md). Cada prueba falla con el
// código de antes y pasa con el arreglo. Roles de la prueba, en una empresa:
//  - Dueña (ve todo).
//  - Vale y Beto: ventas que ven "solo lo suyo".
//  - Ope: operación sin Embudo ni Agenda (también ve solo lo suyo).
//  - Lectora: solo lectura.
//  - Cadete: rol propio sin Contactos ni Embudo (con Chats).
// IA, Zernio y mail simulados: no sale nada real ni se gasta.
process.env.IA_MODE = 'simulado';
process.env.ZERNIO_MODE = 'simulado';
process.env.EMAIL_MODE = 'simulado';
process.env.BOT_ESPERA_MS = '0';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const { supabase } = await import('../src/db.js');
const ia = await import('../src/services/ia.js');
const bot = await import('../src/services/bot.js');
const { avisar } = await import('../src/services/notificaciones.js');
const { esperarAvisos } = await import('../src/services/avisos-push.js');

const SECRETO = 'clavesecretabeto';
const ahora = () => new Date().toISOString();

/** Hace que el próximo update de esa tabla falle como si la base se cayera. Devuelve cómo deshacerlo. */
function fallarUpdate(tabla) {
  const original = supabase.from;
  supabase.from = function (t) {
    const b = original.call(this, t);
    if (t === tabla) b.update = () => cadenaQueFalla();
    return b;
  };
  return () => {
    supabase.from = original;
  };
}
/** Igual, para las lecturas (select) de esa tabla. */
function fallarLectura(tabla) {
  const original = supabase.from;
  supabase.from = function (t) {
    const b = original.call(this, t);
    if (t === tabla) b.select = () => cadenaQueFalla();
    return b;
  };
  return () => {
    supabase.from = original;
  };
}
function cadenaQueFalla() {
  const resultado = { data: null, error: { message: 'caída simulada de la base', code: 'XX000' } };
  const p = new Proxy(
    {},
    {
      get(_, k) {
        if (k === 'then') return (ok, ko) => Promise.resolve(resultado).then(ok, ko);
        return () => p;
      },
    },
  );
  return p;
}

/** Lo último que se le pidió a la IA simulada para ese uso, como texto. */
function ultimoPedido(uso) {
  const p = [...ia._pedidosIA()].reverse().find((x) => x.uso === uso);
  return p ? { texto: JSON.stringify(p.mensajes), herramientas: p.herramientas } : null;
}

let ws;
let duena;
let vale;
let beto;
let ope;
let lectora;
let cadete;
let carla;
let leadBeto;
let leadVale;
let leadLibre;
let charlaBeto; // asignada a Beto: Vale no la ve
let charlaVale; // asignada a Vale
let charlaLibre; // sin asignar
let cuenta;

async function charla(asignada, ref) {
  const { data } = await db
    .from('conversaciones')
    .insert({ workspace_id: ws.id, canal: 'whatsapp', cuenta, contacto_ref: ref, contact_id: carla, asignada_a: asignada, ultimo_entrante_at: ahora(), ultimo_mensaje_at: ahora(), ultimo_mensaje_direccion: 'inbound', ultimo_mensaje_texto: 'Hola' })
    .select('*')
    .single();
  return data;
}
async function entrante(conv, texto, antesMs = 0) {
  const { data } = await db
    .from('mensajes')
    .insert({ workspace_id: ws.id, conversacion_id: conv.id, channel: 'whatsapp', direction: 'inbound', waba_phone: cuenta, contact_phone: conv.contacto_ref, type: 'text', body: texto, sent_at: new Date(Date.now() - antesMs).toISOString() })
    .select('id')
    .single();
  return data.id;
}

before(async () => {
  ws = await createWorkspace({
    name: 'Auditoría B15 bis',
    members: [{ role: 'owner', name: 'Dueña' }, { role: 'vendedor', name: 'Vale' }, { role: 'vendedor', name: 'Beto' }, { role: 'operador', name: 'Ope' }, { role: 'viewer', name: 'Lectora' }, { role: 'vendedor', name: 'Cadete' }],
    extra: {
      ai_features_enabled: true,
      config: {
        equipo: {
          vendedor_ve: 'lo_suyo',
          accesos: { operador: { embudo: 'no', agenda: 'no' } },
          roles_personalizados: [{ id: 'cadete', nombre: 'Cadete', base: 'vendedor', secciones: { contactos: 'no', embudo: 'no' }, permisos: { asistente: true } }],
          permisos: { vendedor: { asistente: true }, operador: { asistente: true } },
        },
      },
    },
  });
  [duena, vale, beto, ope, lectora, cadete] = ws.users;
  await db.from('team_members').update({ rol_personalizado: 'cadete' }).eq('id', cadete.memberId);
  const { data: c } = await db.from('contacts').insert({ workspace_id: ws.id, name: 'Carla Cliente', phone: '+5492494555000', company: 'Panadería Carla' }).select('id').single();
  carla = c.id;
  const lead = async (title, assigned_to) => (await db.from('leads').insert({ workspace_id: ws.id, title, stage: 'nuevo', contact_id: carla, assigned_to }).select('id').single()).data.id;
  leadBeto = await lead('Oportunidad de Beto', beto.memberId);
  leadVale = await lead('Oportunidad de Vale', vale.memberId);
  leadLibre = await lead('Oportunidad libre', null);
  const idCuenta = randomUUID();
  cuenta = `cuenta:${idCuenta}`;
  await db.from('cuentas_canal').insert({ id: idCuenta, workspace_id: ws.id, canal: 'whatsapp', nombre: 'WhatsApp', clave: cuenta, proveedor: 'zernio', proveedor_cuenta_id: `acc-${idCuenta.slice(0, 6)}`, estado: 'conectada' });
  charlaBeto = await charla(beto.memberId, '+5492494555000');
  await entrante(charlaBeto, `Te paso mi ${SECRETO} para el presupuesto`, 60_000);
  charlaVale = await charla(vale.memberId, '+5492494555001');
  await entrante(charlaVale, 'Hola, sigo interesada', 30_000);
  charlaLibre = await charla(null, '+5492494555002');
  await entrante(charlaLibre, 'Tengo una panaderia en Azul, y quiero una web', 20_000);
});

after(async () => {
  bot._pruebasBot.simulador = null;
  for (const t of ['appointments', 'notificaciones', 'avisos_enviados', 'actividad', 'cuentas_canal', 'ai_settings']) await db.from(t).delete().eq('workspace_id', ws.id);
  await cleanup();
  await stopApi();
});

const deCarla = (r) => r.body.contacts.find((c) => c.id === carla);

describe('AU-01 · la lista de Contactos no trae oportunidades que el rol no ve', () => {
  it('la dueña ve las tres oportunidades de Carla', async () => {
    const r = await call('GET', '/api/contacts', { as: duena });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(deCarla(r).leads.map((l) => l.id).sort(), [leadBeto, leadVale, leadLibre].sort());
  });

  it('quien ve solo lo suyo no ve la oportunidad de otra persona (igual que la ficha)', async () => {
    const r = await call('GET', '/api/contacts', { as: vale });
    assert.equal(r.status, 200);
    const ids = deCarla(r).leads.map((l) => l.id);
    assert.ok(!ids.includes(leadBeto), 'la de Beto no');
    assert.deepEqual(ids.sort(), [leadVale, leadLibre].sort());
    const ficha = await call('GET', `/api/contacts/${carla}/ficha`, { as: vale });
    assert.deepEqual(ficha.body.leads.map((l) => l.id).sort(), ids.sort(), 'lista y ficha con el mismo criterio');
  });

  it('la lista de a páginas (0070) usa el mismo criterio que la lista entera', async () => {
    for (const as of [duena, vale, ope, lectora]) {
      const entera = deCarla(await call('GET', '/api/contacts', { as })).leads.map((l) => l.id).sort();
      const r = await call('GET', '/api/contacts?limite=50', { as });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.deepEqual(deCarla(r).leads.map((l) => l.id).sort(), entera);
    }
    // "Con oportunidad" para Vale cuenta solo las que ve
    const conVale = await call('GET', '/api/contacts?limite=50&filtro=con', { as: vale });
    assert.ok(conVale.body.contacts.some((c) => c.id === carla));
    const conOpe = await call('GET', '/api/contacts?limite=50&filtro=con', { as: ope });
    assert.equal(conOpe.body.total, 0, 'sin Embudo, nadie "con oportunidad"');
  });

  it('un rol sin Embudo no recibe oportunidades en la lista', async () => {
    const r = await call('GET', '/api/contacts', { as: ope });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(deCarla(r).leads, []);
  });

  it('solo lectura ve la lista con las oportunidades de su criterio (sin cambios)', async () => {
    const r = await call('GET', '/api/contacts', { as: lectora });
    assert.equal(r.status, 200);
    assert.equal(deCarla(r).leads.length, 3, 'solo lectura no es "solo lo suyo"');
  });
});

describe('AU-02 · la memoria de IA no deja ver lo de charlas restringidas', () => {
  it('la dueña se pone al día con la charla de Beto: la memoria guarda de qué charla salió', async () => {
    const r = await call('POST', `/api/conversaciones/${charlaBeto.id}/ponerme-al-dia`, { as: duena, body: {} });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.match(r.body.memoria.resumen, new RegExp(SECRETO), 'la memoria cuenta lo de la charla de Beto');
    const { data } = await db.from('contacts').select('memoria').eq('id', carla).single();
    assert.deepEqual(data.memoria.charlas, [charlaBeto.id]);
  });

  it('la dueña la ve en la ficha; la lista ya no la trae a nadie (0070: no se muestra ahí)', async () => {
    assert.ok((await call('GET', `/api/contacts/${carla}/ficha`, { as: duena })).body.contact.memoria);
    for (const as of [duena, vale]) {
      for (const ruta of ['/api/contacts', '/api/contacts?limite=50', '/api/contacts?para=elegir']) {
        const r = await call('GET', ruta, { as });
        assert.equal(deCarla(r).memoria, undefined, ruta);
        assert.doesNotMatch(JSON.stringify(r.body), new RegExp(SECRETO), ruta);
      }
    }
  });

  it('Vale (solo lo suyo) no la ve en la ficha', async () => {
    const f = await call('GET', `/api/contacts/${carla}/ficha`, { as: vale });
    assert.equal(f.status, 200);
    assert.equal(f.body.contact.memoria, null);
    assert.doesNotMatch(JSON.stringify(f.body), new RegExp(SECRETO));
  });

  it('al ponerse al día en su charla, a Vale no le llega (ni a la IA) lo de la charla de Beto, y no pisa la memoria', async () => {
    const r = await call('POST', `/api/conversaciones/${charlaVale.id}/ponerme-al-dia`, { as: vale, body: {} });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.doesNotMatch(JSON.stringify(r.body), new RegExp(SECRETO));
    assert.doesNotMatch(ultimoPedido('ponerme_al_dia').texto, new RegExp(SECRETO), 'la IA no recibe la memoria ajena');
    const { data } = await db.from('contacts').select('memoria').eq('id', carla).single();
    assert.deepEqual(data.memoria.charlas, [charlaBeto.id], 'la memoria de la dueña queda como estaba');
  });

  it('"Preparar seguimientos" de Vale no manda a la IA la memoria que salió de la charla de Beto', async () => {
    const r = await call('POST', '/api/hoy/recuperar/preparar', { as: vale, body: { ids: [leadVale] } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.borradores.length, 1);
    assert.doesNotMatch(ultimoPedido('seguimientos').texto, new RegExp(SECRETO));
  });

  it('una memoria vieja (sin saber de qué charlas salió) no se muestra a quien ve solo lo suyo', async () => {
    const { data } = await db.from('contacts').select('memoria').eq('id', carla).single();
    const { charlas: _c, ...vieja } = data.memoria;
    await db.from('contacts').update({ memoria: vieja }).eq('id', carla);
    assert.equal((await call('GET', `/api/contacts/${carla}/ficha`, { as: vale })).body.contact.memoria, null);
    assert.ok((await call('GET', `/api/contacts/${carla}/ficha`, { as: duena })).body.contact.memoria, 'la dueña sí');
    await db.from('contacts').update({ memoria: data.memoria }).eq('id', carla);
  });
});

describe('AU-03 · Pipo no recibe datos de secciones que el rol no tiene', () => {
  const pedir = (as, contexto) => call('POST', '/api/asistente', { as, body: { mensajes: [{ rol: 'usuario', texto: 'ayudame con este cliente' }], contexto } });

  it('con Contactos y Embudo, Pipo sabe qué contacto y qué oportunidad está mirando', async () => {
    const r = await pedir(duena, { contact_id: carla, lead_id: leadLibre });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const p = ultimoPedido('asistente');
    assert.match(p.texto, /Carla Cliente/);
    assert.match(p.texto, /Oportunidad libre/);
    assert.ok(p.herramientas.includes('buscar_contacto'));
  });

  it('sin Contactos ni Embudo, no le llegan el contacto ni la oportunidad, ni la herramienta para buscar contactos', async () => {
    const r = await pedir(cadete, { contact_id: carla, lead_id: leadLibre });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const p = ultimoPedido('asistente');
    assert.doesNotMatch(p.texto, /Carla Cliente|Panadería Carla/);
    assert.doesNotMatch(p.texto, /Oportunidad libre/);
    assert.ok(!p.herramientas.includes('buscar_contacto'));
  });

  it('sin Embudo, "Proponer respuesta" no le pasa la oportunidad a la IA; sin Contactos, solo el nombre', async () => {
    const d = await call('POST', `/api/conversaciones/${charlaLibre.id}/sugerir`, { as: duena });
    assert.equal(d.status, 200, JSON.stringify(d.body));
    assert.match(ultimoPedido('sugerir_respuesta').texto, /Oportunidad: /);
    const c = await call('POST', `/api/conversaciones/${charlaLibre.id}/sugerir`, { as: cadete });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    const t = ultimoPedido('sugerir_respuesta').texto;
    assert.doesNotMatch(t, /Oportunidad: /);
    assert.match(t, /Todavía no hay oportunidad/);
    assert.doesNotMatch(t, /Panadería Carla/, 'sin Contactos no van los datos del negocio');
    const o = await call('POST', `/api/conversaciones/${charlaLibre.id}/analizar`, { as: ope });
    assert.equal(o.status, 200, JSON.stringify(o.body));
    assert.equal(o.body.oportunidad_id, null, 'sin Embudo no le devuelve la oportunidad');
  });
});

describe('AU-04 · "Guardar lo detectado" respeta el permiso de editar Contactos y Embudo', () => {
  it('sin Contactos ni Embudo no guarda nada', async () => {
    const r = await call('POST', `/api/conversaciones/${charlaLibre.id}/detectados/guardar`, { as: cadete, body: { datos: { ciudad: 'Azul', problema: 'No tiene web' } } });
    assert.equal(r.status, 403, JSON.stringify(r.body));
    const { data } = await db.from('contacts').select('ciudad').eq('id', carla).single();
    assert.equal(data.ciudad, null);
  });

  it('solo lectura no guarda', async () => {
    const r = await call('POST', `/api/conversaciones/${charlaLibre.id}/detectados/guardar`, { as: lectora, body: { datos: { ciudad: 'Azul' } } });
    assert.equal(r.status, 403);
  });

  it('con Contactos pero sin Embudo, guarda lo del contacto y avisa que lo de la oportunidad no', async () => {
    const r = await call('POST', `/api/conversaciones/${charlaLibre.id}/detectados/guardar`, { as: ope, body: { datos: { ciudad: 'Azul', problema: 'No tiene web' } } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.guardados, ['ciudad']);
    assert.deepEqual(r.body.sin_permiso, ['problema']);
    const { data: l } = await db.from('leads').select('problema').eq('id', leadLibre).single();
    assert.equal(l.problema, null, 'la oportunidad no cambió');
    await db.from('contacts').update({ ciudad: null }).eq('id', carla);
  });

  it('el guardado automático tampoco cambia nada sin permiso', async () => {
    const { data: w } = await db.from('workspaces').select('config').eq('id', ws.id).single();
    await db.from('workspaces').update({ config: { ...w.config, bot: { ...(w.config.bot ?? {}), autoguardar_confiable: true } } }).eq('id', ws.id);
    const r = await call('POST', `/api/conversaciones/${charlaLibre.id}/detectar`, { as: cadete, body: { forzar: true } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.nuevos.ciudad?.valor, 'Azul', 'lo detecta, pero queda para que lo guarde alguien con permiso');
    assert.equal(r.body.guardados.length, 0);
    const { data } = await db.from('contacts').select('ciudad').eq('id', carla).single();
    assert.equal(data.ciudad, null);
    await db.from('workspaces').update({ config: w.config }).eq('id', ws.id);
    await db.from('conversaciones').update({ deteccion: null }).eq('id', charlaLibre.id);
  });

  it('AU-14 · si la base no guarda, Pipo no dice "guardado"', async () => {
    const pipo = async () => (await db.from('actividad').select('id', { count: 'exact', head: true }).eq('workspace_id', ws.id).eq('tipo', 'pipo')).count;
    const antes = await pipo();
    const deshacer = fallarUpdate('contacts');
    let r;
    try {
      r = await call('POST', `/api/conversaciones/${charlaLibre.id}/detectados/guardar`, { as: duena, body: { datos: { ciudad: 'Azul' } } });
    } finally {
      deshacer();
    }
    assert.equal(r.status, 502, JSON.stringify(r.body));
    assert.equal(r.body.ok, false);
    assert.equal(await pipo(), antes, 'no queda anotado como guardado');
  });
});

describe('AU-05 · la campana no muestra avisos que no le tocan', () => {
  let deBeto;
  let reunionOpe;
  before(async () => {
    await avisar({ workspaceId: ws.id, tipo: 'derivada', titulo: 'La charla de Beto necesita a alguien', link: `/crm/chats?charla=${charlaBeto.id}`, responsable: beto.memberId });
    await avisar({ workspaceId: ws.id, para: ope.memberId, tipo: 'reunion', titulo: 'Reunión para Ope' });
    await avisar({ workspaceId: ws.id, tipo: 'derivada', titulo: 'Una charla sin dueño necesita a alguien' });
    await esperarAvisos();
    const { data } = await db.from('notificaciones').select('id, titulo').eq('workspace_id', ws.id);
    deBeto = data.find((a) => a.titulo.includes('de Beto')).id;
    reunionOpe = data.find((a) => a.titulo === 'Reunión para Ope').id;
  });
  const titulos = async (as) => (await call('GET', '/api/notificaciones', { as })).body.avisos.map((a) => a.titulo);

  it('el aviso de una charla de Beto le llega a Beto y a la dueña, no a Vale', async () => {
    assert.ok((await titulos(beto)).includes('La charla de Beto necesita a alguien'));
    assert.ok((await titulos(duena)).includes('La charla de Beto necesita a alguien'));
    const deVale = await titulos(vale);
    assert.ok(!deVale.includes('La charla de Beto necesita a alguien'));
    assert.ok(deVale.includes('Una charla sin dueño necesita a alguien'), 'lo de nadie sí');
  });

  it('un aviso personal de una sección que su rol ya no ve no aparece', async () => {
    assert.ok(!(await titulos(ope)).includes('Reunión para Ope'));
  });

  it('"marcar todo como leído" de Vale no marca los avisos que Vale no ve', async () => {
    const r = await call('POST', '/api/notificaciones/leidas', { as: vale, body: {} });
    assert.equal(r.status, 200);
    const { data } = await db.from('notificaciones').select('id, leida_at').in('id', [deBeto, reunionOpe]);
    assert.ok(data.every((a) => a.leida_at === null), 'siguen sin leer para quien sí los ve');
  });
});

describe('AU-20 y AU-21 · el agente no anuncia lo que falló y nunca se queda callado', () => {
  let bw; // empresa de ventas con el agente prendido
  let bcuenta;
  const nuevaCharla = async (ref) => {
    const { data: c } = await db.from('contacts').insert({ workspace_id: bw.id, name: `Cliente ${ref}`, phone: ref }).select('id').single();
    const { data: conv } = await db
      .from('conversaciones')
      .insert({ workspace_id: bw.id, canal: 'whatsapp', cuenta: bcuenta, contacto_ref: ref, contact_id: c.id, externa_id: `conv-sim-${randomUUID().slice(0, 8)}`, ultimo_entrante_at: ahora(), ultimo_mensaje_at: ahora(), ultimo_mensaje_direccion: 'inbound', ultimo_mensaje_texto: 'Hola' })
      .select('*')
      .single();
    const { data: m } = await db
      .from('mensajes')
      .insert({ workspace_id: bw.id, conversacion_id: conv.id, channel: 'whatsapp', direction: 'inbound', waba_phone: bcuenta, contact_phone: ref, type: 'text', body: 'Hola, quiero hablar con alguien', sent_at: ahora() })
      .select('id')
      .single();
    return { conv, mensajeId: m.id, contactId: c.id };
  };
  const delBot = async (convId) => (await db.from('mensajes').select('body').eq('conversacion_id', convId).eq('sent_by', 'bot')).data.map((m) => m.body);
  const herramienta = (name, args = {}) => ({ role: 'assistant', content: null, tool_calls: [{ id: `t-${randomUUID().slice(0, 6)}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }] });

  before(async () => {
    bw = await createWorkspace({ name: 'Bot B15 bis', members: [{ role: 'owner' }], extra: { ai_features_enabled: true } });
    const id = randomUUID();
    bcuenta = `cuenta:${id}`;
    await db.from('cuentas_canal').insert({ id, workspace_id: bw.id, canal: 'whatsapp', nombre: 'WhatsApp', clave: bcuenta, proveedor: 'zernio', proveedor_cuenta_id: `acc-${id.slice(0, 6)}`, estado: 'conectada' });
    await db.from('ai_settings').insert({ workspace_id: bw.id, module_key: 'sales', auto_reply_per_waba: { [bcuenta]: true }, preferred_provider: 'openai', provider_chain: ['openai'] });
  });
  after(async () => {
    bot._pruebasBot.simulador = null;
    for (const t of ['appointments', 'notificaciones', 'actividad', 'cuentas_canal', 'ai_settings']) await db.from(t).delete().eq('workspace_id', bw.id);
  });

  it('AU-21 · cuando deriva a una persona, igual le avisa al cliente', async () => {
    const { conv, mensajeId } = await nuevaCharla('+5492494666001');
    bot._pruebasBot.simulador = (m) => (m.at(-1).role === 'tool' ? { role: 'assistant', content: 'Listo, ya le aviso a alguien del equipo y te escribe por acá.' } : herramienta('pasar_a_persona', { motivo: 'Pidió hablar con una persona' }));
    const r = await bot.atenderConBot({ workspaceId: bw.id, conversacionId: conv.id, mensajeId, espera: 0 });
    bot._pruebasBot.simulador = null;
    assert.equal(r.respondio, true, JSON.stringify(r));
    assert.equal(r.derivada, true);
    assert.deepEqual(await delBot(conv.id), ['Listo, ya le aviso a alguien del equipo y te escribe por acá.']);
    const { data } = await db.from('conversaciones').select('derivada').eq('id', conv.id).single();
    assert.equal(data.derivada, true);
  });

  it('AU-21 · después de derivar no hace nada más (solo avisa)', async () => {
    const { conv, mensajeId, contactId } = await nuevaCharla('+5492494666002');
    let vuelta = 0;
    bot._pruebasBot.simulador = () => {
      vuelta++;
      if (vuelta === 1) return herramienta('pasar_a_persona', { motivo: 'Quiere una persona' });
      if (vuelta === 2) return herramienta('registrar_datos', { ciudad: 'Tandil' });
      return { role: 'assistant', content: 'Ya te paso con alguien.' };
    };
    const r = await bot.atenderConBot({ workspaceId: bw.id, conversacionId: conv.id, mensajeId, espera: 0 });
    bot._pruebasBot.simulador = null;
    assert.equal(r.respondio, true, JSON.stringify(r));
    assert.ok(!r.herramientas.includes('registrar_datos'));
    const { data } = await db.from('contacts').select('ciudad').eq('id', contactId).single();
    assert.equal(data.ciudad, null);
  });

  it('AU-20 · si usa todas sus vueltas en herramientas, no termina callado: pasa a una persona y se lo dice', async () => {
    const { conv, mensajeId } = await nuevaCharla('+5492494666003');
    bot._pruebasBot.simulador = () => herramienta('registrar_datos', { ciudad: 'Azul' });
    const r = await bot.atenderConBot({ workspaceId: bw.id, conversacionId: conv.id, mensajeId, espera: 0 });
    bot._pruebasBot.simulador = null;
    assert.equal(r.respondio, true, JSON.stringify(r));
    assert.equal(r.respuesta, bot.RESPUESTA_AL_DERIVAR);
    assert.deepEqual(await delBot(conv.id), [bot.RESPUESTA_AL_DERIVAR]);
    const { data } = await db.from('conversaciones').select('derivada').eq('id', conv.id).single();
    assert.equal(data.derivada, true, 'queda para una persona');
  });

  it('AU-20 · si la base no cancela el turno, el agente no dice que quedó libre ni avisa al equipo', async () => {
    const { conv, contactId } = await nuevaCharla('+5492494666004');
    const ini = new Date(Date.now() + 3 * 86_400_000);
    const { data: t, error } = await db.from('appointments').insert({ workspace_id: bw.id, contact_id: contactId, start_at: ini.toISOString(), end_at: new Date(ini.getTime() + 3_600_000).toISOString(), status: 'confirmed', source: 'whatsapp' }).select('id').single();
    assert.equal(error, null, error?.message);
    const { data: w } = await db.from('workspaces').select('*').eq('id', bw.id).single();
    const ctx = { ws: bw.id, w, conv, contacto: { id: contactId, name: 'Cliente' }, perfil: null };
    const deshacer = fallarUpdate('appointments');
    let r;
    try {
      r = await bot._ejecutarHerramienta('cancelar_turno', { turno_id: t.id }, ctx);
    } finally {
      deshacer();
    }
    assert.equal(r.ok, false, JSON.stringify(r));
    assert.match(r.error, /No le digas que se hizo/);
    await esperarAvisos();
    const { count } = await db.from('notificaciones').select('id', { count: 'exact', head: true }).eq('workspace_id', bw.id).ilike('titulo', '%canceló su turno%');
    assert.equal(count, 0, 'no avisa una cancelación que no pasó');
    const { data: sigue } = await db.from('appointments').select('status').eq('id', t.id).single();
    assert.equal(sigue.status, 'confirmed');
    // Con la base bien, sí cancela
    const ok = await bot._ejecutarHerramienta('cancelar_turno', { turno_id: t.id }, ctx);
    assert.equal(ok.ok, true, JSON.stringify(ok));
  });

  it('AU-20 · si no se guardan los datos, registrar_datos no dice que se guardaron', async () => {
    const { conv, contactId } = await nuevaCharla('+5492494666005');
    const { data: w } = await db.from('workspaces').select('*').eq('id', bw.id).single();
    const deshacer = fallarUpdate('contacts');
    let r;
    try {
      r = await bot._ejecutarHerramienta('registrar_datos', { ciudad: 'Azul' }, { ws: bw.id, w, conv, contacto: { id: contactId, name: 'Cliente' }, perfil: null });
    } finally {
      deshacer();
    }
    assert.equal(r.ok, false);
  });

  it('AU-08 · el agente no ejecuta una herramienta que no se le ofreció a su rubro', async () => {
    const { conv, mensajeId } = await nuevaCharla('+5492494666006');
    bot._pruebasBot.simulador = (m) => (m.at(-1).role === 'tool' ? { role: 'assistant', content: '¿En qué te puedo ayudar?' } : herramienta('sacar_turno', { servicio: 'Corte', inicio: new Date(Date.now() + 86_400_000).toISOString() }));
    const r = await bot.atenderConBot({ workspaceId: bw.id, conversacionId: conv.id, mensajeId, espera: 0 });
    bot._pruebasBot.simulador = null;
    assert.equal(r.respondio, true, JSON.stringify(r));
    assert.ok(!r.herramientas.includes('sacar_turno'), 'no la ejecutó');
    const { count } = await db.from('appointments').select('id', { count: 'exact', head: true }).eq('workspace_id', bw.id).eq('source', 'whatsapp').gt('start_at', ahora());
    assert.equal(count, 1, 'solo el turno de la prueba anterior');
  });
});

describe('AU-17 · Pipo no se traba después de muchas preguntas ni con un adjunto largo', () => {
  it('acepta 41 mensajes y uno de 6000 caracteres (se queda con lo último y lo recorta)', async () => {
    const mensajes = Array.from({ length: 41 }, (_, i) => ({ rol: i % 2 ? 'asistente' : 'usuario', texto: i === 40 ? `[archivo notas.txt]: ${'x'.repeat(6000)}` : `pregunta ${i}` }));
    const r = await call('POST', '/api/asistente', { as: duena, body: { mensajes } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const p = [...ia._pedidosIA()].reverse().find((x) => x.uso === 'asistente');
    const delUsuario = p.mensajes.filter((m) => m.role === 'user');
    assert.ok(delUsuario.every((m) => m.content.length <= 4000));
  });
});

describe('AU-23 · un mensaje que llega no se pierde si la base falla al identificar la cuenta', () => {
  it('guardar el mensaje corta con error (el webhook contesta 500 y Zernio lo reintenta)', async () => {
    const { guardarMensajeZernio } = await import('../src/services/zernio-entrada.js');
    const { data: cc } = await db.from('cuentas_canal').select('proveedor_cuenta_id').eq('workspace_id', ws.id).single();
    const ev = { event: 'message.received', account: { accountId: cc.proveedor_cuenta_id }, message: { platform: 'whatsapp', platformMessageId: `wamid.b15bis${randomUUID().slice(0, 8)}`, direction: 'incoming', text: 'Hola', sender: { phoneNumber: '5492494555999', name: 'Nueva' } } };
    const deshacer = fallarLectura('cuentas_canal');
    try {
      await assert.rejects(() => guardarMensajeZernio(ev), /No se pudo leer la cuenta/);
    } finally {
      deshacer();
    }
    // Con la base bien, el mismo evento se guarda
    const g = await guardarMensajeZernio(ev);
    assert.ok(g?.mensaje?.id, 'se guardó al reintentar');
  });
});

describe('AU-58 · montos de gift cards con hasta dos decimales', () => {
  let pelu;
  before(async () => {
    pelu = await createWorkspace({ name: 'Gift B15 bis', members: [{ role: 'owner' }], extra: { plantillas: ['turnos'], primary_module: 'appointments' } });
  });
  after(async () => {
    await db.from('gift_cards').delete().eq('workspace_id', pelu.id);
  });

  it('rechaza 0,999 y acepta 48,50; al usarla, tampoco acepta 0,001', async () => {
    const mal = await call('POST', '/api/turnos/fidelidad/gift-cards', { as: pelu.users[0], body: { monto: 0.999, para_nombre: 'Prueba' } });
    assert.equal(mal.status, 400, JSON.stringify(mal.body));
    const bien = await call('POST', '/api/turnos/fidelidad/gift-cards', { as: pelu.users[0], body: { monto: 48.5, para_nombre: 'Prueba' } });
    assert.equal(bien.status, 201, JSON.stringify(bien.body));
    const usar = await call('POST', `/api/turnos/fidelidad/gift-cards/${bien.body.gift_card.id}/usar`, { as: pelu.users[0], body: { monto: 0.001 } });
    assert.equal(usar.status, 400, JSON.stringify(usar.body));
    const ok = await call('POST', `/api/turnos/fidelidad/gift-cards/${bien.body.gift_card.id}/usar`, { as: pelu.users[0], body: { monto: 10.25 } });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(Number(ok.body.gift_card.saldo), 38.25);
  });
});

describe('AU-29 · reactivar el agente destraba la charla derivada', () => {
  it('con la charla pausada y derivada, "Reactivar" deja al agente responder de nuevo', async () => {
    await db.from('conversaciones').update({ bot_pausado: true, derivada: true, derivada_motivo: 'Pidió una persona', derivada_at: ahora() }).eq('id', charlaLibre.id);
    const r = await call('PATCH', `/api/conversaciones/${charlaLibre.id}`, { as: duena, body: { bot_pausado: false } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const { data } = await db.from('conversaciones').select('bot_pausado, derivada, derivada_motivo').eq('id', charlaLibre.id).single();
    assert.deepEqual(data, { bot_pausado: false, derivada: false, derivada_motivo: null });
  });
});

describe('AU-24 · la cola de trabajos respeta su límite de trabajos a la vez', () => {
  it('tres pasadas pedidas juntas no pasan el límite', async () => {
    const trabajos = await import('../src/services/trabajos.js');
    let ahoraMismo = 0;
    let maximo = 0;
    let hechos = 0;
    trabajos.registrarManejador('prueba_b15bis', async () => {
      ahoraMismo++;
      maximo = Math.max(maximo, ahoraMismo);
      await new Promise((r) => setTimeout(r, 150));
      ahoraMismo--;
      hechos++;
    });
    const marca = randomUUID().slice(0, 8);
    const encolar = (desde, hasta) => Promise.all(Array.from({ length: hasta - desde }, (_, i) => trabajos.encolar({ tipo: 'prueba_b15bis', clave: `b15bis:${marca}:${desde + i}`, datos: {} })));
    await encolar(0, 5);
    try {
      // Una pasada toma 5; mientras los hace llegan 20 más y otras dos pasadas esperan su turno
      const pasadas = [trabajos.procesarTrabajos(), trabajos.procesarTrabajos(), trabajos.procesarTrabajos()];
      await new Promise((r) => setTimeout(r, 30));
      await encolar(5, 25);
      await Promise.all(pasadas);
      await trabajos.procesarTrabajos();
      assert.equal(hechos, 25, 'hizo todos');
      assert.ok(maximo <= trabajos.TRABAJOS_A_LA_VEZ, `como mucho ${trabajos.TRABAJOS_A_LA_VEZ} a la vez (hubo ${maximo})`);
    } finally {
      await db.from('trabajos').delete().like('clave', `b15bis:${marca}:%`);
    }
  });

  it('06/10: una charla lenta no frena a las demás (cada lugar libre toma la siguiente)', async () => {
    const trabajos = await import('../src/services/trabajos.js');
    const marca = randomUUID().slice(0, 8);
    let rapidasAntesDeLaLenta = null;
    let rapidas = 0;
    trabajos.registrarManejador('prueba_lugares', async (t) => {
      if (t.datos.lenta) {
        await new Promise((r) => setTimeout(r, 1500));
        rapidasAntesDeLaLenta = rapidas;
      } else {
        await new Promise((r) => setTimeout(r, 50));
        rapidas++;
      }
    });
    await trabajos.encolar({ tipo: 'prueba_lugares', clave: `lugares:${marca}:lenta`, datos: { lenta: true } });
    await Promise.all(Array.from({ length: 9 }, (_, i) => trabajos.encolar({ tipo: 'prueba_lugares', clave: `lugares:${marca}:${i}`, datos: {} })));
    try {
      await trabajos.procesarTrabajos({ limite: 3 });
      assert.equal(rapidas, 9, 'hizo todas');
      assert.equal(rapidasAntesDeLaLenta, 9, 'las rápidas no esperaron a la lenta');
    } finally {
      await db.from('trabajos').delete().like('clave', `lugares:${marca}:%`);
    }
  });
});

describe('AU-33 · con nombres parecidos el agente pregunta en vez de elegir el primero', () => {
  it('elige el exacto y, si hay varios parecidos, devuelve todos para preguntar', async () => {
    const { elegirPorNombre } = await import('../src/services/bot-agenda.js');
    const servicios = [{ name: 'Corte mujer' }, { name: 'Corte hombre' }, { name: 'Color' }];
    const crit = [(n, b) => n === b, (n, b) => n.includes(b) || b.includes(n)];
    assert.equal(elegirPorNombre(servicios, 'Color', crit).uno.name, 'Color');
    const corte = elegirPorNombre(servicios, 'corte', crit);
    assert.equal(corte.uno, null);
    assert.deepEqual(corte.varios.map((s) => s.name), ['Corte mujer', 'Corte hombre']);
    const equipo = [{ name: 'Ana López' }, { name: 'Ana Pérez' }, { name: 'Beto' }];
    const critP = [(n, b) => n === b, (n, b) => n.split(' ')[0] === b.split(' ')[0]];
    assert.equal(elegirPorNombre(equipo, 'Ana', critP).varios.length, 2, 'dos Ana: pregunta');
    assert.equal(elegirPorNombre(equipo, 'Ana Pérez', critP).uno.name, 'Ana Pérez');
  });

  it('el agente de turnos devuelve los parecidos y no saca el turno con el primero', async () => {
    const pelu = await createWorkspace({ name: 'Nombres B15 bis', members: [{ role: 'owner' }], extra: { plantillas: ['turnos'], primary_module: 'appointments' } });
    const dueña = pelu.users[0];
    for (const name of ['Corte mujer', 'Corte hombre']) {
      const r = await call('POST', '/api/turnos/servicios', { as: dueña, body: { name, duration_minutes: 30 } });
      assert.equal(r.status, 201, JSON.stringify(r.body));
    }
    const { data: w } = await db.from('workspaces').select('*').eq('id', pelu.id).single();
    const r = await bot._ejecutarHerramienta('turnos_libres', { servicio: 'corte' }, { ws: pelu.id, w, conv: null, contacto: null, perfil: null });
    assert.equal(r.ok, false);
    assert.deepEqual(r.servicios.sort(), ['Corte hombre', 'Corte mujer']);
    await db.from('services').delete().eq('workspace_id', pelu.id);
  });
});
