// Auditoría del 08/12/2026: alguien de afuera no puede gastar el cupo de IA de
// una empresa desde una sola charla. El agente cuenta las veces que se pone a
// pensar (aunque la respuesta se descarte) y los audios que se transcriben solos.
process.env.SUPABASE_URL ||= 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_KEY ||= 'sin-clave';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { maximoDeVueltas } = await import('../src/services/bot.js');
const { AUDIOS_SOLOS_POR_HORA } = await import('../src/services/zernio-entrada.js');
const { dentroDelLimite } = await import('../src/lib/limite.js');

describe('topes de IA por charla', () => {
  it('el agente piensa como mucho el doble de las respuestas que puede mandar (mínimo 6)', () => {
    assert.equal(maximoDeVueltas(12), 24);
    assert.equal(maximoDeVueltas(3), 6);
    assert.equal(maximoDeVueltas(1), 6);
    assert.equal(maximoDeVueltas(undefined), 24);
  });

  it('pasado el tope de vueltas, la charla pasa a una persona aunque no haya salido ninguna respuesta', () => {
    const tope = maximoDeVueltas(3);
    const clave = `bot-piensa:prueba-${Date.now()}`;
    for (let i = 0; i < tope; i++) assert.equal(dentroDelLimite(clave, tope, 60 * 60_000), true);
    assert.equal(dentroDelLimite(clave, tope, 60 * 60_000), false);
    const src = readFileSync(new URL('../src/services/bot.js', import.meta.url), 'utf8');
    assert.match(src, /if \(\(count \?\? 0\) >= maximo \|\| pensoDeMas\)/, 'el tope de vueltas deriva igual que el de respuestas');
  });

  it('los audios de una charla se transcriben solos hasta un tope por hora', () => {
    assert.ok(AUDIOS_SOLOS_POR_HORA > 0 && AUDIOS_SOLOS_POR_HORA <= 20);
    const src = readFileSync(new URL('../src/services/zernio-entrada.js', import.meta.url), 'utf8');
    assert.match(src, /dentroDelLimite\(`audio-solo:\$\{m\.conversacion_id\}`, AUDIOS_SOLOS_POR_HORA/);
  });
});
