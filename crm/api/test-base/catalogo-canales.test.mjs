// FB-G8: los canales viven en un solo catálogo. Las listas que usa la API
// (bandeja, conectar, comentarios, cómo se identifica a la persona) salen de
// ahí: sumar un canal de mentira alcanza para que aparezca en todas.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { _sumarCanal, admite, canalesConComentarios, canalesConectables, canalesDeChat, idsCanales, leerRef, nombreCanal, refDeContacto } from '../src/canales/catalogo.js';

describe('catálogo de canales (FB-G8)', () => {
  it('trae los canales de hoy con lo que admite cada uno', () => {
    assert.deepEqual(canalesDeChat(), ['whatsapp', 'instagram', 'facebook']);
    assert.deepEqual(canalesConectables(), ['whatsapp', 'instagram', 'facebook']);
    assert.deepEqual(canalesConComentarios(), ['instagram', 'facebook']);
    assert.ok(idsCanales().includes('email') && !canalesDeChat().includes('email'), 'el mail va aparte');
    assert.ok(admite('whatsapp', 'plantillas') && admite('whatsapp', 'ventana24h') && admite('whatsapp', 'bot'));
    assert.ok(!admite('instagram', 'plantillas'));
  });

  it('identifica a la persona en cada canal', () => {
    assert.equal(refDeContacto('whatsapp', '+5492494000000'), '+5492494000000');
    assert.equal(refDeContacto('instagram', '123'), 'ig:123');
    assert.equal(refDeContacto('facebook', '456'), 'fb:456');
    assert.deepEqual(leerRef('fb:456'), { canal: 'facebook', id: '456' });
    assert.deepEqual(leerRef('ana@mail.com'), { canal: 'email', id: 'ana@mail.com' });
    assert.deepEqual(leerRef('+5492494000000'), { canal: 'whatsapp', id: '+5492494000000' });
  });

  it('un canal nuevo (de mentira) aparece en todas las listas con solo sumarlo al catálogo', () => {
    const sacar = _sumarCanal({ id: 'tiktok', nombre: 'TikTok', comentarios: true, prefijo: 'tt:', campoContacto: 'tiktok_id' });
    try {
      assert.ok(canalesDeChat().includes('tiktok'));
      assert.ok(canalesConectables().includes('tiktok'));
      assert.ok(canalesConComentarios().includes('tiktok'));
      assert.equal(nombreCanal('tiktok'), 'TikTok');
      assert.equal(refDeContacto('tiktok', '9'), 'tt:9');
      assert.deepEqual(leerRef('tt:9'), { canal: 'tiktok', id: '9' });
    } finally {
      sacar();
    }
    assert.ok(!canalesDeChat().includes('tiktok'));
  });
});
