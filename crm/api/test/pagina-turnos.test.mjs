// La página de turnos de cada negocio (pedido 2): se personaliza (título,
// bienvenida, dirección, WhatsApp, Instagram, precios, horarios, destacados
// y portada) y se ve en la página pública. La API acepta la dirección propia
// (negocio.tudominio.com) solo en lo público.
process.env.EMAIL_MODE = 'simulado';
import { DOMINIO_PAGINAS as DOMINIO } from '../src/config.js';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { call, cleanup, createWorkspace, startApi, stopApi } from './helpers.mjs';

// Un JPG de 1x1
const JPG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';
const ip = () => ({ 'x-forwarded-for': `10.${randomBytes(3).join('.')}` });
let t;

before(async () => {
  t = await createWorkspace({ name: 'Página', members: [{ role: 'owner' }, { role: 'vendedor' }], extra: { plantillas: ['turnos'] } });
  const d = t.users[0];
  await call('PUT', '/api/turnos/config', { as: d, body: { horarios: { 1: [['09:00', '18:00']], 2: [['09:00', '18:00']], 3: [['09:00', '18:00']], 4: [['09:00', '18:00']], 5: [['09:00', '18:00']], 6: [['09:00', '13:00']] } } });
  await call('POST', '/api/turnos/servicios', { as: d, body: { name: 'Corte', duration_minutes: 30, price: 9000 } });
  await call('POST', '/api/turnos/servicios', { as: d, body: { name: 'Color', duration_minutes: 90, price: 25000 } });
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('tu página', () => {
  it('solo dueños y administradores la cambian', async () => {
    assert.equal((await call('PUT', '/api/turnos/pagina', { as: t.users[1], body: { titulo: 'X' } })).status, 403);
  });

  it('se guarda y se ve en la página pública', async () => {
    const r = await call('PUT', '/api/turnos/pagina', {
      as: t.users[0],
      body: { titulo: 'Tu turno en 1 minuto', bienvenida: '¡Hola! Te esperamos.', direccion: 'Pinto 520, Tandil', whatsapp: '54 9 249 412-3456', instagram: '@lapelu', mostrar_precios: false, destacados: ['color'] },
    });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.pagina.instagram, 'lapelu');
    const p = await call('GET', `/api/public/turnos/${t.slug}`, { headers: ip() });
    assert.equal(p.body.pagina.titulo, 'Tu turno en 1 minuto');
    assert.equal(p.body.pagina.whatsapp, '5492494123456');
    assert.equal(p.body.pagina.horarios, 'Lunes a viernes de 9:00 a 18:00 · Sábado de 9:00 a 13:00');
    assert.equal(p.body.servicios[0].slug, 'color', 'los destacados primero');
    assert.equal(p.body.servicios[0].destacado, true);
    assert.ok(p.body.servicios.every((s) => s.precio === null), 'sin precios');
  });

  it('el link a la carta (restaurantes, 10/10): solo https y se ve en la pública', async () => {
    assert.equal((await call('PUT', '/api/turnos/pagina', { as: t.users[0], body: { carta: 'http://inseguro.test/carta' } })).status, 400);
    assert.equal((await call('PUT', '/api/turnos/pagina', { as: t.users[0], body: { carta: 'javascript:alert(1)' } })).status, 400);
    const r = await call('PUT', '/api/turnos/pagina', { as: t.users[0], body: { carta: 'https://ejemplo.test/carta.pdf' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.pagina.carta, 'https://ejemplo.test/carta.pdf');
    const p = await call('GET', `/api/public/turnos/${t.slug}`, { headers: ip() });
    assert.equal(p.body.pagina.carta, 'https://ejemplo.test/carta.pdf');
    await call('PUT', '/api/turnos/pagina', { as: t.users[0], body: { carta: '' } });
    assert.equal((await call('GET', `/api/public/turnos/${t.slug}`, { headers: ip() })).body.pagina.carta, null);
  });

  it('el WhatsApp sin el 54 igual arma un link que anda (P23)', async () => {
    await call('PUT', '/api/turnos/pagina', { as: t.users[0], body: { whatsapp: '0249 15 412-3456' } });
    const p = await call('GET', `/api/public/turnos/${t.slug}`, { headers: ip() });
    assert.equal(p.body.pagina.whatsapp, '5492494123456');
    await call('PUT', '/api/turnos/pagina', { as: t.users[0], body: { whatsapp: '249 412 3456' } });
    const p2 = await call('GET', `/api/public/turnos/${t.slug}`, { headers: ip() });
    assert.equal(p2.body.pagina.whatsapp, '5492494123456');
  });

  it('cada servicio puede tener su foto y se elige cuántos mostrar en la página (10/10)', async () => {
    const d = t.users[0];
    const cfg = await call('GET', '/api/turnos/config', { as: d });
    const corte = cfg.body.servicios.find((s) => s.slug === 'corte');
    const jpg = Buffer.from(JPG.split(',')[1], 'base64');
    // Solo dueños y administradores; y tiene que ser una imagen de verdad
    assert.equal((await call('POST', `/api/turnos/servicios/${corte.id}/foto`, { as: t.users[1], body: jpg, headers: { 'content-type': 'image/jpeg' } })).status, 403);
    assert.equal((await call('POST', `/api/turnos/servicios/${corte.id}/foto`, { as: d, body: Buffer.from('no soy una foto'), headers: { 'content-type': 'image/jpeg' } })).status, 400);
    const r = await call('POST', `/api/turnos/servicios/${corte.id}/foto`, { as: d, body: jpg, headers: { 'content-type': 'image/jpeg' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.match(r.body.servicio.foto_url, /^https?:\/\//);
    await call('PUT', '/api/turnos/pagina', { as: d, body: { vidriera: 6 } });
    const p = await call('GET', `/api/public/turnos/${t.slug}`, { headers: ip() });
    assert.equal(p.body.pagina.vidriera, 6);
    assert.match(p.body.servicios.find((s) => s.slug === 'corte').foto, /^https?:\/\//);
    assert.equal(p.body.servicios.find((s) => s.slug === 'color').foto, null);
    assert.ok(!('foto_path' in p.body.servicios[0]), 'la ruta interna no sale en lo público');
    const q = await call('DELETE', `/api/turnos/servicios/${corte.id}/foto`, { as: d });
    assert.equal(q.status, 200);
    const p2 = await call('GET', `/api/public/turnos/${t.slug}`, { headers: ip() });
    assert.equal(p2.body.servicios.find((s) => s.slug === 'corte').foto, null);
  });

  it('la portada se sube, se sirve como imagen y se saca', async () => {
    const mala = await call('PUT', '/api/turnos/pagina/portada', { as: t.users[0], body: { imagen: 'data:text/html;base64,PGgxPg==' } });
    assert.equal(mala.status, 400);
    const r = await call('PUT', '/api/turnos/pagina/portada', { as: t.users[0], body: { imagen: JPG } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.pagina.portada, true);
    const p = await call('GET', `/api/public/turnos/${t.slug}`, { headers: ip() });
    assert.match(p.body.pagina.portada, new RegExp(`/api/public/turnos/${t.slug}/portada`));
    const base = await startApi();
    const img = await fetch(`${base}${p.body.pagina.portada}`, { headers: ip() });
    assert.equal(img.status, 200);
    assert.equal(img.headers.get('content-type'), 'image/jpeg');
    assert.match(img.headers.get('cache-control'), /max-age/);
    const sin = await call('PUT', '/api/turnos/pagina/portada', { as: t.users[0], body: { imagen: null } });
    assert.equal(sin.body.pagina.portada, false);
    assert.equal((await fetch(`${base}/api/public/turnos/${t.slug}/portada`, { headers: ip() })).status, 404);
  });

  it('la dirección propia del negocio puede usar lo público, no lo privado', async () => {
    const base = await startApi();
    const origen = `https://${t.slug}.${DOMINIO}`;
    const pub = await fetch(`${base}/api/public/turnos/${t.slug}`, { headers: { origin: origen, ...ip() } });
    assert.equal(pub.headers.get('access-control-allow-origin'), origen);
    const priv = await fetch(`${base}/api/turnos/config`, { headers: { origin: origen } });
    assert.equal(priv.headers.get('access-control-allow-origin'), null);
    const raro = await fetch(`${base}/api/public/turnos/${t.slug}`, { headers: { origin: `https://a.b.${DOMINIO}`, ...ip() } });
    assert.equal(raro.headers.get('access-control-allow-origin'), null);
    const http = await fetch(`${base}/api/public/turnos/${t.slug}`, { headers: { origin: `http://${t.slug}.${DOMINIO}`, ...ip() } });
    assert.equal(http.headers.get('access-control-allow-origin'), null);
  });
});
