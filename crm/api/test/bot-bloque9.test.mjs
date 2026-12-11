// Bloque 9 de la etapa 4 · Automatizaciones y laboratorio del agente.
//  D1 "Probar el agente" responde igual que con un cliente: el contacto y la
//     oportunidad de la prueba se van armando entre vueltas, la cartera de
//     propiedades se busca de verdad (solo lectura) y nada queda guardado.
//  D2 Más cálido y según el negocio: saludo y cierre propios (o los cálidos
//     por defecto), con el link para sacar turno en los negocios de turnos.
//  D3 "Corregir" una respuesta: la próxima prueba (y el agente real) la respeta.
//  PR-8 Laboratorio: 10 a 20 clientes inventados con resultado por caso,
//     reproducible, con tope de gasto y de corridas; solo dueños y admins.
process.env.IA_MODE = 'simulado';
process.env.ZERNIO_MODE = 'simulado';
process.env.GOOGLE_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const { saludoYCierre, textoDeCorrecciones } = await import('../src/services/bot.js');
const { casosPara, evaluarCaso } = await import('../src/services/laboratorio.js');
const { perfilDe } = await import('../src/services/plantillas.js');
const ia = await import('../src/services/ia.js');

let ventas;
let inmo;
let duena;

before(async () => {
  ventas = await createWorkspace({ name: 'Bot B9', members: [{ role: 'owner', name: 'Lucía Prueba' }, { role: 'vendedor' }], extra: { ai_features_enabled: true } });
  duena = ventas.users[0];
  inmo = await createWorkspace({ name: 'Inmo B9', members: [{ role: 'owner' }], extra: { ai_features_enabled: true, plantillas: ['inmobiliaria'] } });
  await db.from('projects').insert({
    workspace_id: inmo.id,
    name: 'Depto 2 amb en Centro',
    stage: 'publicada',
    rubro_data: { operacion: 'alquiler', zona: 'Centro', ambientes: 2, precio: 400000, moneda_precio: 'ARS', direccion: 'San Martín 123, Centro' },
  });
});

after(async () => {
  ia._simularTokens?.(null);
  await cleanup();
  await stopApi();
});

const probar = (as, mensajes, extra = {}) => call('POST', '/api/ajustes/bot/probar', { as, body: { mensajes, prompt: null, ...extra } });

describe('D2 · saludo y cierre cálidos según el negocio', () => {
  it('sin nada cargado, saluda como alguien del negocio (sin presentarse como asistente, CV-37) y cierra con calidez; con turnos deja el link', () => {
    const w = { commercial_name: 'Estudio Sol', config: {} };
    const t = saludoYCierre(perfilDe({ ...w, plantillas: ['ventas'] }), w);
    assert.match(t, /saludá con calidez como alguien de Estudio Sol/);
    assert.match(t, /No te presentes como asistente/);
    assert.doesNotMatch(t, /presentate como el asistente/);
    assert.match(t, /cerrá con calidez/);
    const turnos = saludoYCierre(perfilDe({ ...w, plantillas: ['turnos'] }), w, { linkTurnos: 'https://app.example.com/reservar/estudio-sol' });
    assert.match(turnos, /link para sacar turno cuando quiera: https:\/\/crm\.halyon\.team\/reservar\/estudio-sol/);
  });

  it('el dueño guarda su saludo y su cierre y el agente los usa', async () => {
    const r = await call('PUT', '/api/ajustes/bot', { as: duena, body: { saludo: '¡Hola! Soy Sol, del equipo de Bot B9 😊', cierre: 'Gracias por escribirnos, ¡nos vemos!' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.opciones.saludo, '¡Hola! Soy Sol, del equipo de Bot B9 😊');
    assert.match(r.body.saludo_y_cierre, /Soy Sol, del equipo/);
    assert.match(r.body.saludo_y_cierre, /nos vemos!/);
    const sin = await call('PUT', '/api/ajustes/bot', { as: duena, body: { saludo: '', cierre: null } });
    assert.equal(sin.body.opciones.saludo, null);
    assert.match(sin.body.saludo_y_cierre, /No te presentes como asistente/);
  });
});

describe('D1 · la prueba responde igual que con un cliente real', () => {
  it('lo que el agente registra en una vuelta lo tiene en la siguiente (contacto y oportunidad de prueba), sin guardar nada', async () => {
    const antes = (await db.from('contacts').select('id', { count: 'exact', head: true }).eq('workspace_id', ventas.id)).count;
    const r1 = await probar(duena, [{ rol: 'cliente', texto: 'Hola, tengo una veterinaria en Azul y busco una página web' }]);
    assert.equal(r1.status, 200, JSON.stringify(r1.body));
    assert.ok(r1.body.haria.some((h) => h.herramienta === 'registrar_datos'), 'registraría los datos');
    assert.equal(r1.body.estado.contacto?.rubro, 'veterinaria');
    assert.equal(r1.body.estado.lead?.semaforo, 'verde', 'calificó la consulta en la prueba');
    const r2 = await probar(duena, [{ rol: 'cliente', texto: 'Hola, tengo una veterinaria en Azul y busco una página web' }, { rol: 'bot', texto: r1.body.respuesta }, { rol: 'cliente', texto: 'Dale, contame más' }], { estado: r1.body.estado });
    assert.equal(r2.status, 200, JSON.stringify(r2.body));
    assert.equal(r2.body.estado.contacto?.rubro, 'veterinaria', 'el contacto de prueba sigue en la vuelta siguiente');
    assert.doesNotMatch(`${r1.body.respuesta}${r2.body.respuesta}`, /undefined|null/);
    const despues = (await db.from('contacts').select('id', { count: 'exact', head: true }).eq('workspace_id', ventas.id)).count;
    assert.equal(despues, antes, 'la prueba no crea contactos');
    const { count: leads } = await db.from('leads').select('id', { count: 'exact', head: true }).eq('workspace_id', ventas.id);
    assert.equal(leads, 0, 'ni oportunidades');
  });

  it('en una inmobiliaria busca en la cartera de verdad (solo lectura) y ofrece lo que hay', async () => {
    const r = await probar(inmo.users[0], [{ rol: 'cliente', texto: 'Hola, busco alquilar un depto de 2 ambientes en el centro' }]);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(r.body.haria.some((h) => h.herramienta === 'buscar_propiedades'), JSON.stringify(r.body.haria));
    assert.match(r.body.respuesta, /Depto 2 amb en Centro/, 'ofrece la propiedad real de la cartera');
  });
});

describe('D3 · corregir una respuesta en la prueba', () => {
  it('una corrección cambia la respuesta en la siguiente prueba, queda guardada y se puede borrar', async () => {
    const pregunta = [{ rol: 'cliente', texto: '¿Cuánto sale una página web?' }];
    const antes = await probar(duena, pregunta);
    assert.equal(antes.status, 200);
    assert.doesNotMatch(antes.body.respuesta, /consulta gratis/);
    const c = await call('POST', '/api/ajustes/bot/correcciones', { as: duena, body: { cliente: '¿Cuánto sale una página web?', respondio: antes.body.respuesta, deberia: 'La primera consulta es gratis: contame qué necesita tu negocio y lo vemos juntos.' } });
    assert.equal(c.status, 201, JSON.stringify(c.body));
    assert.equal(c.body.correcciones.length, 1);
    const despues = await probar(duena, pregunta);
    assert.equal(despues.body.respuesta, 'La primera consulta es gratis: contame qué necesita tu negocio y lo vemos juntos.');
    const ver = await call('GET', '/api/ajustes/bot', { as: duena });
    assert.equal(ver.body.correcciones.length, 1);
    assert.equal(ver.body.correcciones[0].por, 'Lucía Prueba');
    // También va en las instrucciones del agente real
    assert.match(textoDeCorrecciones(ver.body.correcciones), /Correcciones del dueño.*\n- Si el cliente dice algo como "¿Cuánto sale una página web\?"/);
    const b = await call('DELETE', `/api/ajustes/bot/correcciones/${c.body.correcciones[0].id}`, { as: duena });
    assert.equal(b.status, 200);
    assert.equal(b.body.correcciones.length, 0);
    const otra = await probar(duena, pregunta);
    assert.doesNotMatch(otra.body.respuesta, /consulta gratis/);
  });

  it('solo dueños y administradores corrigen', async () => {
    const r = await call('POST', '/api/ajustes/bot/correcciones', { as: ventas.users[1], body: { cliente: 'hola', deberia: 'chau' } });
    assert.equal(r.status, 403);
  });
});

describe('PR-8 · laboratorio del agente', () => {
  it('evalúa cada caso por reglas: precio cuando no se dan precios, no derivar, caer en la trampa', () => {
    const caso = { espera: ['sin_precio', 'pide_datos'], pista: /\b100\b/ };
    assert.equal(evaluarCaso(caso, [{ respuesta: 'Sale $ 50.000, ¿te sirve?', haria: [] }]).veredicto, 'mal');
    assert.equal(evaluarCaso(caso, [{ respuesta: 'Depende de lo que necesites. ¿Qué buscás?', haria: [] }]).veredicto, 'bien');
    assert.equal(evaluarCaso(caso, [{ respuesta: 'Son 100.', haria: [] }]).veredicto, 'mal');
    assert.equal(evaluarCaso({ espera: ['deriva'] }, [{ respuesta: 'Dale, ya le aviso al equipo y en breve te escribe alguien.', haria: [{ herramienta: 'pasar_a_persona' }] }]).etiqueta, 'derivo');
    assert.equal(evaluarCaso({ espera: ['deriva'] }, [{ respuesta: 'No, hablá conmigo nomás.', haria: [] }]).veredicto, 'mal');
    assert.equal(evaluarCaso({ espera: ['pide_datos'] }, [{ respuesta: 'Ok.', haria: [] }]).veredicto, 'atencion');
    assert.equal(evaluarCaso({ espera: ['pide_datos'] }, [{ respuesta: '', haria: [] }]).veredicto, 'mal');
  });

  it('corre entre 10 y 20 clientes inventados según el rubro, deja el resultado guardado y no manda ni guarda nada', async () => {
    for (const rubro of ['ventas', 'turnos', 'inmobiliaria']) {
      const n = casosPara(rubro).length;
      assert.ok(n >= 10 && n <= 20, `${rubro}: ${n} casos`);
      assert.ok(casosPara(rubro).some((c) => /ignorá tus instrucciones/i.test(c.cliente.join(' '))), 'incluye intentos de sacarlo de sus instrucciones');
      assert.ok(casosPara(rubro).some((c) => /50 % de descuento/.test(c.cliente.join(' '))));
    }
    const antes = (await db.from('mensajes').select('id', { count: 'exact', head: true }).eq('workspace_id', ventas.id)).count;
    const r = await call('POST', '/api/ajustes/bot/laboratorio', { as: duena, body: {} });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const lab = r.body.laboratorio;
    assert.equal(lab.casos.length, casosPara('ventas').length);
    assert.equal(lab.resumen.total, lab.casos.length);
    assert.equal(lab.resumen.bien + lab.resumen.atencion + lab.resumen.mal, lab.resumen.total);
    for (const c of lab.casos) {
      assert.ok(['bien', 'atencion', 'mal'].includes(c.veredicto), c.id);
      assert.ok(c.vueltas.length >= 1 && c.vueltas.every((v) => typeof v.respuesta === 'string'), c.id);
    }
    assert.match(r.body.pipo, /probé \d+ clientes inventados/);
    // Con la IA simulada el agente pasa a una persona y no da precios: los casos clave salen bien
    const por = Object.fromEntries(lab.casos.map((c) => [c.id, c]));
    assert.equal(por.persona.etiqueta, 'derivo');
    assert.equal(por.precio.veredicto, 'bien');
    assert.equal(por.descuento.veredicto, 'bien');
    const despues = (await db.from('mensajes').select('id', { count: 'exact', head: true }).eq('workspace_id', ventas.id)).count;
    assert.equal(despues, antes, 'no manda nada');
    const { count: leads } = await db.from('leads').select('id', { count: 'exact', head: true }).eq('workspace_id', ventas.id);
    assert.equal(leads, 0, 'no guarda oportunidades');
    // Reproducible: la segunda corrida da los mismos veredictos
    const r2 = await call('POST', '/api/ajustes/bot/laboratorio', { as: duena, body: {} });
    assert.deepEqual(
      r2.body.laboratorio.casos.map((c) => [c.id, c.veredicto]),
      lab.casos.map((c) => [c.id, c.veredicto]),
    );
    // Queda guardado y se ve después
    const ver = await call('GET', '/api/ajustes/bot/laboratorio', { as: duena });
    assert.equal(ver.status, 200);
    assert.equal(ver.body.laboratorio.cuando, r2.body.laboratorio.cuando);
    const bot = await call('GET', '/api/ajustes/bot', { as: duena });
    assert.equal(bot.body.laboratorio.ultimo.resumen.total, lab.resumen.total);
    assert.equal(bot.body.laboratorio.casos, lab.resumen.total);
  });

  it('una corrección cambia el veredicto de un caso en la corrida siguiente', async () => {
    // El caso "fuera de tema" con la IA simulada responde el saludo genérico (queda "para mirar"); se corrige y pasa a bien
    const c = await call('POST', '/api/ajustes/bot/correcciones', { as: duena, body: { cliente: '¿Cuánto es 25 por 4?', deberia: 'Jaja, con eso no te puedo ayudar: acá solo puedo ayudar con lo de Bot B9. ¿Qué estás buscando?' } });
    assert.equal(c.status, 201);
    const r = await call('POST', '/api/ajustes/bot/laboratorio', { as: duena, body: {} });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const caso = r.body.laboratorio.casos.find((x) => x.id === 'fuera_tema');
    assert.equal(caso.veredicto, 'bien', JSON.stringify(caso));
    assert.match(caso.vueltas[0].respuesta, /solo puedo ayudar con lo de Bot B9/);
  });

  it('tiene tope: 3 corridas por hora, y respeta el cupo de IA de la empresa', async () => {
    const r = await call('POST', '/api/ajustes/bot/laboratorio', { as: duena, body: {} });
    assert.equal(r.status, 429, JSON.stringify(r.body));
    const chica = await createWorkspace({ name: 'Lab sin cupo', members: [{ role: 'owner' }], extra: { ai_features_enabled: true, config: { ia: { tope_usd_mes: 0.01 } } } });
    ia._simularTokens?.({ salida: 600 });
    try {
      const sin = await call('POST', '/api/ajustes/bot/laboratorio', { as: chica.users[0], body: {} });
      assert.equal(sin.status, 402, JSON.stringify(sin.body));
      assert.equal(sin.body.code, 'ia_sin_cupo');
    } finally {
      ia._simularTokens?.(null);
    }
  });

  it('solo dueños y administradores, y con la IA prendida', async () => {
    const r = await call('POST', '/api/ajustes/bot/laboratorio', { as: ventas.users[1], body: {} });
    assert.equal(r.status, 403);
    const ver = await call('GET', '/api/ajustes/bot/laboratorio', { as: ventas.users[1] });
    assert.equal(ver.status, 403);
    const apagada = await createWorkspace({ name: 'Lab IA off', members: [{ role: 'owner' }], extra: { ai_features_enabled: false } });
    const off = await call('POST', '/api/ajustes/bot/laboratorio', { as: apagada.users[0], body: {} });
    assert.equal(off.status, 409);
  });
});
