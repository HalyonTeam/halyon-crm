// 14/10 (Maxi): Halyon en otros países. Cada empresa usa la hora, el código de teléfono y el
// país que eligió (Configuración → Empresa); sin elegir, Argentina como siempre.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';
import { normalizarTelefono } from '../src/routes/contacts.js';
import { claveDeTelefono } from '../src/services/telefono.js';
import { conEmpresa, olvidarEmpresa } from '../src/lib/pais.js';

const TODOS = [['09:00', '10:00']];
const SIEMPRE = { 0: TODOS, 1: TODOS, 2: TODOS, 3: TODOS, 4: TODOS, 5: TODOS, 6: TODOS };
const ip = () => `10.18.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
const enDias = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

let mx;
let es;
let ar;
const servicio = {};

async function empresa(nombre, pais) {
  const w = await createWorkspace({
    name: nombre,
    extra: { plantillas: ['turnos'], sales_enabled: false, appointments_enabled: true, primary_module: 'appointments', config: { negocio: pais ? { pais } : {}, turnos: { tipo: 'servicios', horarios: SIEMPRE, intervalo: 60, anticipacion_horas: 0, dias_adelante: 60, pais: 'ninguno' } } },
  });
  const r = await call('POST', '/api/turnos/servicios', { as: w.users[0], body: { name: 'Corte', duration_minutes: 60 } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  servicio[w.id] = r.body.servicio ?? r.body.service;
  return w;
}

before(async () => {
  mx = await empresa('Peluquería CDMX', 'MX');
  es = await empresa('Peluquería Madrid', 'ES');
  ar = await empresa('Peluquería Tandil', null);
});

after(async () => {
  for (const w of [mx, es, ar]) {
    await db.from('appointments').delete().eq('workspace_id', w.id);
    await db.from('services').delete().eq('workspace_id', w.id);
  }
  await cleanup();
  await stopApi();
});

/** Los horarios libres de la página pública de esa empresa, ese día. */
async function libres(w, dia) {
  const s = servicio[w.id];
  const r = await call('GET', `/api/public/turnos/${w.slug}/${s.slug}/libres?dia=${dia}`, { headers: { 'x-forwarded-for': ip() } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r;
}

describe('la hora de cada empresa', () => {
  it('México: las 9 de la mañana de México (UTC-6, sin horario de verano)', async () => {
    const dia = enDias(5);
    const r = await libres(mx, dia);
    const nueve = r.body.libres.find((h) => h.hora === '09:00');
    assert.ok(nueve, JSON.stringify(r.body.libres));
    assert.equal(new Date(nueve.inicio).toISOString(), `${dia}T15:00:00.000Z`);
    assert.equal(r.headers.get('x-halyon-zona'), 'America/Mexico_City', 'la página recibe la zona del negocio');
  });

  it('España: las 9 de Madrid, con su horario de verano', async () => {
    const dia = enDias(5);
    const r = await libres(es, dia);
    const nueve = r.body.libres.find((h) => h.hora === '09:00');
    const esperado = new Date(`${dia}T09:00:00${new Intl.DateTimeFormat('en', { timeZone: 'Europe/Madrid', timeZoneName: 'longOffset' }).formatToParts(new Date(`${dia}T12:00:00Z`)).find((p) => p.type === 'timeZoneName').value.replace('GMT', '') || 'Z'}`);
    assert.equal(new Date(nueve.inicio).toISOString(), esperado.toISOString());
  });

  it('sin país elegido, Argentina como siempre', async () => {
    const dia = enDias(5);
    const r = await libres(ar, dia);
    assert.equal(new Date(r.body.libres.find((h) => h.hora === '09:00').inicio).toISOString(), `${dia}T12:00:00.000Z`);
  });

  it('el país se cambia en Configuración → Empresa y se usa al instante', async () => {
    const r = await call('PUT', '/api/negocio', { as: ar.users[0], body: { pais: 'CO' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.negocio.pais, 'CO');
    assert.equal(r.body.negocio.zona_horaria, 'America/Bogota');
    const dia = enDias(6);
    const l = await libres(ar, dia);
    assert.equal(new Date(l.body.libres.find((h) => h.hora === '09:00').inicio).toISOString(), `${dia}T14:00:00.000Z`);
    // Una zona que no es de ese país no se guarda
    const mal = await call('PUT', '/api/negocio', { as: ar.users[0], body: { zona_horaria: 'Europe/Madrid' } });
    assert.equal(mal.body.negocio.zona_horaria, 'America/Bogota');
    olvidarEmpresa(ar.id);
  });
});

describe('el teléfono de cada país', () => {
  it('un número local se completa con el código del país de la empresa', async () => {
    await conEmpresa({ config: { negocio: { pais: 'MX' } } }, async () => {
      assert.equal(normalizarTelefono('55 1234 5678'), '+525512345678');
      assert.equal(claveDeTelefono('55 1234 5678'), claveDeTelefono('+52 55 1234 5678'));
    });
    await conEmpresa({ config: { negocio: { pais: 'ES' } } }, async () => {
      assert.equal(normalizarTelefono('612 34 56 78'), '+34612345678');
    });
    // Argentina, como siempre
    await conEmpresa(null, async () => {
      assert.equal(normalizarTelefono('249 400-0123'), '+5492494000123');
    });
  });
});
