// Auditoría del 08/12/2026 (pista 5, validada el 10/12): desde el 14/10 un
// mail que el cliente solo DICE en un chat queda marcado (contacts.email_dicho)
// y no une mails entrantes ni consultas de la página. La regla estaba en
// "registrar_datos" del agente, pero no en "agendar_reunion" ni en el guardado
// automático de Pipo: por ahí el mail quedaba como comprobado. Ahora los tres
// usan la misma función.
process.env.SUPABASE_URL ??= 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_KEY ??= 'dummy';
import { beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { argsDe, consultasCon, simularBase } from './simulada.mjs';

const { supabase } = await import('../src/db.js');
const { mailDichoEnElChat } = await import('../src/services/bot.js');
const { guardarDetectados } = await import('../src/services/ia-todos.js');

describe('el mail dicho en un chat', () => {
  it('se guarda en minúsculas y marcado como dicho, si la ficha no tiene mail', () => {
    assert.deepEqual(mailDichoEnElChat({ id: 'c1', email: null }, '  Ana@Example.test '), { email: 'ana@example.test', email_dicho: true });
  });

  it('no pisa el mail que ya tiene la ficha', () => {
    assert.equal(mailDichoEnElChat({ id: 'c1', email: 'real@example.test' }, 'otro@example.test'), null);
  });

  it('sin contacto, vacío o mal escrito: nada', () => {
    assert.equal(mailDichoEnElChat(null, 'ana@example.test'), null);
    for (const malo of [undefined, null, '', '   ', 'ana', 'ana@', 'ana@example', 42]) assert.equal(mailDichoEnElChat({ email: null }, malo), null, String(malo));
  });
});

describe('el agente: las dos herramientas que reciben un mail usan la misma regla', () => {
  const fuente = readFileSync(new URL('../src/services/bot.js', import.meta.url), 'utf8');
  const bloque = (nombre) => {
    const desde = fuente.indexOf(`if (nombre === '${nombre}') {`);
    assert.ok(desde > 0, `no encontré la herramienta ${nombre}`);
    return fuente.slice(desde, fuente.indexOf("if (nombre === '", desde + 10));
  };

  it('agendar_reunion ya no guarda el mail como comprobado', () => {
    const agendar = bloque('agendar_reunion');
    assert.match(agendar, /mailDichoEnElChat\(ctx\.contacto, args\.mail\)/);
    assert.doesNotMatch(agendar, /update\(\{ email: mail \}\)/, 'el guardado directo, sin la marca');
  });

  it('registrar_datos sigue con la regla (ahora compartida)', () => {
    assert.match(bloque('registrar_datos'), /mailDichoEnElChat\(ctx\.contacto, args\.mail\)/);
  });
});

describe('Pipo: el guardado automático de lo que detecta en la charla', () => {
  const WS = '00000000-0000-4000-8000-0000000000c1';
  const duena = { uid: 'u-duena', memberId: 'm-duena', role: 'owner', workspaceId: WS };
  let consultas;
  let mailEnLaFicha;
  beforeEach(() => {
    mock.restoreAll();
    mailEnLaFicha = null;
    consultas = simularBase(supabase, (tabla, pasos) => {
      if (tabla === 'conversaciones') return { data: { id: 'conv1', contact_id: 'c1', asignada_a: null }, error: null };
      if (tabla === 'workspaces') return { data: { id: WS, name: 'Empresa de prueba', slug: 'empresa', commercial_name: null, ai_features_enabled: true, config: {}, plantillas: null }, error: null };
      if (tabla === 'contacts' && pasos.some(([p]) => p === 'select')) return { data: { id: 'c1', email: mailEnLaFicha }, error: null };
      return null;
    });
  });
  const guardar = (extra) => guardarDetectados({ ws: WS, conversacionId: 'conv1', user: duena, datos: { email: 'Ana@Example.test' }, ...extra });
  const cambiosDelContacto = () => consultasCon(consultas, 'contacts', 'update').map((c) => argsDe(c, 'update')[0][0]);

  it('sin nadie que lo confirme, el mail queda marcado como dicho', async () => {
    const r = await guardar({ automatico: true });
    assert.equal(r.ok, true);
    assert.deepEqual(cambiosDelContacto(), [{ email: 'ana@example.test', email_dicho: true }]);
    assert.deepEqual(r.guardados, ['email']);
  });

  it('sin nadie que lo confirme, no pisa el mail que ya tiene la ficha (queda como sugerencia)', async () => {
    mailEnLaFicha = 'real@example.test';
    const r = await guardar({ automatico: true });
    assert.deepEqual(cambiosDelContacto(), [], 'no cambia el contacto');
    assert.deepEqual(r.guardados ?? [], []);
  });

  it('cuando lo guarda una persona del equipo, es como cargarlo a mano (sin cambios)', async () => {
    mailEnLaFicha = 'real@example.test';
    const r = await guardar({ automatico: false });
    assert.deepEqual(cambiosDelContacto(), [{ email: 'ana@example.test' }]);
    assert.deepEqual(r.guardados, ['email']);
  });
});
