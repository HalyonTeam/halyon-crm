// Bloque 1 de la etapa 4: Super Admin prolijo y altas sin Kapso.
//  - Solo el Super Admin ve Resumen, Planes, Solicitudes, Actividad y Canales.
//  - Catálogo de planes: se asigna al dar de alta, sus cambios llegan a las
//    empresas que lo tienen y sus límites se respetan (personas y cuentas).
//  - Alta completa: el dueño entra y conecta WhatsApp por Canales (Zernio
//    simulado) desde el primer ingreso, sin pasar por Kapso.
//  - Cabina: una cuenta caída aparece como problema en la lista y el Resumen.
//  - Solicitudes paginadas con acciones de a varias; Actividad filtrable.
import { randomBytes } from 'node:crypto';
process.env.SUPER_ADMIN_UID = `test-super-${randomBytes(4).toString('hex')}`;
process.env.EMAIL_MODE = 'simulado';
process.env.ZERNIO_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, startApi, stopApi } from './helpers.mjs';
// Después de fijar las variables (los import de arriba se cargan primero)
const { alertasDe } = await import('../src/services/super-cabina.js');
const { limitesDe } = await import('../src/services/planes.js');

const maxi = { uid: process.env.SUPER_ADMIN_UID, email: `${process.env.SUPER_ADMIN_UID}@test.halyon` };
const PLAN = `test-plan-${randomBytes(3).toString('hex')}`;
let casa;
let otra;
const creadas = [];

before(async () => {
  casa = await createWorkspace({ name: 'Casa', members: [] });
  await db.from('team_members').insert({ workspace_id: casa.id, email: maxi.email, name: 'Maxi', role: 'owner', status: 'activo', firebase_uid: maxi.uid });
  otra = await createWorkspace({ name: 'Otra', members: [{ role: 'owner' }] });
  // Un plan de prueba en el catálogo: 2 personas y 1 cuenta por canal
  const { error } = await db.from('planes').insert({ id: PLAN, nombre: `Plan ${PLAN}`, usuarios: 2, cuentas_por_canal: 1, ia_usd_mes: 3, orden: 999 });
  if (error) throw error;
});

after(async () => {
  for (const id of creadas) {
    await db.from('cuentas_canal').delete().eq('workspace_id', id);
    await db.from('workspaces').delete().eq('id', id);
  }
  await db.from('planes').delete().eq('id', PLAN);
  await cleanup();
  await stopApi();
});

describe('Super Admin · Bloque 1', () => {
  it('las pantallas nuevas son solo del Super Admin', async () => {
    const duena = otra.users[0];
    for (const ruta of ['/api/super/resumen', '/api/super/planes', '/api/super/solicitudes', '/api/super/actividad', '/api/super/canales']) {
      const r = await call('GET', ruta, { as: duena });
      assert.equal(r.status, 403, `${ruta} con un dueño común`);
      const s = await call('GET', ruta, { as: maxi });
      assert.equal(s.status, 200, `${ruta} con el Super Admin: ${JSON.stringify(s.body)}`);
    }
    const p = await call('PATCH', `/api/super/planes/${PLAN}`, { as: duena, body: { usuarios: 50 } });
    assert.equal(p.status, 403);
    const a = await call('POST', '/api/super/solicitudes/acciones', { as: duena, body: { accion: 'ignorar', ids: [casa.id] } });
    assert.equal(a.status, 403);
  });

  it('el catálogo trae los planes provisorios', async () => {
    const r = await call('GET', '/api/super/planes', { as: maxi });
    const ids = r.body.planes.map((p) => p.id);
    for (const id of ['prueba', 'inicial', 'negocio', 'a-medida']) assert.ok(ids.includes(id), `falta ${id}`);
  });

  let alta;
  let duena;
  it('alta guiada con plan: el dueño entra, conecta WhatsApp por Canales desde el primer ingreso', async () => {
    const email = `duena-b1-${randomBytes(3).toString('hex')}@test.halyon`;
    const r = await call('POST', '/api/super/empresas', {
      as: maxi,
      body: { nombre: `Peluquería B1 ${randomBytes(2).toString('hex')}`, plantillas: ['turnos'], plan_id: PLAN, dueno: { nombre: 'Ana', email } },
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    alta = r.body.empresa;
    creadas.push(alta.id);
    assert.equal(alta.plan.id, PLAN);
    assert.equal(alta.plan.usuarios, 2);
    assert.equal(alta.tope_ia_usd, 3, 'la IA del plan es el tope del mes');

    duena = { uid: `test-${randomBytes(6).toString('hex')}`, email };
    const w = await call('GET', '/api/workspace', { as: duena });
    assert.equal(w.status, 200);
    assert.equal(w.body.workspace.primer_ingreso, 'pendiente');

    // Paso WhatsApp del primer ingreso: por Canales, nunca por Kapso
    const c = await call('POST', '/api/canales/conectar', { as: duena, body: { canal: 'whatsapp', volver: 'primer-ingreso' } });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    const ventana = new URL(c.body.url);
    assert.equal(ventana.pathname, '/dev/zernio/conectar', 'en local abre la ventana simulada');
    const vuelta = new URL(ventana.searchParams.get('redirect_url'));
    assert.equal(vuelta.pathname, '/crm/hoy');
    assert.equal(vuelta.searchParams.get('primer_ingreso'), 'whatsapp');
    assert.equal(vuelta.searchParams.get('cuenta'), c.body.cuenta.id);

    // "Entra con Facebook" en la ventana simulada y vuelve al CRM
    const base = await startApi();
    const post = await fetch(`${base}${ventana.pathname}${ventana.search}`, { method: 'POST', body: 'resultado=conectar', headers: { 'content-type': 'application/x-www-form-urlencoded' }, redirect: 'manual' });
    assert.equal(post.status, 302);
    assert.equal(new URL(post.headers.get('location')).searchParams.get('cuenta'), c.body.cuenta.id);

    const ok = await call('POST', `/api/canales/${c.body.cuenta.id}/confirmar`, { as: duena });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.cuenta.estado, 'conectada');
    // A la app no le llega qué proveedor conecta la cuenta (pasada de control): solo qué se puede hacer con ella
    assert.equal('proveedor' in ok.body.cuenta, false);
    assert.equal(ok.body.cuenta.se_reconecta, true);

    const hoy = await call('GET', '/api/hoy', { as: duena });
    const paso = hoy.body.primeros_pasos?.pasos.find((p) => p.id === 'whatsapp');
    assert.equal(paso?.hecho, true, 'Hoy marca el WhatsApp como conectado');
  });

  it('el plan limita las cuentas por canal', async () => {
    const r = await call('POST', '/api/canales/conectar', { as: duena, body: { canal: 'whatsapp' } });
    assert.equal(r.status, 402, JSON.stringify(r.body));
    assert.equal(r.body.code, 'plan_sin_lugar');
    assert.doesNotMatch(r.body.error, /kapso|zernio/i);
    // Instagram es otro canal: entra
    const ig = await call('POST', '/api/canales/conectar', { as: duena, body: { canal: 'instagram' } });
    assert.equal(ig.status, 200, JSON.stringify(ig.body));
  });

  it('un agregado suma lugar, y el plan limita las personas', async () => {
    const inv = await call('POST', '/api/team/invite', { as: duena, body: { email: `b1-${randomBytes(3).toString('hex')}@test.halyon`, role: 'vendedor' } });
    assert.equal(inv.status, 201, JSON.stringify(inv.body));
    const lleno = await call('POST', '/api/team/invite', { as: duena, body: { email: `b1-${randomBytes(3).toString('hex')}@test.halyon`, role: 'vendedor' } });
    assert.equal(lleno.status, 402, 'el plan incluye 2 personas');
    const extra = await call('PATCH', `/api/super/empresas/${alta.id}`, { as: maxi, body: { extras: { usuarios: 1, cuentas: 1 } } });
    assert.equal(extra.status, 200, JSON.stringify(extra.body));
    const lim = limitesDe({ plan: extra.body.empresa.plan });
    assert.deepEqual({ usuarios: lim.usuarios, cuentas_por_canal: lim.cuentas_por_canal, canales_extra: lim.canales_extra }, { usuarios: 3, cuentas_por_canal: 2, canales_extra: 1 });
    const otraVez = await call('POST', '/api/team/invite', { as: duena, body: { email: `b1-${randomBytes(3).toString('hex')}@test.halyon`, role: 'vendedor' } });
    assert.equal(otraVez.status, 201, 'con la persona extra entra');
  });

  it('cambiar el plan en el catálogo cambia a las empresas que lo tienen', async () => {
    const r = await call('PATCH', `/api/super/planes/${PLAN}`, { as: maxi, body: { usuarios: 10, ia_usd_mes: 7 } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(r.body.empresas >= 1);
    const f = await call('GET', `/api/super/empresas/${alta.id}`, { as: maxi });
    assert.equal(f.body.empresa.plan.usuarios, 10);
    assert.equal(f.body.empresa.tope_ia_usd, 7);
    assert.deepEqual(f.body.empresa.plan.extras, { usuarios: 1, cuentas: 1 }, 'los agregados de la empresa se mantienen');
  });

  it('una cuenta caída se ve como problema en la lista, la ficha y el Resumen', async () => {
    const { data: cuenta } = await db.from('cuentas_canal').select('id').eq('workspace_id', alta.id).eq('canal', 'whatsapp').eq('estado', 'conectada').single();
    await db.from('cuentas_canal').update({ estado: 'error', datos: { ultimo_error: 'Meta cortó el acceso' } }).eq('id', cuenta.id);
    const l = await call('GET', '/api/super/empresas', { as: maxi });
    const fila = l.body.empresas.find((e) => e.id === alta.id);
    assert.ok(fila.alertas.some((a) => a.tipo === 'cuenta_caida' && a.nivel === 'problema'), JSON.stringify(fila.alertas));
    assert.equal(fila.canales.whatsapp.con_problemas, 1);
    assert.equal(fila.plan.id, PLAN);
    assert.ok(['activa', 'prueba'].includes(fila.estado));

    const f = await call('GET', `/api/super/empresas/${alta.id}`, { as: maxi });
    const c = f.body.canales.find((x) => x.id === cuenta.id);
    assert.equal(c.estado, 'error');
    assert.equal(c.ultimo_error, 'Meta cortó el acceso');
    assert.ok(!('proveedor_cuenta_id' in c) && !('clave' in c), 'sin ids internos');

    const res = await call('GET', '/api/super/resumen', { as: maxi });
    assert.ok(res.body.empresas.con_problemas.some((e) => e.id === alta.id));
    assert.ok(res.body.salud.cuentas.con_problemas >= 1);

    const g = await call('GET', '/api/super/canales', { as: maxi });
    const enGlobal = g.body.cuentas.find((x) => x.id === cuenta.id);
    assert.equal(enGlobal.empresa.id, alta.id);
    assert.equal(enGlobal.estado, 'error');
  });

  it('solicitudes: paginadas, rechazar, ignorar y aprobar de a varias, y limpiar', async () => {
    const extraños = Array.from({ length: 3 }, () => ({ uid: `test-sol-${randomBytes(4).toString('hex')}`, email: `sol-${randomBytes(3).toString('hex')}@test.halyon` }));
    for (const x of extraños) await call('GET', '/api/workspace', { as: x });
    // La solicitud se guarda sin frenar la respuesta: se espera a que estén las tres
    let l;
    for (let i = 0; i < 20; i++) {
      l = await call('GET', '/api/super/solicitudes?q=sol-', { as: maxi });
      if (l.body.solicitudes.filter((s) => extraños.some((x) => x.uid === s.firebase_uid)).length === 3) break;
      await new Promise((r) => setTimeout(r, 150));
    }
    assert.equal(l.status, 200);
    assert.equal(l.body.por_pagina, 25);
    const mias = l.body.solicitudes.filter((s) => extraños.some((x) => x.uid === s.firebase_uid));
    assert.equal(mias.length, 3);
    const [a, b, c] = extraños.map((x) => mias.find((s) => s.firebase_uid === x.uid).id);

    const rech = await call('POST', '/api/super/solicitudes/acciones', { as: maxi, body: { accion: 'rechazar', ids: [a] } });
    assert.equal(rech.body.hechas, 1);
    const ign = await call('POST', '/api/super/solicitudes/acciones', { as: maxi, body: { accion: 'ignorar', ids: [b] } });
    assert.equal(ign.body.hechas, 1);
    const apr = await call('POST', '/api/super/solicitudes/acciones', { as: maxi, body: { accion: 'aprobar', ids: [c], empresa_id: otra.id, rol: 'vendedor' } });
    assert.equal(apr.status, 200, JSON.stringify(apr.body));
    assert.equal(apr.body.hechas, 1);
    // La aprobada entra y queda en esa empresa
    const entra = await call('GET', '/api/workspace', { as: extraños[2] });
    assert.equal(entra.status, 200, JSON.stringify(entra.body));
    assert.equal(entra.body.workspace.id, otra.id);

    // Si esa persona ya está en la empresa, aprobar de nuevo no le cambia el rol ni la deja pendiente
    await db.from('team_members').update({ role: 'admin', roles: ['admin'], status: 'activo' }).eq('workspace_id', otra.id).eq('email', extraños[2].email);
    await db.from('pending_signups').update({ status: 'pending', decided_at: null }).eq('id', c);
    const otraVez = await call('POST', '/api/super/solicitudes/acciones', { as: maxi, body: { accion: 'aprobar', ids: [c], empresa_id: otra.id, rol: 'viewer' } });
    assert.equal(otraVez.status, 200, JSON.stringify(otraVez.body));
    const { data: sigue } = await db.from('team_members').select('role, status').eq('workspace_id', otra.id).eq('email', extraños[2].email).single();
    assert.deepEqual(sigue, { role: 'admin', status: 'activo' });

    const lim = await call('POST', '/api/super/solicitudes/limpiar', { as: maxi, body: { dias: 30 } });
    assert.equal(lim.status, 200);
    const { count } = await db.from('pending_signups').select('id', { count: 'exact', head: true }).eq('id', a);
    assert.equal(count, 0, 'la rechazada se limpió');
  });

  it('CV-149: un registro sin terminar se borra (uno completo no) y limpiar se lleva los de más de 14 días', async () => {
    const mail = (n) => `cv149-${n}-${randomBytes(3).toString('hex')}@test.halyon`;
    // Todas con las mismas columnas (si no, la carga de varias juntas falla)
    const fila = (email, extra = {}) => ({ email, nombre: 'Prueba', negocio: 'Prueba CV149', plantilla: 'turnos', estado: 'pendiente', created_at: new Date().toISOString(), ...extra });
    const { data: regs } = await db
      .from('registros')
      .insert([fila(mail('a')), fila(mail('b'), { estado: 'completado' }), fila(mail('c'), { created_at: new Date(Date.now() - 20 * 86_400_000).toISOString() })])
      .select('id, estado');
    const [pend, completo, viejo] = regs;
    assert.equal((await call('DELETE', `/api/super/registros/${pend.id}`, { as: maxi })).status, 200);
    assert.equal((await call('DELETE', `/api/super/registros/${completo.id}`, { as: maxi })).status, 404, 'uno completo no se borra');
    assert.equal((await call('DELETE', `/api/super/registros/${pend.id}`, { as: { uid: 'no-es-super', email: 'no-es-super@test.halyon' } })).status, 403, 'solo el Super Admin');
    assert.equal((await call('POST', '/api/super/solicitudes/limpiar', { as: maxi, body: { dias: 30 } })).status, 200);
    const { data: quedan } = await db.from('registros').select('id').in('id', [pend.id, completo.id, viejo.id]);
    assert.deepEqual(quedan.map((x) => x.id), [completo.id]);
    await db.from('registros').delete().eq('id', completo.id);
  });

  it('actividad filtrable por empresa y tipo', async () => {
    const r = await call('GET', `/api/super/actividad?empresa=${alta.id}&tipo=empresas`, { as: maxi });
    assert.equal(r.status, 200);
    assert.ok(r.body.actividad.length >= 1);
    assert.ok(r.body.actividad.every((a) => a.workspace?.id === alta.id));
    assert.ok(r.body.actividad.some((a) => a.accion === 'alta'));
  });
});

describe('alertas de la cabina', () => {
  const ahora = new Date('2026-10-10T12:00:00Z');
  const empresa = { created_at: '2026-09-01T00:00:00Z', config: {} };
  it('cuenta vencida o con error = problema; IA al 80 % = atención', () => {
    const a = alertasDe({ empresa, cuentas: [{ canal: 'whatsapp', nombre: 'WA', estado: 'vencida' }, { canal: 'instagram', nombre: 'IG', estado: 'conectada' }], mes: { ia_usd: 8.5 }, tope: 10, ahora });
    assert.deepEqual(a.map((x) => [x.tipo, x.nivel]), [['cuenta_caida', 'problema'], ['ia_casi', 'atencion']]);
  });
  it('sin canales ni primer ingreso después de 3 días; nada si está suspendida', () => {
    const a = alertasDe({ empresa: { ...empresa, config: { primer_ingreso: 'pendiente' } }, ahora });
    assert.deepEqual(a.map((x) => x.tipo), ['sin_canales', 'primer_ingreso']);
    assert.deepEqual(alertasDe({ empresa: { ...empresa, suspendida_at: ahora.toISOString() }, ahora }), []);
  });
});
