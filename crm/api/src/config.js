// ─── Configuración ────────────────────────────────────────────────────────────
// Sin dominios fijos: todo sale de variables de entorno (ver .env.example).

export const PORT = Number(process.env.PORT || 3000);
export const PRODUCCION = process.env.NODE_ENV === 'production';

/** Dirección de la app (para links en mails y vueltas de Google/Meta). */
export const APP_URL = (process.env.APP_URL || process.env.ADMIN_URL || 'http://localhost:5173').replace(/\/$/, '');

/**
 * Dónde viven las páginas públicas de los negocios (reservar, turno, tarjeta,
 * gift card, producto, propiedad). Hoy es la misma dirección de la app; con
 * el cambio de dominio (ON6) puede ser otra sin tocar el código.
 */
export const PAGINAS_URL = (process.env.PAGINAS_URL || APP_URL).replace(/\/$/, '');

/** Dirección pública de esta API (para webhooks y callbacks). */
export const API_PUBLIC_URL = (process.env.API_PUBLIC_URL || `http://localhost:${PORT}`).replace(/\/$/, '');

/** Orígenes que pueden llamar a la API desde el navegador (coma-separados). */
export const CORS_ALLOWED_ORIGINS = (process.env.CORS_ORIGIN || APP_URL)
  .split(',')
  .map((s) => s.trim().replace(/\/$/, ''))
  .filter(Boolean);

/** Empresa de Halyon (a la que entran los leads de la landing). */
export const WORKSPACE_ID = process.env.WORKSPACE_ID || '00000000-0000-0000-0000-000000000001';

/** Super Admin: el usuario de Firebase de Maxi. Sin esto ni SUPER_ADMIN_EMAILS, /api/super/* responde 503. */
export const SUPER_ADMIN_UID = process.env.SUPER_ADMIN_UID || '';

/** Dominios de los ejemplos de la documentación: nunca dan el Super Admin (alguien podría registrarlos). */
const DOMINIOS_DE_EJEMPLO = /@(tudominio\.com|ejemplo\.com|example\.(com|org|net))$/;

/** Super Admin también por mail verificado (separados por comas), entre por Google o por otro medio. */
export const SUPER_ADMIN_EMAILS = (process.env.SUPER_ADMIN_EMAILS || '')
  .split(',')
  .map((s) => s.trim().toLowerCase())
  .filter((m) => {
    if (!m) return false;
    if (!DOMINIOS_DE_EJEMPLO.test(m)) return true;
    console.warn(`[config] SUPER_ADMIN_EMAILS: se ignora ${m} (es el mail de ejemplo; poné el tuyo)`);
    return false;
  });

/** ¿Es el Super Admin? Por uid o por mail verificado. u: el token decodificado (uid, email, email_verified). */
export function esSuperAdmin(u) {
  if (!u) return false;
  if (SUPER_ADMIN_UID && u.uid === SUPER_ADMIN_UID) return true;
  const mail = String(u.email || '').toLowerCase();
  return u.email_verified === true && !!mail && SUPER_ADMIN_EMAILS.includes(mail);
}

/** ¿Es un origen de la app permitido? En desarrollo también localhost. */
export function origenPermitido(origin) {
  if (!origin) return false;
  const o = String(origin).replace(/\/$/, '');
  if (CORS_ALLOWED_ORIGINS.includes(o)) return true;
  if (!PRODUCCION) {
    try {
      const h = new URL(o).hostname;
      return h === 'localhost' || h === '127.0.0.1';
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Dominio de las direcciones propias de las páginas (negocio.tudominio.com,
 * con PAGINAS_PROPIAS=si). Sin configurar, el de la app: así nunca se confía
 * en un dominio ajeno (CORS de origenDePagina).
 */
export const DOMINIO_PAGINAS = (process.env.DOMINIO_PAGINAS || new URL(APP_URL).hostname).toLowerCase();

/** ¿Es la dirección propia de un negocio? (https://negocio.tudominio.com) */
export function origenDePagina(origin) {
  try {
    const u = new URL(String(origin || ''));
    if (u.protocol !== 'https:' || u.port) return false;
    const partes = u.hostname.toLowerCase().split('.');
    return partes.length === DOMINIO_PAGINAS.split('.').length + 1 && partes.slice(1).join('.') === DOMINIO_PAGINAS && /^[a-z0-9-]{1,63}$/.test(partes[0]);
  } catch {
    return false;
  }
}

/** A dónde volver después de conectar Google o Meta. */
export function urlDeVuelta(origen) {
  return origen && origenPermitido(origen) ? String(origen).replace(/\/$/, '') : APP_URL;
}

// ─── Marca (ON6) ─────────────────────────────────────────────────────────────
// El nombre comercial del producto, quién lo hace y cómo se lo contacta, en un
// solo lugar. Maxi todavía está eligiendo el nombre final: se cambia con las
// variables, sin tocar el código. Los mismos valores están en la app
// (crm/app/src/lib/marca.ts, con VITE_MARCA_*); test-base/marca.test.mjs
// revisa que el nombre no quede escrito en el resto de la API.

const limpio = (v, porDefecto) => (typeof v === 'string' && v.trim() ? v.trim() : porDefecto);

/**
 * La atribución del pie de los mails («Desarrollado por Halyon Team · Hecho en
 * Argentina»). Es fija: la licencia (AGPL-3.0 con atribución, sección 7(b)) pide
 * que quede visible en toda instalación. No sale de las variables de la marca.
 */
export const ATRIBUCION = Object.freeze({ nombre: 'Halyon Team', url: 'https://halyon.team' });

export const MARCA = Object.freeze({
  /** Nombre comercial del producto: "Halyon" a secas (decisión de Maxi, 03/10). */
  nombre: limpio(process.env.MARCA_NOMBRE, 'Halyon'),
  /** Nombre corto (ícono del celular, firmas cortas): "Halyon". */
  nombreCorto: limpio(process.env.MARCA_NOMBRE_CORTO, 'Halyon'),
  /** La empresa que opera esta instalación (firma de los mails, calendario). No es la atribución del pie. Sin variable: el nombre del producto. */
  empresa: limpio(process.env.MARCA_EMPRESA, limpio(process.env.MARCA_NOMBRE, 'Halyon')),
  /** La web de la empresa (el link de la firma). Sin variable: la propia instalación. */
  urlEmpresa: limpio(process.env.MARCA_URL_EMPRESA, APP_URL).replace(/\/$/, ''),
  /** El sitio del producto (el pie de los mails). Por defecto, la app. */
  sitio: limpio(process.env.MARCA_SITIO, APP_URL).replace(/\/$/, ''),
  /**
   * CV-59: el sitio de la documentación de esta instalación (las guías de crm/ayuda publicadas).
   * Vacío: no hay links a la guía; Pipo igual explica con las guías que trae adentro.
   */
  ayuda: limpio(process.env.MARCA_AYUDA, '').replace(/\/$/, ''),
  /** Mail de soporte: el que se muestra a los clientes y al que responden los mails. */
  soporte: limpio(process.env.MARCA_SOPORTE, 'soporte@example.com').toLowerCase(),
  /** Dominio para los identificadores internos (calendario .ics, mensajes): el de la empresa. */
  get dominio() {
    try {
      return new URL(this.urlEmpresa).hostname;
    } catch {
      return 'localhost';
    }
  },
  /** Logo de los mails (una imagen publicada; los clientes de mail no aceptan imágenes adentro del mail). */
  logoMail: limpio(process.env.MARCA_LOGO_MAIL, `${APP_URL}/brand/halyon-letras-mail.png`),
  /** CV-174: quién firma la bienvenida (y a quién le llegan las respuestas). */
  firma: Object.freeze({
    /** El nombre de quien firma. Vacío: los mails salen sin firma personal y no se manda el seguimiento de las 24 h. */
    nombre: [limpio(process.env.MARCA_FIRMA_NOMBRE, ''), limpio(process.env.MARCA_FIRMA_APELLIDO, '')].filter(Boolean).join(' '),
    cargo: limpio(process.env.MARCA_FIRMA_CARGO, `Fundador de ${limpio(process.env.MARCA_NOMBRE, 'Halyon')}`),
    mail: limpio(process.env.MARCA_FIRMA_MAIL, '').toLowerCase(),
    /** La foto (un link a un JPG; sin foto van las iniciales). */
    foto: limpio(process.env.MARCA_FIRMA_FOTO, ''),
    /** Su Instagram y su LinkedIn personales (el link entero; si no están, no van). */
    instagram: limpio(process.env.MARCA_FIRMA_INSTAGRAM, ''),
    linkedin: limpio(process.env.MARCA_FIRMA_LINKEDIN, ''),
    /**
     * Desde qué dirección sale la bienvenida (por ejemplo hola@tudominio.com).
     * Vacío: sale desde la del sistema, con "responder a" su mail. Solo se
     * prende cuando ese dominio está verificado en el proveedor de mails.
     */
    desde: limpio(process.env.MARCA_FIRMA_DESDE, '').toLowerCase(),
  }),
  /** CV-173: el WhatsApp para el pie de los mails ("o por WhatsApp"), sin + ni espacios. Vacío: no va. */
  whatsapp: limpio(process.env.MARCA_WHATSAPP, '').replace(/\D/g, ''),
  /**
   * CV-173: las redes de Halyon para el pie de los mails (solo las cargadas):
   * MARCA_INSTAGRAM, MARCA_YOUTUBE, MARCA_LINKEDIN, MARCA_FACEBOOK, MARCA_TIKTOK (el link entero).
   */
  redes: [
    ['Instagram', process.env.MARCA_INSTAGRAM],
    ['YouTube', process.env.MARCA_YOUTUBE],
    ['LinkedIn', process.env.MARCA_LINKEDIN],
    ['Facebook', process.env.MARCA_FACEBOOK],
    ['TikTok', process.env.MARCA_TIKTOK],
  ]
    .filter(([, url]) => typeof url === 'string' && /^https:\/\//.test(url.trim()))
    .map(([nombre, url]) => ({ nombre, url: url.trim() })),
  /** Color de acento de los mails (el violeta de la app). */
  color: limpio(process.env.MARCA_COLOR, '#6843e6'),
});

/** Todos los dominios y direcciones del producto, juntos (para revisar la configuración). */
export const DIRECCIONES = Object.freeze({
  app: APP_URL,
  api: API_PUBLIC_URL,
  paginas: PAGINAS_URL,
  dominioPaginasPropias: DOMINIO_PAGINAS,
  get remitenteMails() {
    return process.env.EMAIL_REMITENTE || process.env.INFO_EMAIL_USER || null;
  },
});
