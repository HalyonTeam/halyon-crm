// Vigilancia del backup desde la API (SA-12): si pasa más de un día sin
// backup bueno, avisa por mail directo (sin depender de la base).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
// Sin base ni claves: el cliente de Supabase se crea con valores de mentira
process.env.SUPABASE_URL ||= 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_KEY ||= 'sin-clave';
process.env.SUPER_ADMIN_EMAILS ||= 'maxi@test.halyon';
const { _olvidarAviso, estadoDelBackup, vigilarBackup } = await import('../src/services/vigilar-backup.js');

const ahora = new Date('2026-09-27T12:00:00Z');
const marca = (horas) => async () => ({ fecha: new Date(ahora.getTime() - horas * 3_600_000).toISOString() });

describe('vigilancia del backup', () => {
  it('al día, atrasado, sin marca o sin poder leer', async () => {
    assert.equal((await estadoDelBackup({ ahora, leer: marca(5) })).estado, 'al_dia');
    assert.equal((await estadoDelBackup({ ahora, leer: marca(30) })).estado, 'atrasado');
    assert.equal((await estadoDelBackup({ ahora, leer: async () => null })).estado, 'sin_marca');
    assert.equal((await estadoDelBackup({ ahora, leer: async () => { throw new Error('R2 403'); } })).estado, 'no_se_pudo_leer');
  });

  it('si está atrasado manda mail directo una sola vez por día, aunque la base no ande', async () => {
    _olvidarAviso();
    const mails = [];
    const mandar = async (m) => mails.push(m);
    const avisarCRM = async () => { throw new Error('la base está caída'); };
    await vigilarBackup({ ahora, leer: marca(40), mandar, avisarCRM });
    await vigilarBackup({ ahora, leer: marca(41), mandar, avisarCRM });
    const { SUPER_ADMIN_EMAILS } = await import('../src/config.js');
    assert.equal(mails.length, SUPER_ADMIN_EMAILS.length, 'un mail por Super Admin, una vez');
    const nada = [];
    _olvidarAviso();
    await vigilarBackup({ ahora, leer: marca(3), mandar: async (m) => nada.push(m), avisarCRM });
    assert.equal(nada.length, 0, 'al día no avisa');
  });
});
