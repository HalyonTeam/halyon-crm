// Pasada de control de la etapa 4: al cliente nunca se le nombra el proveedor
// de canales, tampoco en los textos que se arman en el momento (el motivo de
// un error que viene de afuera o un aviso con el mensaje de una falla).
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const { nombraAlProveedor, sinProveedor } = await import('../src/lib/sin-proveedor.js');
const { paraElCliente } = await import('../src/lib/http.js');
const { avisar, avisarAlSuperAdmin } = await import('../src/services/notificaciones.js');
const { esperarAvisos } = await import('../src/services/avisos-push.js');

let ws;
let dueña;

before(async () => {
  ws = await createWorkspace({ name: 'Sin proveedor', members: [{ role: 'owner' }] });
  [dueña] = ws.users;
});

after(async () => {
  await db.from('notificaciones').delete().eq('workspace_id', ws.id);
  await cleanup();
  await stopApi();
});

describe('al cliente no se le nombra el proveedor', () => {
  it('el texto queda entendible y sin el nombre', () => {
    const casos = ['Zernio 429', 'Falta API_PUBLIC_URL para el webhook de Kapso', 'La cuenta no se puede usar (proveedor zernio)', 'Error de Zernio: token vencido', 'KAPSO respondió 500', 'No se pudo conectar a YCloud', 'Evolution API no responde'];
    for (const c of casos) {
      const limpio = sinProveedor(c);
      assert.equal(nombraAlProveedor(limpio), false, `${c} → ${limpio}`);
      assert.ok(limpio.length > 3, limpio);
    }
    assert.equal(sinProveedor('Error de Zernio: token vencido'), 'Error del servicio de mensajes: token vencido');
    assert.equal(sinProveedor('Tu rol no tiene acceso a Chats.'), 'Tu rol no tiene acceso a Chats.', 'lo demás no cambia');
    assert.equal(sinProveedor(null), null);
    assert.equal(sinProveedor(42), 42);
  });

  it('el motivo de un error sale limpio hacia la app, y entero hacia Super Admin', () => {
    const cuerpo = { ok: false, error: 'Zernio 401: invalid token', errores: [{ nombre: 'recordatorio', error: 'Kapso 400' }] };
    const cliente = paraElCliente('/api/conversaciones/123/mensajes', cuerpo);
    assert.equal(nombraAlProveedor(JSON.stringify(cliente)), false, JSON.stringify(cliente));
    assert.equal(cliente.errores[0].nombre, 'recordatorio');
    assert.deepEqual(paraElCliente('/api/super/canales', cuerpo), cuerpo);
    assert.deepEqual(paraElCliente('/api/x', { ok: true, lista: [1] }), { ok: true, lista: [1] });
  });

  it('un aviso a la empresa con el mensaje de una falla tampoco lo nombra; los de Halyon sí', async () => {
    await avisar({ workspaceId: ws.id, tipo: 'whatsapp', titulo: 'No pudimos terminar de conectar el WhatsApp', cuerpo: 'Falta API_PUBLIC_URL para el webhook de Kapso', link: '/crm/ajustes?seccion=canales' });
    await esperarAvisos();
    const r = await call('GET', '/api/notificaciones', { as: dueña });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const aviso = r.body.avisos.find((a) => a.titulo === 'No pudimos terminar de conectar el WhatsApp');
    assert.ok(aviso, 'el aviso está');
    assert.equal(nombraAlProveedor(`${aviso.titulo} ${aviso.cuerpo}`), false, aviso.cuerpo);
    assert.equal(typeof avisarAlSuperAdmin, 'function');
  });

  it('el motivo de una cuenta desconectada se muestra sin el nombre', async () => {
    const id = randomUUID();
    const { error } = await db.from('cuentas_canal').insert({ id, workspace_id: ws.id, canal: 'whatsapp', nombre: 'WhatsApp del local', clave: `cuenta:${id}`, proveedor: 'zernio', proveedor_perfil_id: `pf-${id.slice(0, 8)}`, proveedor_cuenta_id: `acc-${id.slice(0, 8)}`, estado: 'vencida', datos: { ultimo_error: 'Zernio: the account token expired' } });
    assert.equal(error, null, JSON.stringify(error));
    const r = await call('GET', '/api/canales', { as: dueña });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const cuenta = r.body.cuentas.find((c) => c.id === id);
    assert.ok(cuenta, 'la cuenta está');
    // Ni en los textos ni en ningún dato: a la app le llega qué se puede hacer, no quién conecta la cuenta
    assert.equal(nombraAlProveedor(JSON.stringify(r.body)), false, JSON.stringify(r.body).slice(0, 600));
    assert.equal('proveedor' in cuenta, false);
    assert.deepEqual([cuenta.se_reconecta, cuenta.se_desconecta, cuenta.de_ejemplo], [true, true, false]);
    assert.match(cuenta.ultimo_error, /token expired/);
    await db.from('cuentas_canal').delete().eq('workspace_id', ws.id);
  });
});
