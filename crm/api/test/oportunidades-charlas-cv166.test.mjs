// CV-166 · elegir varias charlas y que Pipo proponga las oportunidades: no
// guarda nada, respeta el embudo de la empresa y no duplica las que ya tienen.
process.env.IA_MODE = 'simulado';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let w;
let nueva;
let conOportunidad;

const mensaje = (tel, body) => ({
  workspace_id: w.id,
  channel: 'whatsapp',
  direction: 'inbound',
  waba_phone: 'cuenta:cv166',
  contact_phone: tel,
  type: 'text',
  body,
  status: 'received',
  external_id: `wamid.CV166${randomBytes(6).toString('hex')}`,
  sent_at: new Date().toISOString(),
});

before(async () => {
  w = await createWorkspace({ name: 'Charlas CV166', members: [{ role: 'owner' }, { role: 'viewer' }], extra: { plantillas: ['ventas'], ai_features_enabled: true } });
  await db.from('mensajes').insert([mensaje('+5492494000661', 'Hola! Tengo una bicicletería y quiero una web, ¿me pasan info?'), mensaje('+5492494000662', 'Quería el presupuesto que hablamos')]);
  const { data: convs } = await db.from('conversaciones').select('id, contacto_ref').eq('workspace_id', w.id);
  nueva = convs.find((c) => c.contacto_ref === '+5492494000661').id;
  conOportunidad = convs.find((c) => c.contacto_ref === '+5492494000662').id;
  const { data: c } = await db.from('contacts').insert({ workspace_id: w.id, name: 'Ana', phone: '+5492494000662' }).select('id').single();
  await db.from('conversaciones').update({ contact_id: c.id }).eq('id', conOportunidad);
  await db.from('leads').insert({ workspace_id: w.id, title: 'Presupuesto de Ana', stage: 'contactado', contact_id: c.id });
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('CV-166 · oportunidades de varias charlas', () => {
  it('propone una por charla, con una etapa del embudo, sin guardar nada', async () => {
    const { count: antes } = await db.from('leads').select('*', { count: 'exact', head: true }).eq('workspace_id', w.id);
    const r = await call('POST', '/api/ia/oportunidades-de-charlas', { as: w.users[0], body: { ids: [nueva, conOportunidad] } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const p = r.body.propuestas.find((x) => x.conversacion_id === nueva);
    assert.equal(p.crear, true);
    assert.ok(p.titulo);
    assert.ok(['nuevo', 'contactado', 'interesado', 'reunion', 'seguimiento', 'propuesta'].includes(p.etapa), p.etapa);
    const ya = r.body.propuestas.find((x) => x.conversacion_id === conOportunidad);
    assert.equal(ya.ya_tiene.titulo, 'Presupuesto de Ana');
    const { count } = await db.from('leads').select('*', { count: 'exact', head: true }).eq('workspace_id', w.id);
    assert.equal(count, antes, 'no guarda nada');
  });

  it('solo lectura no puede, y más de 10 charlas tampoco', async () => {
    assert.equal((await call('POST', '/api/ia/oportunidades-de-charlas', { as: w.users[1], body: { ids: [nueva] } })).status, 403);
    const muchas = Array.from({ length: 11 }, () => nueva);
    assert.equal((await call('POST', '/api/ia/oportunidades-de-charlas', { as: w.users[0], body: { ids: muchas } })).status, 400);
  });

  it('también con comentarios de Instagram (la publicación y lo que escribió)', async () => {
    const cuenta = randomUUID();
    const { error: ec } = await db.from('cuentas_canal').insert({ id: cuenta, workspace_id: w.id, canal: 'instagram', nombre: 'Instagram', clave: `cuenta:${cuenta}`, proveedor: 'zernio', proveedor_cuenta_id: `acc-${cuenta.slice(0, 6)}`, estado: 'conectada' });
    if (ec) throw ec;
    const { data: k, error } = await db.from('comentarios').insert({ workspace_id: w.id, cuenta_id: cuenta, plataforma: 'instagram', externo_id: `c-${cuenta.slice(0, 8)}`, post_externo_id: 'p1', post_texto: 'Webs para comercios', autor_usuario: 'bici.tandil', autor_nombre: 'Bici Tandil', texto: '¿Cuánto sale una web así?' }).select('id').single();
    if (error) throw error;
    const r = await call('POST', '/api/ia/oportunidades-de-charlas', { as: w.users[0], body: { comentarios: [k.id] } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const p = r.body.propuestas.find((x) => x.comentario_id === k.id);
    assert.equal(p.crear, true);
    assert.equal(p.canal, 'instagram');
    assert.equal(p.contacto_ref, 'Bici Tandil');
    assert.equal((await call('POST', '/api/ia/oportunidades-de-charlas', { as: w.users[0], body: {} })).status, 400);
  });
});
