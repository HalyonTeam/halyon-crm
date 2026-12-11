// 05/10 · Laboratorio de Pipo: la entrevista arma las instrucciones, Pipo
// aprende de lo que respondió el equipo (no el agente) y las sugerencias
// esperan que el dueño las agregue o descarte. Hoy avisa cuántas hay.
process.env.IA_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';
import { charlasDelEquipo, leerJson, opcionesDeEntrevista, sugerenciasNuevas } from '../src/services/aprender-charlas.js';

after(async () => {
  await cleanup();
  await stopApi();
});

describe('Laboratorio · piezas', () => {
  it('lee el JSON aunque venga con texto alrededor', () => {
    assert.deepEqual(leerJson('Acá va: {"listo": false, "pregunta": "¿Qué vendés?"} listo'), { listo: false, pregunta: '¿Qué vendés?' });
    assert.equal(leerJson('nada'), null);
  });
  it('cuenta las sugerencias que esperan revisión', () => {
    assert.equal(sugerenciasNuevas({ bot: { aprendizaje: { sugerencias: [{ estado: 'nueva' }, { estado: 'agregada' }, { estado: 'nueva' }] } } }), 2);
    assert.equal(sugerenciasNuevas({}), 0);
  });
});

describe('Laboratorio · entrevista y aprender', () => {
  let w;
  let dueno;
  before(async () => {
    w = await createWorkspace({ name: 'Lab Pipo', extra: { plantillas: ['ventas'], ai_features_enabled: true } });
    dueno = w.users[0];
    const { data: c } = await db.from('contacts').insert({ workspace_id: w.id, name: 'Cliente Prueba', phone: '+5492494000111' }).select('id').single();
    const { data: conv } = await db.from('conversaciones').insert({ workspace_id: w.id, canal: 'whatsapp', cuenta: 'cuenta:lab', contacto_ref: '+5492494000111', contact_id: c.id }).select('id').single();
    const base = Date.now() - 2 * 86_400_000;
    const m = (i, direction, sent_by, body, type = 'text') => ({ workspace_id: w.id, conversacion_id: conv.id, contact_id: c.id, waba_phone: '+5492494999000', contact_phone: '+5492494000111', direction, sent_by, body, type, channel: 'whatsapp', created_at: new Date(base + i * 60_000).toISOString() });
    const { error } = await db.from('mensajes').insert([
      m(0, 'inbound', null, '¿Hacen envíos?'),
      m(1, 'outbound', 'bot', 'Dejame consultarlo'),
      m(2, 'outbound', `miembro:${dueno.memberId}`, 'Sí, enviamos a todo Tandil en el día'),
      m(3, 'outbound', 'sistema', 'Recordatorio automático', 'template'),
    ]);
    if (error) throw error;
  });

  it('la entrevista pregunta y, con respuestas, arma las instrucciones', async () => {
    const r1 = await call('POST', '/api/ajustes/bot/entrevista', { as: dueno, body: { charla: [{ rol: 'pipo', texto: '¿A qué se dedica tu negocio?' }, { rol: 'dueno', texto: 'Vendemos ropa de bebé' }] } });
    assert.equal(r1.status, 200, JSON.stringify(r1.body));
    assert.equal(r1.body.listo, false);
    assert.ok(r1.body.pregunta);
    const r2 = await call('POST', '/api/ajustes/bot/entrevista', {
      as: dueno,
      body: { charla: [{ rol: 'pipo', texto: '¿A qué se dedica?' }, { rol: 'dueno', texto: 'Vendemos ropa de bebé' }, { rol: 'pipo', texto: r1.body.pregunta }, { rol: 'dueno', texto: 'Si tenemos talles y envíos' }] },
    });
    assert.equal(r2.body.listo, true);
    assert.match(r2.body.instrucciones, /Sos quien atiende/);
    // CV-120: lo que antes salía de "Preguntas" viene con la entrevista
    assert.deepEqual(r2.body.opciones, { da_precios: null, responsable: null, trato: null });
  });

  it('las opciones de la entrevista se limpian (CV-120)', () => {
    assert.deepEqual(opcionesDeEntrevista({ da_precios: false, responsable: '  Ana ', trato: 'usted' }), { da_precios: false, responsable: 'Ana', trato: 'usted' });
    assert.deepEqual(opcionesDeEntrevista({ da_precios: 'sí', responsable: '', trato: 'che' }), { da_precios: null, responsable: null, trato: null });
    assert.deepEqual(opcionesDeEntrevista(null), { da_precios: null, responsable: null, trato: null });
  });

  it('solo las personas del equipo cuentan como respuestas (no el agente ni los avisos)', async () => {
    const { texto, respuestas } = await charlasDelEquipo(w.id, { desde: new Date(Date.now() - 7 * 86_400_000) });
    assert.equal(respuestas, 1);
    assert.match(texto, /Equipo: Sí, enviamos/);
    assert.match(texto, /Agente: Dejame/);
    assert.ok(!texto.includes('Recordatorio automático'));
  });

  it('aprender deja sugerencias nuevas, Hoy las cuenta y se pueden agregar o descartar', async () => {
    const r = await call('POST', '/api/ajustes/bot/aprender', { as: dueno, body: {} });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.nuevas, 1);
    const s = r.body.aprendizaje.sugerencias[0];
    assert.equal(s.estado, 'nueva');
    const hoy = await call('GET', '/api/hoy', { as: dueno });
    assert.equal(hoy.body.aprendizaje_nuevas, 1);
    const m = await call('PATCH', `/api/ajustes/bot/aprender/${s.id}`, { as: dueno, body: { estado: 'agregada' } });
    assert.equal(m.status, 200);
    assert.equal(m.body.aprendizaje.sugerencias[0].estado, 'agregada');
    const hoy2 = await call('GET', '/api/hoy', { as: dueno });
    assert.equal(hoy2.body.aprendizaje_nuevas, 0);
    // Volver a buscar no repite lo que ya estaba
    const r2 = await call('POST', '/api/ajustes/bot/aprender', { as: dueno, body: {} });
    assert.equal(r2.body.nuevas, 0);
  });

  it('un vendedor no puede usar la entrevista ni el aprendizaje', async () => {
    const otra = await createWorkspace({ name: 'Lab Vendedor', members: [{ role: 'owner' }, { role: 'vendedor' }], extra: { plantillas: ['ventas'] } });
    const r = await call('POST', '/api/ajustes/bot/aprender', { as: otra.users[1], body: {} });
    assert.equal(r.status, 403);
  });
});
