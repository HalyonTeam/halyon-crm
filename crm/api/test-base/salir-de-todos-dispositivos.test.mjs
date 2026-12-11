// Auditoría del 08/12/2026 (pista 3, validada el 10/12): "Cerrar sesión en
// todos los dispositivos" cerraba las sesiones pero dejaba de confianza a los
// otros navegadores. En un teléfono perdido o una compu ajena, la próxima
// entrada no pedía el código del mail. Ahora también les saca la confianza.
process.env.SUPABASE_URL ??= 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_KEY ??= 'dummy';
import { beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { argsDe, consultasCon, pedidoFalso, respuestaFalsa, simularBase } from './simulada.mjs';

const { supabase } = await import('../src/db.js');
const { handleSalirDeTodos } = await import('../src/routes/cuenta.js');
const { olvidarSeguridad } = await import('../src/services/dos-pasos.js');
const { _cubetas } = await import('../src/lib/limite.js');
if (!getApps().length) initializeApp({ projectId: 'demo-salir-de-todos' });

const persona = { uid: 'u-ana', email: 'ana@example.test' };

let consultas;
let sesionesCerradas;
let baseCaida;
beforeEach(() => {
  mock.restoreAll();
  _cubetas.clear();
  olvidarSeguridad();
  sesionesCerradas = [];
  baseCaida = false;
  mock.method(getAuth(), 'revokeRefreshTokens', async (uid) => void sesionesCerradas.push(uid));
  consultas = simularBase(supabase, (tabla) => {
    // El mail guardado en el CRM (el que manda para la seguridad), no el del login
    if (tabla === 'team_members') return { data: { email: 'Ana@Example.test' }, error: null };
    if (tabla === 'dispositivos_confiables') return baseCaida ? { data: null, error: { message: 'sin conexión' } } : { data: [{ id: 'd1' }, { id: 'd2' }], error: null };
    return null;
  });
});

async function salirDeTodos() {
  const { res, terminada } = respuestaFalsa();
  await handleSalirDeTodos(pedidoFalso({ metodo: 'POST', ruta: '/api/cuenta/salir-de-todos' }), res, {}, null, persona);
  return terminada;
}

describe('cerrar sesión en todos los dispositivos', () => {
  it('les saca la confianza a todos los dispositivos de la persona, también a este', async () => {
    const r = await salirDeTodos();
    assert.equal(r.status, 200);
    const [revocacion] = consultasCon(consultas, 'dispositivos_confiables', 'update');
    assert.ok(revocacion, 'tiene que revocar los dispositivos de confianza');
    assert.ok(argsDe(revocacion, 'update')[0][0].revocado_at, 'los marca como revocados');
    assert.deepEqual(argsDe(revocacion, 'eq'), [['email', 'ana@example.test']], 'los de su mail (el guardado en el CRM)');
    assert.deepEqual(argsDe(revocacion, 'neq'), [], 'sin dejar ninguno afuera');
  });

  it('y cierra las sesiones, como antes', async () => {
    await salirDeTodos();
    assert.deepEqual(sesionesCerradas, ['u-ana']);
  });

  it('si no se pudo sacar la confianza, avisa el error y no cierra la sesión (se puede reintentar)', async () => {
    baseCaida = true;
    await assert.rejects(salirDeTodos(), /sin conexión/);
    assert.deepEqual(sesionesCerradas, [], 'con la sesión cerrada ya no podría volver a pedirlo');
  });
});
