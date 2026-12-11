// CV-92 (06/10): el pedido de plantillas a Zernio y los motivos en simple.
//  a) el cuerpo va con type 'body' (con 'BODY' Zernio rechazaba todas con 400);
//  b) el motivo real de un rechazo llega a la pantalla en castellano;
//  c) Meta rechaza mensajes con muchos datos variables y poco texto fijo.
process.env.ZERNIO_MODE = 'simulado';

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const { crearPlantillaWhatsapp, ZernioError, _plantillasSimuladas } = await import('../src/lib/zernio.js');
const { motivoPlantilla, revisarTexto, CATALOGO } = await import('../src/services/plantillas-whatsapp.js');

describe('plantillas: pedido a Zernio y motivos (CV-92)', () => {
  it('manda el cuerpo con type "body" y Zernio (simulado) lo acepta', async () => {
    const r = await crearPlantillaWhatsapp({ accountId: 'sim', nombre: 'prueba_cv92', categoria: 'UTILITY', texto: 'Hola {{1}}, te escribimos de la peluquería por tu turno de mañana.', ejemplos: ['Ana'] });
    assert.equal(r.template.status, 'PENDING');
    assert.equal(r.template.components[0].type, 'body');
    assert.ok((_plantillasSimuladas?.() ?? []).length >= 0);
  });

  it('el motivo de Zernio llega en simple', () => {
    const e = (cuerpo, st = 400) => new ZernioError(st, cuerpo);
    assert.match(motivoPlantilla(e({ error: 'Template with this name already exists' })), /Ya hay una plantilla/);
    assert.match(motivoPlantilla(e({ error: 'gateway' }, 504)), /no respondió/);
    assert.match(motivoPlantilla(e({ error: 'Invalid discriminator value' })), /^WhatsApp no la aceptó: Invalid discriminator value/);
    assert.match(motivoPlantilla(new ZernioError(400, null)), /no aceptó el pedido/);
  });

  it('pide más texto fijo cuando hay muchos datos variables', () => {
    assert.match(revisarTexto('Hola {{1}} {{2}} el {{3}} a {{4}} ok', ['a', 'b', 'c', 'd']) ?? '', /más texto fijo|pegados/);
    assert.equal(revisarTexto('Hola {{1}}, te recordamos tu turno de mañana en la peluquería. ¡Te esperamos!', ['Ana']), null);
  });

  it('todas las plantillas básicas cumplen las reglas', () => {
    for (const p of CATALOGO) assert.equal(revisarTexto(p.texto, p.ejemplos), null, p.nombre);
  });
});
