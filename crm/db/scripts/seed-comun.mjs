// Lo que comparten los sembrados de las demos (crm/db/seed/dev-*.mjs, solo
// desarrollo): fechas relativas a hoy en hora de Argentina, el plan de la
// empresa copiado del catálogo y charlas de WhatsApp de ejemplo.
//
// ABRIR_DOMINGO=si: las demos de turnos atienden también los domingos. Sirve
// para sacar capturas un domingo con datos de "hoy":
//   ABRIR_DOMINGO=si node crm/db/scripts/seed.mjs dev-demo
export const OFFSET_H = 3; // Argentina, UTC-3

export const q = (v) => (v === null || v === undefined ? 'null' : `'${String(v).replace(/'/g, "''")}'`);
export const j = (v) => `${q(JSON.stringify(v))}::jsonb`;

/** Día de hoy en Argentina + n días, a las hh:mm (hora de Argentina) → ISO. */
export function a(n, hhmm = '10:00') {
  const ar = new Date(Date.now() - OFFSET_H * 3_600_000);
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(Date.UTC(ar.getUTCFullYear(), ar.getUTCMonth(), ar.getUTCDate() + n, h + OFFSET_H, m)).toISOString();
}
/** Día de la semana (0 = domingo) de hoy + n, en Argentina. */
export const diaSemana = (n) => new Date(Date.now() - OFFSET_H * 3_600_000 + n * 86_400_000).getUTCDay();
export const mas = (iso, min) => new Date(new Date(iso).getTime() + min * 60_000).toISOString();
/** Cuántos días faltan para el próximo día de la semana `dow` (1 a 7, nunca hoy). */
export const hasta = (dow) => ((dow - diaSemana(0) + 7) % 7) || 7;

export const abreDomingo = () => /^(si|sí|1|true)$/i.test(process.env.ABRIR_DOMINGO ?? '');

/**
 * Lo que ya pasó no queda "sin marcar": si terminó, vino (o el estado que se
 * pida); si está pasando, sigue confirmado. Lo cancelado y lo que falta, igual.
 */
export function segunLaHora(estado, finIso, terminado = 'completed') {
  if (!['confirmed', 'pending_confirmation', 'requested'].includes(estado)) return estado;
  return new Date(finIso) < new Date() ? terminado : estado;
}

/**
 * Le pone a la empresa el plan del catálogo, con la misma copia que arma la API
 * (services/planes.js: copiaDelPlan + configConPlan): el plan con sus valores
 * de hoy y el tope de IA del plan (sin tope si el plan no tiene).
 */
export function conPlan(ws, plan) {
  return `update public.workspaces w set config = (
    case when p.ia_usd_mes is null then coalesce(w.config, '{}'::jsonb) #- '{ia,tope_usd_mes}'
      else jsonb_set(coalesce(w.config, '{}'::jsonb), '{ia}', coalesce(w.config->'ia', '{}'::jsonb) || jsonb_build_object('tope_usd_mes', p.ia_usd_mes)) end
  ) || jsonb_build_object('plan',
    jsonb_build_object('id', p.id, 'nombre', p.nombre, 'precio_ars', p.precio_ars, 'precio_usd', p.precio_usd, 'usuarios', p.usuarios,
      'cuentas_por_canal', p.cuentas_por_canal, 'ia_usd_mes', p.ia_usd_mes,
      'extras', coalesce(w.config->'plan'->'extras', '{"usuarios":0,"cuentas":0}'::jsonb))
    || case when p.id = 'dueno' then '{"ilimitado": true}'::jsonb else '{}'::jsonb end
    || case when p.funciones is not null and p.funciones <> '{}'::jsonb then jsonb_build_object('funciones', p.funciones) else '{}'::jsonb end
    || case when p.contactos_max is not null then jsonb_build_object('contactos_max', p.contactos_max) else '{}'::jsonb end)
  from public.planes p where w.id = ${q(ws)} and p.id = ${q(plan)};`;
}

/** Una cuenta de WhatsApp de ejemplo, conectada (ids inventados: no manda nada a nadie). */
export function whatsappDeEjemplo(ws, { id, nombre, numero }) {
  return `insert into public.cuentas_canal (id, workspace_id, canal, nombre, clave, proveedor, proveedor_perfil_id, proveedor_cuenta_id, estado, datos, conectada_at)
values (${q(id)}, ${q(ws)}, 'whatsapp', ${q(nombre)}, ${q(`cuenta:${id}`)}, 'zernio', ${q(`seed-perfil-${id.slice(-4)}`)}, ${q(`seed-wa-${id.slice(-4)}`)}, 'conectada', ${j({ numero })}, now() - interval '40 days')
on conflict (id) do update set estado = 'conectada', workspace_id = excluded.workspace_id;`;
}

/**
 * Una charla de WhatsApp: [minutos atrás, 'in' | 'out', texto, quién (out)].
 * Los entrantes después de la última respuesta quedan sin leer (esperan respuesta).
 * Hay que cargarlos en orden: el trigger de mensajes arma la charla.
 */
export function charla(ws, cuentaId, { tel, contacto, perfil }, mensajes, prefijo) {
  const ultimaSalida = mensajes.reduce((k, m, i) => (m[1] === 'out' ? i : k), -1);
  const filas = mensajes.map(([min, dir, texto, por], i) => {
    const entra = dir === 'in';
    const estado = entra ? (i > ultimaSalida ? 'received' : 'read') : 'read';
    const cuando = `now() - interval '${min} minutes'`;
    return `(${q(ws)}, 'whatsapp', ${q(entra ? 'inbound' : 'outbound')}, ${q(`cuenta:${cuentaId}`)}, ${q(tel)}, ${contacto ? q(contacto) : 'null'}, ${q(`${prefijo}-${i}`)}, 'text', ${q(texto)}, ${q(estado)}, ${entra ? 'null' : q(por ?? 'app')}, ${cuando}, ${cuando}, ${j(entra ? { perfil } : {})})`;
  });
  return `insert into public.mensajes (workspace_id, channel, direction, waba_phone, contact_phone, contact_id, external_id, type, body, status, sent_by, sent_at, created_at, raw) values\n${filas.join(',\n')};`;
}
