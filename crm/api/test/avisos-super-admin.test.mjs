// A8 · Los avisos del Super Admin van a su bandeja (Super Admin → Inicio) y
// no a la campana de Halyon Team:
//  - el tope general de la IA avisa una vez por mes aunque la API se reinicie
//    (el "ya avisé" está en la base, no en memoria);
//  - la campana del dueño de Halyon no trae las altas ni el tope general;
//  - Inicio del Super Admin los lista, agrupados ("×2"), sin repetir las altas;
//  - las pruebas no dejan avisos en Halyon Team.
import { randomBytes } from 'node:crypto';
process.env.SUPER_ADMIN_UID = `test-super-${randomBytes(4).toString('hex')}`;
process.env.EMAIL_MODE = 'simulado';
process.env.IA_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';
// La API se importa después de poner SUPER_ADMIN_UID (config.js lo lee al cargar)
const ia = await import('../src/services/ia.js');
const { avisar, avisarAlSuperAdmin, TIPOS_SUPER_ADMIN } = await import('../src/services/notificaciones.js');
const { limpiarBasuraDePruebas } = await import('../src/lib/basura-pruebas.js');
const { WORKSPACE_ID: HALYON } = await import('../src/config.js');

const maxi = { uid: process.env.SUPER_ADMIN_UID, email: `${process.env.SUPER_ADMIN_UID}@test.halyon` };
const sufijo = randomBytes(3).toString('hex');
const desde = new Date().toISOString();
let casa;
/** Una dueña de prueba dentro de Halyon Team (se borra al terminar). */
const duenaHalyon = { uid: `test-a8-${sufijo}`, email: `test-a8-${sufijo}@test.halyon` };

const topesDelMes = async () => {
  const { count, error } = await db.from('notificaciones').select('id', { count: 'exact', head: true }).eq('workspace_id', HALYON).eq('tipo', 'ia_tope_general').gte('created_at', ia.inicioDelMes().toISOString());
  if (error) throw new Error(error.message);
  return count ?? 0;
};

before(async () => {
  casa = await createWorkspace({ name: 'Casa A8', members: [{ role: 'owner' }], extra: { ai_features_enabled: true, config: { ia: { tope_usd_mes: 10 } } } });
  await db.from('team_members').insert({ workspace_id: casa.id, email: maxi.email, name: 'Maxi', role: 'owner', status: 'activo', firebase_uid: maxi.uid });
  const { data, error } = await db.from('team_members').insert({ workspace_id: HALYON, email: duenaHalyon.email, name: 'Dueña A8', role: 'owner', status: 'activo', firebase_uid: duenaHalyon.uid }).select('id').single();
  if (error) throw new Error(error.message);
  duenaHalyon.memberId = data.id;
});

after(async () => {
  delete process.env.IA_TOPE_GLOBAL_USD_MES;
  ia._olvidarTopeGeneral();
  await db.from('notificaciones').delete().eq('workspace_id', HALYON).ilike('titulo', `%${sufijo}%`);
  await db.from('notificaciones_leidas').delete().eq('member_id', duenaHalyon.memberId);
  await db.from('avisos_enviados').delete().eq('workspace_id', HALYON).gte('created_at', desde);
  await db.from('team_members').delete().eq('id', duenaHalyon.memberId);
  await db.from('auditoria').delete().eq('actor_uid', maxi.uid);
  await cleanup();
  await stopApi();
});

describe('A8 · el tope general de la IA avisa una vez por mes', () => {
  it('un segundo tope en el mismo mes no crea otra fila, aunque la API se reinicie', async () => {
    const antes = await topesDelMes();
    process.env.IA_TOPE_GLOBAL_USD_MES = '0.000001';
    try {
      for (let vez = 0; vez < 2; vez++) {
        // Como si la API se hubiera reiniciado: se olvida lo que tenía en memoria
        ia._olvidarTopeGeneral();
        await assert.rejects(ia.chat({ workspaceId: casa.id, uso: 'tope_general_a8', canal: null, mensajes: [{ role: 'user', content: 'hola' }] }), (e) => e.code === 'IA_TOPE_GENERAL');
      }
    } finally {
      delete process.env.IA_TOPE_GLOBAL_USD_MES;
      ia._olvidarTopeGeneral();
    }
    assert.equal(await topesDelMes(), antes || 1, 'una sola fila en el mes');
  });

  it('el texto no nombra variables internas', async () => {
    const { data } = await db.from('notificaciones').select('titulo, cuerpo').eq('workspace_id', HALYON).eq('tipo', 'ia_tope_general').gte('created_at', desde);
    for (const a of data ?? []) assert.doesNotMatch(`${a.titulo} ${a.cuerpo}`, /[A-Z]+_[A-Z_]+/);
  });
});

describe('A8 · la campana de Halyon Team no trae los avisos del Super Admin', () => {
  it('ni el alta ni el tope general; los avisos del negocio, sí', async () => {
    await avisarAlSuperAdmin({ tipo: 'alta', titulo: `Alta para habilitar: Prueba A8 ${sufijo}`, cuerpo: `Ana (ana-${sufijo}@test.halyon) · turnos`, link: '/super/pedidos', mail: false });
    await avisarAlSuperAdmin({ tipo: 'ia_tope_general', titulo: `Tope de prueba A8 ${sufijo}`, cuerpo: 'Van USD 0.00 de USD 0.000001 entre todas las empresas.', mail: false });
    await avisar({ workspaceId: HALYON, para: duenaHalyon.memberId, tipo: 'reunion', titulo: `Reunión de prueba A8 ${sufijo}` });
    const r = await call('GET', '/api/notificaciones', { as: duenaHalyon });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const tipos = new Set(r.body.avisos.map((a) => a.tipo));
    for (const t of TIPOS_SUPER_ADMIN) assert.ok(!tipos.has(t), `la campana no trae "${t}"`);
    assert.ok(r.body.avisos.some((a) => a.titulo === `Reunión de prueba A8 ${sufijo}`), 'el aviso del negocio sí está');
  });

  it('Super Admin → Inicio los lista agrupados, sin repetir las altas (ya están con su dato vivo)', async () => {
    for (let i = 0; i < 2; i++) await avisarAlSuperAdmin({ tipo: 'backup', titulo: `Revisá el backup A8 ${sufijo}`, cuerpo: 'Prueba', link: '/super/sistema', mail: false });
    const r = await call('GET', '/api/super/resumen', { as: maxi });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const mios = r.body.avisos.filter((a) => a.titulo.includes(sufijo));
    const backup = mios.find((a) => a.tipo === 'backup');
    assert.equal(backup?.veces, 2, 'los dos avisos iguales van en uno, ×2');
    assert.ok(mios.some((a) => a.tipo === 'ia_tope_general'), 'el tope general está en su bandeja');
    assert.ok(!mios.some((a) => a.tipo === 'alta'), 'el alta no se repite (Inicio ya la muestra en "altas esperando")');
  });

  it('un usuario común no ve la bandeja del Super Admin', async () => {
    const r = await call('GET', '/api/super/resumen', { as: duenaHalyon });
    assert.equal(r.status, 403);
  });
});

describe('A8 · las pruebas no dejan avisos en Halyon Team', () => {
  it('la limpieza de las pruebas borra el tope de prueba y las altas de personas de prueba', async () => {
    await limpiarBasuraDePruebas(db);
    const { data } = await db.from('notificaciones').select('id, tipo, cuerpo').eq('workspace_id', HALYON).in('tipo', ['ia_tope_general', 'alta']).gte('created_at', desde);
    const dePrueba = (data ?? []).filter((a) => /USD 0\.000001 |@test\.halyon/.test(a.cuerpo ?? ''));
    assert.deepEqual(dePrueba, [], 'no queda ningún aviso de prueba');
  });
});
