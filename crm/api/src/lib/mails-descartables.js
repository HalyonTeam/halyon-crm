// Mails descartables (ON2, Bloque 18 A): servicios que dan una casilla que
// dura minutos, típicos de quien se registra en masa o para abusar de la
// prueba gratis. El registro propio no los acepta.
//
// La lista vive acá, en el código, y se actualiza sumando dominios (en orden
// alfabético, en minúsculas). Para sumar uno sin publicar código:
// MAILS_DESCARTABLES_EXTRA=dominio1.com,dominio2.net en las variables de la API.
// Se revisa el dominio y sus "padres": sub.mailinator.com también cuenta.
// Fuente de partida: las listas públicas de dominios descartables más usadas
// (disposable-email-domains), recortada a los servicios más conocidos.
export const DOMINIOS_DESCARTABLES = [
  '0-mail.com', '10minmail.com', '10minutemail.co.uk', '10minutemail.com', '10minutemail.net', '123-m.com',
  '20minutemail.com', '20minutemail.it', '33mail.com', '6paq.com', '7tags.com', 'anonaddy.me', 'anonbox.net',
  'armyspy.com', 'binkmail.com', 'bobmail.info', 'burnermail.io', 'byom.de', 'chacuo.net', 'cool.fr.nf',
  'courriel.fr.nf', 'cuvox.de', 'dayrep.com', 'deadaddress.com', 'discard.email', 'discardmail.com',
  'discardmail.de', 'dispostable.com', 'dodgit.com', 'dropmail.me', 'e4ward.com', 'easytrashmail.com',
  'einrot.com', 'email-fake.com', 'emailfake.com', 'emailondeck.com', 'emailtemporanea.com',
  'emailtemporanea.net', 'emailtemporario.com.br', 'emltmp.com', 'fakeinbox.com', 'fakemail.net',
  'fakemailgenerator.com', 'fastacura.com', 'fleckens.hu', 'getairmail.com', 'getnada.com', 'grr.la',
  'guerrillamail.biz', 'guerrillamail.com', 'guerrillamail.de', 'guerrillamail.info', 'guerrillamail.net',
  'guerrillamail.org', 'guerrillamailblock.com', 'gustr.com', 'harakirimail.com', 'hmamail.com',
  'inboxbear.com', 'inboxkitten.com', 'incognitomail.org', 'jetable.com', 'jetable.fr.nf', 'jetable.net',
  'jetable.org', 'jourrapide.com', 'kasmail.com', 'killmail.com', 'kurzepost.de', 'lroid.com', 'mail-temp.com',
  'mail.tm', 'mail7.io', 'mailcatch.com', 'maildrop.cc', 'mailexpire.com', 'mailforspam.com', 'mailinator.com',
  'mailinator.net', 'mailinator.org', 'mailinator2.com', 'mailmetrash.com', 'mailnesia.com', 'mailnull.com',
  'mailpoof.com', 'mailsac.com', 'mailtemp.info', 'mailtothis.com', 'meltmail.com', 'mintemail.com',
  'moakt.com', 'mohmal.com', 'monumentmail.com', 'mt2015.com', 'mvrht.com', 'my10minutemail.com',
  'mytemp.email', 'mytrashmail.com', 'nada.email', 'no-spam.ws', 'nomail.xl.cx', 'nospam.ze.tc', 'nwytg.net',
  'objectmail.com', 'one-time.email', 'onewaymail.com', 'owlymail.com', 'pokemail.net', 'proxymail.eu',
  'rcpt.at', 'rhyta.com', 'rmqkr.net', 'sharklasers.com', 'shieldemail.com', 'slopsbox.com', 'smashmail.de',
  'snapmail.cc', 'sofimail.com', 'spam4.me', 'spamavert.com', 'spambog.com', 'spambox.us', 'spamdecoy.net',
  'spamex.com', 'spamfree24.org', 'spamgourmet.com', 'spamherelots.com', 'spamhole.com', 'spaml.com',
  'spammotel.com', 'spamspot.com', 'spamthisplease.com', 'superrito.com', 'teleworm.us', 'temp-mail.io',
  'temp-mail.org', 'temp-mail.ru', 'tempail.com', 'tempemail.co', 'tempemail.net', 'tempinbox.com',
  'tempmail.com', 'tempmail.de', 'tempmail.dev', 'tempmail.net', 'tempmail.plus', 'tempmailaddress.com',
  'tempmailer.com', 'tempmailo.com', 'temporary-mail.net', 'temporarymail.com', 'tempr.email', 'tempsky.com',
  'thankyou2010.com', 'throwam.com', 'throwawaymail.com', 'tmail.ws', 'tmailinator.com', 'tmpmail.net',
  'tmpmail.org', 'trash-mail.com', 'trash-mail.de', 'trash2009.com', 'trashmail.at', 'trashmail.com',
  'trashmail.de', 'trashmail.io', 'trashmail.me', 'trashmail.net', 'trashmail.ws', 'trashmailer.com',
  'trbvm.com', 'wegwerfmail.de', 'wegwerfmail.net', 'wegwerfmail.org', 'yopmail.com', 'yopmail.fr',
  'yopmail.net', 'zetmail.com', 'zoemail.org',
];

let extraCache = null;
let extraLeido = null;

function conjunto(env = process.env) {
  const extra = String(env.MAILS_DESCARTABLES_EXTRA ?? '');
  if (extraCache && extraLeido === extra) return extraCache;
  extraLeido = extra;
  extraCache = new Set([
    ...DOMINIOS_DESCARTABLES,
    ...extra
      .split(',')
      .map((d) => d.trim().toLowerCase())
      .filter(Boolean),
  ]);
  return extraCache;
}

/** El dominio de un mail, en minúsculas (o null si no parece un mail). */
export function dominioDe(email) {
  const m = String(email ?? '').trim().toLowerCase().match(/@([a-z0-9.-]+\.[a-z]{2,})$/);
  return m ? m[1].replace(/\.$/, '') : null;
}

/** ¿Es de un servicio de mails descartables? (también sus subdominios) */
export function esMailDescartable(email, env = process.env) {
  const dominio = dominioDe(email);
  if (!dominio) return false;
  const lista = conjunto(env);
  const partes = dominio.split('.');
  for (let i = 0; i < partes.length - 1; i++) if (lista.has(partes.slice(i).join('.'))) return true;
  return false;
}

export const MAIL_DESCARTABLE = 'Ese mail es de un servicio de casillas temporales. Registrate con el mail que usás todos los días (el de tu negocio, Gmail, Outlook…).';
