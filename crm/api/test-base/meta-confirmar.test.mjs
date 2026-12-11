// Auditoría del 08/12/2026 (pista 4, validada el 10/12): al volver de Meta, la
// conexión de Instagram se guardaba sola en la empresa de quien había pedido el
// link. Si ese link lo abría y aprobaba otra persona, su página y su Instagram
// quedaban conectados en una empresa ajena. Ahora queda pendiente y se guarda
// recién cuando quien la pidió, con su sesión y en su empresa, la confirma
// (lo mismo que Google desde el 06/10).
process.env.SUPABASE_URL ??= 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_KEY ??= 'dummy';
process.env.OAUTH_STATE_SECRET ??= 'secreto-de-prueba-oauth';
process.env.INSTAGRAM_ACTIVO = 'si';
process.env.META_APP_ID = 'app-de-prueba';
process.env.META_APP_SECRET = 'secreto-de-prueba';
process.env.META_OAUTH_REDIRECT_URI = 'https://api.example.test/api/integrations/meta/callback';
import { beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { consultasCon, pedidoFalso, respuestaFalsa, simularBase } from './simulada.mjs';

const { supabase } = await import('../src/db.js');
const { signOAuthState } = await import('../src/lib/oauth-state.js');
const { handleMetaCallback, handleMetaConfirmar, rutas } = await import('../src/routes/meta.js');

const EMPRESA = '00000000-0000-4000-8000-0000000000b1';
const OTRA = '00000000-0000-4000-8000-0000000000b2';
const quienPidio = { uid: 'u-pidio', role: 'owner', workspaceId: EMPRESA };

let consultas;
let pedidosAMeta;
beforeEach(() => {
  mock.restoreAll();
  consultas = simularBase(supabase);
  pedidosAMeta = [];
  // Meta de mentira: la cuenta de quien aprueba tiene una página con Instagram
  mock.method(globalThis, 'fetch', async (url, opciones = {}) => {
    const u = new URL(String(url));
    pedidosAMeta.push(`${opciones.method ?? 'GET'} ${u.pathname.replace(/^\/v[\d.]+/, '')}`);
    const contesta = (cuerpo) => new Response(JSON.stringify(cuerpo), { status: 200, headers: { 'content-type': 'application/json' } });
    if (u.pathname.endsWith('/oauth/access_token')) return contesta({ access_token: 'token-de-quien-aprueba', expires_in: 3600 });
    if (u.pathname.endsWith('/me/accounts')) return contesta({ data: [{ id: 'pagina-1', name: 'Página de quien aprueba', access_token: 'token-de-la-pagina' }] });
    if (u.pathname.endsWith('/pagina-1/subscribed_apps')) return contesta({ success: true });
    if (u.pathname.endsWith('/pagina-1')) return contesta({ instagram_business_account: { id: 'ig-1', username: 'cuenta_de_quien_aprueba' } });
    return new Response('{}', { status: 404 });
  });
});

/** La vuelta de Meta con un permiso firmado para esa empresa y esa persona. */
async function volverDeMeta({ uid = quienPidio.uid, workspaceId = EMPRESA } = {}) {
  const state = signOAuthState({ workspaceId, moduleKey: 'sales', origin: '', uid, proposito: 'meta' });
  const { res, terminada } = respuestaFalsa();
  await handleMetaCallback({}, res, {}, new URL(`http://x/api/integrations/meta/callback?code=codigo&state=${encodeURIComponent(state)}`));
  const r = await terminada;
  return { ...r, destino: new URL(r.headers.location) };
}

async function confirmar(pendiente, user) {
  const { res, terminada } = respuestaFalsa();
  await handleMetaConfirmar(pedidoFalso({ metodo: 'POST', cuerpo: { pendiente } }), res, {}, null, user);
  return terminada;
}

const guardadas = () => consultasCon(consultas, 'integrations', 'upsert');
const suscripciones = () => pedidosAMeta.filter((p) => p.startsWith('POST') && p.endsWith('/subscribed_apps'));

describe('Instagram por Meta: la vuelta no conecta sola', () => {
  it('queda pendiente: no guarda la conexión ni suscribe la página de quien aprobó', async () => {
    const r = await volverDeMeta();
    assert.equal(r.status, 302);
    assert.equal(r.destino.searchParams.get('meta'), 'confirmar');
    assert.ok(r.destino.searchParams.get('pendiente'), 'vuelve con el pendiente para confirmar');
    assert.equal(r.destino.searchParams.get('username'), 'cuenta_de_quien_aprueba');
    assert.equal(guardadas().length, 0, 'todavía no se guardó nada');
    assert.equal(suscripciones().length, 0, 'ni se tocó la página en Meta');
    assert.doesNotMatch(r.headers.location, /token/, 'los tokens no viajan en el link');
  });

  it('un permiso sin quién lo pidió (un link viejo) no conecta', async () => {
    // null y no undefined: con undefined valdría el valor por defecto de la ayuda
    const r = await volverDeMeta({ uid: null });
    assert.equal(r.destino.searchParams.get('meta'), 'invalid_state');
    assert.equal(guardadas().length, 0);
  });

  it('la ruta para confirmar existe y pide sesión (va con las demás de la empresa)', () => {
    assert.ok(rutas.some(([m, p, h]) => m === 'POST' && p === '/api/integrations/meta/confirmar' && h === handleMetaConfirmar));
  });
});

describe('Instagram por Meta: la confirma solo quien la pidió', () => {
  it('quien la pidió, en su empresa: se guarda ahí y recién entonces se suscribe la página', async () => {
    const pendiente = (await volverDeMeta()).destino.searchParams.get('pendiente');
    const r = await confirmar(pendiente, quienPidio);
    assert.equal(r.status, 200);
    assert.equal(r.cuerpo.ig_username, 'cuenta_de_quien_aprueba');
    const [guardada] = guardadas();
    const fila = guardada.pasos.find(([p]) => p === 'upsert')[1];
    assert.equal(fila.workspace_id, EMPRESA);
    assert.equal(fila.config.ig_user_id, 'ig-1');
    assert.equal(suscripciones().length, 1);
  });

  it('otra persona no la confirma, y el pendiente no sirve dos veces', async () => {
    const pendiente = (await volverDeMeta()).destino.searchParams.get('pendiente');
    const ajena = await confirmar(pendiente, { uid: 'u-otra', role: 'owner', workspaceId: EMPRESA });
    assert.equal(ajena.status, 403);
    assert.equal(ajena.cuerpo.code, 'meta_ajena');
    assert.equal((await confirmar(pendiente, quienPidio)).status, 410, 'ya se gastó');
    assert.equal(guardadas().length, 0);
  });

  it('la misma persona desde otra empresa tampoco', async () => {
    const pendiente = (await volverDeMeta()).destino.searchParams.get('pendiente');
    const r = await confirmar(pendiente, { ...quienPidio, workspaceId: OTRA });
    assert.equal(r.status, 403);
    assert.equal(guardadas().length, 0);
  });

  it('solo el dueño o un administrador', async () => {
    const pendiente = (await volverDeMeta()).destino.searchParams.get('pendiente');
    assert.equal((await confirmar(pendiente, { ...quienPidio, role: 'vendedor' })).status, 403);
    assert.equal(guardadas().length, 0);
  });

  it('un pendiente inventado o vencido contesta que venció', async () => {
    const r = await confirmar('no-existe', quienPidio);
    assert.equal(r.status, 410);
    assert.equal(r.cuerpo.code, 'meta_vencida');
  });
});
