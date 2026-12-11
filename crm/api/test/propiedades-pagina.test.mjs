// 04/10 · La página pública de propiedades: el catálogo y el aviso no muestran
// nada interno, solo salen las publicadas (o las que tienen la casilla), la
// dirección exacta solo si la propiedad lo permite, la consulta crea la
// oportunidad, y la ubicación de Google no se pisa al guardar desde la app.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';
import { barrioDe, enLaPagina, linkDePropiedades, slugDePropiedad } from '../src/routes/propiedades-pagina.js';
import { DOMINIO_PAGINAS } from '../src/config.js';
import { metrosEntre, textoAlCentro, textoParaUbicar, ubicacionAlGuardar } from '../src/services/ubicacion-propiedad.js';

after(async () => {
  await cleanup();
  await stopApi();
});

const W_INMO = { plantillas: ['inmobiliaria'] };

describe('Propiedades · reglas', () => {
  it('va en la página: Publicada sí; en captación no; la casilla manda; vendida nunca', () => {
    const w = W_INMO;
    assert.equal(enLaPagina(w, { stage: 'publicada', rubro_data: {} }), true);
    assert.equal(enLaPagina(w, { stage: 'captacion', rubro_data: {} }), false);
    assert.equal(enLaPagina(w, { stage: 'captacion', rubro_data: { en_pagina: true } }), true);
    assert.equal(enLaPagina(w, { stage: 'publicada', rubro_data: { en_pagina: false } }), false);
    assert.equal(enLaPagina(w, { stage: 'cerrada', rubro_data: { en_pagina: true } }), false);
    assert.equal(enLaPagina(w, { stage: 'pausada', rubro_data: { en_pagina: true } }), false);
  });

  it('la dirección de cada aviso lleva el nombre y el comienzo del id', () => {
    const s = slugDePropiedad({ id: '8a150d07-f13d-4399-96aa-7f17a57e47c0', name: 'Depto 2 ambientes en San Martín al 800' });
    assert.equal(s, 'depto-2-ambientes-en-san-martin-al-800-8a150d07');
    assert.equal(linkDePropiedades('lago', s, { PAGINAS_PROPIAS: 'si' }), `https://lago.${DOMINIO_PAGINAS}/propiedad/${s}`);
  });

  it('el barrio: el campo propio o lo que va después de la coma', () => {
    assert.equal(barrioDe({ barrio: 'Villa Italia', direccion: 'Pinto 1, Centro' }), 'Villa Italia');
    assert.equal(barrioDe({ direccion: 'San Martín 845, Centro' }), 'Centro');
    assert.equal(barrioDe({ direccion: 'San Martín 845' }), null);
  });

  it('ubicación: textos, distancias y lo que la app no puede pisar', () => {
    assert.equal(textoParaUbicar({ direccion: 'Pinto 560' }, 'Tandil'), 'Pinto 560, Tandil, Argentina');
    assert.equal(textoAlCentro(420, 'Tandil'), 'A 4 cuadras del centro de Tandil');
    assert.equal(textoAlCentro(4400, 'Tandil'), 'A 4,4 km del centro de Tandil');
    const m = metrosEntre({ lat: -37.3288, lng: -59.1367 }, { lat: -37.3275, lng: -59.1364 });
    assert.ok(m > 100 && m < 200, `${m}`);
    const antes = { rubro_data: { direccion: 'Pinto 560', lat: -37.3, lng: -59.1, cerca: [{ nombre: 'Plaza' }] } };
    // Otro cambio (el precio): la ubicación se mantiene aunque la app no la mande
    const r1 = ubicacionAlGuardar(antes, { direccion: 'Pinto 560', precio: 10 });
    assert.equal(r1.recalcular, false);
    assert.equal(r1.rubro.lat, -37.3);
    assert.deepEqual(r1.rubro.cerca, [{ nombre: 'Plaza' }]);
    // La app tampoco puede mandar una ubicación inventada
    assert.equal(ubicacionAlGuardar(antes, { direccion: 'Pinto 560', lat: 1 }).rubro.lat, -37.3);
    // Cambió la dirección: se borra la vieja y se busca de nuevo
    const r2 = ubicacionAlGuardar(antes, { direccion: 'Pinto 900' });
    assert.equal(r2.recalcular, true);
    assert.equal(r2.rubro.lat, undefined);
  });
});

describe('Propiedades · páginas públicas', () => {
  let w;
  let publicada;
  let exacta;
  before(async () => {
    w = await createWorkspace({ name: 'Inmo Pagina', extra: { ...W_INMO, config: { pagina: { whatsapp: '2494123456', mail: 'hola@inmo.test' }, negocio: { ciudad: 'Tandil' } } } });
    const fila = (name, stage, rubro_data, extra = {}) => ({ workspace_id: w.id, name, stage, rubro_data, notes: 'NOTA INTERNA', monto: 999, client_name: 'DUEÑO SECRETO', ...extra });
    const { data, error } = await db
      .from('projects')
      .insert([
        fila('Depto publicado', 'publicada', { tipo: 'departamento', operacion: 'alquiler', direccion: 'San Martín 845, Centro', precio: 420000, moneda_precio: 'ARS', expensas: 55000, ambientes: 2, lat: -37.3288, lng: -59.1367, cerca: [{ tipo: 'escuela', nombre: 'Escuela N° 1', detalle: 'Escuela', metros: 137 }, { tipo: 'supermercado', nombre: 'Súper', detalle: 'Supermercado', metros: 612 }], cerca_destacado: 'A 4 cuadras del centro de Tandil' }),
        fila('Casa exacta', 'captacion', { tipo: 'casa', operacion: 'venta', direccion: 'Pinto 560', barrio: 'Centro', en_pagina: true, direccion_exacta: true, precio: 100000, moneda_precio: 'USD', cerca: [{ tipo: 'plaza', nombre: 'Plaza', detalle: 'Plaza', metros: 137 }] }),
        fila('En captación', 'captacion', { operacion: 'venta', direccion: 'Oculta 1' }),
        fila('Vendida', 'cerrada', { operacion: 'venta', direccion: 'Oculta 2', en_pagina: true }),
      ])
      .select('id, name');
    if (error) throw error;
    publicada = data.find((p) => p.name === 'Depto publicado');
    exacta = data.find((p) => p.name === 'Casa exacta');
  });

  it('el catálogo trae solo las que van en la página, sin nada interno', async () => {
    const r = await call('GET', `/api/public/propiedades/${w.slug}`);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.propiedades.map((p) => p.titulo).sort(), ['Casa exacta', 'Depto publicado']);
    const texto = JSON.stringify(r.body);
    for (const secreto of ['NOTA INTERNA', 'DUEÑO SECRETO', 'Oculta', '999', 'San Martín 845']) assert.ok(!texto.includes(secreto), `filtra "${secreto}"`);
  });

  it('el aviso sin dirección exacta muestra la zona y redondea el punto', async () => {
    const r = await call('GET', `/api/public/propiedades/${w.slug}/${slugDePropiedad(publicada)}`);
    assert.equal(r.status, 200);
    const u = r.body.propiedad.ubicacion;
    assert.equal(u.exacta, false);
    assert.equal(u.direccion, null);
    assert.equal(u.zona, 'Centro, Tandil');
    assert.notEqual(u.lat, -37.3288);
    assert.ok(Math.abs(u.lat - -37.3288) < 0.005);
    assert.ok(!JSON.stringify(r.body).includes('San Martín 845'));
    // Auditoría 14/10: las distancias (y hasta el orden por cercanía y la distancia al centro) dejaban ubicar la casa
    assert.deepEqual(r.body.propiedad.cerca.map((c) => [c.nombre, c.metros]), [['Súper', null], ['Escuela N° 1', null]], 'sin metros y en orden fijo (por tipo)');
    assert.equal(r.body.propiedad.cerca_destacado, null);
  });

  it('con la casilla, el aviso muestra la dirección exacta', async () => {
    const r = await call('GET', `/api/public/propiedades/${w.slug}/${slugDePropiedad(exacta)}`);
    assert.equal(r.status, 200);
    assert.equal(r.body.propiedad.ubicacion.direccion, 'Pinto 560');
    assert.equal(r.body.propiedad.cerca[0].metros, 137, 'con la dirección a la vista, la distancia es la exacta');
  });

  it('una propiedad que no está en la página da 404', async () => {
    const { data } = await db.from('projects').select('id, name').eq('workspace_id', w.id).eq('name', 'En captación').single();
    const r = await call('GET', `/api/public/propiedades/${w.slug}/${slugDePropiedad(data)}`);
    assert.equal(r.status, 404);
  });

  it('la consulta del formulario crea el contacto y la oportunidad con la propiedad', async () => {
    const r = await call('POST', `/api/public/propiedades/${w.slug}/${slugDePropiedad(publicada)}/consulta`, { body: { nombre: 'Carla Prueba', contacto: '249 155 1234', mensaje: '¿Sigue disponible?' } });
    assert.equal(r.status, 201);
    const { data: lead } = await db.from('leads').select('title, channel, necesidad, campos, notes').eq('workspace_id', w.id).single();
    assert.equal(lead.title, 'Consulta por Depto publicado');
    assert.equal(lead.channel, 'landing');
    assert.equal(lead.necesidad, 'alquiler');
    assert.equal(lead.campos.propiedad_id, publicada.id);
    assert.equal(lead.notes, '¿Sigue disponible?');
  });

  it('la trampa para robots no guarda nada', async () => {
    const r = await call('POST', `/api/public/propiedades/${w.slug}/${slugDePropiedad(exacta)}/consulta`, { body: { nombre: 'Robot', contacto: 'robot@spam.test', sitio: 'http://spam' } });
    assert.equal(r.status, 201);
    const { count } = await db.from('leads').select('id', { count: 'exact', head: true }).eq('workspace_id', w.id);
    assert.equal(count, 1);
  });

  it('una empresa que no es inmobiliaria no tiene catálogo', async () => {
    const otra = await createWorkspace({ name: 'Turnos', extra: { plantillas: ['turnos'] } });
    const r = await call('GET', `/api/public/propiedades/${otra.slug}`);
    assert.equal(r.status, 404);
    const n = await call('GET', `/api/public/negocio/${otra.slug}`);
    assert.equal(n.body.tipo, 'turnos');
    const i = await call('GET', `/api/public/negocio/${w.slug}`);
    assert.equal(i.body.tipo, 'propiedades');
  });

  it('Configuración → Tu página: guarda y avisa cuántas hay publicadas', async () => {
    const dueno = (await db.from('team_members').select('firebase_uid, email').eq('workspace_id', w.id).single()).data;
    const r = await call('PUT', '/api/propiedades/pagina', { as: { uid: dueno.firebase_uid, email: dueno.email }, body: { titulo: 'Propiedades en Tandil', mostrar_precios: false } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.pagina.titulo, 'Propiedades en Tandil');
    assert.equal(r.body.pagina.mostrar_precios, false);
    assert.equal(r.body.publicadas, 2);
    // Sin precios, el catálogo no los muestra
    const c = await call('GET', `/api/public/propiedades/${w.slug}`);
    assert.ok(c.body.propiedades.every((p) => p.precio === null));
  });
});
