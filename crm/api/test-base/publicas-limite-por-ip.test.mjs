// Auditoría del 08/12/2026 (pista 1, validada el 10/12): las páginas públicas
// con la dirección de la empresa (/api/public/turnos/:empresa…) buscaban la
// empresa en la base ANTES de cualquier límite de pedidos. Con direcciones
// inventadas, una sola IP hacía trabajar a la base sin tope. Ahora el límite
// general por IP corre antes de esa búsqueda.
process.env.SUPABASE_URL ??= 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_KEY ??= 'dummy';
process.env.API_LIMITE_IP_MIN = '5';
delete process.env.API_LIMITE;
import { beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { pedidoFalso, respuestaFalsa, simularBase } from './simulada.mjs';

const { supabase } = await import('../src/db.js');
const { createServer } = await import('../src/app.js');
const { _ventanas } = await import('../src/lib/limite.js');

const servidor = createServer();
/** Un pedido al enrutador de verdad, sin red. */
function pedir(ruta, ip) {
  const { res, terminada } = respuestaFalsa();
  servidor.emit('request', pedidoFalso({ ruta, ip }), res);
  return terminada;
}

let consultas;
const busquedasDeEmpresa = () => consultas.filter((c) => c.tabla === 'workspaces').length;
beforeEach(() => {
  mock.restoreAll();
  _ventanas.clear();
  // Ninguna empresa existe: es el caso caro (dos búsquedas, la segunda sin índice)
  consultas = simularBase(supabase);
});

describe('páginas públicas: el límite por IP va antes de buscar la empresa', () => {
  it('pasado el tope, responde 429 sin tocar la base', async () => {
    const estados = [];
    let alLlegarAlTope = 0;
    for (let i = 1; i <= 9; i++) {
      estados.push((await pedir(`/api/public/turnos/negocio-inventado-${i}`, '203.0.113.7')).status);
      if (i === 5) alLlegarAlTope = busquedasDeEmpresa();
    }
    assert.deepEqual(estados.slice(0, 5), [404, 404, 404, 404, 404], 'hasta el tope anda como siempre');
    assert.deepEqual(estados.slice(5), [429, 429, 429, 429], 'después frena');
    assert.ok(alLlegarAlTope > 0, 'los primeros sí buscaron la empresa');
    assert.equal(busquedasDeEmpresa(), alLlegarAlTope, 'los frenados no hicieron ninguna consulta');
  });

  it('el tope es de cada IP: otra persona sigue entrando', async () => {
    for (let i = 0; i < 6; i++) await pedir('/api/public/turnos/negocio-inventado', '203.0.113.7');
    assert.equal((await pedir('/api/public/turnos/negocio-inventado', '198.51.100.20')).status, 404);
  });

  it('no gasta el tope de la app con login (cuentan aparte)', async () => {
    for (let i = 0; i < 6; i++) await pedir('/api/public/turnos/negocio-inventado', '203.0.113.7');
    // Sin sesión contesta 401: lo que importa es que no sea el 429 del límite por IP
    assert.notEqual((await pedir('/api/workspace', '203.0.113.7')).status, 429);
  });

  it('con API_LIMITE=off no frena (como el resto de la API)', async () => {
    process.env.API_LIMITE = 'off';
    try {
      const estados = [];
      for (let i = 0; i < 8; i++) estados.push((await pedir('/api/public/turnos/negocio-inventado', '203.0.113.7')).status);
      assert.ok(!estados.includes(429));
    } finally {
      delete process.env.API_LIMITE;
    }
  });
});
