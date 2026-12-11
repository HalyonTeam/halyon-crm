// Turnstile: además de "pasó", el token tiene que ser de la acción "registro"
// y de un dominio de Halyon (así no sirve uno sacado en otro sitio).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { dominiosTurnstile, respuestaValida } from '../src/lib/turnstile.js';

const secreto = '0x4AAAAAAA-secreto-de-verdad';
const dominios = dominiosTurnstile({ TURNSTILE_HOSTNAMES: 'app.example.com, crm.example.org' });

describe('Turnstile', () => {
  it('vale si pasó, es del registro y es de un dominio de Halyon', () => {
    assert.equal(respuestaValida({ success: true, action: 'registro', hostname: 'app.example.com' }, { accion: 'registro', secreto, dominios }), true);
    assert.equal(respuestaValida({ success: true, action: 'registro', hostname: 'CRM.example.org' }, { accion: 'registro', secreto, dominios }), true);
  });
  it('no vale si no pasó, si es de otra acción o de otro sitio', () => {
    assert.equal(respuestaValida({ success: false, action: 'registro', hostname: 'app.example.com' }, { accion: 'registro', secreto, dominios }), false);
    assert.equal(respuestaValida({ success: true, action: 'login', hostname: 'app.example.com' }, { accion: 'registro', secreto, dominios }), false);
    assert.equal(respuestaValida({ success: true, action: 'registro', hostname: 'otro-sitio.com' }, { accion: 'registro', secreto, dominios }), false);
    assert.equal(respuestaValida(null, { accion: 'registro', secreto, dominios }), false);
  });
  it('con las claves de prueba de Cloudflare (local) alcanza con que pase', () => {
    assert.equal(respuestaValida({ success: true, action: '', hostname: 'example.com' }, { accion: 'registro', secreto: '1x0000000000000000000000000000000AA', dominios }), true);
  });
  it('por defecto, solo el dominio de la app (APP_URL), sin dominios fijos', async () => {
    const { APP_URL } = await import('../src/config.js');
    const d = dominiosTurnstile({});
    assert.deepEqual([...d], [new URL(APP_URL).hostname]);
  });
});
