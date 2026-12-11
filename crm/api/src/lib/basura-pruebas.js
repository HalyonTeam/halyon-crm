// Lo que dejan las pruebas en la base de desarrollo (SA-10): solicitudes de
// acceso y movimientos de la auditoría hechos por usuarios de prueba
// (mails @test.halyon, uids test-…) y empresas test-… que quedaron colgadas.
// A8: también los avisos del Super Admin que dejan las pruebas en la empresa
// de Halyon (el tope general de prueba de USD 0.000001 y las altas de
// personas @test.halyon), para que nunca queden mezclados con los de verdad.
// Lo usan los tests al terminar y `scripts/limpiar-pruebas.mjs`. Nunca corre
// contra producción.

const MAIL_PRUEBA = '%@test.halyon';

export async function limpiarBasuraDePruebas(db) {
  if (process.env.SUPABASE_PROD_REF && (process.env.SUPABASE_URL || '').includes(process.env.SUPABASE_PROD_REF)) throw new Error('No se limpia la base de producción');
  // La empresa de Halyon, como en config.js (no se importa: las pruebas cargan
  // esto antes de poner SUPER_ADMIN_UID, y config.js lo lee al cargar)
  const halyon = process.env.WORKSPACE_ID || '00000000-0000-0000-0000-000000000001';
  const borrados = {};
  const contar = async (nombre, q) => {
    const { data, error } = await q.select('id');
    if (error) throw error;
    borrados[nombre] = (borrados[nombre] ?? 0) + (data?.length ?? 0);
  };
  await contar('solicitudes', db.from('pending_signups').delete().ilike('email', MAIL_PRUEBA));
  await contar('solicitudes', db.from('pending_signups').delete().like('firebase_uid', 'test-%'));
  await contar('registros', db.from('registros').delete().ilike('email', MAIL_PRUEBA));
  await contar('actividad', db.from('auditoria').delete().ilike('actor_email', MAIL_PRUEBA));
  await contar('actividad', db.from('auditoria').delete().like('actor_uid', 'test-%'));
  await contar('avisos', db.from('notificaciones').delete().eq('workspace_id', halyon).eq('tipo', 'ia_tope_general').ilike('cuerpo', '%USD 0.000001 %'));
  await contar('avisos', db.from('notificaciones').delete().eq('workspace_id', halyon).eq('tipo', 'alta').ilike('cuerpo', `${MAIL_PRUEBA}%`));
  return borrados;
}
