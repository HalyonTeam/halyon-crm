// Super Admin: alta de una empresa por plantilla (cada una ve solo lo suyo),
// cambios, suspensión, invitaciones y entrada como soporte con auditoría.
import { randomBytes } from 'node:crypto';
process.env.SUPER_ADMIN_UID = `test-super-${randomBytes(4).toString('hex')}`;
process.env.EMAIL_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let casa; // la empresa de Halyon (donde está el Super Admin)
let otro; // un dueño común
const maxi = { uid: process.env.SUPER_ADMIN_UID, email: `${process.env.SUPER_ADMIN_UID}@test.halyon` };
const creadas = [];

before(async () => {
  casa = await createWorkspace({ name: 'Casa', members: [{ role: 'owner' }] });
  await db.from('team_members').insert({ workspace_id: casa.id, email: maxi.email, name: 'Maxi', role: 'owner', status: 'activo', firebase_uid: maxi.uid });
  otro = await createWorkspace({ name: 'Otro', members: [{ role: 'owner' }] });
});

after(async () => {
  for (const id of creadas) {
    for (const t of ['appointments', 'tasks', 'projects', 'reuniones', 'leads', 'contacts']) await db.from(t).delete().eq('workspace_id', id);
    await db.from('workspaces').delete().eq('id', id);
  }
  await db.from('auditoria').delete().eq('actor_uid', maxi.uid);
  await cleanup();
  await stopApi();
});

describe('Super Admin', () => {
  it('nadie más entra', async () => {
    const r = await call('GET', '/api/super/empresas', { as: otro.users[0] });
    assert.equal(r.status, 403);
    const s = await call('GET', '/api/workspace', { as: otro.users[0], headers: { 'x-halyon-soporte': casa.id } });
    assert.equal(s.status, 403, 'un dueño común no puede usar el modo soporte');
  });

  const altas = {};

  for (const [plantilla, extra] of [
    ['ventas', {}],
    ['inmobiliaria', { ciudad: 'Tandil' }],
    ['turnos', { descripcion: 'Peluquería en el centro' }],
  ]) {
    it(`da de alta una empresa de ${plantilla} con su dueño invitado`, async () => {
      const email = `duena-${plantilla}-${randomBytes(3).toString('hex')}@test.halyon`;
      const r = await call('POST', '/api/super/empresas', {
        as: maxi,
        body: { nombre: `Prueba ${plantilla} ${randomBytes(2).toString('hex')}`, plantillas: [plantilla], dueno: { nombre: 'Ana Dueña', email }, ...extra },
      });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      creadas.push(r.body.empresa.id);
      assert.deepEqual(r.body.empresa.plantillas, [plantilla]);
      assert.match(r.body.invitacion.texto, /link para crear tu contraseña/);
      assert.equal(r.body.invitacion.mail, false, 'no manda mails si no se pide');
      altas[plantilla] = { ...r.body.empresa, email };

      // La dueña entra con Google y queda vinculada sola
      const uid = `test-${randomBytes(6).toString('hex')}`;
      const w = await call('GET', '/api/workspace', { as: { uid, email } });
      assert.equal(w.status, 200, JSON.stringify(w.body));
      assert.equal(w.body.workspace.id, r.body.empresa.id);
      assert.equal(w.body.role, 'owner');
      altas[plantilla].duena = { uid, email };
    });
  }

  it('cada plantilla ve solo lo suyo', async () => {
    const turnos = await call('GET', '/api/turnos/config', { as: altas.turnos.duena });
    assert.equal(turnos.status, 200);
    const sinTurnos = await call('GET', '/api/turnos/config', { as: altas.ventas.duena });
    assert.equal(sinTurnos.status, 403);
    const wInmo = await call('GET', '/api/workspace', { as: altas.inmobiliaria.duena });
    assert.equal(wInmo.body.workspace.textos.proyectos, 'Propiedades');
    assert.equal(wInmo.body.workspace.appointments_enabled, false);
    const wTurnos = await call('GET', '/api/workspace', { as: altas.turnos.duena });
    assert.equal(wTurnos.body.workspace.sales_enabled, false);
    assert.equal(wTurnos.body.workspace.appointments_enabled, true);
    // Y no se ven entre ellas
    const c = await call('POST', '/api/contacts', { as: altas.ventas.duena, body: { name: 'Cliente de ventas' } });
    assert.equal(c.status, 201);
    const ajeno = await call('GET', `/api/contacts/${c.body.contact.id}`, { as: altas.inmobiliaria.duena });
    assert.equal(ajeno.status, 404);
    const lista = await call('GET', '/api/contacts', { as: altas.turnos.duena });
    assert.equal(lista.body.contacts.length, 0);
  });

  it('no se puede combinar Ventas con Inmobiliaria', async () => {
    const r = await call('POST', '/api/super/empresas', { as: maxi, body: { nombre: 'Mezcla', plantillas: ['ventas', 'inmobiliaria'], dueno: { nombre: 'X', email: 'x@test.halyon' } } });
    assert.equal(r.status, 400);
  });

  it('una empresa llamada como un subdominio de Halyon no se queda con él (P32)', async () => {
    const r = await call('POST', '/api/super/empresas', { as: maxi, body: { nombre: 'Prueba', plantillas: ['turnos'], dueno: { nombre: 'Pru', email: `pru-${randomBytes(3).toString('hex')}@test.halyon` } } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    creadas.push(r.body.empresa.id);
    assert.notEqual(r.body.empresa.slug, 'prueba', 'prueba.tudominio.com es el entorno de prueba');
    assert.match(r.body.empresa.slug, /^prueba\d+$/);
  });

  it('avisa si se invita con el mismo mail del Super Admin (P7)', async () => {
    const r = await call('POST', '/api/super/empresas', { as: maxi, body: { nombre: 'Con mi mail', plantillas: ['ventas'], dueno: { nombre: 'Yo', email: maxi.email } } });
    assert.equal(r.status, 409, JSON.stringify(r.body));
    assert.equal(r.body.code, 'mail_super_admin');
    const { count } = await db.from('workspaces').select('id', { count: 'exact', head: true }).eq('name', 'Con mi mail');
    assert.equal(count, 0, 'no la creó');
    const ok = await call('POST', '/api/super/empresas', { as: maxi, body: { nombre: 'Con mi mail', plantillas: ['ventas'], dueno: { nombre: 'Yo', email: maxi.email }, confirmar: true } });
    assert.equal(ok.status, 201, 'confirmando, sí');
    const inv = await call('POST', `/api/super/empresas/${ok.body.empresa.id}/invitar`, { as: maxi, body: { nombre: 'Yo', email: maxi.email.toUpperCase() } });
    assert.equal(inv.status, 409);
    await db.from('team_members').delete().eq('workspace_id', ok.body.empresa.id);
    await db.from('tenant_modules').delete().eq('workspace_id', ok.body.empresa.id);
    await db.from('workspaces').delete().eq('id', ok.body.empresa.id);
  });

  it('lista con consumo y cambia plantillas', async () => {
    const l = await call('GET', '/api/super/empresas', { as: maxi });
    assert.equal(l.status, 200);
    const e = l.body.empresas.find((x) => x.id === altas.ventas.id);
    assert.equal(e.usuarios, 1);
    assert.equal(typeof e.mes.ia_usd, 'number');
    assert.equal(l.body.plantillas.length, 3);

    const c = await call('PATCH', `/api/super/empresas/${altas.ventas.id}`, { as: maxi, body: { plantillas: ['ventas', 'turnos'] } });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    assert.deepEqual(c.body.empresa.plantillas, ['ventas', 'turnos']);
    const ahora = await call('GET', '/api/turnos/config', { as: altas.ventas.duena });
    assert.equal(ahora.status, 200, 'con Turnos sumada, ya tiene turnos');
    assert.ok(c.body.auditoria.some((a) => a.accion === 'cambio'));
  });

  it('le cambia el nombre a la empresa y queda registrado', async () => {
    const nuevo = `Renombrada ${randomBytes(2).toString('hex')}`;
    const c = await call('PATCH', `/api/super/empresas/${altas.ventas.id}`, { as: maxi, body: { nombre: `  ${nuevo}  ` } });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    assert.equal(c.body.empresa.nombre, nuevo);
    assert.ok(c.body.auditoria.some((a) => a.accion === 'cambio' && a.detalle?.despues?.nombre === nuevo));
    assert.equal((await call('PATCH', `/api/super/empresas/${altas.ventas.id}`, { as: maxi, body: { nombre: 'X' } })).status, 400, 'muy corto');
    assert.equal((await call('PATCH', `/api/super/empresas/${altas.ventas.id}`, { as: altas.ventas.duena, body: { nombre: 'Me lo cambio' } })).status, 403);
  });

  it('entra como soporte, puede arreglar todo (como dueño) y queda registrado (P9)', async () => {
    const id = altas.inmobiliaria.id;
    const entrar = await call('POST', `/api/super/empresas/${id}/soporte`, { as: maxi });
    assert.equal(entrar.status, 200);
    const w = await call('GET', '/api/workspace', { as: maxi, headers: { 'x-halyon-soporte': id } });
    assert.equal(w.body.workspace.id, id);
    assert.equal(w.body.soporte, true);
    assert.equal(w.body.role, 'owner');
    const c = await call('POST', '/api/contacts', { as: maxi, headers: { 'x-halyon-soporte': id }, body: { name: 'Cargado por soporte' } });
    assert.equal(c.status, 201);
    // Lo que solo puede un dueño (por ejemplo, arreglar al dueño o sumar otro) también
    const otroDueño = await call('POST', '/api/team/invite', { as: maxi, headers: { 'x-halyon-soporte': id }, body: { email: 'socia@test.halyon', role: 'owner' } });
    assert.equal(otroDueño.status, 201, JSON.stringify(otroDueño.body));
    await new Promise((r) => setTimeout(r, 300));
    const d = await call('GET', `/api/super/empresas/${id}`, { as: maxi });
    const acciones = d.body.auditoria.map((a) => a.accion);
    assert.ok(acciones.includes('soporte_entrada'));
    assert.ok(d.body.auditoria.some((a) => a.accion === 'soporte_cambio' && a.detalle.ruta === '/api/contacts'));
    const noExiste = await call('GET', '/api/workspace', { as: maxi, headers: { 'x-halyon-soporte': '00000000-0000-4000-8000-00000000abcd' } });
    assert.equal(noExiste.status, 404);
  });

  it('suspende y reactiva', async () => {
    const id = altas.turnos.id;
    const sin = await call('POST', `/api/super/empresas/${id}/suspender`, { as: maxi, body: {} });
    assert.equal(sin.status, 400, 'pide el motivo');
    const s = await call('POST', `/api/super/empresas/${id}/suspender`, { as: maxi, body: { motivo: 'Falta de pago' } });
    assert.equal(s.status, 200);
    assert.ok(s.body.empresa.suspendida_at);
    const bloqueada = await call('GET', '/api/workspace', { as: altas.turnos.duena });
    assert.equal(bloqueada.status, 403);
    assert.equal(bloqueada.body.code, 'workspace_suspended');
    const propia = await call('POST', `/api/super/empresas/${casa.id}/suspender`, { as: maxi, body: { motivo: 'Probando' } });
    assert.equal(propia.status, 400, 'no se suspende la propia');
    const r = await call('POST', `/api/super/empresas/${id}/reactivar`, { as: maxi });
    assert.equal(r.status, 200);
    const vuelve = await call('GET', '/api/workspace', { as: altas.turnos.duena });
    assert.equal(vuelve.status, 200);
  });

  it('invita a otra persona y da el link de WhatsApp', async () => {
    const r = await call('POST', `/api/super/empresas/${altas.ventas.id}/invitar`, { as: maxi, body: { nombre: 'Juli', email: 'juli@test.halyon', rol: 'vendedor' } });
    assert.equal(r.status, 201);
    const w = await call('POST', `/api/super/empresas/${altas.ventas.id}/whatsapp`, { as: maxi });
    assert.ok([200, 503].includes(w.status), JSON.stringify(w.body));
    const m = await call('GET', '/api/super/metricas', { as: maxi });
    assert.equal(m.status, 200);
    assert.ok(m.body.empresas.total >= 5);
  });
});

describe('Super Admin: revisar el onboarding de una empresa (09/10)', () => {
  it('solo el Super Admin lo pide, con confirmación; el dueño no ve nada distinto', async () => {
    const ws = await createWorkspace({ name: 'Revisar onboarding' });
    const dueno = ws.users[0];
    assert.equal((await call('POST', `/api/super/empresas/${ws.id}/revisar-onboarding`, { as: dueno, body: { confirmo: true } })).status, 403);
    assert.equal((await call('POST', `/api/super/empresas/${ws.id}/revisar-onboarding`, { as: maxi, body: {} })).status, 400, 'sin confirmar');
    const r = await call('POST', `/api/super/empresas/${ws.id}/revisar-onboarding`, { as: maxi, body: { confirmo: true } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const { data } = await db.from('workspaces').select('config').eq('id', ws.id).single();
    assert.ok(data.config.revisar_onboarding?.desde);
    const w = await call('GET', '/api/workspace', { as: dueno });
    assert.equal(w.status, 200);
    assert.equal(w.body.revisar_onboarding ?? w.body.workspace?.revisar_onboarding ?? false, false, 'el dueño no lo ve');
    // Terminar la revisión pide entrar como soporte
    assert.equal((await call('POST', '/api/super/revisar-onboarding/listo', { as: dueno })).status, 403);
  });
});
