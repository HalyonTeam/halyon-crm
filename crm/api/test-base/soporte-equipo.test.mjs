// Auditoría del 08/12/2026: el equipo de soporte no toca el equipo ni los roles
// de una empresa (si se invitaba como dueño, seguía entrando después de que le
// sacaran el soporte). El Super Admin sí puede.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { reglaDeSoporte, SOPORTE_NO_TOCA_EL_EQUIPO } from '../src/services/soporte.js';

const soporte = { soporte: true, plataforma: 'soporte', soporteEmpresa: 'Estudio Sol' };
const soporteDemo = { ...soporte, soporteDemo: true };
const superAdmin = { soporte: true, plataforma: 'super', soporteEmpresa: 'Estudio Sol' };

describe('soporte y el equipo de la empresa', () => {
  it('soporte no invita, aprueba, cambia ni saca personas, en empresas reales y demo', () => {
    for (const [metodo, patron] of SOPORTE_NO_TOCA_EL_EQUIPO) {
      for (const u of [soporte, soporteDemo, { ...soporte, soporteConfirmado: true }]) {
        const r = reglaDeSoporte(u, metodo, patron);
        assert.equal(r?.status, 403, `${metodo} ${patron}`);
        assert.equal(r.body.code, 'soporte_sin_equipo');
      }
    }
  });

  it('la lista cubre invitar como dueño y cambiar el rol', () => {
    const tiene = (m, p) => SOPORTE_NO_TOCA_EL_EQUIPO.some(([a, b]) => a === m && b === p);
    assert.ok(tiene('POST', '/api/team/invite'));
    assert.ok(tiene('PATCH', '/api/team/:id'));
    assert.ok(tiene('PUT', '/api/roles/:id'));
  });

  it('el Super Admin sí puede, y ver el equipo sigue andando para soporte', () => {
    assert.equal(reglaDeSoporte(superAdmin, 'POST', '/api/team/invite'), null);
    assert.equal(reglaDeSoporte(soporte, 'GET', '/api/team'), null);
  });

  it('sin modo soporte no cambia nada', () => {
    assert.equal(reglaDeSoporte({ role: 'owner' }, 'POST', '/api/team/invite'), null);
  });
});
