// CV-52 · una empresa nueva arranca con las etapas más comunes del embudo;
// las que ya existían siguen con las suyas.
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { db } from './helpers.mjs';
import { crearEmpresa } from '../src/services/empresas.js';
import { embudoInicial, perfilDe } from '../src/services/plantillas.js';

const creadas = [];
after(async () => {
  for (const t of ['tenant_modules', 'ai_settings']) await db.from(t).delete().in('workspace_id', creadas);
  await db.from('workspaces').delete().in('id', creadas);
});

describe('CV-52 · embudo con menos etapas', () => {
  it('ventas e inmobiliaria arrancan con 4 etapas abiertas más ganada y perdida; turnos no tiene embudo', () => {
    const v = embudoInicial(['ventas']);
    assert.deepEqual(v.map((e) => e.nombre), ['Nuevo', 'Contactado', 'Interesado', 'Propuesta enviada', 'Ganado', 'Perdido']);
    assert.deepEqual(v.map((e) => e.tipo), ['abierta', 'abierta', 'abierta', 'abierta', 'ganada', 'perdida']);
    assert.equal(embudoInicial(['inmobiliaria']).filter((e) => e.tipo === 'abierta').length, 4);
    assert.equal(embudoInicial(['turnos']), null);
  });

  it('la empresa nueva guarda las etapas cortas; una que nunca las cambió sigue con las de siempre', async () => {
    const w = await crearEmpresa({ nombre: `test-cv52-${randomBytes(3).toString('hex')}`, plantillas: ['ventas'] });
    creadas.push(w.id);
    const { data } = await db.from('workspaces').select('config, plantillas').eq('id', w.id).single();
    assert.equal(perfilDe(data).embudo.etapas.length, 6);
    assert.equal(perfilDe({ plantillas: ['ventas'], config: {} }).embudo.etapas.length, 8, 'sin etapas guardadas, las de siempre');
  });
});
