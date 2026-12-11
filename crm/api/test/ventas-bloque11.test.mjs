// Bloque 11 de la etapa 4 · Rubro Ventas.
//  V1 Productos dentro de Ventas: catálogo (precio en pesos, foto subida,
//     stock opcional), la página pública del producto y el texto para el chat.
//  V3 Oportunidades para recuperar: lo de Hoy (PR-1), también en el Embudo.
//  V4 Qué genera plata: por origen, con montos solo para quien los ve.
//  V5 Opciones del embudo (qué necesita, datos extra) desde Embudo.
// Con pruebas de permisos (montos, solo lectura) y aislamiento entre empresas.
process.env.IA_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const { olvidarPermisos } = await import('../src/services/permisos.js');

let ventas;
let turnos;
let duena;
let lectura;
let producto;

before(async () => {
  ventas = await createWorkspace({ name: 'Ventas B11', members: [{ role: 'owner' }, { role: 'viewer' }, { role: 'vendedor' }], extra: { plantillas: ['ventas'], ai_features_enabled: true } });
  duena = ventas.users[0];
  lectura = ventas.users[1];
  turnos = await createWorkspace({ name: 'Turnos B11', members: [{ role: 'owner' }], extra: { plantillas: ['turnos'], sales_enabled: false, appointments_enabled: true } });
});

after(async () => {
  for (const ws of [ventas, turnos]) {
    await db.from('products').delete().eq('workspace_id', ws.id);
    await db.from('product_categories').delete().eq('workspace_id', ws.id);
  }
  await cleanup();
  await stopApi();
});

describe('V1 · Productos dentro de Ventas', () => {
  it('quien vende carga un producto con precio en pesos y stock; queda con su link público', async () => {
    const r = await call('POST', '/api/products', { as: duena, body: { name: 'Remera Halyon', description: 'Algodón peinado, talles S a XL', precio: 18500, moneda: 'ARS', kind: 'fisico', stock: 12 } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    producto = r.body.product;
    assert.equal(producto.precio, 18500);
    assert.equal(producto.moneda, 'ARS');
    assert.match(producto.share_token, /^[a-f0-9]{32}$/);
    const lista = await call('GET', '/api/products', { as: duena });
    assert.equal(lista.status, 200);
    assert.ok(lista.body.products.some((p) => p.id === producto.id));
    // Cambiar el precio a dólares
    const c = await call('PATCH', `/api/products/${producto.id}`, { as: duena, body: { precio: 25, moneda: 'USD' } });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    assert.equal(c.body.product.moneda, 'USD');
    assert.equal(c.body.product.precio, 25);
    await call('PATCH', `/api/products/${producto.id}`, { as: duena, body: { precio: 18500, moneda: 'ARS' } });
  });

  it('una empresa solo de turnos no tiene Productos; solo lectura no carga', async () => {
    const r = await call('GET', '/api/products', { as: turnos.users[0] });
    assert.equal(r.status, 403);
    const l = await call('POST', '/api/products', { as: lectura, body: { name: 'No', precio: 1 } });
    assert.equal(l.status, 403);
  });

  it('el catálogo lo carga quien administra; ventas lo lee para mandarlo por chat', async () => {
    const vendedora = ventas.users[2];
    assert.equal((await call('GET', '/api/products', { as: vendedora })).status, 200);
    assert.equal((await call('GET', `/api/products/${producto.id}/para-el-chat`, { as: vendedora })).status, 200);
    assert.equal((await call('POST', '/api/products', { as: vendedora, body: { name: 'De la vendedora', precio: 1 } })).status, 403);
    assert.equal((await call('PATCH', `/api/products/${producto.id}`, { as: vendedora, body: { precio: 1 } })).status, 403);
    assert.equal((await call('DELETE', `/api/products/${producto.id}`, { as: vendedora })).status, 403);
    assert.equal((await call('POST', '/api/product-categories', { as: vendedora, body: { name: 'No' } })).status, 403);
    const { data } = await db.from('products').select('precio, deleted_at').eq('id', producto.id).single();
    assert.equal(Number(data.precio), Number(producto.precio), 'el precio no cambió');
    assert.equal(data.deleted_at, null);
  });

  it('los datos del producto se revisan antes de guardar', async () => {
    const mal = [{ name: 12345 }, { name: '   ' }, { name: 'x'.repeat(201) }, { name: 'Ok', precio: -5 }, { name: 'Ok', precio: 'mucho' }, { name: 'Ok', stock: 1e15 }, { name: 'Ok', tags: 'no es lista' }, { name: 'Ok', image_url: 'javascript:alert(1)' }];
    for (const body of mal) {
      const r = await call('POST', '/api/products', { as: duena, body });
      assert.equal(r.status, 400, `${JSON.stringify(body)} → ${r.status} ${JSON.stringify(r.body)}`);
    }
    assert.equal((await call('PATCH', `/api/products/${producto.id}`, { as: duena, body: { name: 999 } })).status, 400);
    const largo = await call('PATCH', `/api/products/${producto.id}`, { as: duena, body: { description: 'a'.repeat(5000) } });
    assert.equal(largo.status, 200, JSON.stringify(largo.body));
    assert.equal(largo.body.product.description.length, 2000, 'la descripción se corta');
    await call('PATCH', `/api/products/${producto.id}`, { as: duena, body: { description: producto.description ?? null } });
  });

  it('la foto se sube (jpg, png o webp, hasta 5 MB) y vuelve como link firmado', async () => {
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fe0d0a0000000049454e44ae426082', 'hex');
    const r = await call('POST', `/api/products/${producto.id}/foto`, { as: duena, body: png, headers: { 'content-type': 'image/png' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(r.body.product.image_path);
    assert.match(r.body.product.image_url, /^https?:\/\//);
    const mal = await call('POST', `/api/products/${producto.id}/foto`, { as: duena, body: 'hola', headers: { 'content-type': 'text/plain' } });
    assert.equal(mal.status, 415);
    // Al subir otra, la anterior se borra (no quedan archivos sueltos)
    const anterior = r.body.product.image_path;
    const otra = await call('POST', `/api/products/${producto.id}/foto`, { as: duena, body: png, headers: { 'content-type': 'image/png' } });
    assert.equal(otra.status, 200, JSON.stringify(otra.body));
    assert.notEqual(otra.body.product.image_path, anterior);
    const carpeta = anterior.split('/').slice(0, -1).join('/');
    const { data: quedan } = await db.storage.from('medios').list(carpeta);
    assert.ok(!(quedan ?? []).some((f) => anterior.endsWith(f.name)), 'la foto anterior ya no está');
    assert.ok((quedan ?? []).some((f) => otra.body.product.image_path.endsWith(f.name)), 'la nueva sí');
    // Un archivo que dice ser una foto y no lo es, tampoco entra
    const disfrazado = await call('POST', `/api/products/${producto.id}/foto`, { as: duena, body: Buffer.from('<html><script>alert(1)</script></html>'), headers: { 'content-type': 'image/png' } });
    assert.equal(disfrazado.status, 415, JSON.stringify(disfrazado.body));
    const { esEsaImagen } = await import('../src/routes/productos-ventas.js');
    assert.equal(esEsaImagen(png, 'image/png'), true);
    assert.equal(esEsaImagen(png, 'image/jpeg'), false);
    assert.equal(esEsaImagen(Buffer.from('RIFF\0\0\0\0WEBPVP8 ', 'latin1'), 'image/webp'), true);
    assert.equal(esEsaImagen(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]), 'image/jpeg'), true);
  });

  it('el texto para el chat lleva nombre, precio, descripción y el link; y la página pública lo muestra sin login', async () => {
    const r = await call('GET', `/api/products/${producto.id}/para-el-chat`, { as: duena });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.match(r.body.texto, /^Remera Halyon · \$ 18\.500\nAlgodón peinado/);
    assert.match(r.body.texto, /\/producto\/[a-f0-9]{32}$/);
    assert.ok(r.body.foto, 'la foto para mandarla como tarjeta');
    const pub = await call('GET', `/api/public/productos/${producto.share_token}`);
    assert.equal(pub.status, 200, JSON.stringify(pub.body));
    assert.equal(pub.body.producto.nombre, 'Remera Halyon');
    assert.equal(pub.body.producto.precio, 18500);
    assert.equal(pub.body.producto.hay_stock, true);
    assert.ok(pub.body.producto.foto);
    assert.match(pub.body.producto.empresa.nombre, /Ventas B11/);
    assert.doesNotMatch(JSON.stringify(pub.body), /workspace_id|share_token|kapso|zernio/i, 'sin ids internos ni proveedor');
    // Un link inventado o un producto inactivo no se ven
    assert.equal((await call('GET', '/api/public/productos/00000000000000000000000000000000')).status, 404);
    await call('PATCH', `/api/products/${producto.id}`, { as: duena, body: { active: false } });
    assert.equal((await call('GET', `/api/public/productos/${producto.share_token}`)).status, 404);
    await call('PATCH', `/api/products/${producto.id}`, { as: duena, body: { active: true } });
  });

  it('otra empresa no ve ni cambia el producto', async () => {
    const r = await call('GET', `/api/products/${producto.id}/para-el-chat`, { as: turnos.users[0] });
    assert.ok([403, 404].includes(r.status));
    const otra = await createWorkspace({ name: 'Otra ventas', members: [{ role: 'owner' }], extra: { plantillas: ['ventas'] } });
    const f = await call('POST', `/api/products/${producto.id}/foto`, { as: otra.users[0], body: Buffer.from('x'), headers: { 'content-type': 'image/png' } });
    assert.equal(f.status, 404);
    const c = await call('PATCH', `/api/products/${producto.id}`, { as: otra.users[0], body: { name: 'hackeado' } });
    assert.equal(c.status, 404);
  });
});

describe('V5 · opciones del embudo desde Embudo', () => {
  it('el dueño define qué puede necesitar cada oportunidad y qué datos se cargan; el agente y las fichas los usan', async () => {
    const r = await call('PUT', '/api/embudo/opciones', { as: duena, body: { necesidades: [{ nombre: 'Página web', titulo: 'Quiere una web' }, { nombre: 'Tienda online' }], campos: [{ nombre: 'Presupuesto' }, { nombre: 'Para cuándo', tipo: 'texto' }] } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.necesidades.map((n) => n.id), ['pagina_web', 'tienda_online']);
    assert.equal(r.body.necesidades[0].titulo, 'Quiere una web');
    assert.deepEqual(r.body.campos.map((c) => c.id), ['presupuesto', 'para_cuando']);
    const ws = await call('GET', '/api/workspace', { as: duena });
    assert.deepEqual(ws.body.workspace.embudo.necesidades.map((n) => n.nombre), ['Página web', 'Tienda online']);
    // Una oportunidad ya acepta la necesidad nueva y el campo nuevo
    const l = await call('POST', '/api/leads', { as: duena, body: { title: 'Web para Sofía', necesidad: 'tienda_online', campos: { presupuesto: 'hasta $ 300.000' } } });
    assert.equal(l.status, 201, JSON.stringify(l.body));
    assert.equal(l.body.lead.necesidad, 'tienda_online');
    const mal = await call('POST', '/api/leads', { as: duena, body: { title: 'x', necesidad: 'inventada' } });
    assert.equal(mal.status, 400);
  });

  it('no se puede sacar una opción que ya usan oportunidades; solo dueños y administradores', async () => {
    const r = await call('PUT', '/api/embudo/opciones', { as: duena, body: { necesidades: [{ id: 'pagina_web', nombre: 'Página web' }], campos: [] } });
    assert.equal(r.status, 409, JSON.stringify(r.body));
    const v = await call('PUT', '/api/embudo/opciones', { as: ventas.users[2], body: { necesidades: [], campos: [] } });
    assert.equal(v.status, 403);
  });
});

describe('V4 · qué genera plata', () => {
  it('el reporte agrupa por origen: charlas, oportunidades, ganadas y plata (solo para quien ve montos)', async () => {
    const ahora = new Date().toISOString();
    const { error: eLeads } = await db.from('leads').insert([
      { workspace_id: ventas.id, title: 'Ganada por Instagram', stage: 'ganado', channel: 'instagram', monto: 120000, moneda: 'ARS', cerrada_at: ahora },
      { workspace_id: ventas.id, title: 'Abierta por Instagram', stage: 'nuevo', channel: 'instagram', moneda: 'ARS' },
      { workspace_id: ventas.id, title: 'Ganada por la web', stage: 'ganado', channel: 'landing', monto: 80000, moneda: 'ARS', cerrada_at: ahora },
    ]);
    assert.equal(eLeads, null, eLeads?.message);
    const { error: eConv } = await db.from('conversaciones').insert([
      { workspace_id: ventas.id, canal: 'instagram', cuenta: 'ig:b11', contacto_ref: 'ig:1', ultimo_mensaje_texto: 'hola' },
      { workspace_id: ventas.id, canal: 'instagram', cuenta: 'ig:b11', contacto_ref: 'ig:2', ultimo_mensaje_texto: 'hola' },
    ]);
    assert.equal(eConv, null, eConv?.message);
    const r = await call('GET', '/api/reportes?periodo=30d', { as: duena });
    assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 300));
    const ig = r.body.plata_por_origen.find((f) => f.nombre === 'Instagram');
    assert.ok(ig, JSON.stringify(r.body.plata_por_origen));
    assert.equal(ig.canal, 'instagram', 'con su canal para el logo');
    assert.equal(ig.charlas, 2, JSON.stringify(r.body.plata_por_origen));
    assert.equal(ig.oportunidades, 2, JSON.stringify(r.body.plata_por_origen));
    assert.equal(ig.ganadas, 1);
    assert.equal(ig.monto, 120000);
    assert.equal(r.body.plata_por_origen[0].nombre, 'Instagram', 'ordenado por plata');
    // Con el permiso de reportes pero sin montos: sin plata
    const { data: w } = await db.from('workspaces').select('config').eq('id', ventas.id).single();
    await db.from('workspaces').update({ config: { ...(w.config ?? {}), equipo: { ...(w.config?.equipo ?? {}), permisos: { vendedor: { reportes: true, montos: false } } } } }).eq('id', ventas.id);
    olvidarPermisos(ventas.id);
    const sin = await call('GET', '/api/reportes?periodo=30d', { as: ventas.users[2] });
    assert.equal(sin.status, 200, JSON.stringify(sin.body).slice(0, 200));
    assert.ok(sin.body.plata_por_origen.every((f) => f.monto === undefined), JSON.stringify(sin.body.plata_por_origen));
    await db.from('conversaciones').delete().eq('workspace_id', ventas.id);
  });
});
