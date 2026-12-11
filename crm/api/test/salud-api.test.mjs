// Revisión de salud de la API (05/10): lo que podía tirarla abajo o dejarla trabada.
process.env.ZERNIO_MODE = 'simulado';
process.env.TIEMPO_REAL = 'si';

import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { randomBytes } from 'node:crypto';
import { cleanup, createWorkspace, db } from './helpers.mjs';

after(cleanup);

/** Una respuesta de mentira que se porta como la de Node: escribir después de cerrar emite 'error'. */
function respuestaFalsa() {
  const res = new EventEmitter();
  res.writableEnded = false;
  res.destroyed = false;
  res.escrito = [];
  res.writeHead = () => {};
  res.write = (t) => {
    if (res.writableEnded) {
      // Así lo hace Node: no tira, emite 'error' (y sin nadie escuchando, el proceso se cae)
      process.nextTick(() => res.emit('error', Object.assign(new Error('write after end'), { code: 'ERR_STREAM_WRITE_AFTER_END' })));
      return false;
    }
    res.escrito.push(t);
    return true;
  };
  res.end = () => {
    res.writableEnded = true;
  };
  return res;
}

describe('avisos al instante (Server-Sent Events)', () => {
  it('un aviso que llega justo después de cerrar la conexión no tira la API', async () => {
    const { handleEventos, avisarCambio, cerrarCanalesDe } = await import('../src/services/tiempo-real.js');
    const req = new EventEmitter();
    const res = respuestaFalsa();
    const ws = `ws-${randomBytes(4).toString('hex')}`;
    await handleEventos(req, res, {}, null, { workspaceId: ws, uid: 'ana' });
    assert.match(res.escrito[0], /event: hola/);
    const caidas = [];
    const anotar = (e) => caidas.push(e);
    process.on('uncaughtException', anotar);
    try {
      // La sacan del equipo: se cierra, pero el evento 'close' todavía no llegó
      avisarCambio(ws, 'charlas');
      cerrarCanalesDe('ana');
      await new Promise((ok) => setTimeout(ok, 400));
      res.write('algo tarde');
      await new Promise((ok) => setTimeout(ok, 50));
      assert.equal(caidas.length, 0, `error sin atrapar: ${caidas[0]?.message}`);
      assert.ok(!res.escrito.some((t) => /event: cambio/.test(t)), 'no escribe en una conexión cerrada');
    } finally {
      process.off('uncaughtException', anotar);
      res.emit('close');
    }
  });
});

describe('revisión de cuentas de Zernio', () => {
  it('si Zernio no trae la mayoría de las conectadas, no desconecta nada', async () => {
    const { _simularZernio } = await import('../src/lib/zernio.js');
    _simularZernio({ cuentas: [] }); // Zernio contesta una lista vacía
    const w = await createWorkspace({ name: 'Salud Zernio' });
    const filas = ['whatsapp', 'instagram', 'facebook'].map((canal) => ({ workspace_id: w.id, canal, nombre: canal, clave: `cuenta:${randomBytes(4).toString('hex')}`, proveedor: 'zernio', proveedor_perfil_id: 'pf', proveedor_cuenta_id: `acc${randomBytes(5).toString('hex')}`, estado: 'conectada' }));
    await db.from('cuentas_canal').insert(filas);
    const { sincronizarCuentasZernio } = await import('../src/services/zernio-cuentas.js');
    const r = await sincronizarCuentasZernio({ soloEmpresas: [w.id] });
    assert.equal(r.dudosa, true);
    assert.equal(r.desconectadas, 0);
    const { data } = await db.from('cuentas_canal').select('estado').eq('workspace_id', w.id);
    assert.deepEqual([...new Set(data.map((f) => f.estado))], ['conectada']);
    await db.from('cuentas_canal').delete().eq('workspace_id', w.id);
  });
});

describe('fila de trabajos', () => {
  it('al apagar, espera lo que está en curso y no toma nada más', async () => {
    const trabajos = await import('../src/services/trabajos.js');
    let termino = false;
    trabajos.registrarManejador('prueba_salud', async () => {
      await new Promise((ok) => setTimeout(ok, 300));
      termino = true;
    });
    const clave = `salud:${randomBytes(4).toString('hex')}`;
    await trabajos.encolar({ tipo: 'prueba_salud', clave });
    const pasada = trabajos.procesarTrabajos();
    await new Promise((ok) => setTimeout(ok, 100));
    assert.equal(await trabajos.apagarTrabajos(5_000), true, 'esperó al trabajo en curso');
    assert.equal(termino, true);
    await pasada;
    assert.equal(await trabajos.procesarTrabajos(), 0, 'apagada no toma más');
    await db.from('trabajos').delete().eq('clave', clave);
  });
});
