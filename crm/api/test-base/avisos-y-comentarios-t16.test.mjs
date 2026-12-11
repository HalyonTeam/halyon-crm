// Tanda 16: avisos al asignar y el agente en los comentarios. Lo que se decide
// sin la base (quién recibe el aviso, qué comentarios no se tocan, qué no va en
// público) y la migración 0068 sobre una base descartable.
process.env.SUPABASE_URL ||= 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_KEY ||= 'sin-clave';

import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { aplicarMigraciones, baseDescartable, migraciones } from './base.mjs';

const { conArticulo, correspondeAvisar, cuandoVence, marcaDeAsignacion } = await import('../src/services/asignaciones.js');
const { clasificarSinIA, leerDecision, motivoParaNoTocar, recortarRespuesta, reglasDeComentarios, tieneDatosPrivados, MAX_RESPUESTA } = await import('../src/services/comentarios-agente.js');
const { quienRecibe, tipoDeAviso } = await import('../src/services/avisos-push.js');
const { perfilDe } = await import('../src/services/plantillas.js');

const yo = { memberId: 'yo' };

describe('Avisos al asignar', () => {
  it('solo avisa a quien recibe, si cambió de persona y no se la asignó a sí misma', () => {
    assert.equal(correspondeAvisar({ para: 'otra', antes: null, user: yo }), true);
    assert.equal(correspondeAvisar({ para: 'yo', antes: null, user: yo }), false, 'a sí misma, no');
    assert.equal(correspondeAvisar({ para: 'otra', antes: 'otra', user: yo }), false, 'ya era suya');
    assert.equal(correspondeAvisar({ para: null, antes: 'otra', user: yo }), false, 'quedó sin nadie');
  });

  it('la fila guarda quién se la pasó (vacío si se la asignó sola)', () => {
    const ahora = new Date('2026-10-09T15:00:00Z');
    assert.deepEqual(marcaDeAsignacion('otra', yo, ahora), { assigned_by: 'yo', assigned_at: ahora.toISOString() });
    assert.deepEqual(marcaDeAsignacion('yo', yo, ahora), { assigned_by: null, assigned_at: ahora.toISOString() });
    assert.deepEqual(marcaDeAsignacion(null, yo, ahora), { assigned_by: null, assigned_at: null });
  });

  it('la palabra del rubro va con su artículo', () => {
    assert.equal(conArticulo('tarea'), 'la tarea');
    assert.equal(conArticulo('consulta'), 'la consulta');
    assert.equal(conArticulo('propiedad'), 'la propiedad');
    assert.equal(conArticulo('proyecto'), 'el proyecto');
    assert.equal(conArticulo('Oportunidad'), 'la oportunidad');
  });

  it('cuándo vence, en palabras', () => {
    const ahora = new Date('2026-10-09T15:00:00Z'); // 12:00 en Argentina
    assert.equal(cuandoVence(null, ahora), null);
    assert.equal(cuandoVence('2026-10-09T21:00:00Z', ahora), 'Vence hoy 18:00');
    assert.equal(cuandoVence('2026-10-10T13:30:00Z', ahora), 'Vence mañana 10:30');
    assert.equal(cuandoVence('2026-10-07T13:00:00Z', ahora), 'Venció el 7/10 10:00');
  });

  it('cada asignación es un aviso de "Lo que te asignan", con la sección de cada cosa', () => {
    assert.deepEqual(tipoDeAviso('tarea_asignada'), { tipo: 'asignacion', seccion: 'tareas' });
    assert.deepEqual(tipoDeAviso('oportunidad_asignada'), { tipo: 'asignacion', seccion: 'embudo' });
    assert.deepEqual(tipoDeAviso('proyecto_asignado'), { tipo: 'asignacion', seccion: 'proyectos' });
    assert.deepEqual(tipoDeAviso('comentario_agente'), { tipo: 'comentario' });
  });

  it('el aviso le llega solo a quien la recibe, y no si su rol no ve esa sección', () => {
    const equipo = [
      { id: 'duena', role: 'owner', avisos: {} },
      { id: 'vende', role: 'vendedor', avisos: {} },
      { id: 'otra', role: 'vendedor', avisos: {} },
    ];
    const r = quienRecibe(equipo, {}, { tipo: 'asignacion', seccion: 'tareas', para: 'vende', responsable: 'vende' });
    assert.deepEqual(r.map((x) => x.miembro.id), ['vende']);
    const sinTareas = { equipo: { accesos: { vendedor: { tareas: 'no' } } } };
    assert.deepEqual(quienRecibe(equipo, sinTareas, { tipo: 'asignacion', seccion: 'tareas', para: 'vende', responsable: 'vende' }), []);
    // Si apagó "Lo que te asignan", no le llega
    const apagado = [{ id: 'vende', role: 'vendedor', avisos: { tipos: { asignacion: false } } }];
    assert.deepEqual(quienRecibe(apagado, {}, { tipo: 'asignacion', seccion: 'tareas', para: 'vende', responsable: 'vende' }), []);
  });
});

describe('El agente en los comentarios: qué no toca', () => {
  const base = { id: 'c1', propio: false, por_agente: false, agente_estado: null, estado: 'nuevo', padre_externo_id: null, texto: '¿Hacen envíos?', autor_usuario: 'juan.p', cuenta: { comentarios_agente: 'propone', estado: 'conectada', datos: { usuario: 'mi.negocio' } } };

  it('responde un comentario nuevo de la gente', () => {
    assert.equal(motivoParaNoTocar(base), null);
  });

  it('nunca a la propia cuenta ni a sus propias respuestas', () => {
    assert.equal(motivoParaNoTocar({ ...base, propio: true }), 'propio');
    assert.equal(motivoParaNoTocar({ ...base, por_agente: true }), 'propio');
    assert.equal(motivoParaNoTocar({ ...base, autor_usuario: 'Mi.Negocio' }), 'propio');
  });

  it('nunca dos veces el mismo comentario', () => {
    assert.equal(motivoParaNoTocar({ ...base, agente_estado: 'borrador' }), 'ya_atendido');
    assert.equal(motivoParaNoTocar({ ...base, agente_estado: 'publicado' }), 'ya_atendido');
    assert.equal(motivoParaNoTocar({ ...base, estado: 'respondido' }), 'ya_respondido');
    assert.equal(motivoParaNoTocar({ ...base, estado: 'oculto' }), 'ya_respondido');
  });

  it('las respuestas dentro de un hilo las sigue una persona', () => {
    assert.equal(motivoParaNoTocar({ ...base, padre_externo_id: 'cmA' }), 'es_respuesta');
  });

  it('apagado, sin texto o con la cuenta desconectada, no', () => {
    assert.equal(motivoParaNoTocar({ ...base, cuenta: { ...base.cuenta, comentarios_agente: 'apagado' } }), 'apagado');
    assert.equal(motivoParaNoTocar({ ...base, texto: '   ' }), 'sin_texto');
    assert.equal(motivoParaNoTocar({ ...base, cuenta: { ...base.cuenta, estado: 'desconectada' } }), 'desconectada');
    assert.equal(motivoParaNoTocar(null), 'no_existe');
  });
});

describe('El agente en los comentarios: qué no va en público', () => {
  it('links, spam, insultos y quejas se ven sin gastar IA', () => {
    assert.deepEqual(clasificarSinIA('Ganá plata desde tu casa 👉 bit.ly/xyz'), { tipo: 'spam', privado: false });
    assert.deepEqual(clasificarSinIA('Mirá mi perfil www.algo.com'), { tipo: 'spam', privado: false });
    assert.deepEqual(clasificarSinIA('Son unos chantas'), { tipo: 'insulto', privado: false });
    assert.deepEqual(clasificarSinIA('Pésimo, nunca me llegó el pedido'), { tipo: 'queja', privado: true });
    assert.equal(clasificarSinIA('¿Hacen envíos a Tandil?'), null);
    assert.equal(clasificarSinIA('Me encanta 😍'), null);
  });

  it('un mail o un teléfono que no es del negocio no sale en público', () => {
    const conocido = 'Escribinos a hola@negocio.com o al +54 9 249 400-0456';
    assert.equal(tieneDatosPrivados('Escribinos a hola@negocio.com', conocido), false);
    assert.equal(tieneDatosPrivados('Nuestro WhatsApp: +54 9 249 400-0456', conocido), false);
    assert.equal(tieneDatosPrivados('Le escribí a juan@gmail.com', conocido), true);
    assert.equal(tieneDatosPrivados('Tu pedido sale al 11 5555 4444', conocido), true);
    assert.equal(tieneDatosPrivados('Abrimos de 9 a 18', conocido), false);
  });

  it('la respuesta es corta y sin comillas', () => {
    assert.equal(recortarRespuesta('"¡Hola! Sí, hacemos envíos."'), '¡Hola! Sí, hacemos envíos.');
    const larga = `${'Hacemos envíos a todo el país. '.repeat(20)}`;
    assert.ok(recortarRespuesta(larga).length <= MAX_RESPUESTA);
    assert.match(recortarRespuesta(larga), /\.$/);
  });

  it('lee la decisión de la IA y descarta lo que no entiende', () => {
    assert.deepEqual(leerDecision('{"tipo":"responder","respuesta":"¡Sí!","invitar_privado":false}'), { tipo: 'responder', respuesta: '¡Sí!', privado: false });
    assert.deepEqual(leerDecision('Acá va: {"tipo":"privado","respuesta":"Te escribimos","invitar_privado":true}'), { tipo: 'privado', respuesta: 'Te escribimos', privado: true });
    assert.equal(leerDecision('{"tipo":"otra"}'), null);
    assert.equal(leerDecision('no es json'), null);
  });

  it('las reglas dicen que es público y siguen la regla de precios de la empresa', () => {
    const sinPrecios = perfilDe({ plantillas: ['ventas'], config: {} });
    sinPrecios.bot.sinPrecios = true;
    const r = reglasDeComentarios({ perfil: sinPrecios, w: { name: 'La Esquina' }, red: 'Instagram' });
    assert.match(r, /COMENTARIO PÚBLICO en Instagram/);
    assert.match(r, /Nunca des precios/);
    assert.match(r, /datos privados/);
    const conPrecios = perfilDe({ plantillas: ['ventas'], config: {} });
    conPrecios.bot.sinPrecios = false;
    assert.match(reglasDeComentarios({ perfil: conPrecios, w: { name: 'La Esquina' }, red: 'Facebook' }), /solo los que estén escritos arriba/);
  });
});

describe('Migración 0068', () => {
  let db;
  before(async () => {
    db = await baseDescartable();
  });

  it('suma las columnas, la regla de la misma empresa y se puede correr dos veces', async () => {
    const col = async (tabla, columna) => (await db.query(`select 1 from information_schema.columns where table_name = $1 and column_name = $2`, [tabla, columna])).rows.length === 1;
    for (const t of ['tasks', 'leads', 'projects']) {
      assert.ok(await col(t, 'assigned_by'), `${t}.assigned_by`);
      assert.ok(await col(t, 'assigned_at'), `${t}.assigned_at`);
    }
    assert.ok(await col('cuentas_canal', 'comentarios_agente'));
    for (const c of ['agente_estado', 'agente_texto', 'agente_motivo', 'agente_privado', 'agente_at', 'por_agente']) assert.ok(await col('comentarios', c), c);
    // Una tarea no puede decir que la asignó alguien de otra empresa
    const a = (await db.query(`insert into workspaces (name, slug) values ('A', 'a-t16') returning id`)).rows[0].id;
    const b = (await db.query(`insert into workspaces (name, slug) values ('B', 'b-t16') returning id`)).rows[0].id;
    const deB = (await db.query(`insert into team_members (workspace_id, email, name, role) values ($1, 'b@x.test', 'B', 'owner') returning id`, [b])).rows[0].id;
    await assert.rejects(db.query(`insert into tasks (workspace_id, title, status, priority, assigned_by) values ($1, 'x', 'pendiente', 'media', $2)`, [a, deB]), /otra empresa/);
    // Re-ejecutable
    assert.equal(migraciones({ desde: 68, hasta: 68 }).length, 1);
    await aplicarMigraciones(db, { desde: 68, hasta: 68 });
    assert.equal((await db.query(`select comentarios_agente from cuentas_canal limit 0`)).rows.length, 0);
  });
});
