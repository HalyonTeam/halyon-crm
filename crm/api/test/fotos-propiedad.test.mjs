// Fotos de las propiedades (P26/P27, EXP-08): se suben, se ven con link
// firmado, se reordenan para elegir la principal y se borran. Otra empresa no
// puede verlas ni colarlas por rubro_data.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, startApi, stopApi, tokenFor } from './helpers.mjs';

// JPG mínimo (1×1) y un PNG falso (texto con extensión de foto)
const JPG = Buffer.from(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
  'base64',
);

let ws;
let otra;
let yo;
let intruso;
let propiedad;
const subidas = [];

async function subir(id, cuerpo, { as = yo, tipo = 'image/jpeg' } = {}) {
  const base = await startApi();
  await call('GET', '/api/workspace', { as }); // crea el usuario en el emulador
  const r = await fetch(`${base}/api/projects/${id}/fotos`, {
    method: 'POST',
    headers: { 'content-type': tipo, authorization: `Bearer ${tokenFor(as.uid, as.email || `${as.uid}@test.halyon`)}` },
    body: cuerpo,
  });
  return { status: r.status, body: await r.json() };
}

before(async () => {
  ws = await createWorkspace({ name: 'Fotos', members: [{ role: 'owner' }], extra: { plantillas: ['inmobiliaria'] } });
  otra = await createWorkspace({ name: 'Otra fotos', members: [{ role: 'owner' }], extra: { plantillas: ['inmobiliaria'] } });
  [yo] = ws.users;
  [intruso] = otra.users;
  const r = await call('POST', '/api/projects', { as: yo, body: { name: 'Casa con fotos', rubro_data: { tipo: 'casa', fotos: ['otra-empresa/propiedades/x/robada.jpg'] } } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  propiedad = r.body.project;
});

after(async () => {
  if (subidas.length) await db.storage.from('medios').remove(subidas);
  await cleanup();
  await stopApi();
});

describe('Fotos de las propiedades', () => {
  it('al crearla no se puede colar una foto por rubro_data', () => {
    assert.equal(propiedad.rubro_data.fotos, undefined);
  });

  it('sube dos fotos y las devuelve en orden, con link firmado', async () => {
    const a = await subir(propiedad.id, JPG);
    assert.equal(a.status, 201, JSON.stringify(a.body));
    const b = await subir(propiedad.id, JPG);
    assert.equal(b.status, 201);
    const fotos = b.body.project.fotos_urls;
    assert.equal(fotos.length, 2);
    subidas.push(...fotos.map((f) => f.ruta));
    assert.ok(fotos.every((f) => f.ruta.startsWith(`${ws.id}/propiedades/${propiedad.id}/`)));
    assert.match(fotos[0].url, /token=/);
    const lista = await call('GET', '/api/projects', { as: yo });
    assert.equal(lista.body.projects.find((p) => p.id === propiedad.id).fotos_urls.length, 2);
  });

  it('rechaza lo que no es una foto', async () => {
    const r = await subir(propiedad.id, Buffer.from('no soy una foto'), { tipo: 'image/png' });
    assert.equal(r.status, 400);
    const r2 = await subir(propiedad.id, Buffer.from('%PDF-1.4'), { tipo: 'application/pdf' });
    assert.equal(r2.status, 415);
  });

  it('se reordenan para elegir la principal, pero no se agregan ni se pierden por rubro_data', async () => {
    const { body } = await call('GET', `/api/projects/${propiedad.id}`, { as: yo });
    const [f1, f2] = body.project.rubro_data.fotos;
    const r = await call('PATCH', `/api/projects/${propiedad.id}`, { as: yo, body: { rubro_data: { ...body.project.rubro_data, fotos: [f2, f1] } } });
    assert.deepEqual(r.body.project.rubro_data.fotos, [f2, f1]);
    // Guardar otros datos sin las fotos no las borra
    const r2 = await call('PATCH', `/api/projects/${propiedad.id}`, { as: yo, body: { rubro_data: { tipo: 'casa', ambientes: 4 } } });
    assert.deepEqual(r2.body.project.rubro_data.fotos, [f2, f1]);
    // Una ruta ajena no entra
    const r3 = await call('PATCH', `/api/projects/${propiedad.id}`, { as: yo, body: { rubro_data: { tipo: 'casa', fotos: [f2, f1, `${otra.id}/propiedades/x/ajena.jpg`] } } });
    assert.deepEqual(r3.body.project.rubro_data.fotos, [f2, f1]);
  });

  it('otra empresa no puede subir, ver ni borrar', async () => {
    const r = await subir(propiedad.id, JPG, { as: intruso });
    assert.equal(r.status, 404);
    const g = await call('GET', `/api/projects/${propiedad.id}`, { as: intruso });
    assert.equal(g.status, 404);
    const ruta = subidas[0];
    const d = await call('DELETE', `/api/projects/${propiedad.id}/fotos?ruta=${encodeURIComponent(ruta)}`, { as: intruso });
    assert.equal(d.status, 404);
  });

  it('borra una foto (y el archivo)', async () => {
    const ruta = subidas[0];
    const d = await call('DELETE', `/api/projects/${propiedad.id}/fotos?ruta=${encodeURIComponent(ruta)}`, { as: yo });
    assert.equal(d.status, 200);
    assert.equal(d.body.project.fotos_urls.length, 1);
    assert.ok(!d.body.project.rubro_data.fotos.includes(ruta));
    const { data } = await db.storage.from('medios').list(`${ws.id}/propiedades/${propiedad.id}`);
    assert.equal(data.length, 1);
  });
});
