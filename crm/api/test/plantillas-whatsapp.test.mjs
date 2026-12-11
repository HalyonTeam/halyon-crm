// Plantillas de WhatsApp (pedido 5): las recomendadas del rubro, su estado en
// Meta, mandarlas a aprobar (también solas al conectar el número) y pedir una
// nueva con las reglas de Meta. Lo que pasa con el WhatsApp conectado está en
// plantillas-zernio.test.mjs.
process.env.EMAIL_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, stopApi } from './helpers.mjs';

const { revisarTexto, nombreTecnico } = await import('../src/services/plantillas-whatsapp.js');

let turnos;
let inmo;
const estado = async (as) => (await call('GET', '/api/whatsapp/plantillas/estado', { as })).body;

before(async () => {
  turnos = await createWorkspace({ name: 'Plantillas turnos', members: [{ role: 'owner' }, { role: 'vendedor' }], extra: { plantillas: ['turnos'] } });
  inmo = await createWorkspace({ name: 'Plantillas inmo', members: [{ role: 'owner' }], extra: { plantillas: ['inmobiliaria'] } });
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('reglas de Meta', () => {
  it('revisa variables, orden, bordes, largo y ejemplos', () => {
    assert.equal(revisarTexto('Hola {{1}}, tu pedido {{2}} está listo para retirar.', ['Ana', 'A-12']), null);
    assert.match(revisarTexto('Hola {{2}}, tu pedido está listo.', ['x', 'y']), /orden/);
    assert.match(revisarTexto('{{1}}, tu pedido está listo.', ['Ana']), /empezar ni terminar/);
    assert.match(revisarTexto('Tu pedido está listo, {{1}}', ['Ana']), /empezar ni terminar/);
    assert.match(revisarTexto('Hola {{1}} {{2}} cómo estás hoy?', ['Ana', 'B']), /pegados/);
    assert.match(revisarTexto('Hola {{1}}, tu pedido está listo.', []), /ejemplo/);
    assert.match(revisarTexto('Hola', []), /corto/);
  });

  it('todo el catálogo cumple las reglas de Meta', async () => {
    const { CATALOGO } = await import('../src/services/plantillas-whatsapp.js');
    for (const p of CATALOGO) {
      assert.equal(revisarTexto(p.texto, p.ejemplos), null, `${p.nombre}: ${revisarTexto(p.texto, p.ejemplos)}`);
      const cantidad = new Set([...p.texto.matchAll(/\{\{(\d+)\}\}/g)].map((m) => m[1])).size;
      assert.equal(p.variables.length, cantidad, `${p.nombre}: un nombre por dato`);
      assert.equal(p.ejemplos.length, cantidad, `${p.nombre}: un ejemplo por dato`);
    }
  });

  it('arma el nombre técnico sin acentos', () => {
    assert.equal(nombreTecnico('Aviso de envío ¡Ya salió!'), 'aviso_de_envio_ya_salio');
  });
});

describe('recomendadas por rubro', () => {
  it('sin WhatsApp muestra las del rubro, sin enviar', async () => {
    const r = await estado(turnos.users[0]);
    assert.equal(r.conectado, false);
    const nombres = r.recomendadas.map((p) => p.nombre);
    assert.ok(nombres.includes('recordatorio_turno'));
    assert.ok(nombres.includes('confirmacion_turno'));
    assert.ok(!nombres.includes('recordatorio_visita'), 'no las de otro rubro');
    assert.ok(r.recomendadas.every((p) => p.estado === 'no_enviada'));
    const i = await estado(inmo.users[0]);
    assert.ok(i.recomendadas.some((p) => p.nombre === 'recordatorio_visita'));
    assert.ok(!i.recomendadas.some((p) => p.nombre === 'recordatorio_turno'));
  });

  it('sin WhatsApp no se puede pedir', async () => {
    const r = await call('POST', '/api/whatsapp/plantillas/pedir', { as: inmo.users[0], body: { titulo: 'Aviso', tipo: 'aviso', texto: 'Hola {{1}}, tu visita quedó confirmada para mañana.', ejemplos: ['Ana'] } });
    assert.equal(r.status, 409);
  });
});

