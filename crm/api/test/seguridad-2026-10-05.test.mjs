// Arreglos de la auditoría de seguridad del 05/10/2026
// (docs/auditorias/seguridad-2026-10-05.md). Una prueba por punto arreglado.
process.env.ZERNIO_MODE = 'simulado';

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

after(async () => {
  await cleanup();
  await stopApi();
});

describe('Alto 5 · desde un demo no se crean empresas reales', () => {
  let demo;
  before(async () => {
    demo = await createWorkspace({ name: 'Demo seguridad', members: [{ role: 'owner' }], extra: { config: { demo: true } } });
  });
  it('el dueño del demo recibe 403 y no se crea nada', async () => {
    const [dueno] = demo.users;
    const r = await call('POST', '/api/me/empresas', { as: dueno, body: { nombre: 'Empresa real desde el demo' } });
    assert.equal(r.status, 403, JSON.stringify(r.body));
    assert.equal(r.body.code, 'demo');
    const { data } = await db.from('workspaces').select('id').eq('name', 'Empresa real desde el demo');
    assert.equal(data.length, 0);
  });
});

describe('Alto 2 · una invitación pendiente no saltea el segundo factor', () => {
  let empresa;
  const email = `invitada-2fa-${Date.now()}@test.halyon`;
  before(async () => {
    empresa = await createWorkspace({ name: 'Exige 2FA', members: [{ role: 'owner' }], extra: { config: { seguridad: { exigir_dos_pasos: true } } } });
    await db.from('team_members').insert({ workspace_id: empresa.id, email, name: 'Invitada', role: 'vendedor', status: 'pendiente' });
  });
  after(async () => {
    await db.from('team_members').delete().eq('email', email);
  });
  it('en su primer pedido ya le pide el segundo factor (antes pasaba sin él)', async () => {
    const r = await call('GET', '/api/contacts', { as: { uid: `invitada-${Date.now()}`, email } });
    assert.equal(r.status, 403, JSON.stringify(r.body));
    assert.equal(r.body.code, 'dos_pasos_requerido');
  });
});

describe('Alto 1 · el segundo factor va al mail guardado, aunque cambie el del login (Maxi, 06/10)', () => {
  let empresa;
  let duena;
  before(async () => {
    empresa = await createWorkspace({ name: 'Exige 2FA mail', members: [{ role: 'owner' }], extra: { config: { seguridad: { exigir_dos_pasos: true } } } });
    [duena] = empresa.users;
  });
  it('con otro mail en el login, igual le pide el segundo factor de su empresa', async () => {
    const r = await call('GET', '/api/contacts', { as: { uid: duena.uid, email: `otro-mail-${Date.now()}@test.halyon` } });
    assert.equal(r.status, 403, JSON.stringify(r.body));
    assert.equal(r.body.code, 'dos_pasos_requerido');
  });
  it('el código se manda al mail guardado en el CRM, no al nuevo', async () => {
    process.env.EMAIL_MODE = 'simulado';
    const { _mailsSimulados } = await import('../src/lib/email.js');
    const nuevo = `cambiado-${Date.now()}@test.halyon`;
    const r = await call('POST', '/api/cuenta/dos-pasos/codigo', { as: { uid: duena.uid, email: nuevo }, body: { motivo: 'entrar' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(_mailsSimulados.some((m) => m.to === duena.email), 'al guardado');
    assert.ok(!_mailsSimulados.some((m) => m.to === nuevo), 'nunca al del login nuevo');
  });
});

describe('Alto 6 · Google se conecta solo si confirma quien lo pidió (Maxi, 06/10)', () => {
  let w;
  let duena;
  let admin;
  before(async () => {
    w = await createWorkspace({ name: 'Google confirma', members: [{ role: 'owner' }, { role: 'admin' }] });
    [duena, admin] = w.users;
  });
  it('el state lleva quién lo pidió', async () => {
    const { signOAuthState, verifyOAuthState } = await import('../src/lib/oauth-state.js');
    const s = verifyOAuthState(signOAuthState({ workspaceId: w.id, moduleKey: 'sales', origin: '', uid: duena.uid }));
    assert.equal(s.uid, duena.uid);
  });
  it('otra persona no la confirma (y el link ya no sirve); quien la pidió, sí, una sola vez', async () => {
    const { _pendientesGoogle } = await import('../src/routes/google.js');
    const tokens = { access_token: 'a', refresh_token: 'r', expiry_date: Date.now() + 3600_000 };
    _pendientesGoogle.set('pendiente-ajena', { uid: duena.uid, workspaceId: w.id, moduleKey: 'sales', tokens, email: 'otra@gmail.com', vence: Date.now() + 60_000 });
    const ajena = await call('POST', '/api/integrations/google/confirmar', { as: admin, body: { pendiente: 'pendiente-ajena' } });
    assert.equal(ajena.status, 403, JSON.stringify(ajena.body));
    assert.equal((await call('POST', '/api/integrations/google/confirmar', { as: duena, body: { pendiente: 'pendiente-ajena' } })).status, 410, 'de un solo uso');
    _pendientesGoogle.set('pendiente-propia', { uid: duena.uid, workspaceId: w.id, moduleKey: 'sales', tokens, email: 'duena@gmail.com', vence: Date.now() + 60_000 });
    const ok = await call('POST', '/api/integrations/google/confirmar', { as: duena, body: { pendiente: 'pendiente-propia' } });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const { data } = await db.from('integrations').select('id').eq('workspace_id', w.id).eq('provider', 'google');
    assert.equal(data.length, 1);
    assert.equal((await call('POST', '/api/integrations/google/confirmar', { as: duena, body: { pendiente: 'pendiente-propia' } })).status, 410);
  });
});

describe('Alto 4 · "solo lo suyo" también al cambiar proyectos y reuniones, y en Hoy', () => {
  let w;
  let duena;
  let vende;
  let otro;
  let proyecto;
  let reunion;
  before(async () => {
    w = await createWorkspace({
      name: 'Solo lo suyo',
      members: [{ role: 'owner' }, { role: 'vendedor' }, { role: 'vendedor' }],
      extra: { plantillas: ['ventas'], sales_enabled: true, config: { equipo: { vendedor_ve: 'lo_suyo' } } },
    });
    [duena, vende, otro] = w.users;
    const { data: lead } = await db.from('leads').insert({ workspace_id: w.id, title: 'De otro', stage: 'nuevo', assigned_to: otro.memberId }).select('id').single();
    const { data: p } = await db.from('projects').insert({ workspace_id: w.id, name: 'Proyecto de otro', lead_id: lead.id, stage: 'nuevo' }).select('id').single();
    proyecto = p.id;
    const inicio = new Date(Date.now() + 60_000);
    const { data: r } = await db.from('reuniones').insert({ workspace_id: w.id, titulo: 'Reunión de otro', lead_id: lead.id, inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 1_800_000).toISOString() }).select('id').single();
    reunion = r.id;
  });
  it('el proyecto de la oportunidad de otro no se cambia ni se comparte (404)', async () => {
    assert.equal((await call('PATCH', `/api/projects/${proyecto}`, { as: vende, body: { name: 'Cambiado' } })).status, 404);
    assert.equal((await call('POST', `/api/projects/${proyecto}/share`, { as: vende })).status, 404);
    const { data } = await db.from('projects').select('name, share_enabled').eq('id', proyecto).single();
    assert.deepEqual(data, { name: 'Proyecto de otro', share_enabled: false });
    assert.equal((await call('PATCH', `/api/projects/${proyecto}`, { as: duena, body: { name: 'Lo cambia la dueña' } })).status, 200, 'la dueña sí');
  });
  it('la reunión de otro no se cambia ni se borra, y no aparece en su Hoy', async () => {
    assert.equal((await call('PATCH', `/api/reuniones/${reunion}`, { as: vende, body: { estado: 'cancelada' } })).status, 404);
    assert.equal((await call('DELETE', `/api/reuniones/${reunion}`, { as: vende })).status, 404);
    const hoy = await call('GET', '/api/hoy', { as: vende });
    assert.equal(hoy.status, 200, JSON.stringify(hoy.body));
    assert.ok(!(hoy.body.reuniones ?? []).some((r) => r.id === reunion));
    const deLaDuena = await call('GET', '/api/hoy', { as: duena });
    assert.ok((deLaDuena.body.reuniones ?? []).some((r) => r.id === reunion), 'la dueña sí la ve (la prueba mira el lugar correcto)');
    const { data } = await db.from('reuniones').select('estado, deleted_at').eq('id', reunion).single();
    assert.equal(data.deleted_at, null);
    assert.notEqual(data.estado, 'cancelada');
  });
});

describe('Medios 1, 2 y 3 · secciones, reasignar tareas y notas ajenas', () => {
  let w;
  let duena;
  let ana;
  let beto;
  let charla;
  let leadAna;
  let tareaBeto;
  before(async () => {
    w = await createWorkspace({
      name: 'Medios seguridad',
      members: [{ role: 'owner' }, { role: 'vendedor' }, { role: 'vendedor' }],
      extra: { plantillas: ['ventas'], sales_enabled: true, config: { equipo: { vendedor_ve: 'lo_suyo', accesos: { vendedor: { embudo: 'no', contactos: 'ver' } } } } },
    });
    [duena, ana, beto] = w.users;
    const { data: c } = await db.from('contacts').insert({ workspace_id: w.id, name: 'Cliente compartido' }).select('id').single();
    const { data: la } = await db.from('leads').insert({ workspace_id: w.id, title: 'De Ana', stage: 'nuevo', contact_id: c.id, assigned_to: ana.memberId }).select('id').single();
    const { data: lb } = await db.from('leads').insert({ workspace_id: w.id, title: 'De Beto', stage: 'nuevo', contact_id: c.id, assigned_to: beto.memberId }).select('id').single();
    leadAna = la.id;
    await db.from('notas').insert({ workspace_id: w.id, texto: 'Secreto de Beto', contact_id: c.id, lead_id: lb.id });
    const { data: t } = await db.from('tasks').insert({ workspace_id: w.id, title: 'Tarea de Beto', assigned_to: beto.memberId, status: 'pendiente' }).select('id').single();
    tareaBeto = t.id;
    const { data: conv } = await db.from('conversaciones').insert({ workspace_id: w.id, canal: 'whatsapp', cuenta: 'prueba:seguridad', contacto_ref: '+5491100009999', contact_id: c.id }).select('id').single();
    charla = conv.id;
  });
  it('medio 2: Ana no puede pasarse (ni dejar sin nadie) la tarea de Beto', async () => {
    const r = await call('PATCH', `/api/tasks/${tareaBeto}`, { as: ana, body: { assigned_to: ana.memberId } });
    assert.ok([403, 404].includes(r.status), JSON.stringify(r.body));
    const r2 = await call('PATCH', `/api/tasks/${tareaBeto}`, { as: ana, body: { assigned_to: null } });
    assert.ok([403, 404].includes(r2.status), JSON.stringify(r2.body));
    const { data } = await db.from('tasks').select('assigned_to').eq('id', tareaBeto).single();
    assert.equal(data.assigned_to, beto.memberId);
  });
  it('medio 3: en la oportunidad de Ana no aparece la nota de la oportunidad de Beto', async () => {
    const { data: cfg } = await db.from('workspaces').select('config').eq('id', w.id).single();
    await db.from('workspaces').update({ config: { ...cfg.config, equipo: { ...cfg.config.equipo, accesos: {} } } }).eq('id', w.id);
    const { olvidarAccesos } = await import('../src/services/accesos.js').catch(() => ({}));
    if (olvidarAccesos) olvidarAccesos(w.id);
    const r = await call('GET', `/api/leads/${leadAna}`, { as: ana });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(!(r.body.notas ?? []).some((n) => n.texto === 'Secreto de Beto'));
    const deLaDuena = await call('GET', `/api/leads/${leadAna}`, { as: duena });
    assert.ok((deLaDuena.body.notas ?? []).some((n) => n.texto === 'Secreto de Beto'), 'la dueña sí la ve');
    await db.from('workspaces').update({ config: cfg.config }).eq('id', w.id);
    if (olvidarAccesos) olvidarAccesos(w.id);
  });
  it('medio 1: sin Embudo la charla no trae oportunidades, y con Contactos en "ver" no se guarda el contacto desde la charla', async () => {
    const r = await call('GET', `/api/conversaciones/${charla}`, { as: duena });
    assert.ok((r.body.oportunidades ?? []).length >= 1, 'la dueña ve las oportunidades');
    const { data: m } = await db.from('team_members').select('id').eq('id', ana.memberId).single();
    assert.ok(m);
    await db.from('conversaciones').update({ asignada_a: ana.memberId }).eq('id', charla);
    const deAna = await call('GET', `/api/conversaciones/${charla}`, { as: ana });
    assert.equal(deAna.status, 200, JSON.stringify(deAna.body));
    assert.deepEqual(deAna.body.oportunidades, []);
    const guardar = await call('POST', `/api/conversaciones/${charla}/contacto`, { as: ana, body: { nombre: 'Otro nombre' } });
    assert.equal(guardar.status, 403, JSON.stringify(guardar.body));
  });
});

describe('Alto 3 · quien solo mira no recibe el link para cancelar', () => {
  let w;
  let duena;
  let lector;
  before(async () => {
    w = await createWorkspace({ name: 'Turnos seguridad', members: [{ role: 'owner' }, { role: 'viewer' }], extra: { plantillas: ['turnos'], appointments_enabled: true, primary_module: 'appointments' } });
    [duena, lector] = w.users;
    const inicio = new Date(Date.now() + 2 * 86_400_000);
    const { error } = await db.from('appointments').insert({ workspace_id: w.id, start_at: inicio.toISOString(), end_at: new Date(inicio.getTime() + 3_600_000).toISOString(), status: 'confirmed', token: `tok${Date.now()}`, contact_name_snapshot: 'Clienta' });
    if (error) throw error;
  });
  it('la dueña ve el token; solo lectura, no', async () => {
    const d = await call('GET', '/api/turnos', { as: duena });
    assert.equal(d.status, 200, JSON.stringify(d.body));
    assert.ok(d.body.turnos.length >= 1);
    assert.ok(d.body.turnos.every((t) => typeof t.token === 'string'), 'la dueña lo tiene');
    const l = await call('GET', '/api/turnos', { as: lector });
    assert.equal(l.status, 200, JSON.stringify(l.body));
    assert.ok(l.body.turnos.length >= 1);
    assert.ok(l.body.turnos.every((t) => !('token' in t)), JSON.stringify(l.body.turnos[0]));
    assert.ok(l.body.turnos.every((t) => t.contact_name_snapshot === 'Clienta'), 'lo demás llega igual');
  });
});

describe('Medio 6 · recursos', () => {
  it('un calendario inventado no crea una entrada nueva en el limitador (cuenta por IP)', async () => {
    const { _cubetas } = await import('../src/lib/limite.js');
    const token = `inventado${'x'.repeat(30)}${Date.now()}`;
    const r = await call('GET', `/api/public/calendario/${token}.ics`);
    assert.equal(r.status, 404);
    assert.ok(![..._cubetas.keys()].some((k) => k === `ics:${token}`));
  });
  it('el limitador no crece sin tope', async () => {
    const { dentroDelLimite, _cubetas } = await import('../src/lib/limite.js');
    for (let i = 0; i < 52_000; i++) dentroDelLimite(`prueba-tope:${i}`, 5, 3_600_000);
    assert.ok(_cubetas.size <= 50_000, String(_cubetas.size));
    for (const k of [..._cubetas.keys()]) if (k.startsWith('prueba-tope:')) _cubetas.delete(k);
  });
});

describe('Medio 9 · memoria de IA con sus oportunidades', () => {
  it('una memoria que salió con la oportunidad de otro no se ve', async () => {
    const { memoriaSinAjenas } = await import('../src/services/memoria-contacto.js');
    const memoria = { charlas: ['c1'], oportunidades: ['l-otro'] };
    assert.equal(memoriaSinAjenas(memoria, new Set(), new Set(['l-otro'])), false);
    assert.equal(memoriaSinAjenas(memoria, new Set(), new Set()), true);
    assert.equal(memoriaSinAjenas({ charlas: ['c1'] }, new Set(), new Set(['l-otro'])), true, 'una memoria sin oportunidades sigue igual');
  });
});

describe('Medio 5 · STARTTLS obligatorio sin romper el cifrado directo', () => {
  it('993 (cifrado directo, como la casilla de Halyon): sin doSTARTTLS (imapflow da error si están los dos); 143: STARTTLS obligatorio', async () => {
    const { opcionesImap } = await import('../src/lib/email.js');
    const base = { user: 'a@ejemplo.com', password: 'x' };
    const directo = opcionesImap({ ...base, imap: { host: 'imap.hostinger.com', port: 993 } });
    assert.equal(directo.secure, true);
    assert.notEqual(directo.doSTARTTLS, true);
    const starttls = opcionesImap({ ...base, imap: { host: 'imap.ejemplo.com', port: 143 } });
    assert.equal(starttls.secure, false);
    assert.equal(starttls.doSTARTTLS, true);
  });
});
