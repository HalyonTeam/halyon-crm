// CV-161 · la dirección, la web y las redes de la empresa: se guardan limpias,
// el agente y Pipo las conocen (la dirección solo con permiso; sin dirección,
// no la inventan) y la página pública las muestra.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, stopApi } from './helpers.mjs';
import { linkDeRed, textoDelNegocioParaIA, usuarioDeRed } from '../src/services/datos-negocio.js';

let w;

before(async () => {
  w = await createWorkspace({ name: 'Pelu CV161', members: [{ role: 'owner' }, { role: 'vendedor' }], extra: { plantillas: ['turnos'], slug: `pelu-cv161-${Date.now()}`, config: { turnos: { tipo: 'servicios' } } } });
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('CV-161 · datos para encontrar al negocio', () => {
  it('las redes se guardan como usuario aunque peguen el link, y la web con https', async () => {
    const r = await call('PUT', '/api/negocio', {
      as: w.users[0],
      body: { direccion: 'San Martín 450, Tandil', dar_direccion: true, web: 'pelulola.com.ar', redes: { instagram: 'https://instagram.com/pelulola/', tiktok: '@pelulola', facebook: '' } },
    });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.negocio.direccion, 'San Martín 450, Tandil');
    assert.equal(r.body.negocio.web, 'https://pelulola.com.ar');
    assert.equal(r.body.negocio.redes.instagram, 'pelulola');
    assert.equal(r.body.negocio.redes.tiktok, 'pelulola');
    assert.equal(r.body.negocio.redes.facebook, '');
  });

  it('un vendedor no las cambia y una web rota se rechaza', async () => {
    assert.equal((await call('PUT', '/api/negocio', { as: w.users[1], body: { web: 'x.com' } })).status, 403);
    assert.equal((await call('PUT', '/api/negocio', { as: w.users[0], body: { web: 'no es una web' } })).status, 400);
  });

  it('la página pública muestra la dirección y las redes de la empresa si la página no tiene las suyas', async () => {
    const { db } = await import('./helpers.mjs');
    const { data } = await db.from('workspaces').select('slug').eq('id', w.id).single();
    const r = await call('GET', `/api/public/turnos/${data.slug}`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const p = r.body.pagina ?? r.body;
    assert.equal(p.direccion, 'San Martín 450, Tandil');
    assert.equal(p.instagram, 'pelulola');
    assert.ok(p.redes.some((x) => x.red === 'tiktok' && x.link === 'https://www.tiktok.com/@pelulola'));
    assert.equal(p.web, 'https://pelulola.com.ar');
  });
});

describe('CV-161 · lo que sabe el agente', () => {
  const con = (negocio) => ({ config: { negocio } });
  it('con dirección y permiso la pasa; sin permiso, no', () => {
    assert.match(textoDelNegocioParaIA(con({ direccion: 'Rodríguez 120' })), /pasala si la piden\): Rodríguez 120/);
    const sin = textoDelNegocioParaIA(con({ direccion: 'Rodríguez 120', dar_direccion: false }), 'Lucía');
    assert.doesNotMatch(sin, /Rodríguez 120/);
    assert.match(sin, /No pases la dirección.*Lucía/);
  });
  it('sin dirección no la inventa; con web deriva ahí; conoce las redes', () => {
    const t = textoDelNegocioParaIA(con({ web: 'https://lola.com', redes: { instagram: 'lola' } }));
    assert.match(t, /no la inventes/);
    assert.match(t, /Nuestra web: https:\/\/lola\.com\. Si piden más información/);
    assert.match(t, /Instagram https:\/\/instagram\.com\/lola/);
  });
  it('limpia lo que pegan', () => {
    assert.equal(usuarioDeRed('instagram', '@lola.pelu'), 'lola.pelu');
    assert.equal(usuarioDeRed('linkedin', 'https://www.linkedin.com/company/halyon'), 'https://www.linkedin.com/company/halyon');
    assert.equal(linkDeRed('youtube', 'lola'), 'https://www.youtube.com/@lola');
  });
});
