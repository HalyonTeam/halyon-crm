// ─── Catálogo de canales (FB-G8) ─────────────────────────────────────────────
// Un solo lugar con lo que distingue a cada canal: su nombre, qué admite
// (mensajes, comentarios, plantillas, archivos, bot, ventana de 24 h) y cómo
// se identifica a la persona en cada charla (teléfono, ig:<id>, fb:<id>, mail).
// Sumar una red nueva de Zernio (por ejemplo TikTok) es agregar una entrada
// acá (y su gemela en crm/app/src/crm/lib/canales.ts) más el valor en los
// check de la base (cuentas_canal.canal y conversaciones.canal).

export const CATALOGO = {
  whatsapp: {
    id: 'whatsapp',
    nombre: 'WhatsApp',
    chat: true,
    conectable: true,
    comentarios: false,
    plantillas: true,
    ventana24h: true,
    archivos: true,
    bot: true,
    tildes: true,
    // La persona se identifica por su teléfono (sin prefijo)
    prefijo: null,
    campoContacto: null,
  },
  instagram: {
    id: 'instagram',
    nombre: 'Instagram',
    chat: true,
    conectable: true,
    comentarios: true,
    plantillas: false,
    ventana24h: false,
    archivos: true,
    bot: true,
    tildes: false,
    prefijo: 'ig:',
    campoContacto: 'instagram_psid',
  },
  facebook: {
    id: 'facebook',
    nombre: 'Facebook',
    chat: true,
    conectable: true,
    comentarios: true,
    plantillas: false,
    ventana24h: false,
    archivos: true,
    bot: true,
    tildes: false,
    prefijo: 'fb:',
    campoContacto: 'facebook_psid',
  },
  email: {
    id: 'email',
    nombre: 'Mail',
    chat: false,
    // La casilla se conecta en Conexiones y tiene su bandeja aparte (Correo)
    conectable: false,
    comentarios: false,
    plantillas: false,
    ventana24h: false,
    archivos: false,
    bot: false,
    tildes: false,
    prefijo: null,
    campoContacto: null,
  },
};

const lista = () => Object.values(CATALOGO);

export const canalDe = (id) => CATALOGO[id] ?? null;
export const nombreCanal = (id) => CATALOGO[id]?.nombre ?? String(id ?? '');
/** Todos los canales, los de mensajería (bandeja Chats) y los que se conectan en Canales. */
export const idsCanales = () => lista().map((c) => c.id);
export const canalesDeChat = () => lista().filter((c) => c.chat).map((c) => c.id);
export const canalesConectables = () => lista().filter((c) => c.conectable).map((c) => c.id);
export const canalesConComentarios = () => lista().filter((c) => c.comentarios).map((c) => c.id);
export const admite = (id, que) => !!CATALOGO[id]?.[que];

/** La referencia de la persona en la charla: el teléfono, o prefijo + id (ig:123). */
export function refDeContacto(canal, id) {
  const c = CATALOGO[canal];
  if (!c || id == null) return null;
  return c.prefijo ? `${c.prefijo}${id}` : String(id);
}

/** De una referencia (ig:123) al canal y el id; sin prefijo conocido, es un teléfono o un mail. */
export function leerRef(ref) {
  const r = String(ref ?? '');
  const c = lista().find((x) => x.prefijo && r.startsWith(x.prefijo));
  if (c) return { canal: c.id, id: r.slice(c.prefijo.length) };
  return { canal: r.includes('@') ? 'email' : 'whatsapp', id: r };
}

/** Solo pruebas: suma un canal de mentira para probar que alcanza con el catálogo. */
export function _sumarCanal(canal) {
  CATALOGO[canal.id] = { chat: true, conectable: true, comentarios: false, plantillas: false, ventana24h: false, archivos: false, bot: false, tildes: false, prefijo: null, campoContacto: null, ...canal };
  return () => delete CATALOGO[canal.id];
}
