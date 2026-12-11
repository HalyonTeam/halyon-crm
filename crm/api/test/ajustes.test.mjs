// Configuración: solo dueños y administradores tocan conexiones, marca y bot.
process.env.IA_MODE = 'simulado';

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';
import { cuentaZernio } from './zernio-sim.mjs';
import { reglasFijas } from '../src/services/bot.js';
import { perfilDe, tratoDe } from '../src/services/plantillas.js';

let ws;
let dueño;
let vendedor;
let cuenta;

before(async () => {
  ws = await createWorkspace({
    name: 'Ajustes',
    members: [{ role: 'owner', name: 'Ana' }, { role: 'vendedor', name: 'Beto' }],
    extra: { ai_features_enabled: true },
  });
  [dueño, vendedor] = ws.users;
  cuenta = await cuentaZernio(ws.id);
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('permisos de configuración', () => {
  const soloDueños = [
    ['GET', '/api/integrations/google/auth-url'],
    ['DELETE', '/api/integrations/google'],
    ['PUT', '/api/integrations/email-imap', { user: 'a@b.com', password: 'x', imap_host: 'h', imap_port: 993, smtp_host: 'h', smtp_port: 465 }],
    ['DELETE', '/api/integrations/email-imap'],
    ['PUT', '/api/branding', { commercial_name: 'Otro nombre' }],
    ['GET', '/api/ajustes/bot'],
    ['PUT', '/api/ajustes/bot', { bot_prendido: false }],
    ['PUT', '/api/embudo/etapas', { etapas: [] }],
  ];
  for (const [metodo, ruta, body] of soloDueños) {
    it(`una vendedora no puede: ${metodo} ${ruta}`, async () => {
      const r = await call(metodo, ruta, { as: vendedor, body });
      assert.equal(r.status, 403, JSON.stringify(r.body));
    });
  }

  it('cada persona cambia su nombre', async () => {
    const r = await call('PATCH', '/api/yo', { as: vendedor, body: { name: 'Beto Gómez' } });
    assert.equal(r.status, 200);
    assert.equal(r.body.me.name, 'Beto Gómez');
    assert.equal((await call('PATCH', '/api/yo', { as: vendedor, body: { name: '' } })).status, 400);
  });

  it('el logo tiene que ser una imagen', async () => {
    const r = await call('PUT', '/api/branding', { as: dueño, body: { logo_url: 'javascript:alert(1)' } });
    assert.equal(r.status, 400);
  });
});

describe('bot', () => {
  it('se prende, se edita el prompt y se prueba sin mandar nada', async () => {
    const r = await call('PUT', '/api/ajustes/bot', { as: dueño, body: { bot_prendido: true, prompt: 'Sos quien atiende la veterinaria.', limite_mensajes: 8 } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.bot_prendido, true);
    assert.equal(r.body.prompt, 'Sos quien atiende la veterinaria.');
    assert.equal(r.body.limite.mensajes, 8);
    const { data } = await db.from('ai_settings').select('auto_reply_per_waba').eq('workspace_id', ws.id).single();
    assert.equal(data.auto_reply_per_waba[cuenta.clave], true);

    const antes = await db.from('mensajes').select('id', { count: 'exact', head: true }).eq('workspace_id', ws.id);
    const p = await call('POST', '/api/ajustes/bot/probar', { as: dueño, body: { mensajes: [{ rol: 'cliente', texto: '¿Cuánto sale una web?' }] } });
    assert.equal(p.status, 200, JSON.stringify(p.body));
    assert.ok(p.body.respuesta);
    assert.doesNotMatch(p.body.respuesta, /\$\s?\d/);
    const despues = await db.from('mensajes').select('id', { count: 'exact', head: true }).eq('workspace_id', ws.id);
    assert.equal(despues.count, antes.count, 'la prueba no guarda mensajes');
  });

  it('el asistente arma las instrucciones y guarda precios y a quién deriva (P25)', async () => {
    const armado = await call('POST', '/api/ajustes/bot/armar', {
      as: dueño,
      body: {
        respuestas: {
          que_hace: 'Hacemos webs y catálogos para comercios',
          donde: 'Tandil',
          horarios: 'de lunes a viernes de 9 a 18',
          tono: 'profesional',
          da_precios: true,
          precios_texto: 'Web de presencia: desde $ 300.000',
          preguntas: '¿Hacen tiendas? Sí, con Mercado Pago.',
          evitar: 'No hacemos diseño de logos.',
        },
      },
    });
    assert.equal(armado.status, 200, JSON.stringify(armado.body));
    const t = armado.body.prompt;
    assert.match(t, /Hacemos webs y catálogos para comercios\. Estamos en Tandil\. Atendemos de lunes a viernes de 9 a 18\./);
    assert.match(t, /Amable y profesional/);
    assert.match(t, /Web de presencia: desde \$ 300\.000/);
    assert.match(t, /Hacen tiendas/);
    assert.match(t, /No hacemos diseño de logos/);
    assert.equal((await call('POST', '/api/ajustes/bot/armar', { as: vendedor, body: { respuestas: {} } })).status, 403);

    const g = await call('PUT', '/api/ajustes/bot', {
      as: dueño,
      body: { prompt: t, sin_precios: false, responsable: 'Ana', asistente: { tono: 'profesional', da_precios: true } },
    });
    assert.equal(g.status, 200, JSON.stringify(g.body));
    assert.equal(g.body.opciones.sin_precios, false);
    assert.equal(g.body.opciones.responsable, 'Ana');
    assert.deepEqual(g.body.opciones.asistente, { tono: 'profesional', da_precios: true });
    // Las reglas fijas cambian con lo elegido (CV-121: ya no se le muestran al cliente)
    assert.equal(g.body.reglas_fijas, undefined);
    const reglas = async () => {
      const { data: w } = await db.from('workspaces').select('*').eq('id', ws.id).single();
      return reglasFijas(perfilDe(w), w);
    };
    assert.match(await reglas(), /solo los que estén escritos/);
    assert.match(await reglas(), /que lo vea Ana/);
    const vuelta = await call('PUT', '/api/ajustes/bot', { as: dueño, body: { sin_precios: true, responsable: null } });
    assert.match(await reglas(), /Nunca des precios/);
    assert.equal(vuelta.body.opciones.responsable, null);
  });

  it('el trato se elige: vos, tú o usted; sin elegir, según el país (CV-121)', async () => {
    const reglas = async () => {
      const { data: w } = await db.from('workspaces').select('*').eq('id', ws.id).single();
      return reglasFijas(perfilDe(w), w);
    };
    const sinElegir = await call('GET', '/api/ajustes/bot', { as: dueño });
    assert.equal(sinElegir.body.opciones.trato, 'vos');
    assert.equal(sinElegir.body.opciones.trato_elegido, false);
    assert.match(await reglas(), /de vos \(querés/);
    const usted = await call('PUT', '/api/ajustes/bot', { as: dueño, body: { trato: 'usted' } });
    assert.equal(usted.status, 200, JSON.stringify(usted.body));
    assert.equal(usted.body.opciones.trato, 'usted');
    assert.match(await reglas(), /de usted \(quiere/);
    assert.doesNotMatch(await reglas(), /de vos \(/);
    assert.match(usted.body.saludo_y_cierre, /¿Cómo está\?/);
    assert.equal((await call('PUT', '/api/ajustes/bot', { as: dueño, body: { trato: 'che' } })).status, 400);
    const tu = await call('PUT', '/api/ajustes/bot', { as: dueño, body: { trato: 'tu' } });
    assert.match(await reglas(), /de tú \(quieres/);
    assert.match(tu.body.saludo_y_cierre, /escríbeme por aquí/);
    await call('PUT', '/api/ajustes/bot', { as: dueño, body: { trato: null } });
    assert.equal(tratoDe(null, 'MX'), 'tu');
    assert.equal(tratoDe(null, 'UY'), 'vos');
    assert.equal(tratoDe('usted', 'AR'), 'usted');
  });
});
