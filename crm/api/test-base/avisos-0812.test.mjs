// Segunda pasada de la auditoría (08/12/2026): avisos de fondo.
process.env.SUPABASE_URL ||= 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_KEY ||= 'sin-clave';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { avisoDeReunion } = await import('../src/services/recordatorios.js');

describe('recordatorio de una reunión sin responsable', () => {
  it('le llega a quien lleva la oportunidad, no a todos', () => {
    const a = avisoDeReunion({ titulo: 'Reunión con Ana', inicio: '2026-10-10T14:00:00Z', responsable_id: null, lead: { assigned_to: 'm-julieta' }, propiedad: null, responsable: null });
    assert.equal(a.para, 'm-julieta');
    assert.equal(a.responsable, 'm-julieta');
  });
  it('si hay responsable, manda el responsable; si no hay nadie, a todos', () => {
    assert.equal(avisoDeReunion({ titulo: 'x', inicio: '2026-10-10T14:00:00Z', responsable_id: 'm-pablo', lead: { assigned_to: 'm-julieta' } }).para, 'm-pablo');
    assert.equal(avisoDeReunion({ titulo: 'x', inicio: '2026-10-10T14:00:00Z', responsable_id: null, lead: null }).para, null);
  });
});

describe('seguimiento de las 24 horas', () => {
  it('no le escribe a un alta con el mail sin confirmar', () => {
    const src = readFileSync(new URL('../src/services/seguimiento.js', import.meta.url), 'utf8');
    assert.match(src, /if \(c\.registro\?\.bienvenida === 'al_confirmar'\) continue;/);
  });
});
