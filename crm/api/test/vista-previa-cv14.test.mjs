// CV-14 · la vista previa de la página de un negocio al compartir el link.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, createWorkspace, db, startApi, stopApi } from './helpers.mjs';

let w;
before(async () => {
  const slug = `vista-${Date.now()}`;
  w = await createWorkspace({ name: 'Vista CV14', members: [{ role: 'owner' }], extra: { plantillas: ['turnos'], slug, commercial_name: 'Peluquería Luna', logo_url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', config: { pagina: { bienvenida: 'Cortes y color en el centro.' } } } });
  w.slug = slug;
});
after(async () => {
  await cleanup();
  await stopApi();
});

describe('CV-14 · vista previa por negocio', () => {
  it('tiene el nombre, la descripción y el logo del negocio, y lleva a la página de verdad', async () => {
    const base = await startApi();
    const r = await fetch(`${base}/api/public/vista-previa/reservar/${w.slug}`);
    assert.equal(r.status, 200);
    const html = await r.text();
    assert.match(html, /<meta property="og:title" content="Peluquería Luna · Sacá tu turno">/);
    assert.match(html, /og:description" content="Cortes y color en el centro\."/);
    assert.match(html, new RegExp(`og:image" content="[^"]+/api/public/turnos/${w.slug}/logo"`));
    assert.match(html, /url=[^"]+\/reservar\/[^"]+\?ver=1/);
    const logo = await fetch(`${base}/api/public/turnos/${w.slug}/logo`);
    assert.equal(logo.status, 200);
    assert.equal(logo.headers.get('content-type'), 'image/png');
    assert.equal((await fetch(`${base}/api/public/vista-previa/reservar/no-existe-xyz`)).status, 404);
  });

  it('los links personales y de producto muestran el negocio, sin datos del cliente', async () => {
    const base = await startApi();
    const { data: c } = await db.from('contacts').insert({ workspace_id: w.id, name: 'Clienta Secreta Zq', phone: '+5491100009911' }).select('id').single();
    const tok = 'a'.repeat(16) + Date.now().toString(16).padStart(16, '0');
    const { error } = await db.from('fidelidad_tarjetas').insert({ workspace_id: w.id, contact_id: c.id, token: tok.slice(0, 32), saldo: 7 });
    assert.equal(error, null, JSON.stringify(error));
    const html = await (await fetch(`${base}/api/public/vista-previa/tarjeta/${tok.slice(0, 32)}`)).text();
    assert.match(html, /og:title" content="Tu tarjeta de Peluquería Luna"/);
    assert.match(html, new RegExp(`og:image" content="[^"]+/api/public/logo/${w.slug}"`));
    assert.match(html, /url=[^"]+\/tarjeta\/a+[0-9a-f]+\?ver=1/);
    assert.doesNotMatch(html, /Clienta Secreta|>7</);
    const ptok = 'b'.repeat(16) + Date.now().toString(16).padStart(16, '0');
    await db.from('products').insert({ workspace_id: w.id, name: 'Shampoo Sólido', description: 'Dura tres meses.', share_token: ptok, active: true });
    const prod = await (await fetch(`${base}/api/public/vista-previa/producto/${ptok}`)).text();
    assert.match(prod, /og:title" content="Shampoo Sólido · Peluquería Luna"/);
    assert.match(prod, /og:description" content="Dura tres meses\."/);
    assert.equal((await fetch(`${base}/api/public/logo/${w.slug}`)).status, 200);
    assert.equal((await fetch(`${base}/api/public/vista-previa/tarjeta/${'c'.repeat(32)}`)).status, 404);
    assert.equal((await fetch(`${base}/api/public/vista-previa/contacts/${'c'.repeat(32)}`)).status, 404);
  });

  it('el texto se escapa (no se puede meter HTML por el nombre)', async () => {
    await db.from('workspaces').update({ commercial_name: '<script>x</script>' }).eq('id', w.id);
    const base = await startApi();
    const html = await (await fetch(`${base}/api/public/vista-previa/reservar/${w.slug}`)).text();
    assert.doesNotMatch(html, /<script>x/);
    assert.match(html, /&lt;script&gt;x/);
  });
});
