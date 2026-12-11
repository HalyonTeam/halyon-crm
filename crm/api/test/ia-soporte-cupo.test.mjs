// 10/10 (Maxi): la IA que usa Halyon como soporte no cuenta en el cupo de la
// empresa (0074). Queda anotada, marcada de_soporte, y no suma en lo gastado.
process.env.IA_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const ia = await import('../src/services/ia.js');
const { chat } = ia;
const { conPersona } = await import('../src/ia/contexto.js');

let ws;
before(async () => {
  ia._simularTokens({ entrada: 2000, salida: 500 });
  ws = await createWorkspace({ name: 'Cupo soporte', extra: { ai_features_enabled: true } });
});
after(async () => {
  ia._simularTokens(null);
  await cleanup();
  await stopApi();
});

const pedir = () => chat({ workspaceId: ws.id, uso: 'asistente', canal: 'app', mensajes: [{ role: 'user', content: 'hola' }], simular: () => ({ role: 'assistant', content: 'ok' }) });
const gastado = async () => Number((await db.rpc('halyon_ia_gastado', { p_ws: ws.id, p_desde: new Date(Date.now() - 86_400_000).toISOString() })).data);

describe('IA de soporte fuera del cupo', () => {
  it('lo de la empresa cuenta; lo de soporte queda anotado pero no suma', async () => {
    await conPersona({ memberId: ws.users[0].memberId, uid: ws.users[0].uid }, pedir);
    const conLaEmpresa = await gastado();
    assert.ok(conLaEmpresa > 0, 'lo de la empresa suma');
    await conPersona({ uid: 'halyon-soporte', soporte: true, soporteEmpresa: ws.id, soporteConfirmado: true }, pedir);
    assert.equal(await gastado(), conLaEmpresa, 'lo de soporte no suma');
    const { data } = await db.from('agent_runs').select('de_soporte').eq('workspace_id', ws.id);
    assert.deepEqual(data.map((r) => r.de_soporte).sort(), [false, true], 'los dos quedan anotados');
  });
});
