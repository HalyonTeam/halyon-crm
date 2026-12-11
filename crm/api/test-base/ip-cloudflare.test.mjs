// 09/10: detrás de Cloudflare, la IP de quien llama es la que informa
// Cloudflare (CF-Connecting-IP), y solo si el pedido viene de Cloudflare.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { esDeCloudflare, ipDe } from '../src/lib/ip.js';

const pedido = (xff, cf) => ({ headers: { 'x-forwarded-for': xff, ...(cf ? { 'cf-connecting-ip': cf } : {}) }, socket: { remoteAddress: '10.0.0.5' } });

describe('IP de quien llama', () => {
  it('reconoce las IP de Cloudflare', () => {
    assert.equal(esDeCloudflare('172.70.1.2'), true);
    assert.equal(esDeCloudflare('104.23.255.1'), true);
    assert.equal(esDeCloudflare('2a06:98c1::1'), true);
    assert.equal(esDeCloudflare('2606:4700:10::1'), true);
    assert.equal(esDeCloudflare('181.1.2.3'), false);
    assert.equal(esDeCloudflare('2a06:98c8::1'), false);
  });

  it('por Cloudflare: usa la IP real que informa Cloudflare', () => {
    assert.equal(ipDe(pedido('181.1.2.3, 172.70.1.2', '181.1.2.3')), '181.1.2.3');
  });

  it('sin Cloudflare: no le cree al encabezado inventado', () => {
    assert.equal(ipDe(pedido('6.6.6.6, 181.9.9.9', '1.1.1.1')), '181.9.9.9');
  });

  it('sin encabezados: la del último proxy', () => {
    assert.equal(ipDe(pedido('181.1.2.3')), '181.1.2.3');
  });
});
