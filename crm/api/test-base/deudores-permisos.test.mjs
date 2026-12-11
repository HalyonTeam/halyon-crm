// Auditoría del 08/12/2026 (pista 2, validada el 10/12): la lista de quién
// debe (GET /api/cuenta/deudores) no dependía de ninguna sección. Un rol al que
// el dueño le sacó Pedidos/Proyectos y Contactos igual recibía nombres,
// teléfonos y saldos. Ahora va con Proyectos (como la herramienta de Pipo
// "quién me debe") y el teléfono sale solo si el rol ve Contactos.
process.env.SUPABASE_URL ??= 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_KEY ??= 'dummy';
import { beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { respuestaFalsa, simularBase } from './simulada.mjs';

const { supabase } = await import('../src/db.js');
const { accesoARuta, olvidarAccesos, seccionDeRuta } = await import('../src/services/accesos.js');
const { handleDeudores, rutas } = await import('../src/routes/cuenta-corriente.js');

const WS = '00000000-0000-4000-8000-0000000000a1';
// Lo que eligió el dueño: "solo lectura" sin Pedidos ni Contactos; el vendedor ve Pedidos pero no Contactos
const CONFIG = { equipo: { accesos: { viewer: { proyectos: 'no', contactos: 'no' }, vendedor: { proyectos: 'ver', contactos: 'no' } } } };
const DEUDOR = { id: 'c1', name: 'Deudor Prueba', phone: '+5400000000', cuenta_limite: 5000 };

const persona = (role) => ({ uid: `u-${role}`, memberId: `m-${role}`, role, workspaceId: WS });

let consultas;
beforeEach(() => {
  mock.restoreAll();
  olvidarAccesos(WS);
  consultas = simularBase(supabase, (tabla, pasos) => {
    if (tabla === 'workspaces') return { data: { config: CONFIG }, error: null };
    if (tabla === 'rpc:cuenta_deudores') return { data: [{ contact_id: 'c1', saldo: 1000, ultimo_at: '2026-12-01T12:00:00Z' }], error: null };
    if (tabla === 'contacts') {
      // Como la base: devuelve solo las columnas que se pidieron
      const pedidas = String(pasos.find(([p]) => p === 'select')?.[1] ?? '').split(',').map((c) => c.trim());
      return { data: [Object.fromEntries(pedidas.filter((c) => c in DEUDOR).map((c) => [c, DEUDOR[c]]))], error: null };
    }
    return null;
  });
});

async function deudoresPara(role) {
  const { res, terminada } = respuestaFalsa();
  await handleDeudores({}, res, {}, new URL('http://x/api/cuenta/deudores?limite=5'), persona(role));
  return terminada;
}

describe('quién debe: depende de Proyectos (donde están los Pedidos)', () => {
  it('la ruta pertenece a la sección Proyectos', () => {
    const [, patron] = rutas.find(([, p]) => p.endsWith('/deudores'));
    assert.equal(seccionDeRuta(patron), 'proyectos');
  });

  it('un rol sin Proyectos no la puede pedir (el enrutador contesta 403)', async () => {
    const r = await accesoARuta(persona('viewer'), '/api/cuenta/deudores', 'GET');
    assert.equal(r.ok, false);
    assert.equal(r.seccion, 'proyectos');
  });

  it('quien ve Proyectos, el dueño y el admin sí', async () => {
    for (const role of ['vendedor', 'owner', 'admin']) {
      assert.equal((await accesoARuta(persona(role), '/api/cuenta/deudores', 'GET')).ok, true, role);
    }
  });

  it('las rutas de "Mi cuenta → Seguridad" (/api/cuenta/…) no quedaron atadas a Proyectos', () => {
    for (const patron of ['/api/cuenta/salir-de-todos', '/api/cuenta/dos-pasos/codigo', '/api/cuenta/dispositivos']) {
      assert.equal(seccionDeRuta(patron), null, patron);
    }
  });
});

describe('quién debe: el teléfono es de Contactos', () => {
  it('a quien no ve Contactos le llega el nombre y el saldo, sin teléfono', async () => {
    const r = await deudoresPara('vendedor');
    assert.equal(r.status, 200);
    assert.equal(r.cuerpo.deudores[0].contacto.name, 'Deudor Prueba');
    assert.equal(r.cuerpo.deudores[0].saldo, 1000);
    assert.equal(r.cuerpo.deudores[0].contacto.phone, undefined, 'el teléfono no sale');
    const pedidas = consultas.find((c) => c.tabla === 'contacts').pasos.find(([p]) => p === 'select')[1];
    assert.doesNotMatch(pedidas, /phone/, 'ni siquiera se le pide a la base');
  });

  it('al dueño le llega con teléfono, como antes', async () => {
    const r = await deudoresPara('owner');
    assert.equal(r.status, 200);
    assert.deepEqual(r.cuerpo.deudores[0], { contacto: DEUDOR, saldo: 1000, ultimo_at: '2026-12-01T12:00:00Z' });
  });
});
