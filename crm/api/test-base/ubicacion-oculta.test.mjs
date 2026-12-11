// Auditoría 14/10: con la dirección oculta, lo que el agente le cuenta a un
// interesado no deja adivinar la calle ni ubicar la casa por las distancias.
process.env.SUPABASE_URL ??= 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_KEY ??= 'dummy';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
const { coincidencia, detallesParaClientes } = await import('../src/services/coincidencias.js');
const { lugaresSinDistancia } = await import('../src/services/ubicacion-propiedad.js');

const oculta = { name: 'Casa en el centro', rubro_data: { operacion: 'venta', direccion: 'Calle Escondida 845, Centro', barrio: 'Centro', direccion_exacta: false, cerca_destacado: 'A 4 cuadras del centro', cerca: [{ tipo: 'plaza', nombre: 'Plaza', metros: 137 }, { tipo: 'escuela', nombre: 'Escuela N° 1', metros: 400 }, { tipo: 'escuela', nombre: 'Colegio Ana', metros: 1240 }] } };
const consulta = (zona) => ({ necesidad: 'compra', campos: { zona } });

describe('dirección oculta', () => {
  it('preguntar por la calle o el número no la confirma ante un interesado', () => {
    for (const zona of ['Escondida', '845']) {
      const c = coincidencia(consulta(zona), oculta, { paraClientes: true });
      assert.ok(!c || c.puntos <= 0, zona);
    }
    assert.ok(coincidencia(consulta('Centro'), oculta, { paraClientes: true }).puntos > 1, 'el barrio, que es público, sí cuenta');
  });

  it('para el equipo sigue contando la dirección', () => {
    assert.ok(coincidencia(consulta('Escondida'), oculta).puntos > 1);
  });

  it('sin metros, sin el orden por cercanía y sin la distancia al centro', () => {
    const d = detallesParaClientes(oculta.rubro_data);
    assert.equal(d.lugares_cerca, 'Colegio Ana, Escuela N° 1, Plaza', 'por tipo y nombre, no por cercanía');
    assert.equal(d.cerca, undefined);
    const exacta = detallesParaClientes({ ...oculta.rubro_data, direccion_exacta: true });
    assert.equal(exacta.lugares_cerca, 'Plaza (137 m), Escuela N° 1 (400 m), Colegio Ana (1240 m)');
    assert.equal(exacta.cerca, 'A 4 cuadras del centro');
    assert.deepEqual(lugaresSinDistancia(oculta.rubro_data.cerca).map((x) => [x.nombre, x.metros]), [['Colegio Ana', null], ['Escuela N° 1', null], ['Plaza', null]]);
  });
});
