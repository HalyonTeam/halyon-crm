// Tanda de rubros del 09/10 (t16-rubros):
//  - I3/I4: la visita dice a qué propiedad es y quién va; agendarla desde la
//    consulta la pasa a "Visita agendada" (sin hacerla retroceder).
//  - El agente ve más horarios para visitas: repartidos en los próximos 10
//    días hábiles, sin salirse de los días habilitados.
//  - "/ mes": el precio de los alquileres con su período (y el temporario,
//    por noche, semana o mes).
//  - Proyectos fuera del menú en una empresa que vende productos.
//  - T1: antes de sellar la tarjeta de fidelidad, "¿Vino a este turno?".
process.env.ZERNIO_MODE = 'simulado';
process.env.GOOGLE_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const { horariosLibres, OPCIONES_VISITA } = await import('../src/services/bot.js');
const { ejecutarAgenda } = await import('../src/services/bot-agenda.js');

const H = 3_600_000;
const DIA = 24 * H;
const diaAR = (ms) => new Date(ms - 3 * H).toISOString().slice(0, 10);

after(async () => {
  await cleanup();
  await stopApi();
});

describe('I3/I4 · la visita dice a qué propiedad es y quién va', () => {
  let inmo;
  let otra;
  let propiedad;
  let ajena;
  let consulta;
  let enOferta;
  let dueno;
  let asesora;
  before(async () => {
    inmo = await createWorkspace({ name: 'Inmo visitas', members: [{ role: 'owner', name: 'Vero' }, { role: 'vendedor', name: 'Juli' }], extra: { plantillas: ['inmobiliaria'] } });
    otra = await createWorkspace({ name: 'Otra inmo', extra: { plantillas: ['inmobiliaria'] } });
    [dueno, asesora] = inmo.users;
    const { data: c } = await db.from('contacts').insert({ workspace_id: inmo.id, name: 'Franco Visita', phone: '+5492494001234' }).select('id').single();
    const { data: p } = await db.from('projects').insert({ workspace_id: inmo.id, name: 'Depto San Martín 845', stage: 'publicada', rubro_data: { operacion: 'alquiler', direccion: 'San Martín 845', precio: 450000, moneda_precio: 'ARS' } }).select('id').single();
    const { data: pa } = await db.from('projects').insert({ workspace_id: otra.id, name: 'De otra empresa', stage: 'publicada' }).select('id').single();
    propiedad = p.id;
    ajena = pa.id;
    const { data: l } = await db.from('leads').insert({ workspace_id: inmo.id, contact_id: c.id, title: 'Busca alquilar · Franco', stage: 'interesado', necesidad: 'alquiler', assigned_to: asesora.memberId }).select('id').single();
    consulta = l.id;
    const { data: l2 } = await db.from('leads').insert({ workspace_id: inmo.id, contact_id: c.id, title: 'Oferta · Franco', stage: 'oferta', necesidad: 'alquiler' }).select('id').single();
    enOferta = l2.id;
  });

  const manana = () => {
    const ini = new Date(Date.now() + DIA);
    ini.setUTCHours(14, 0, 0, 0);
    return { inicio: ini.toISOString(), fin: new Date(ini.getTime() + 30 * 60_000).toISOString() };
  };

  it('se agenda con la propiedad y quién va, y la consulta pasa a "Visita agendada"', async () => {
    const r = await call('POST', '/api/reuniones', { as: dueno, body: { titulo: 'Visita a Depto San Martín 845 con Franco', ...manana(), lead_id: consulta, project_id: propiedad, responsable_id: asesora.memberId, con_meet: false, origen: 'oportunidad' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.reunion.project_id, propiedad);
    assert.deepEqual(r.body.reunion.propiedad, { id: propiedad, nombre: 'Depto San Martín 845', direccion: 'San Martín 845' });
    assert.equal(r.body.reunion.responsable?.name, 'Juli');
    assert.equal(r.body.etapa, 'visita');
    const { data: l } = await db.from('leads').select('stage, proxima_accion').eq('id', consulta).single();
    assert.equal(l.stage, 'visita');
    assert.match(l.proxima_accion, /San Martín 845/);
  });

  it('la ficha de la consulta, la agenda y la propiedad la muestran con la propiedad', async () => {
    const ficha = await call('GET', `/api/leads/${consulta}`, { as: dueno });
    assert.equal(ficha.status, 200);
    assert.equal(ficha.body.reuniones[0].propiedad.nombre, 'Depto San Martín 845');
    assert.equal(ficha.body.reuniones[0].responsable.name, 'Juli');
    const deLaPropiedad = await call('GET', `/api/reuniones?project_id=${propiedad}`, { as: dueno });
    assert.equal(deLaPropiedad.body.reuniones.length, 1);
    assert.equal(deLaPropiedad.body.reuniones[0].propiedad.nombre, 'Depto San Martín 845');
  });

  it('una propiedad o una persona de otra empresa no se aceptan', async () => {
    const r = await call('POST', '/api/reuniones', { as: dueno, body: { titulo: 'Visita', ...manana(), project_id: ajena, con_meet: false } });
    assert.equal(r.status, 404);
    const r2 = await call('POST', '/api/reuniones', { as: dueno, body: { titulo: 'Visita', ...manana(), responsable_id: otra.users[0].memberId, con_meet: false } });
    assert.equal(r2.status, 404);
  });

  it('agendar una visita no hace retroceder una consulta que ya está en oferta', async () => {
    const r = await call('POST', '/api/reuniones', { as: dueno, body: { titulo: 'Segunda visita', ...manana(), lead_id: enOferta, con_meet: false, origen: 'oportunidad' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.etapa, undefined);
    const { data: l } = await db.from('leads').select('stage').eq('id', enOferta).single();
    assert.equal(l.stage, 'oferta');
    // Sin elegir quién va, va quien la agenda
    assert.equal(r.body.reunion.responsable_id, dueno.memberId);
  });

  it('se puede cambiar la propiedad de una visita ya agendada', async () => {
    const { data: rs } = await db.from('reuniones').select('id').eq('lead_id', enOferta).limit(1).single();
    const r = await call('PATCH', `/api/reuniones/${rs.id}`, { as: dueno, body: { project_id: propiedad } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.reunion.propiedad.nombre, 'Depto San Martín 845');
  });
});

describe('Visitas · el agente ve más horarios', () => {
  let inmo;
  before(async () => {
    // Abre de lunes a sábado (el domingo, cerrado) a la mañana y a la tarde
    const horarios = { 0: [], 1: [['09:00', '13:00'], ['15:00', '19:00']], 2: [['09:00', '13:00'], ['15:00', '19:00']], 3: [['09:00', '13:00'], ['15:00', '19:00']], 4: [['09:00', '13:00'], ['15:00', '19:00']], 5: [['09:00', '13:00'], ['15:00', '19:00']], 6: [['10:00', '13:00']] };
    inmo = await createWorkspace({ name: 'Inmo horarios', extra: { plantillas: ['inmobiliaria'], config: { negocio: { horarios }, reuniones: { modo: 'atencion' } } } });
  });

  it('en el horario de atención: hasta 3 por día, repartidos en 10 días hábiles', async () => {
    const libres = await horariosLibres(inmo.id, OPCIONES_VISITA);
    const porDia = new Map();
    for (const h of libres) porDia.set(diaAR(Date.parse(h.inicio)), (porDia.get(diaAR(Date.parse(h.inicio))) ?? 0) + 1);
    assert.ok(libres.length > 6, `antes eran 6, ahora ${libres.length}`);
    assert.equal(porDia.size, 10);
    assert.ok([...porDia.values()].every((n) => n <= 3));
    // Nunca un domingo (cerrado)
    assert.ok([...porDia.keys()].every((d) => new Date(`${d}T12:00:00-03:00`).getUTCDay() !== 0));
    // En un día con mañana y tarde, ofrece de los dos turnos (no las tres primeras horas seguidas)
    const lunes = [...porDia.keys()].find((d) => new Date(`${d}T12:00:00-03:00`).getUTCDay() === 1 && porDia.get(d) === 3);
    if (lunes) {
      const horas = libres.filter((h) => diaAR(Date.parse(h.inicio)) === lunes).map((h) => new Date(Date.parse(h.inicio) - 3 * H).getUTCHours());
      assert.ok(horas.some((x) => x < 13) && horas.some((x) => x >= 15), `horas del lunes: ${horas}`);
    }
  });

  it('las demás citas siguen con los próximos 6', async () => {
    assert.equal((await horariosLibres(inmo.id)).length, 6);
  });

  it('en modo días: solo los días habilitados', async () => {
    const dia = diaAR(Date.now() + 3 * DIA);
    await db.from('workspaces').update({ config: { reuniones: { modo: 'dias', dias: [{ fecha: dia, desde: '10:00', hasta: '17:00' }] } } }).eq('id', inmo.id);
    const libres = await horariosLibres(inmo.id, OPCIONES_VISITA);
    assert.equal(libres.length, 3);
    assert.ok(libres.every((h) => diaAR(Date.parse(h.inicio)) === dia));
  });
});

describe('"/ mes" · el precio con su período', () => {
  let inmo;
  let lead;
  before(async () => {
    inmo = await createWorkspace({ name: 'Inmo precios', extra: { plantillas: ['inmobiliaria'] } });
    await db.from('projects').insert([
      { workspace_id: inmo.id, name: 'Depto Centro', stage: 'publicada', rubro_data: { operacion: 'alquiler', barrio: 'Centro', ambientes: 2, precio: 450000, moneda_precio: 'ARS' } },
      { workspace_id: inmo.id, name: 'Cabaña Don Bosco', stage: 'publicada', rubro_data: { operacion: 'alquiler_temporario', barrio: 'Centro', ambientes: 2, precio: 95000, moneda_precio: 'ARS', precio_por: 'noche' } },
      { workspace_id: inmo.id, name: 'Monoambiente Centro', stage: 'publicada', rubro_data: { operacion: 'alquiler_temporario', barrio: 'Centro', ambientes: 2, precio: 380000, moneda_precio: 'ARS' } },
    ]);
    lead = { id: null, contact_id: null, necesidad: 'alquiler', campos: { zona: 'Centro', ambientes: '2' } };
  });

  it('el agente dice "por mes" en el alquiler y lo que corresponda en el temporario', async () => {
    const { data: w } = await db.from('workspaces').select('*').eq('id', inmo.id).single();
    const r = await ejecutarAgenda('buscar_propiedades', {}, { ws: inmo.id, w, lead, contacto: null, conv: null });
    assert.equal(r.ok, true, JSON.stringify(r));
    const precio = Object.fromEntries(r.propiedades.map((p) => [p.nombre, p.precio]));
    assert.equal(precio['Depto Centro'], 'ARS 450.000 por mes');
    assert.equal(precio['Cabaña Don Bosco'], 'ARS 95.000 por noche');
    // Un temporario sin elegir el período va por mes
    assert.equal(precio['Monoambiente Centro'], 'ARS 380.000 por mes');
  });

  it('la página pública manda el período de cada una', async () => {
    const { data: w } = await db.from('workspaces').select('slug').eq('id', inmo.id).single();
    const r = await call('GET', `/api/public/propiedades/${w.slug}`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const periodo = Object.fromEntries(r.body.propiedades.map((p) => [p.titulo, p.periodo]));
    assert.deepEqual(periodo, { 'Depto Centro': 'mes', 'Cabaña Don Bosco': 'noche', 'Monoambiente Centro': 'mes' });
  });
});

describe('Proyectos en una empresa que vende productos', () => {
  let almacen;
  let inmo;
  before(async () => {
    almacen = await createWorkspace({ name: 'Almacén', members: [{ role: 'owner' }, { role: 'vendedor' }], extra: { plantillas: ['ventas'] } });
    inmo = await createWorkspace({ name: 'Inmo proyectos', extra: { plantillas: ['inmobiliaria'] } });
  });

  it('el dueño saca Proyectos del menú y lo vuelve a poner', async () => {
    const antes = await call('GET', '/api/workspace', { as: almacen.users[0] });
    assert.equal(antes.body.workspace.proyectos.usar, true);
    const r = await call('PUT', '/api/proyectos/usar', { as: almacen.users[0], body: { usar: false } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const despues = await call('GET', '/api/workspace', { as: almacen.users[0] });
    assert.equal(despues.body.workspace.proyectos.usar, false);
    await call('PUT', '/api/proyectos/usar', { as: almacen.users[0], body: { usar: true } });
    assert.equal((await call('GET', '/api/workspace', { as: almacen.users[0] })).body.workspace.proyectos.usar, true);
  });

  it('Maxi (11/10): el dueño elige cómo se llama (Pedidos) y sin pedidos cargados arrancan las etapas de un pedido', async () => {
    const { count } = await db.from('projects').select('id', { count: 'exact', head: true }).eq('workspace_id', almacen.id);
    const r = await call('PUT', '/api/proyectos/nombre', { as: almacen.users[0], body: { nombre: 'pedidos' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const w = (await call('GET', '/api/workspace', { as: almacen.users[0] })).body.workspace;
    assert.equal(w.textos.proyectos, 'Pedidos');
    assert.equal(w.textos.proyecto, 'pedido');
    const etapas = (await call('GET', '/api/proyectos/etapas', { as: almacen.users[0] })).body;
    if (!count) assert.ok(JSON.stringify(etapas).includes('Listo para entregar'), JSON.stringify(etapas));
    // De vuelta a Proyectos: las etapas de siempre
    await call('PUT', '/api/proyectos/nombre', { as: almacen.users[0], body: { nombre: 'proyectos' } });
    const w2 = (await call('GET', '/api/workspace', { as: almacen.users[0] })).body.workspace;
    assert.equal(w2.textos.proyectos, 'Proyectos');
    if (!count) assert.ok(!JSON.stringify((await call('GET', '/api/proyectos/etapas', { as: almacen.users[0] })).body).includes('Listo para entregar'));
    // Solo dueños y administradores; la inmobiliaria no lo cambia; nombres que no existen, no
    assert.equal((await call('PUT', '/api/proyectos/nombre', { as: almacen.users[1], body: { nombre: 'pedidos' } })).status, 403);
    assert.equal((await call('PUT', '/api/proyectos/nombre', { as: inmo.users[0], body: { nombre: 'pedidos' } })).status, 400);
    assert.equal((await call('PUT', '/api/proyectos/nombre', { as: almacen.users[0], body: { nombre: 'cosas' } })).status, 400);
  });

  it('ventas no lo puede cambiar y la inmobiliaria no lo puede apagar (son sus propiedades)', async () => {
    assert.equal((await call('PUT', '/api/proyectos/usar', { as: almacen.users[1], body: { usar: false } })).status, 403);
    assert.equal((await call('PUT', '/api/proyectos/usar', { as: inmo.users[0], body: { usar: false } })).status, 400);
    assert.equal((await call('GET', '/api/workspace', { as: inmo.users[0] })).body.workspace.proyectos.usar, true);
  });
});

describe('T1 · antes de sellar, "¿Vino a este turno?"', () => {
  let pelu;
  let contacto;
  let turno;
  before(async () => {
    pelu = await createWorkspace({
      name: 'Pelu sellos T1',
      extra: { plantillas: ['turnos'], sales_enabled: false, appointments_enabled: true, config: { turnos: { tipo: 'servicios' }, fidelidad: { activa: true, meta: 8, premio: 'Un corte' } } },
    });
    const { data: c } = await db.from('contacts').insert({ workspace_id: pelu.id, name: 'Belén Sello', phone: '+5492494009922' }).select('id').single();
    contacto = c.id;
    const nuevo = async (desdeHace) => {
      const { data, error } = await db.from('appointments').insert({ workspace_id: pelu.id, contact_id: contacto, contact_name_snapshot: 'Belén Sello', start_at: new Date(Date.now() - desdeHace).toISOString(), end_at: new Date(Date.now() - desdeHace + H).toISOString(), status: 'confirmed', source: 'manual' }).select('id').single();
      if (error) throw error;
      return data.id;
    };
    turno = await nuevo(30 * 60_000);
    // Uno que todavía no empezó no cuenta
    await nuevo(-2 * DIA);
    pelu.nuevo = nuevo;
  });
  after(async () => {
    await db.from('fidelidad_movimientos').delete().eq('workspace_id', pelu.id);
    await db.from('fidelidad_tarjetas').delete().eq('workspace_id', pelu.id);
    await db.from('appointments').delete().eq('workspace_id', pelu.id);
  });

  it('con un turno que ya empezó y nadie marcó, no sella: pide preguntar si vino', async () => {
    const r = await call('POST', `/api/turnos/fidelidad/cliente/${contacto}/sumar`, { as: pelu.users[0], body: {} });
    assert.equal(r.status, 409);
    assert.equal(r.body.code, 'vino_al_turno');
    assert.equal(r.body.turno.id, turno);
    const p = await call('GET', `/api/turnos/fidelidad/cliente/${contacto}/por-sellar`, { as: pelu.users[0] });
    assert.equal(p.status, 200);
    assert.equal(p.body.turno.id, turno);
    assert.equal(p.body.turno.tipo, 'turno');
    const { count } = await db.from('fidelidad_movimientos').select('id', { count: 'exact', head: true }).eq('workspace_id', pelu.id);
    assert.equal(count ?? 0, 0);
  });

  it('"Sí, vino": marcarlo Vino es lo que sella (una sola vez)', async () => {
    const r = await call('PATCH', `/api/turnos/${turno}`, { as: pelu.users[0], body: { estado: 'completed' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.tarjeta?.saldo, 1);
    // Ya no queda nada por preguntar: sumar a mano suma directo
    assert.equal((await call('GET', `/api/turnos/fidelidad/cliente/${contacto}/por-sellar`, { as: pelu.users[0] })).body.turno, null);
    const s = await call('POST', `/api/turnos/fidelidad/cliente/${contacto}/sumar`, { as: pelu.users[0], body: {} });
    assert.equal(s.status, 200, JSON.stringify(s.body));
    assert.equal(s.body.tarjeta.saldo, 2);
  });

  it('"No vino": se marca ausente y no sella', async () => {
    const otro = await pelu.nuevo(2 * H);
    const r = await call('PATCH', `/api/turnos/${otro}`, { as: pelu.users[0], body: { estado: 'no_show' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const c = await call('GET', `/api/turnos/fidelidad/cliente/${contacto}`, { as: pelu.users[0] });
    assert.equal(c.body.tarjeta.saldo, 2);
    assert.equal((await call('GET', `/api/turnos/fidelidad/cliente/${contacto}/por-sellar`, { as: pelu.users[0] })).body.turno, null);
  });

  it('"Vino sin turno": suma a mano aunque tenga uno sin marcar (que queda como estaba)', async () => {
    const otro = await pelu.nuevo(3 * H);
    const s = await call('POST', `/api/turnos/fidelidad/cliente/${contacto}/sumar`, { as: pelu.users[0], body: { sin_turno: true } });
    assert.equal(s.status, 200, JSON.stringify(s.body));
    assert.equal(s.body.tarjeta.saldo, 3);
    const { data } = await db.from('appointments').select('status').eq('id', otro).single();
    assert.equal(data.status, 'confirmed');
  });

  it('restar (corrección del dueño) no pregunta', async () => {
    const r = await call('POST', `/api/turnos/fidelidad/cliente/${contacto}/sumar`, { as: pelu.users[0], body: { cantidad: -1, motivo: 'Corrección' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.tarjeta.saldo, 2);
  });
});
