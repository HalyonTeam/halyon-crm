// CV-165 · debajo de la burbuja, si el cliente abrió el link del producto que
// le mandaste y cuándo: el link sale con un código corto y la página pública
// anota la apertura (recargar enseguida no suma).
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let w;
let conv;
let producto;

before(async () => {
  w = await createWorkspace({ name: 'Links CV165', members: [{ role: 'owner' }], extra: { plantillas: ['ventas'], products_enabled: true } });
  const { data: c } = await db.from('conversaciones').insert({ workspace_id: w.id, canal: 'whatsapp', cuenta: 'cuenta:cv165', contacto_ref: '+5492494000165' }).select('id').single();
  conv = c.id;
  const p = await call('POST', '/api/products', { as: w.users[0], body: { name: 'Mate de autor', precio: 8000, kind: 'fisico' } });
  producto = p.body.product ?? p.body;
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('CV-165 · el link abierto', () => {
  it('desde una charla, el link lleva su código; sin charla, no', async () => {
    const sin = await call('GET', `/api/products/${producto.id}/para-el-chat`, { as: w.users[0] });
    assert.doesNotMatch(sin.body.link, /[?&]e=/);
    const r = await call('GET', `/api/products/${producto.id}/para-el-chat?conversacion=${conv}`, { as: w.users[0] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const codigo = /[?&]e=([a-z0-9]+)/.exec(r.body.link)?.[1];
    assert.ok(codigo, r.body.link);
    assert.match(r.body.texto, new RegExp(`e=${codigo}`));

    // El cliente abre la página pública
    const token = new URL(r.body.link).pathname.split('/').pop();
    assert.equal((await call('GET', `/api/public/productos/${token}?e=${codigo}`)).status, 200);
    await new Promise((x) => setTimeout(x, 400));
    const d = await call('GET', `/api/conversaciones/${conv}`, { as: w.users[0] });
    const l = d.body.links.find((x) => x.codigo === codigo);
    assert.ok(l?.abierto_at, JSON.stringify(d.body.links));
    assert.equal(l.veces, 1);

    // Recargar enseguida no suma
    await call('GET', `/api/public/productos/${token}?e=${codigo}`);
    await new Promise((x) => setTimeout(x, 400));
    const otra = await call('GET', `/api/conversaciones/${conv}`, { as: w.users[0] });
    assert.equal(otra.body.links.find((x) => x.codigo === codigo).veces, 1);
  });

  it('un código inventado no anota nada', async () => {
    const { count: antes } = await db.from('links_enviados').select('*', { count: 'exact', head: true }).eq('workspace_id', w.id).not('abierto_at', 'is', null);
    const { data: p } = await db.from('products').select('share_token').eq('id', producto.id).single();
    await call('GET', `/api/public/productos/${p.share_token}?e=noexiste99`);
    const { count } = await db.from('links_enviados').select('*', { count: 'exact', head: true }).eq('workspace_id', w.id).not('abierto_at', 'is', null);
    assert.equal(count, antes);
  });

  it('proyecto: "Copiar" da el link con código y, cuando el cliente lo abre, la ficha lo dice', async () => {
    const { data: pr } = await db.from('projects').insert({ workspace_id: w.id, name: 'Web del cliente CV165' }).select('id').single();
    // Sin el link activo, no hay código
    assert.equal((await call('GET', `/api/projects/${pr.id}/share/envio`, { as: w.users[0] })).body.codigo, null);
    const share = await call('POST', `/api/projects/${pr.id}/share`, { as: w.users[0] });
    assert.equal(share.status, 200, JSON.stringify(share.body));
    const e1 = await call('GET', `/api/projects/${pr.id}/share/envio`, { as: w.users[0] });
    assert.ok(e1.body.codigo);
    assert.equal(e1.body.abierto, null);
    // Mirar la ficha otra vez no crea otro código mientras nadie lo abrió
    assert.equal((await call('GET', `/api/projects/${pr.id}/share/envio`, { as: w.users[0] })).body.codigo, e1.body.codigo);
    // El equipo abriendo el link sin código no cuenta; el cliente con el código, sí
    assert.equal((await call('GET', `/api/public/projects/${share.body.share_token}`)).status, 200);
    assert.equal((await call('GET', `/api/public/projects/${share.body.share_token}?e=${e1.body.codigo}`)).status, 200);
    await new Promise((x) => setTimeout(x, 400));
    const e2 = await call('GET', `/api/projects/${pr.id}/share/envio`, { as: w.users[0] });
    assert.equal(e2.body.abierto?.veces, 1, JSON.stringify(e2.body));
    assert.notEqual(e2.body.codigo, e1.body.codigo, 'abierto el anterior, el próximo copiado lleva uno nuevo');
  });
});
