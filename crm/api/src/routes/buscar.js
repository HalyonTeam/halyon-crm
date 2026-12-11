// Buscador del CRM (⌘K). Busca en el servidor, con los permisos de la persona
// (SA-13): antes la app bajaba todo y buscaba solo en los primeros 200 de
// cada lista, y un error se mostraba como "no encontramos nada".
import { accesosDe } from '../services/accesos.js';
import { wsId } from '../auth.js';
import { supabase } from '../db.js';
import { json, supaErr } from '../lib/http.js';
import { ajenosPara, esAjena, filtrarLoSuyo } from '../services/permisos.js';

const LIMITE = 20;

/** Texto seguro para los filtros de PostgREST (sin comas, paréntesis ni comodines). */
const limpio = (q) => q.replace(/[,()'"\\%*:]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);

/**
 * A11 (10/10): las charlas y los mails donde se escribió lo que se busca (el
 * último año, los más nuevos primero). Con "solo lo suyo", solo sus charlas y
 * las de nadie. Una fila por charla, con el pedacito donde aparece.
 */
async function charlasConTexto(ws, q, user) {
  const desde = new Date(Date.now() - 365 * 86_400_000).toISOString();
  const { data: mensajes, error } = await supabase
    .from('mensajes')
    .select('conversacion_id, body, sent_at')
    .eq('workspace_id', ws)
    .is('deleted_at', null)
    .not('conversacion_id', 'is', null)
    .gte('created_at', desde)
    .ilike('body', `%${q}%`)
    .order('sent_at', { ascending: false, nullsFirst: false })
    .limit(80);
  if (error) throw error;
  const primero = new Map();
  for (const m of mensajes ?? []) if (!primero.has(m.conversacion_id)) primero.set(m.conversacion_id, m);
  if (!primero.size) return [];
  const { data: charlas, error: e2 } = await filtrarLoSuyo(
    supabase.from('conversaciones').select('id, canal, contacto_ref, contact:contacts(name, company)').eq('workspace_id', ws).in('id', [...primero.keys()].slice(0, LIMITE)),
    user,
    'asignada_a',
  );
  if (e2) throw e2;
  const fragmento = (t) => {
    const i = t.toLowerCase().indexOf(q.toLowerCase());
    const desdeI = Math.max(0, i - 30);
    return `${desdeI ? '…' : ''}${t.slice(desdeI, desdeI + 90).replace(/\s+/g, ' ').trim()}${t.length > desdeI + 90 ? '…' : ''}`;
  };
  return (charlas ?? [])
    .map((c) => ({ id: c.id, canal: c.canal, nombre: c.contact?.name || c.contact?.company || c.contacto_ref || 'Sin nombre', fragmento: fragmento(primero.get(c.id).body ?? ''), cuando: primero.get(c.id).sent_at }))
    .sort((a, b) => String(b.cuando).localeCompare(String(a.cuando)));
}

/** GET /api/buscar?q=… — contactos, oportunidades, proyectos, charlas y mails que coinciden. */
export const handleBuscar = async (_req, res, _params, url, user) => {
  const q = limpio(url.searchParams.get('q') || '');
  if (q.length < 2) return json(res, 400, { ok: false, error: 'Escribí al menos dos letras' });
  const ws = wsId(user);
  const digitos = q.replace(/\D/g, '');
  const tel = digitos.length >= 4 ? `,phone.ilike.%${digitos}%` : '';

  const [contactos, oportunidades, proyectos, ajenos] = await Promise.all([
    supabase
      .from('contacts')
      .select('id, name, company, phone, email')
      .eq('workspace_id', ws)
      .is('deleted_at', null)
      .or(`name.ilike.%${q}%,company.ilike.%${q}%,email.ilike.%${q}%${tel}`)
      .order('updated_at', { ascending: false, nullsFirst: false })
      .limit(LIMITE),
    filtrarLoSuyo(
      supabase
        .from('leads')
        .select('id, title, company, stage, contact:contacts(id, name)')
        .eq('workspace_id', ws)
        .is('deleted_at', null)
        .or(`title.ilike.%${q}%,company.ilike.%${q}%`)
        .order('updated_at', { ascending: false, nullsFirst: false })
        .limit(LIMITE),
      user,
      'assigned_to',
    ),
    supabase
      .from('projects')
      .select('id, name, client_name, lead_id')
      .eq('workspace_id', ws)
      .is('deleted_at', null)
      .or(`name.ilike.%${q}%,client_name.ilike.%${q}%`)
      .limit(LIMITE),
    ajenosPara(user),
  ]);
  const error = contactos.error || oportunidades.error || proyectos.error;
  if (error) return supaErr(res, error);
  // Sin lo que el rol no ve (FB-G4)
  const accesos = await accesosDe(user);
  let charlas = [];
  if (accesos.charlas !== 'no') {
    try {
      charlas = await charlasConTexto(ws, q, user);
    } catch (err) {
      return supaErr(res, err);
    }
  }
  const si = (s, lista) => (accesos[s] === 'no' ? [] : lista);
  json(res, 200, {
    ok: true,
    contactos: si('contactos', contactos.data),
    oportunidades: si('embudo', oportunidades.data),
    proyectos: si('proyectos', proyectos.data.filter((p) => !esAjena(ajenos, p)).map(({ lead_id: _l, ...p }) => p)),
    charlas: charlas.filter((c) => c.canal !== 'email'),
    mails: charlas.filter((c) => c.canal === 'email'),
  });
};

export const rutas = [['GET', '/api/buscar', handleBuscar]];
