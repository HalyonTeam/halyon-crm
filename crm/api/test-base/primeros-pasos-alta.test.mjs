// CV-68: Primeros pasos según lo que contestó en el alta.
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
// Sin base ni claves (corre también en GitHub): el cliente de Supabase se crea con valores de mentira
process.env.SUPABASE_URL ||= 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_KEY ||= 'sin-clave';
const { ordenSegunElAlta } = await import('../src/services/primeros-pasos.js');

const pasos = ['whatsapp', 'logo', 'probar_agente', 'agente', 'servicios', 'turno', 'contactos', 'equipo'].map((id) => ({ id }));
const ids = (x) => x.map((p) => p.id);

describe('CV-68 · primeros pasos a medida', () => {
  it('sin respuestas, el orden de siempre', () => {
    assert.deepEqual(ids(ordenSegunElAlta(pasos, {})), ids(pasos));
  });
  it('si quiere turnos solos, primero los servicios y el primer turno', () => {
    assert.deepEqual(ids(ordenSegunElAlta(pasos, { objetivo: 'turnos' })).slice(0, 3), ['servicios', 'turno', 'whatsapp']);
  });
  it('si son varios, invitar al equipo sube', () => {
    const r = ids(ordenSegunElAlta(pasos, { objetivo: 'whatsapp', equipo: 'chico' }));
    assert.deepEqual(r.slice(0, 4), ['whatsapp', 'probar_agente', 'agente', 'equipo']);
  });
});
