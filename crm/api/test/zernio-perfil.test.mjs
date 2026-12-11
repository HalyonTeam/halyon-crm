// Un perfil de Zernio por empresa (pedido de Maxi, 05/10): la primera conexión
// crea el perfil con el nombre de la empresa y todos los canales que se suman
// después quedan adentro del mismo. Antes cada conexión creaba "Empresa ·
// Canal", y un perfil vacío con ese nombre hacía que Zernio rechazara la
// conexión siguiente de Instagram (409 profile_name_conflict, 05/10 13:29).
process.env.ZERNIO_MODE = 'simulado';

import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const { _simularZernio, _perfilesSimulados, _cuentasSimuladas, _conectarSimulada } = await import('../src/lib/zernio.js');
const id = () => randomBytes(5).toString('hex');

after(async () => {
  await cleanup();
  await stopApi();
});

async function empresa(nombre = 'Panadería Sol') {
  const w = await createWorkspace({ name: nombre, members: [{ role: 'owner' }], extra: { commercial_name: `${nombre} ${id()}`, config: { plan: { cuentas_por_canal: { whatsapp: 3, instagram: 3, facebook: 3 } } } } });
  const { data } = await db.from('workspaces').select('commercial_name').eq('id', w.id).single();
  return { ...w, nombre: data.commercial_name, duena: w.users[0] };
}

/** Conecta un canal de punta a punta: pide el link, "Meta" conecta la cuenta al perfil y se confirma. */
async function conectar(w, canal) {
  const r = await call('POST', '/api/canales/conectar', { as: w.duena, body: { canal } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const { data: fila } = await db.from('cuentas_canal').select('proveedor_perfil_id').eq('id', r.body.cuenta.id).single();
  const a = _conectarSimulada({ plataforma: canal, perfilId: fila.proveedor_perfil_id });
  const ok = await call('POST', `/api/canales/${r.body.cuenta.id}/confirmar`, { as: w.duena, body: { cuenta_proveedor: a._id } });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  return { fila: r.body.cuenta.id, perfil: fila.proveedor_perfil_id, cuenta: a._id };
}

describe('un perfil de Zernio por empresa', () => {
  it('WhatsApp, Instagram y Facebook quedan en un solo perfil con el nombre de la empresa', async () => {
    _simularZernio();
    const w = await empresa();
    const wa = await conectar(w, 'whatsapp');
    const ig = await conectar(w, 'instagram');
    const fb = await conectar(w, 'facebook');
    assert.equal(ig.perfil, wa.perfil);
    assert.equal(fb.perfil, wa.perfil);
    assert.deepEqual(_perfilesSimulados().map((p) => p.name), [w.nombre]);
    const { data } = await db.from('workspaces').select('config').eq('id', w.id).single();
    assert.equal(data.config.zernio_perfil_id, wa.perfil);
  });

  it('un segundo WhatsApp va al mismo perfil y cada fila se queda con su número', async () => {
    _simularZernio();
    const w = await empresa('Dos números');
    const uno = await conectar(w, 'whatsapp');
    // Sin decir cuál avisó Zernio, toma la que ninguna fila usa (no la del primero)
    const r = await call('POST', '/api/canales/conectar', { as: w.duena, body: { canal: 'whatsapp' } });
    _conectarSimulada({ plataforma: 'whatsapp', perfilId: uno.perfil });
    const ok = await call('POST', `/api/canales/${r.body.cuenta.id}/confirmar`, { as: w.duena });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const { data: filas } = await db.from('cuentas_canal').select('proveedor_perfil_id, proveedor_cuenta_id').eq('workspace_id', w.id).eq('estado', 'conectada');
    assert.equal(filas.length, 2);
    assert.equal(new Set(filas.map((f) => f.proveedor_perfil_id)).size, 1);
    assert.equal(new Set(filas.map((f) => f.proveedor_cuenta_id)).size, 2);
    assert.equal(_perfilesSimulados().length, 1);
  });

  it('dos "Conectar" a la vez no crean dos perfiles', async () => {
    _simularZernio();
    const w = await empresa('Apurada');
    const [a, b] = await Promise.all([
      call('POST', '/api/canales/conectar', { as: w.duena, body: { canal: 'whatsapp' } }),
      call('POST', '/api/canales/conectar', { as: w.duena, body: { canal: 'instagram' } }),
    ]);
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    assert.equal(_perfilesSimulados().length, 1);
  });

  it('si otra empresa ya tiene un perfil con ese nombre, queda "Nombre (2)"', async () => {
    const w = await empresa('Repetida');
    _simularZernio({ perfiles: [{ _id: `simpf${id()}`, name: w.nombre }] });
    await call('POST', '/api/canales/conectar', { as: w.duena, body: { canal: 'instagram' } });
    assert.deepEqual(_perfilesSimulados().map((p) => p.name), [w.nombre, `${w.nombre} (2)`]);
  });

  it('una empresa de antes usa el perfil donde está su WhatsApp y lo renombra; la que quedó a medio conectar pasa a ese perfil', async () => {
    const w = await empresa('De antes');
    const viejo = `simpf${id()}`;
    const cuenta = `simacc${id()}`;
    _simularZernio({
      perfiles: [{ _id: viejo, name: `${w.nombre} · WhatsApp` }],
      cuentas: [{ _id: cuenta, platform: 'whatsapp', profileId: { _id: viejo }, username: '+54 9 249 400-0000', isActive: true }],
    });
    // Lo anotado en el CRM es un perfil que ya no existe en Zernio (pasó con Halyon Team)
    await db.from('cuentas_canal').insert([
      { workspace_id: w.id, canal: 'whatsapp', nombre: 'WhatsApp', clave: `cuenta:${id()}`, proveedor: 'zernio', proveedor_perfil_id: 'borrado1', proveedor_cuenta_id: cuenta, estado: 'conectada' },
      { workspace_id: w.id, canal: 'instagram', nombre: 'Instagram', clave: `cuenta:${id()}`, proveedor: 'zernio', proveedor_perfil_id: 'borrado2', estado: 'conectando' },
    ]);
    const r = await call('POST', '/api/canales/conectar', { as: w.duena, body: { canal: 'instagram' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const { data: ig } = await db.from('cuentas_canal').select('id, proveedor_perfil_id').eq('workspace_id', w.id).eq('canal', 'instagram');
    assert.equal(ig.length, 1, 'reusa la que quedó a medio conectar');
    assert.equal(ig[0].proveedor_perfil_id, viejo);
    assert.deepEqual(_perfilesSimulados().map((p) => p.name), [w.nombre], 'no crea otro y lo renombra');
    assert.match(r.body.url, new RegExp(`profileId=${viejo}`));
  });

  it('si la empresa cambia de nombre, el perfil también', async () => {
    _simularZernio();
    const w = await empresa('Nombre viejo');
    await conectar(w, 'whatsapp');
    const r = await call('PUT', '/api/branding', { as: w.duena, body: { commercial_name: `Nombre nuevo ${id()}` } });
    assert.equal(r.status, 200);
    for (let i = 0; i < 50 && _perfilesSimulados()[0].name !== r.body.branding.commercial_name; i++) await new Promise((ok) => setTimeout(ok, 20));
    assert.equal(_perfilesSimulados()[0].name, r.body.branding.commercial_name);
  });

  it('la revisión de cada 10 minutos corrige el perfil anotado con el de Zernio', async () => {
    const w = await empresa('Movida');
    const real = `simpf${id()}`;
    const cuenta = `simacc${id()}`;
    _simularZernio({ perfiles: [{ _id: real, name: 'X' }], cuentas: [{ _id: cuenta, platform: 'whatsapp', profileId: { _id: real }, username: '+54 9 11 0000-0000', isActive: true }] });
    const { data: fila } = await db.from('cuentas_canal').insert({ workspace_id: w.id, canal: 'whatsapp', nombre: 'WhatsApp', clave: `cuenta:${id()}`, proveedor: 'zernio', proveedor_perfil_id: 'viejo', proveedor_cuenta_id: cuenta, estado: 'conectada' }).select('id').single();
    const { sincronizarCuentasZernio } = await import('../src/services/zernio-cuentas.js');
    await sincronizarCuentasZernio({ soloEmpresas: [w.id] });
    const { data } = await db.from('cuentas_canal').select('proveedor_perfil_id').eq('id', fila.id).single();
    assert.equal(data.proveedor_perfil_id, real);
  });

  it('asignar desde Super Admin pasa la cuenta al perfil de la empresa', async () => {
    _simularZernio();
    const w = await empresa('Asignada');
    await conectar(w, 'whatsapp');
    const suelta = `simacc${id()}`;
    _cuentasSimuladas().push({ _id: suelta, platform: 'instagram', profileId: { _id: 'otroperfil' }, username: 'suelta', isActive: true });
    const { asignarCuentaZernio } = await import('../src/services/zernio-cuentas.js');
    await asignarCuentaZernio({ workspaceId: w.id, cuentaId: suelta });
    const { data: cfg } = await db.from('workspaces').select('config').eq('id', w.id).single();
    const perfil = cfg.config.zernio_perfil_id;
    assert.equal(_cuentasSimuladas().find((a) => a._id === suelta).profileId._id, perfil);
    const { data: fila } = await db.from('cuentas_canal').select('proveedor_perfil_id').eq('proveedor_cuenta_id', suelta).single();
    assert.equal(fila.proveedor_perfil_id, perfil);
  });
});
