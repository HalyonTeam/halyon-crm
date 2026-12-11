// Migración 0051 (CV-19): el equipo "Soporte de Halyon" en la base. Se prueba
// en un Postgres descartable, sin claves ni datos reales:
//  - se aplica sobre la base de producción (la 0050) y se puede correr dos veces;
//  - "Solo demos" viene prendido; el mail va en minúsculas y no se repite;
//  - la tabla no se lee ni se escribe con las claves públicas (anon ni authenticated).
import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { aplicarMigraciones, baseDescartable, migraciones } from './base.mjs';

let db;
const uno = async (sql, params = []) => (await db.query(sql, params)).rows[0];

before(async () => {
  db = await baseDescartable({ hasta: 50 });
  await aplicarMigraciones(db, { desde: 51, hasta: 51 });
  // Si una publicación se corta a la mitad, se puede volver a correr
  await aplicarMigraciones(db, { desde: 51, hasta: 51 });
});

describe('0051 · Soporte de Halyon', () => {
  it('es una sola migración nueva, después del login', () => {
    assert.deepEqual(migraciones({ desde: 51, hasta: 51 }).map((f) => f.slice(0, 4)), ['0051']);
  });

  it('"Solo demos" viene prendido y el uid se completa después', async () => {
    const f = await uno(`insert into soporte_halyon (email, nombre, creado_por) values ('lucia@x.test', 'Lucía', 'maxi@x.test') returning solo_demos, firebase_uid`);
    assert.equal(f.solo_demos, true);
    assert.equal(f.firebase_uid, null);
  });

  it('el mail va en minúsculas, tiene que parecer un mail y no se repite', async () => {
    await assert.rejects(db.query(`insert into soporte_halyon (email) values ('Mayus@X.test')`));
    await assert.rejects(db.query(`insert into soporte_halyon (email) values ('sin-arroba')`));
    await assert.rejects(db.query(`insert into soporte_halyon (email) values ('lucia@x.test')`));
  });

  it('las claves públicas no leen ni escriben la tabla', async () => {
    for (const rol of ['anon', 'authenticated']) {
      await db.query(`set role ${rol}`);
      try {
        await assert.rejects(db.query('select * from soporte_halyon'));
        await assert.rejects(db.query(`insert into soporte_halyon (email) values ('colado@x.test')`));
      } finally {
        await db.query('reset role');
      }
    }
  });
});
