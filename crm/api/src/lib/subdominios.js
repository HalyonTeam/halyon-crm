// Subdominios que se guarda quien opera la instalación (la app, la API, el mail…)
// y que no pueden ser la dirección propia de un negocio (negocio.tudominio.com).
// La misma lista está en la app (crm/app/src/lib/pagina-propia.ts):
// test-base/subdominios.test.mjs revisa que coincidan. Al sumar uno, va en las dos.
export const SUBDOMINIOS_RESERVADOS = [
  'www', 'crm', 'api', 'panel', 'preview', 'wolf', 'app', 'admin', 'mail',
  'prueba', 'api-prueba', 'n8n', 'evolution', 'dokploy', 'status', 'ayuda', 'soporte',
  'docs', 'blog', 'login', 'auth', 'webmail', 'smtp', 'imap', 'cdn', 'static',
];

const reservados = new Set(SUBDOMINIOS_RESERVADOS);
/** ¿Ese nombre es de Halyon (no puede ser la dirección de un negocio)? */
export const esSubdominioReservado = (s) => reservados.has(String(s ?? '').toLowerCase());
