// Tope de IA por empresa y precios del modelo (auditoría IA-03, COST-01/02).
import { randomBytes } from 'node:crypto';
process.env.SUPER_ADMIN_UID = `test-super-${randomBytes(4).toString('hex')}`;
process.env.IA_MODE = 'simulado';
process.env.EMAIL_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

// Se importa después de fijar las variables (config.js las lee al cargar)
const ia = await import('../src/services/ia.js');
const { costo, cupoDelMes, olvidarCupo, registrarConsumo } = ia;
const maxi = { uid: process.env.SUPER_ADMIN_UID, email: `${process.env.SUPER_ADMIN_UID}@test.halyon` };
let casa;
let chica; // empresa con tope bajo

before(async () => {
  casa = await createWorkspace({ name: 'Casa IA', members: [{ role: 'owner' }] });
  await db.from('team_members').insert({ workspace_id: casa.id, email: maxi.email, name: 'Maxi', role: 'owner', status: 'activo', firebase_uid: maxi.uid });
  chica = await createWorkspace({ name: 'Tope IA', extra: { ai_features_enabled: true, config: { ia: { tope_usd_mes: 1 } } } });
});

after(async () => {
  await db.from('auditoria').delete().eq('actor_uid', maxi.uid);
  await cleanup();
  await stopApi();
});

const gastar = (ws, usd) => db.from('agent_runs').insert({ workspace_id: ws, use_case: 'prueba', provider: 'simulado', estimated_cost_usd: usd });

describe('precios', () => {
  it('GPT-5.4 mini al precio oficial, con la parte en caché más barata', () => {
    assert.equal(costo('gpt-5.4-mini', 1_000_000, 1_000_000), 0.75 + 4.5);
    assert.ok(Math.abs(costo('gpt-5.4-mini', 1_000_000, 0, 500_000) - (0.375 + 0.0375)) < 1e-9);
  });

  it('un modelo sin precio conocido se cuenta al más caro', () => {
    assert.equal(costo('modelo-nuevo', 1_000_000, 0), costo('gpt-5.4', 1_000_000, 0));
  });
});

describe('tope por mes', () => {
  it('al pasar el 80 % se avisa una sola vez', async () => {
    await gastar(chica.id, 0.79);
    olvidarCupo(chica.id);
    assert.equal((await cupoDelMes(chica.id)).tope, 1);
    await registrarConsumo({ workspaceId: chica.id, uso: 'prueba', modelo: 'gpt-5.4-mini', entrada: 20_000, salida: 0 }); // 0,015
    await registrarConsumo({ workspaceId: chica.id, uso: 'prueba', modelo: 'gpt-5.4-mini', entrada: 20_000, salida: 0 });
    const { data } = await db.from('notificaciones').select('tipo').eq('workspace_id', chica.id).eq('tipo', 'ia_cupo_80');
    assert.equal(data.length, 1);
  });

  it('al llegar al tope la IA se pausa y el CRM sigue', async () => {
    await gastar(chica.id, 0.5);
    olvidarCupo(chica.id);
    const dueño = chica.users[0];
    const r = await call('POST', '/api/asistente', { as: dueño, body: { mensajes: [{ rol: 'usuario', texto: '¿Qué hago hoy?' }] } });
    assert.equal(r.status, 402);
    assert.equal(r.body.code, 'ia_sin_cupo');
    const crm = await call('POST', '/api/contacts', { as: dueño, body: { name: 'Sigue andando' } });
    assert.equal(crm.status, 201);
  });

  it('el Super Admin cambia el tope y vuelve a andar', async () => {
    const r = await call('PATCH', `/api/super/empresas/${chica.id}`, { as: maxi, body: { tope_ia_usd: 50 } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.empresa.tope_ia_usd, 50);
    const ok = await call('POST', '/api/asistente', { as: chica.users[0], body: { mensajes: [{ rol: 'usuario', texto: '¿Qué hago hoy?' }] } });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const vuelta = await call('PATCH', `/api/super/empresas/${chica.id}`, { as: maxi, body: { tope_ia_usd: null } });
    assert.equal(vuelta.body.empresa.tope_ia_usd, null);
    assert.ok(vuelta.body.empresa.tope_ia_por_defecto > 0);
  });

  it('diez pedidos a la vez no pasan el tope (SA-05)', async () => {
    const justa = await createWorkspace({ name: 'Justa', extra: { ai_features_enabled: true, config: { ia: { tope_usd_mes: 1 } } } });
    // Queda lugar para unos 3 pedidos al costo máximo del modelo de ahora (con Luna, 10 veces más barato, 0,01 USD alcanzaba para los 10)
    await gastar(justa.id, 1 - ia.costoMaximo([{ role: 'user', content: 'hola' }], null, 600) * 3.5);
    olvidarCupo(justa.id);
    ia._simularTokens?.({ salida: 600 }); // cada respuesta simulada cuesta lo máximo posible
    const lento = () => new Promise((ok) => setTimeout(() => ok({ role: 'assistant', content: 'ok' }), 150));
    const pedidos = await Promise.allSettled(
      Array.from({ length: 10 }, () => ia.chat({ workspaceId: justa.id, uso: 'prueba', mensajes: [{ role: 'user', content: 'hola' }], maxTokens: 600, simular: lento })),
    );
    ia._simularTokens?.(null);
    const pasaron = pedidos.filter((p) => p.status === 'fulfilled').length;
    assert.ok(pasaron < 10, `pasaron ${pasaron} de 10`);
    assert.ok(pedidos.filter((p) => p.status === 'rejected').every((p) => p.reason.code === 'IA_SIN_CUPO'));
    const { data } = await db.from('agent_runs').select('estimated_cost_usd').eq('workspace_id', justa.id);
    const total = data.reduce((s, r) => s + Number(r.estimated_cost_usd), 0);
    assert.ok(total <= 1 + 1e-9, `gastó ${total}`);
  });

  it('si no se puede leer el consumo, la IA se frena (no cuenta como cero) (SA-05)', async () => {
    await assert.rejects(ia.chat({ workspaceId: 'no-es-una-empresa', uso: 'prueba', mensajes: [{ role: 'user', content: 'hola' }] }), (e) => e.code === 'IA_CUPO_DESCONOCIDO');
  });

  it('cuenta todo el mes aunque haya más de mil usos (SA-05)', async () => {
    const mucha = await createWorkspace({ name: 'Mucha', extra: { ai_features_enabled: true, config: { ia: { tope_usd_mes: 0.55 } } } });
    const filas = Array.from({ length: 1200 }, () => ({ workspace_id: mucha.id, use_case: 'prueba', provider: 'simulado', estimated_cost_usd: 0.0005 }));
    const { error } = await db.from('agent_runs').insert(filas);
    assert.equal(error, null);
    olvidarCupo(mucha.id);
    assert.ok(Math.abs((await cupoDelMes(mucha.id)).gastado - 0.6) < 1e-6);
    await assert.rejects(ia.chat({ workspaceId: mucha.id, uso: 'prueba', mensajes: [{ role: 'user', content: 'hola' }] }), (e) => e.code === 'IA_SIN_CUPO');
  });

  it('la configuración de la empresa no muestra el tope en dólares (Maxi, 06/10: solo el medidor)', async () => {
    const r = await call('GET', '/api/ajustes/bot', { as: chica.users[0] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.consumo_mes.tope_usd, null);
    assert.equal(r.body.consumo_mes.usd, null);
  });
});
