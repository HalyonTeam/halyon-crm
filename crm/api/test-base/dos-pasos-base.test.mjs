// Migración 0050 (login nuevo, 30/09): la verificación en dos pasos en la
// base. Se prueba en un Postgres descartable, sin claves ni datos reales:
//  - se aplica sobre la base de producción (la 0049) y se puede correr dos veces;
//  - el código vence, tiene 5 intentos y sirve una sola vez;
//  - las tablas no se leen con las claves públicas (anon ni authenticated).
import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { aplicarMigraciones, baseDescartable } from './base.mjs';

let db;
const uno = async (sql, params = []) => (await db.query(sql, params)).rows[0];
const huella = (email, codigo) => createHash('sha256').update(`dos-pasos:${email}:${codigo}`).digest('hex');
const probar = async (email, codigo) => (await uno(`select halyon_dos_pasos_probar_codigo($1, $2, 5) as r`, [email, huella(email, codigo)])).r;
const conCodigo = (email, codigo, vence = "now() + interval '10 minutes'") =>
  db.query(`insert into seguridad_cuentas (email, codigo_hash, codigo_vence_at, codigo_intentos) values ($1, $2, ${vence}, 0)
            on conflict (email) do update set codigo_hash = excluded.codigo_hash, codigo_vence_at = excluded.codigo_vence_at, codigo_intentos = 0`, [email, huella(email, codigo)]);

before(async () => {
  db = await baseDescartable({ hasta: 49 });
  await aplicarMigraciones(db, { desde: 50, hasta: 50 });
  // Si una publicación se corta a la mitad, se puede volver a correr
  await aplicarMigraciones(db, { desde: 50, hasta: 50 });
});

describe('0050 · dos pasos', () => {
  it('el código bueno sirve una sola vez', async () => {
    await conCodigo('ana@x.test', '123456');
    assert.equal((await probar('ana@x.test', '123456')).estado, 'ok');
    assert.equal((await probar('ana@x.test', '123456')).estado, 'sin_codigo', 'ya se usó');
  });

  it('al quinto error ni el bueno sirve, y dice cuántos quedan', async () => {
    await conCodigo('beto@x.test', '654321');
    const r = await probar('beto@x.test', '000000');
    assert.deepEqual(r, { estado: 'incorrecto', restantes: 4 });
    for (let i = 0; i < 4; i++) await probar('beto@x.test', '000000');
    assert.equal((await probar('beto@x.test', '654321')).estado, 'sin_intentos');
  });

  it('vencido no sirve', async () => {
    await conCodigo('caro@x.test', '111111', "now() - interval '1 second'");
    assert.equal((await probar('caro@x.test', '111111')).estado, 'vencido');
  });

  it('el mail se guarda en minúsculas y un dispositivo solo con su huella', async () => {
    await assert.rejects(db.query(`insert into seguridad_cuentas (email) values ('Mayus@X.test')`));
    const d = await uno(`insert into dispositivos_confiables (email, huella, nombre) values ('ana@x.test', 'h', 'Chrome en Mac') returning id, revocado_at`);
    assert.ok(d.id);
    assert.equal(d.revocado_at, null);
  });

  it('las claves públicas no leen ni escriben estas tablas ni prueban códigos', async () => {
    for (const rol of ['anon', 'authenticated']) {
      await db.query(`set role ${rol}`);
      try {
        await assert.rejects(db.query('select * from seguridad_cuentas'));
        await assert.rejects(db.query('select * from dispositivos_confiables'));
        await assert.rejects(db.query(`select halyon_dos_pasos_probar_codigo('a@x.test', 'x', 5)`));
      } finally {
        await db.query('reset role');
      }
    }
  });
});
