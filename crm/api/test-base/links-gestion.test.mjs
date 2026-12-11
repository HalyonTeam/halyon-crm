// Auditoría 14/10: a quien no puede cambiar Turnos no le llega el link para
// cancelar, tampoco escrito dentro del texto de un mensaje.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { sinLinksDeGestion } from '../src/lib/http.js';

const recordatorio = 'Hola Ana, te esperamos mañana a las 10. Si no podés venir, cancelalo desde este link: https://paginas.example.test/turno/AbCdEf_123-456789';

describe('sin links de gestión para quien solo mira', () => {
  it('tapa el token dentro del texto de un mensaje y de la vista previa', () => {
    const r = sinLinksDeGestion({ mensajes: [{ body: recordatorio }], conversacion: { ultimo_mensaje_texto: recordatorio } });
    assert.doesNotMatch(JSON.stringify(r), /AbCdEf_123-456789/);
    assert.match(r.mensajes[0].body, /\/turno\/…/);
  });

  it('también reservas y clases fijas', () => {
    const r = sinLinksDeGestion(['https://x.test/reserva/0123456789abcdef', 'https://x.test/fijo/0123456789abcdef0123456789abcdef']);
    assert.deepEqual(r, ['https://x.test/reserva/…', 'https://x.test/fijo/…']);
  });

  it('sigue sacando los campos de antes (token de la cita y link_para_cancelar)', () => {
    const r = sinLinksDeGestion({ token: 'AbCdEf_123-456789', start_at: '2026-10-15T10:00:00Z', link_para_cancelar: 'x', nombre: 'Ana' }); // gitleaks:allow (token inventado)
    assert.deepEqual(r, { start_at: '2026-10-15T10:00:00Z', nombre: 'Ana' });
  });

  it('no toca links que no son de gestión ni textos comunes', () => {
    const r = sinLinksDeGestion({ body: 'Mirá tu pedido: https://x.test/pedido/0123456789abcdef y la web https://x.test/turnos/estudio-sol' });
    assert.equal(r.body, 'Mirá tu pedido: https://x.test/pedido/0123456789abcdef y la web https://x.test/turnos/estudio-sol');
  });
});
