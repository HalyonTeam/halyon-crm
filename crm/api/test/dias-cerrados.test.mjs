// Tanda 5 (T3, M2, P2, P3): una sola cuenta de "este día está cerrado" y una
// sola dirección de la página.
// - P2: los días públicos dicen "cerrado" el día sin horario (el domingo de la
//   peluquería), y en clases, "No hay clase ese día" (no es lo mismo que lleno).
//   En mesas, la página recibe los días que no abre.
// - M2: reservar una mesa un lunes (cerrado) dice "Los lunes no abre", no "no
//   queda mesa".
// - P3: con las páginas propias andando, Reservas y Configurar turnos dan la
//   misma dirección.
process.env.ZERNIO_MODE = 'simulado';
process.env.IA_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const { diaDeLaSemana, diaLocal } = await import('../src/services/turnos.js');
const { DOMINIO_PAGINAS } = await import('../src/config.js');

const DIA_MS = 86_400_000;
const TODO = [['09:00', '20:00']];
/** Horarios de todos los días menos los que se cierran. */
const horariosSin = (...cerrados) => Object.fromEntries([0, 1, 2, 3, 4, 5, 6].filter((d) => !cerrados.includes(d)).map((d) => [d, TODO]));
/** El próximo día (desde mañana) que cae en ese día de la semana. */
const proximo = (dow) => {
  for (let i = 1; i <= 7; i++) {
    const d = diaLocal(new Date(Date.now() + i * DIA_MS));
    if (diaDeLaSemana(d) === dow) return d;
  }
  throw new Error('sin día');
};
const ip = () => `10.${randomBytes(1)[0]}.${randomBytes(1)[0]}.${randomBytes(1)[0]}`;
const publico = (ruta) => call('GET', ruta, { headers: { 'x-forwarded-for': ip() } });

let pelu;
let yoga;
let resto;
let corte;
let clase;

const empresa = (nombre, turnos) =>
  createWorkspace({
    name: nombre,
    members: [{ role: 'owner' }],
    extra: { plantillas: ['turnos'], sales_enabled: false, appointments_enabled: true, primary_module: 'appointments', config: { turnos: { intervalo: 60, anticipacion_horas: 0, dias_adelante: 60, ...turnos } } },
  });

before(async () => {
  pelu = await empresa('Pelu cerrada T5', { tipo: 'servicios', horarios: horariosSin(0) });
  yoga = await empresa('Yoga sin clase T5', { tipo: 'clases', horarios: horariosSin() });
  resto = await empresa('Resto lunes T5', { tipo: 'gastronomia', horarios: horariosSin(1) });
  const s = await call('POST', '/api/turnos/servicios', { as: pelu.users[0], body: { name: 'Corte', duration_minutes: 60 } });
  assert.equal(s.status, 201, JSON.stringify(s.body));
  corte = s.body.servicio;
  // Clases de lunes a viernes; el sábado y el domingo no hay
  const c = await call('POST', '/api/turnos/servicios', { as: yoga.users[0], body: { name: 'Yoga', duration_minutes: 60, cupo: 5, horarios_fijos: Object.fromEntries([1, 2, 3, 4, 5].map((d) => [d, ['18:00']])) } });
  assert.equal(c.status, 201, JSON.stringify(c.body));
  clase = c.body.servicio;
  const m = await call('POST', '/api/turnos/salon/mesas', { as: resto.users[0], body: { nombre: 'Mesa 1', capacidad: 4 } });
  assert.equal(m.status, 201, JSON.stringify(m.body));
});

after(async () => {
  for (const w of [pelu, yoga, resto].filter(Boolean)) {
    for (const t of ['appointments', 'reservations', 'resources', 'services', 'staff_members']) await db.from(t).delete().eq('workspace_id', w.id);
  }
  await cleanup();
  await stopApi();
});

describe('P2 · la página distingue un día cerrado de uno lleno', () => {
  it('el domingo de la peluquería dice cerrado; el lunes tiene lugar', async () => {
    const domingo = proximo(0);
    const r = await publico(`/api/public/turnos/${pelu.slug}/${corte.slug}/dias?desde=${domingo}&cuantos=2`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const [dom, lun] = r.body.dias;
    assert.equal(dom.dia, domingo);
    assert.equal(dom.libres, 0);
    assert.equal(dom.cerrado, 'Los domingos no abre');
    assert.ok(lun.libres > 0);
    assert.equal(lun.cerrado, undefined);
  });

  it('en clases, un día sin clase dice "No hay clase ese día" (no "lleno")', async () => {
    const sabado = proximo(6);
    const r = await publico(`/api/public/turnos/${yoga.slug}/${clase.slug}/dias?desde=${sabado}&cuantos=3`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const [sab, dom, lun] = r.body.dias;
    assert.equal(sab.cerrado, 'No hay clase ese día');
    assert.equal(dom.cerrado, 'No hay clase ese día');
    assert.ok(lun.libres > 0);
    assert.equal(lun.cerrado, undefined);
  });

  it('en mesas, la página recibe los días que no abre', async () => {
    const r = await publico(`/api/public/turnos/${resto.slug}`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.dias_cerrados[proximo(1)], 'Los lunes no abre');
    assert.equal(r.body.dias_cerrados[proximo(2)], undefined);
  });
});

describe('M2 · reservar una mesa un día cerrado', () => {
  it('dice por qué ("Los lunes no abre"), no "no queda mesa"', async () => {
    const lunes = proximo(1);
    const r = await call('GET', `/api/turnos/salon/libres?dia=${lunes}&personas=2`, { as: resto.users[0] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.horarios, []);
    assert.equal(r.body.cerrado, 'Los lunes no abre');
    const martes = await call('GET', `/api/turnos/salon/libres?dia=${proximo(2)}&personas=2`, { as: resto.users[0] });
    assert.ok(martes.body.horarios.length > 0);
    assert.equal(martes.body.cerrado, undefined);
    // La pantalla del salón también lo sabe (y trae los cierres y feriados para la tira)
    const salon = await call('GET', `/api/turnos/salon?dia=${lunes}`, { as: resto.users[0] });
    assert.equal(salon.body.cerrado, 'Los lunes no abre');
    assert.ok(Array.isArray(salon.body.config.cierres));
    assert.ok(Array.isArray(salon.body.feriados));
    // La página pública también
    const pub = await publico(`/api/public/mesas/${resto.slug}/libres?dia=${lunes}&personas=2`);
    assert.equal(pub.body.cerrado, 'Los lunes no abre');
  });
});

describe('P3 · una sola dirección de la página', () => {
  it('con las páginas propias andando, Reservas y Configurar turnos dan la misma', async () => {
    const antes = process.env.PAGINAS_PROPIAS;
    process.env.PAGINAS_PROPIAS = 'si';
    try {
      const salon = await call('GET', '/api/turnos/salon', { as: resto.users[0] });
      const config = await call('GET', '/api/turnos/config', { as: resto.users[0] });
      assert.equal(salon.body.link, `https://${resto.slug}.${DOMINIO_PAGINAS}`);
      assert.equal(config.body.link, salon.body.link);
    } finally {
      if (antes === undefined) delete process.env.PAGINAS_PROPIAS;
      else process.env.PAGINAS_PROPIAS = antes;
    }
  });

  it('sin las páginas propias, las dos dan la de la app (nunca una dirección a medias)', async () => {
    const salon = await call('GET', '/api/turnos/salon', { as: resto.users[0] });
    const config = await call('GET', '/api/turnos/config', { as: resto.users[0] });
    assert.match(salon.body.link, /^https?:\/\/.+\/reservar\//);
    assert.equal(config.body.link, salon.body.link);
  });
});
