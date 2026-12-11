// Auditoría de seguridad del 14/10: una empresa nueva no se queda con la
// dirección que otro negocio usaba antes (CV-68: sigue llevando a ese negocio).
// Si no, sus links viejos de turnos, tienda y propiedades pasaban a la nueva.
import { randomBytes } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const { slugLibre, empresaPorDireccion, direccionDe } = await import('../src/services/empresas.js');

const sufijo = randomBytes(3).toString('hex');
const nombre = `Peluqueria Vieja ${sufijo}`;
let victima;
let otra;
const creadas = [];

before(async () => {
  victima = await createWorkspace({ name: 'Cambió de dirección' });
  const { data } = await db.from('workspaces').select('config').eq('id', victima.id).single();
  await db.from('workspaces').update({ config: { ...data.config, direcciones_anteriores: [direccionDe(nombre)] } }).eq('id', victima.id);
  otra = await createWorkspace({ name: 'Otra dueña' });
});
after(async () => {
  if (creadas.length) await db.from('workspaces').delete().in('id', creadas);
  await cleanup();
  await stopApi();
});

describe('direcciones que otro negocio usaba antes', () => {
  it('slugLibre no la da', async () => {
    const vieja = direccionDe(nombre);
    const libre = await slugLibre(vieja);
    assert.notEqual(libre, vieja);
  });

  it('crear una empresa con ese nombre le da otra dirección, y la vieja sigue llevando al negocio de antes', async () => {
    const r = await call('POST', '/api/me/empresas', { as: otra.users[0], body: { nombre } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    creadas.push(r.body.empresa.id);
    const { data: nueva } = await db.from('workspaces').select('slug').eq('id', r.body.empresa.id).single();
    assert.notEqual(nueva.slug, direccionDe(nombre));
    const w = await empresaPorDireccion(direccionDe(nombre), 'id');
    assert.equal(w?.id, victima.id);
  });
});
