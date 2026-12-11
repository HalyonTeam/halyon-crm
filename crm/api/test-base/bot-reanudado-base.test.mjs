// Migración 0052 (CV-09 y CV-20): "Que vuelva a responder ya". Se prueba en un
// Postgres descartable, sin claves ni datos reales:
//  - se aplica sobre la base de la 0051 y se puede correr dos veces;
//  - suma a las charlas la marca bot_reanudado_at (vacía por defecto);
//  - las charlas que ya estaban quedan igual.
import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { aplicarMigraciones, baseDescartable, migraciones } from './base.mjs';

let db;

before(async () => {
  db = await baseDescartable({ hasta: 51 });
  await db.query(`insert into workspaces (id, name, slug) values ('00000000-0000-4000-8000-00000000c052', 'Prueba 0052', 'prueba-0052')`);
  await db.query(`insert into conversaciones (workspace_id, canal, cuenta, contacto_ref) values ('00000000-0000-4000-8000-00000000c052', 'whatsapp', 'cuenta:x', '+5491100000052')`);
  await aplicarMigraciones(db, { desde: 52, hasta: 52 });
  // Si una publicación se corta a la mitad, se puede volver a correr
  await aplicarMigraciones(db, { desde: 52, hasta: 52 });
});

describe('0052 · Que vuelva a responder ya', () => {
  it('es una sola migración nueva, después de la de soporte', () => {
    assert.deepEqual(migraciones({ desde: 52, hasta: 52 }).map((f) => f.slice(0, 4)), ['0052']);
  });

  it('la charla que ya estaba queda sin marca, y la marca se guarda', async () => {
    const antes = (await db.query(`select bot_reanudado_at from conversaciones where contacto_ref = '+5491100000052'`)).rows[0];
    assert.equal(antes.bot_reanudado_at, null);
    await db.query(`update conversaciones set bot_reanudado_at = now() where contacto_ref = '+5491100000052'`);
    const despues = (await db.query(`select bot_reanudado_at from conversaciones where contacto_ref = '+5491100000052'`)).rows[0];
    assert.ok(despues.bot_reanudado_at instanceof Date);
  });

  it('es un instante con zona horaria', async () => {
    const { rows } = await db.query(`select data_type from information_schema.columns where table_name = 'conversaciones' and column_name = 'bot_reanudado_at'`);
    assert.equal(rows[0].data_type, 'timestamp with time zone');
  });
});
