// CV-161 (11/10): la dirección, la web y las redes de la empresa
// (Configuración → Empresa). El agente y Pipo las conocen (la dirección solo
// si el dueño deja que la pasen; si no hay, no la inventan) y las páginas
// públicas las muestran cuando la página no tiene las suyas.

export const REDES = ['instagram', 'facebook', 'tiktok', 'linkedin', 'youtube'];

const BASE = {
  instagram: 'https://instagram.com/',
  facebook: 'https://facebook.com/',
  tiktok: 'https://www.tiktok.com/@',
  linkedin: 'https://www.linkedin.com/in/',
  youtube: 'https://www.youtube.com/@',
};

const NOMBRE = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', linkedin: 'LinkedIn', youtube: 'YouTube' };

const texto = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

/**
 * Lo que se guarda de una red: el usuario sin @ ni el link entero. Si pegan el
 * link (https://instagram.com/lola), queda "lola"; un link de LinkedIn de
 * empresa (/company/…) se guarda entero para no romperlo.
 */
export function usuarioDeRed(red, valor) {
  const v = texto(valor, 200);
  if (!v) return '';
  if (/^https?:\/\//i.test(v)) {
    try {
      const u = new URL(v);
      if (red === 'linkedin' && !u.pathname.startsWith('/in/')) return v;
      const partes = u.pathname.split('/').filter(Boolean);
      const ultimo = partes[partes.length - 1] ?? '';
      return ultimo.replace(/^@/, '').slice(0, 100);
    } catch {
      return '';
    }
  }
  return v.replace(/^@/, '').replace(/\s+/g, '').slice(0, 100);
}

/** El link de una red a partir de lo guardado. */
export function linkDeRed(red, usuario) {
  if (!usuario) return null;
  if (/^https?:\/\//i.test(usuario)) return usuario;
  return `${BASE[red]}${usuario}`;
}

/** La web con https:// adelante (si la escribieron sin). */
export function webConProtocolo(v) {
  const t = texto(v, 200);
  if (!t) return null;
  return /^https?:\/\//i.test(t) ? t : `https://${t}`;
}

/** Los datos de la empresa, con lo de la página de respaldo (dirección e Instagram ya existían ahí). */
export function contactoDelNegocio(w) {
  const n = w?.config?.negocio ?? {};
  const p = w?.config?.pagina ?? {};
  const redes = Object.fromEntries(REDES.map((r) => [r, usuarioDeRed(r, n.redes?.[r]) || (r === 'instagram' ? usuarioDeRed(r, p.instagram) : '') || null]));
  return {
    direccion: texto(n.direccion, 200) ?? texto(p.direccion, 160),
    dar_direccion: n.dar_direccion !== false,
    web: webConProtocolo(n.web),
    redes,
  };
}

/** Las redes con su link, para las páginas públicas (solo las que tiene). */
export function redesPublicas(w) {
  const { redes, web } = contactoDelNegocio(w);
  return {
    web,
    redes: REDES.filter((r) => redes[r]).map((r) => ({ red: r, nombre: NOMBRE[r], usuario: redes[r], link: linkDeRed(r, redes[r]) })),
  };
}

/**
 * Lo que el agente y Pipo saben de cómo encontrar al negocio. Con dirección y
 * permiso, la pueden pasar; sin dirección (o sin permiso), no la inventan.
 */
export function textoDelNegocioParaIA(w, responsable = 'alguien del equipo') {
  const { direccion, dar_direccion: dar, web, redes } = contactoDelNegocio(w);
  const lineas = [];
  if (direccion && dar) lineas.push(`Dirección del negocio (pasala si la piden): ${direccion}.`);
  else if (direccion) lineas.push(`No pases la dirección del negocio: si la piden, decí que ${responsable} se la confirma.`);
  else lineas.push(`No tenemos una dirección para dar: si la piden, no la inventes; decí que ${responsable} se la confirma.`);
  if (web) lineas.push(`Nuestra web: ${web}. Si piden más información de la que tenés acá, pasales la web.`);
  const conRed = REDES.filter((r) => redes[r]);
  if (conRed.length) lineas.push(`Nuestras redes: ${conRed.map((r) => `${NOMBRE[r]} ${linkDeRed(r, redes[r])}`).join(', ')}. Pasalas si las piden o si sirven para ver más trabajos o productos.`);
  return lineas.join('\n');
}
