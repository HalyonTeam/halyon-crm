// Los canales de cada plan (05/10): cuántos de cada tipo y en total, y los
// canales extra que carga Super Admin. Sin Meta Tech Provider cada canal le
// cuesta a Halyon, así que el plan los cuenta.
process.env.ZERNIO_MODE = 'simulado';

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';
import { cabeOtroCanal, canalesDeMas, copiaDelPlan, incluyeDe, planDelCatalogo, textoCanalesDelPlan, textoCanalLleno, topesDeCanales } from '../src/services/planes.js';
import { PLANES_BETA } from '../src/services/planes-beta.js';

// 08/10 (Maxi): canales a elección (cualquier combinación de WhatsApp, Instagram y Facebook)
const INICIAL = { whatsapp: null, instagram: null, facebook: null, total: 1 };
const NEGOCIO = { whatsapp: null, instagram: null, facebook: null, total: 2 };
const PRO = { whatsapp: null, instagram: null, facebook: null, total: 4 };
const GRATIS = { whatsapp: 0, instagram: 0, facebook: 0, total: 0 };
const nada = { whatsapp: 0, instagram: 0, facebook: 0 };

describe('Canales del plan: la regla', () => {
  it('Inicial: 1 canal a elección entre WhatsApp, Instagram y Facebook', () => {
    for (const canal of ['whatsapp', 'instagram', 'facebook']) assert.equal(cabeOtroCanal({ usadas: nada, topes: INICIAL, canal }), true);
    assert.equal(cabeOtroCanal({ usadas: { ...nada, whatsapp: 1 }, topes: INICIAL, canal: 'instagram' }), false, 'ya usó su canal');
    assert.equal(cabeOtroCanal({ usadas: { ...nada, whatsapp: 1 }, topes: INICIAL, extras: 1, canal: 'instagram' }), true, 'con un canal extra entra otro');
  });

  it('Negocio: 2 canales como quiera combinarlos; el extra sirve para cualquier tipo', () => {
    assert.equal(cabeOtroCanal({ usadas: { ...nada, whatsapp: 1 }, topes: NEGOCIO, canal: 'whatsapp' }), true, 'dos WhatsApp');
    assert.equal(cabeOtroCanal({ usadas: { ...nada, instagram: 1 }, topes: NEGOCIO, canal: 'facebook' }), true, 'un Instagram y un Facebook');
    assert.equal(cabeOtroCanal({ usadas: { ...nada, whatsapp: 2 }, topes: NEGOCIO, canal: 'instagram' }), false, 'ya usó los dos');
    assert.equal(cabeOtroCanal({ usadas: { ...nada, whatsapp: 2 }, topes: NEGOCIO, extras: 1, canal: 'instagram' }), true);
    assert.equal(cabeOtroCanal({ usadas: { whatsapp: 2, instagram: 1, facebook: 0 }, topes: NEGOCIO, extras: 1, canal: 'facebook' }), false, 'el extra ya lo usó el Instagram');
  });

  it('Pro: 4 canales en total (no 8)', () => {
    assert.equal(cabeOtroCanal({ usadas: { whatsapp: 3, instagram: 0, facebook: 0 }, topes: PRO, canal: 'whatsapp' }), true);
    assert.equal(cabeOtroCanal({ usadas: { whatsapp: 2, instagram: 2, facebook: 0 }, topes: PRO, canal: 'facebook' }), false);
    assert.equal(canalesDeMas({ whatsapp: 5, instagram: 1, facebook: 0 }, PRO), 2);
  });

  it('Gratis: ningún canal; un plan sin "canales" usa cuentas por canal, como antes', () => {
    for (const canal of ['whatsapp', 'instagram', 'facebook']) assert.equal(cabeOtroCanal({ usadas: nada, topes: GRATIS, canal }), false);
    assert.deepEqual(topesDeCanales({ cuentas_por_canal: 3 }), { whatsapp: 3, instagram: 3, facebook: 3, total: null });
    assert.deepEqual(topesDeCanales({ cuentas_por_canal: null }), { whatsapp: null, instagram: null, facebook: null, total: null });
  });

  it('Beta (15/10, Maxi): 1 canal a elección entre WhatsApp e Instagram, sin Facebook', () => {
    const beta = topesDeCanales(PLANES_BETA.find((p) => p.id === 'beta'));
    for (const canal of ['whatsapp', 'instagram']) assert.equal(cabeOtroCanal({ usadas: nada, topes: beta, canal }), true);
    assert.equal(cabeOtroCanal({ usadas: nada, topes: beta, canal: 'facebook' }), false, 'Facebook no entra');
    assert.equal(cabeOtroCanal({ usadas: { ...nada, whatsapp: 1 }, topes: beta, canal: 'instagram' }), false, 'ya usó su canal');
    assert.equal(cabeOtroCanal({ usadas: { ...nada, instagram: 1 }, topes: beta, canal: 'whatsapp' }), false, 'ya usó su canal');
    assert.equal(textoCanalesDelPlan(beta), '1 canal a elección (WhatsApp o Instagram)');
    assert.match(textoCanalLleno({ topes: beta, usadas: { ...nada, whatsapp: 1 }, canal: 'instagram' }), /incluye 1 canal \(WhatsApp o Instagram\) y ya está conectado/);
  });

  it('los textos dicen lo que incluye el plan y cuánto sale uno más', () => {
    assert.equal(textoCanalesDelPlan(INICIAL), '1 canal a elección (WhatsApp, Instagram o Facebook)');
    assert.equal(textoCanalesDelPlan(NEGOCIO), '2 canales a elección (WhatsApp, Instagram o Facebook)');
    assert.equal(textoCanalesDelPlan(PRO), '4 canales a elección (WhatsApp, Instagram o Facebook)');
    assert.equal(textoCanalesDelPlan(GRATIS), 'Sin canales ni chats');
    assert.match(textoCanalLleno({ topes: GRATIS, usadas: nada, canal: 'whatsapp' }), /no incluye canales/);
    assert.match(textoCanalLleno({ topes: INICIAL, usadas: { ...nada, whatsapp: 1 }, canal: 'instagram' }), /^Tu plan incluye 1 canal \(WhatsApp, Instagram o Facebook\) y ya está conectado\. Para tener más, pasate al plan Negocio/);
    assert.match(textoCanalLleno({ topes: NEGOCIO, usadas: { whatsapp: 2, instagram: 0, facebook: 0 }, canal: 'facebook', extraUsd: 5 }), /^Tu plan incluye 2 canales \(WhatsApp, Instagram o Facebook\) y ya están todos\. Un canal más sale US\$ 5 por mes/);
  });

  it('"Qué incluye" del catálogo sale de los canales', async () => {
    const negocio = await planDelCatalogo('negocio');
    assert.deepEqual(negocio.canales, NEGOCIO);
    assert.equal(negocio.canal_extra_usd, 5);
    const lineas = incluyeDe(negocio);
    assert.ok(lineas.includes('2 canales a elección (WhatsApp, Instagram o Facebook)'));
    assert.ok(!lineas.includes('Chats de WhatsApp, Instagram y Facebook'), 'la línea de canales ya lo dice');
    assert.ok(lineas.includes('Canal extra: US$ 5 por mes'));
    assert.ok(!lineas.includes('Facebook e Instagram'), 'no se repite');
  });
});

describe('Canales del plan: al conectar', () => {
  let w;
  let dueña;
  const cuenta = (canal) => {
    const id = randomUUID();
    return db.from('cuentas_canal').insert({ id, workspace_id: w.id, canal, nombre: canal, clave: `cuenta:${id}`, proveedor: 'zernio', proveedor_cuenta_id: `acc${id.slice(0, 8)}`, estado: 'conectada' });
  };

  before(async () => {
    const inicial = await planDelCatalogo('inicial');
    w = await createWorkspace({ name: 'Plan Inicial', members: [{ role: 'owner' }], extra: { config: { plan: copiaDelPlan(inicial) } } });
    [dueña] = w.users;
  });

  after(async () => {
    await db.from('cuentas_canal').delete().eq('workspace_id', w.id);
    await cleanup();
    await stopApi();
  });

  it('Inicial con su WhatsApp: Instagram no entra y el aviso lo explica; Canales lo muestra', async () => {
    await cuenta('whatsapp');
    const r = await call('POST', '/api/canales/conectar', { as: dueña, body: { canal: 'instagram' } });
    assert.equal(r.status, 402, JSON.stringify(r.body));
    assert.equal(r.body.code, 'plan_sin_lugar');
    assert.match(r.body.error, /1 canal \(WhatsApp, Instagram o Facebook\) y ya está conectado/);
    const lista = await call('GET', '/api/canales', { as: dueña });
    assert.equal(lista.body.plan_canales, '1 canal a elección (WhatsApp, Instagram o Facebook)');
    assert.equal(lista.body.lugar.instagram.hay, false);
    assert.match(lista.body.lugar.instagram.texto, /ya está conectado/);
  });

  it('con un canal extra cargado por Super Admin, entra', async () => {
    const { data } = await db.from('workspaces').select('config').eq('id', w.id).single();
    await db.from('workspaces').update({ config: { ...data.config, plan: { ...data.config.plan, extras: { usuarios: 0, cuentas: 1 } } } }).eq('id', w.id);
    const lista = await call('GET', '/api/canales', { as: dueña });
    assert.equal(lista.body.plan_canales, '1 canal a elección (WhatsApp, Instagram o Facebook) + 1 canal extra');
    assert.equal(lista.body.lugar.instagram.hay, true);
  });
});
