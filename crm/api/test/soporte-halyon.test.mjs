// CV-19 · Promover a alguien a "Soporte de Halyon" (Super Admin → Equipo de
// Halyon). La persona soporte entra con su login de siempre (la API la
// reconoce por su mail verificado o su uid), usa el panel de soporte (solo
// Empresas y "Entrar"), entra a las empresas con las reglas del modo soporte
// y escribe como el cliente en las cuentas de prueba. "Solo demos" (por
// defecto) la deja entrar únicamente a las demo. No usa nada de Super Admin.
// Y en las empresas demo, su dueño y sus administradores también pueden
// escribir como el cliente. Zernio, IA y mail simulados: no sale nada real.
import { randomBytes, randomUUID } from 'node:crypto';
process.env.SUPER_ADMIN_UID = `test-super-${randomBytes(4).toString('hex')}`;
process.env.ZERNIO_MODE = 'simulado';
process.env.IA_MODE = 'simulado';
process.env.EMAIL_MODE = 'simulado';
process.env.BOT_ESPERA_MS = '0';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi, tokenFor } from './helpers.mjs';

const { esperarCharlasDePrueba } = await import('../src/services/charla-prueba.js');
const { soporteDe } = await import('../src/services/soporte-halyon.js');

const maxi = { uid: process.env.SUPER_ADMIN_UID, email: `${process.env.SUPER_ADMIN_UID}@test.halyon` };
// Lucía: no es parte de ninguna empresa (va directo al panel de soporte)
const lucia = { uid: `test-lucia-${randomBytes(4).toString('hex')}`, email: `lucia-${randomBytes(3).toString('hex')}@test.halyon` };
const como = (id) => ({ 'x-halyon-soporte': id });

let demo; // empresa demo (config.demo)
let real; // empresa real
let otraReal; // otra empresa real, donde "Rosa" es admin y además soporte
let rosa; // admin de otraReal
let comun; // dueña de la empresa real (usuario común)
let charlaPrueba; // charla de una cuenta de prueba en la demo
let charlaRealDemo; // charla de una cuenta real (Zernio) en la demo
let charlaReal; // charla en la empresa real
let idLucia;
let idRosa;

async function cuenta(w, datos) {
  const id = randomUUID();
  const { data, error } = await db.from('cuentas_canal').insert({ id, workspace_id: w, clave: datos.clave ?? `cuenta:${id}`, estado: 'conectada', ...datos }).select('*').single();
  if (error) throw error;
  return data;
}
async function charla(w, c, ref, texto = 'Hola') {
  const { data: m, error } = await db
    .from('mensajes')
    .insert({ workspace_id: w, channel: c.canal, direction: 'inbound', waba_phone: c.clave, contact_phone: ref, type: 'text', body: texto, status: 'received', sent_at: new Date().toISOString() })
    .select('conversacion_id')
    .single();
  if (error) throw error;
  return m.conversacion_id;
}

before(async () => {
  demo = await createWorkspace({ name: 'Demo soporte', members: [{ role: 'owner' }, { role: 'admin' }, { role: 'vendedor' }], extra: { config: { demo: true } } });
  real = await createWorkspace({ name: 'Real soporte', members: [{ role: 'owner' }] });
  otraReal = await createWorkspace({ name: 'Otra real', members: [{ role: 'admin' }] });
  [comun] = real.users;
  [rosa] = otraReal.users;
  const prueba = await cuenta(demo.id, { canal: 'whatsapp', nombre: 'WhatsApp de prueba', clave: 'prueba:whatsapp', proveedor: 'simulado', datos: { prueba: true } });
  const zernioDemo = await cuenta(demo.id, { canal: 'whatsapp', nombre: 'WhatsApp', proveedor: 'zernio', proveedor_cuenta_id: `acc-${randomBytes(4).toString('hex')}` });
  const zernioReal = await cuenta(real.id, { canal: 'whatsapp', nombre: 'WhatsApp', proveedor: 'zernio', proveedor_cuenta_id: `acc-${randomBytes(4).toString('hex')}` });
  charlaPrueba = await charla(demo.id, prueba, '+5491100000931', 'Hola, ¿tienen turno?');
  charlaRealDemo = await charla(demo.id, zernioDemo, '+5492494000931');
  charlaReal = await charla(real.id, zernioReal, '+5492494000932');
});

after(async () => {
  await db.from('soporte_halyon').delete().in('email', [lucia.email, rosa.email]);
  for (const w of [demo, real, otraReal]) for (const t of ['trabajos', 'notificaciones', 'actividad', 'agent_runs', 'usage_events', 'cuentas_canal']) await db.from(t).delete().eq('workspace_id', w.id);
  await db.from('auditoria').delete().in('actor_uid', [maxi.uid, lucia.uid, rosa.uid]);
  await cleanup();
  await stopApi();
});

describe('CV-19 · un usuario común no usa nada de esto', () => {
  it('ni el panel de soporte, ni el Equipo de Halyon, ni el encabezado de soporte', async () => {
    const yo = await call('GET', '/api/soporte/yo', { as: comun });
    assert.equal(yo.status, 200);
    assert.equal(yo.body.rol, null);
    assert.equal((await call('GET', '/api/soporte/empresas', { as: comun })).status, 403);
    assert.equal((await call('POST', `/api/soporte/empresas/${demo.id}/entrar`, { as: comun })).status, 403);
    const h = await call('GET', '/api/workspace', { as: comun, headers: como(demo.id) });
    assert.deepEqual([h.status, h.body.code], [403, 'soporte_no_permitido']);
    assert.equal((await call('GET', '/api/super/equipo-halyon', { as: comun })).status, 403);
    assert.equal((await call('POST', '/api/super/equipo-halyon', { as: comun, body: { email: comun.email } })).status, 403, 'no se da el rol a sí misma');
    const w = await call('GET', '/api/workspace', { as: comun });
    assert.equal(w.body.soporte_halyon, null);
  });
});

describe('CV-19 · Super Admin → Equipo de Halyon', () => {
  it('suma a Lucía con "Solo demos" prendido por defecto (y queda en la auditoría)', async () => {
    const r = await call('POST', '/api/super/equipo-halyon', { as: maxi, body: { email: lucia.email.toUpperCase(), nombre: 'Lucía' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.persona.email, lucia.email, 'el mail queda en minúsculas');
    assert.equal(r.body.persona.solo_demos, true);
    idLucia = r.body.persona.id;
    const l = await call('GET', '/api/super/equipo-halyon', { as: maxi });
    assert.ok(l.body.equipo.some((p) => p.id === idLucia));
    const { data: aud } = await db.from('auditoria').select('accion, detalle').eq('actor_uid', maxi.uid).eq('accion', 'soporte_rol_dado');
    assert.ok(aud.some((a) => a.detalle.email === lucia.email && a.detalle.solo_demos === true));
  });

  it('no la suma dos veces, ni a un Super Admin, ni para empresas reales sin confirmar', async () => {
    const dos = await call('POST', '/api/super/equipo-halyon', { as: maxi, body: { email: lucia.email } });
    assert.deepEqual([dos.status, dos.body.code], [409, 'ya_es_soporte']);
    const reales = await call('POST', '/api/super/equipo-halyon', { as: maxi, body: { email: rosa.email, solo_demos: false } });
    assert.deepEqual([reales.status, reales.body.code], [409, 'confirmar_reales']);
    const r = await call('POST', '/api/super/equipo-halyon', { as: maxi, body: { email: rosa.email, nombre: 'Rosa' } });
    assert.equal(r.status, 201);
    idRosa = r.body.persona.id;
    const mal = await call('POST', '/api/super/equipo-halyon', { as: maxi, body: { email: 'esto no es un mail' } });
    assert.equal(mal.status, 400);
  });
});

describe('CV-19 · Lucía, soporte "Solo demos" y sin empresa propia', () => {
  it('la API la reconoce por su mail verificado: va directo al panel de soporte', async () => {
    const w = await call('GET', '/api/workspace', { as: lucia });
    assert.deepEqual([w.status, w.body.code], [403, 'solo_soporte']);
    const yo = await call('GET', '/api/soporte/yo', { as: lucia });
    assert.deepEqual([yo.body.rol, yo.body.solo_demos, yo.body.tiene_empresa], ['soporte', true, false]);
    const { data: fila } = await db.from('soporte_halyon').select('firebase_uid').eq('id', idLucia).single();
    assert.equal(fila.firebase_uid, lucia.uid, 'quedó guardado su uid');
  });

  it('con el mismo mail pero SIN verificar no es soporte', async () => {
    const impostor = { uid: `test-impostor-${randomBytes(3).toString('hex')}`, email: lucia.email, email_verified: false };
    assert.equal(await soporteDe(impostor), null, 'un mail sin verificar no alcanza');
    const otro = tokenFor(impostor.uid, lucia.email, { email_verified: false });
    const r = await call('GET', '/api/soporte/empresas', { as: otro });
    assert.ok([401, 403].includes(r.status), String(r.status));
    const h = await call('GET', '/api/workspace', { as: otro, headers: como(demo.id) });
    assert.ok([401, 403].includes(h.status), String(h.status));
  });

  it('el panel le muestra solo las empresas demo', async () => {
    const r = await call('GET', '/api/soporte/empresas', { as: lucia });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const ids = r.body.empresas.map((e) => e.id);
    assert.ok(ids.includes(demo.id));
    assert.ok(!ids.includes(real.id) && !ids.includes(otraReal.id), 'ninguna real');
    assert.ok(r.body.empresas.every((e) => e.demo === true));
  });

  it('no entra a una empresa real, ni forzándolo desde el navegador', async () => {
    const e = await call('POST', `/api/soporte/empresas/${real.id}/entrar`, { as: lucia });
    assert.deepEqual([e.status, e.body.code], [403, 'soporte_solo_demos']);
    for (const [m, p] of [['GET', '/api/workspace'], ['GET', '/api/contacts'], ['GET', '/api/conversaciones'], ['POST', '/api/contacts']]) {
      const r = await call(m, p, { as: lucia, headers: como(real.id), ...(m === 'POST' ? { body: { name: 'Forzado' } } : {}) });
      assert.deepEqual([r.status, r.body.code], [403, 'soporte_solo_demos'], `${m} ${p}`);
    }
    const { count } = await db.from('contacts').select('id', { count: 'exact', head: true }).eq('workspace_id', real.id).eq('name', 'Forzado');
    assert.equal(count, 0);
  });

  it('entra a la demo como su dueño (modo soporte) y queda en la auditoría', async () => {
    const e = await call('POST', `/api/soporte/empresas/${demo.id}/entrar`, { as: lucia });
    assert.equal(e.status, 200, JSON.stringify(e.body));
    const w = await call('GET', '/api/workspace', { as: lucia, headers: como(demo.id) });
    assert.equal(w.status, 200, JSON.stringify(w.body));
    assert.equal(w.body.soporte, true);
    assert.equal(w.body.soporte_demo, true, 'en la demo actúa como el dueño demo');
    assert.equal(w.body.role, 'owner');
    assert.equal(w.body.is_super_admin, false);
    const { data: aud } = await db.from('auditoria').select('accion, detalle, workspace_id').eq('actor_uid', lucia.uid).eq('accion', 'soporte_entrada');
    assert.ok(aud.some((a) => a.workspace_id === demo.id && a.detalle.como === 'soporte'));
  });

  it('usa "Como el cliente" en la cuenta de prueba, pero no en una cuenta real', async () => {
    const r = await call('POST', `/api/conversaciones/${charlaPrueba}/como-cliente`, { as: lucia, headers: como(demo.id), body: { texto: 'Quiero un turno el viernes' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    await esperarCharlasDePrueba();
    const c = await call('GET', '/api/conversaciones/prueba/cuentas', { as: lucia, headers: como(demo.id) });
    assert.deepEqual(c.body.cuentas.map((x) => x.nombre), ['WhatsApp de prueba']);
    const n = await call('POST', '/api/conversaciones/prueba/nueva', { as: lucia, headers: como(demo.id), body: { cuenta_id: c.body.cuentas[0].id, texto: 'Hola' } });
    assert.equal(n.status, 201, '"Charla de prueba" también');
    await esperarCharlasDePrueba();
    const realNo = await call('POST', `/api/conversaciones/${charlaRealDemo}/como-cliente`, { as: lucia, headers: como(demo.id), body: { texto: 'Falso' } });
    assert.deepEqual([realNo.status, realNo.body.code], [403, 'no_es_de_prueba']);
  });

  it('no usa nada de Super Admin: planes, altas, roles ni configuración', async () => {
    const rutas = [
      ['GET', '/api/super/empresas'],
      ['GET', `/api/super/empresas/${demo.id}`],
      ['POST', '/api/super/empresas', { nombre: 'Colada', plantillas: ['ventas'], dueno: { nombre: 'X', email: 'x@test.halyon' } }],
      ['PATCH', `/api/super/empresas/${demo.id}`, { plan_id: 'beta' }],
      ['POST', `/api/super/empresas/${demo.id}/archivar`, {}],
      ['GET', '/api/super/planes'],
      ['POST', '/api/super/planes', { id: 'colado', nombre: 'Colado' }],
      ['GET', '/api/super/equipo-halyon'],
      ['POST', '/api/super/equipo-halyon', { email: 'amiga@test.halyon' }],
      ['PATCH', `/api/super/equipo-halyon/${idLucia}`, { solo_demos: false, confirmar_reales: true }],
      ['DELETE', `/api/super/equipo-halyon/${idRosa}`],
      ['POST', `/api/super/empresas/${real.id}/soporte`, {}],
      ['GET', '/api/super/canales'],
      ['GET', '/api/super/resumen'],
    ];
    for (const [m, p, body] of rutas) {
      for (const headers of [{}, como(demo.id)]) {
        const r = await call(m, p, { as: lucia, headers, ...(body ? { body } : {}) });
        assert.equal(r.status, 403, `${m} ${p} ${headers['x-halyon-soporte'] ? '(como soporte)' : ''}: ${r.status}`);
      }
    }
    const { data } = await db.from('soporte_halyon').select('solo_demos').eq('id', idLucia).single();
    assert.equal(data.solo_demos, true, 'no se cambió a sí misma');
    const { count } = await db.from('workspaces').select('id', { count: 'exact', head: true }).ilike('name', 'Colada%');
    assert.equal(count, 0);
  });
});

describe('CV-19 · empresas reales y quitar el rol', () => {
  it('pasar a empresas reales pide confirmarlo; después entra con los límites de siempre', async () => {
    const sin = await call('PATCH', `/api/super/equipo-halyon/${idLucia}`, { as: maxi, body: { solo_demos: false } });
    assert.deepEqual([sin.status, sin.body.code], [409, 'confirmar_reales']);
    const con = await call('PATCH', `/api/super/equipo-halyon/${idLucia}`, { as: maxi, body: { solo_demos: false, confirmar_reales: true } });
    assert.equal(con.status, 200, JSON.stringify(con.body));
    assert.equal(con.body.persona.solo_demos, false);
    const w = await call('GET', '/api/workspace', { as: lucia, headers: como(real.id) });
    assert.equal(w.status, 200, 'enseguida, sin esperar el cache');
    assert.equal(w.body.soporte_demo, false, 'en una real no actúa como el dueño');
    const m = await call('POST', `/api/conversaciones/${charlaReal}/mensajes`, { as: lucia, headers: como(real.id), body: { texto: 'Hola' } });
    assert.deepEqual([m.status, m.body.code], [409, 'soporte_confirmar'], 'lo que le llega a un cliente pide confirmar');
    const yo = await call('PATCH', '/api/yo', { as: lucia, headers: como(real.id), body: { name: 'Lucía' } });
    assert.deepEqual([yo.status, yo.body.code], [403, 'soporte_sin_persona'], 'no es parte del equipo de la empresa');
    const cc = await call('POST', `/api/conversaciones/${charlaReal}/como-cliente`, { as: lucia, headers: como(real.id), body: { texto: 'Falso' } });
    assert.deepEqual([cc.status, cc.body.code], [403, 'no_es_de_prueba'], '"Como el cliente" sigue sin andar en cuentas reales');
    const { data: aud } = await db.from('auditoria').select('detalle').eq('actor_uid', maxi.uid).eq('accion', 'soporte_rol_cambiado');
    assert.ok(aud.some((a) => a.detalle.email === lucia.email && a.detalle.solo_demos === false));
  });

  it('quitarla le corta el acceso enseguida', async () => {
    const q = await call('DELETE', `/api/super/equipo-halyon/${idLucia}`, { as: maxi });
    assert.equal(q.status, 200);
    const w = await call('GET', '/api/workspace', { as: lucia, headers: como(demo.id) });
    assert.deepEqual([w.status, w.body.code], [403, 'soporte_no_permitido']);
    assert.equal((await call('GET', '/api/soporte/empresas', { as: lucia })).status, 403);
    const sin = await call('GET', '/api/workspace', { as: lucia });
    assert.deepEqual([sin.status, sin.body.code], [403, 'user_not_registered'], 'sin empresa ni rol, como cualquiera');
    const { data: aud } = await db.from('auditoria').select('detalle').eq('actor_uid', maxi.uid).eq('accion', 'soporte_rol_quitado');
    assert.ok(aud.some((a) => a.detalle.email === lucia.email));
  });
});

describe('CV-19 · soporte que además es parte de una empresa', () => {
  it('trabaja en su empresa como siempre y la app le ofrece el panel de soporte', async () => {
    const w = await call('GET', '/api/workspace', { as: rosa });
    assert.equal(w.status, 200);
    assert.equal(w.body.workspace.id, otraReal.id);
    assert.equal(w.body.role, 'admin');
    assert.deepEqual(w.body.soporte_halyon, { solo_demos: true });
    const yo = await call('GET', '/api/soporte/yo', { as: rosa });
    assert.deepEqual([yo.body.rol, yo.body.tiene_empresa], ['soporte', true]);
    const e = await call('GET', '/api/soporte/empresas', { as: rosa });
    assert.ok(e.body.empresas.some((x) => x.id === demo.id) && !e.body.empresas.some((x) => x.id === otraReal.id), 'solo demos: ni su propia empresa real aparece como soporte');
  });
});

// 05/10 (demo para clientes, `3415fae0`): en una demo puede cualquiera de su equipo, también el vendedor que la muestra
describe('CV-19 · en una empresa demo, su equipo escribe como el cliente', () => {
  it('dueño, admin y vendedor sí; en la cuenta real de la demo, nadie', async () => {
    const [dueno, admin, vendedor] = demo.users;
    for (const u of [dueno, admin, vendedor]) {
      const r = await call('POST', `/api/conversaciones/${charlaPrueba}/como-cliente`, { as: u, body: { texto: `Hola, soy la prueba de ${u.role}` } });
      assert.equal(r.status, 201, `${u.role}: ${JSON.stringify(r.body)}`);
      await esperarCharlasDePrueba();
      const v = await call('GET', `/api/conversaciones/${charlaPrueba}`, { as: u });
      assert.equal(v.body.conversacion.prueba.como_cliente, true);
    }
    const realNo = await call('POST', `/api/conversaciones/${charlaRealDemo}/como-cliente`, { as: dueno, body: { texto: 'Falso' } });
    assert.deepEqual([realNo.status, realNo.body.code], [403, 'no_es_de_prueba'], 'en la cuenta real de la demo, tampoco');
  });
});
