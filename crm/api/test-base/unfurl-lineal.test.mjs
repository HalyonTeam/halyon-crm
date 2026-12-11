// Auditoría 14/10: la vista previa de links lee la página en tiempo lineal
// (antes, una página armada a propósito trababa la API varios minutos).
process.env.SUPABASE_URL ??= 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_KEY ??= 'dummy';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
const { _extractMeta, _extractTitle } = await import('../src/routes/unfurl.js');

const pagina = `<html><head><title> Casa en Tandil </title>
<meta property="og:title" content="Casa linda">
<meta content="https://x.test/foto.jpg" property="og:image" />
<meta name='description' content='Tres ambientes, con "patio"'>
</head></html>`;

describe('vista previa de links', () => {
  it('lee título, og y description en cualquier orden', () => {
    assert.equal(_extractTitle(pagina), 'Casa en Tandil');
    assert.equal(_extractMeta(pagina, 'og:title'), 'Casa linda');
    assert.equal(_extractMeta(pagina, 'og:image'), 'https://x.test/foto.jpg');
    assert.equal(_extractMeta(pagina, 'description'), 'Tres ambientes, con "patio"');
    assert.equal(_extractMeta(pagina, 'og:site_name'), null);
  });

  it('300 KB de etiquetas sin cerrar se leen en menos de 200 ms', () => {
    const meta = '<meta name="og:image" '.repeat(Math.ceil(300_000 / 22));
    const titulo = '<title'.repeat(50_000);
    const t0 = performance.now();
    assert.equal(_extractMeta(meta, 'og:image'), null);
    assert.equal(_extractMeta(meta, 'og:title'), null);
    assert.equal(_extractTitle(titulo), null);
    assert.ok(performance.now() - t0 < 200, `tardó ${Math.round(performance.now() - t0)} ms`);
  });
});
