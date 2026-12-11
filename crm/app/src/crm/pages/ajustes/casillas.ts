import type { ApiEmailImapStatus } from '@/lib/crm-api';
import { MARCA } from '@/lib/marca';

export type TipoCasilla = {
  nombre: string;
  imap: string;
  smtp: string;
  smtpPort: number;
  /** Dominios de mail de este proveedor (para elegirlo solo). */
  dominios?: string[];
  /** Pasos para la "contraseña de aplicación", si el proveedor la pide. */
  pasos?: string[];
  /** Los botones de los pasos, en orden (06/10: uno por paso, para no perderse). */
  links?: { texto: string; href: string }[];
};

// CV-35: pasos cortos y numerados para cada proveedor, con el link directo
export const CASILLAS: TipoCasilla[] = [
  {
    nombre: 'Gmail',
    imap: 'imap.gmail.com',
    smtp: 'smtp.gmail.com',
    smtpPort: 465,
    dominios: ['gmail.com', 'googlemail.com'],
    // 06/10: Maxi probó con la contraseña de siempre y Gmail la rechazó: la de siempre no sirve nunca
    pasos: [
      'Con el primer botón de abajo, abrí "Verificación en dos pasos" en tu cuenta de Google. Si dice "Desactivada", activala (te pide tu celular). Si ya dice "Activada", seguí. Sin esto, Google no deja crear la contraseña del paso 2.',
      `Con el segundo botón, abrí "Contraseñas de aplicaciones". En "Nombre de la app" escribí "${MARCA.nombre}" y tocá Crear.`,
      'Google te muestra una contraseña de 16 letras en 4 grupos. Copiala: no te la vuelve a mostrar (si la perdés, creás otra).',
      'Abajo, en "Tu mail", escribí tu Gmail completo (el de la cuenta donde creaste la contraseña) y en "Contraseña de aplicación" pegá las 16 letras (con o sin espacios, da igual). Tu contraseña de siempre no sirve acá.',
      'Si Google dice que "Contraseñas de aplicaciones" no está disponible, es que la verificación en dos pasos todavía no quedó activada, o que es un mail de trabajo y quien lo administra no lo permite.',
    ],
    links: [
      { texto: '1. Abrir Verificación en dos pasos', href: 'https://myaccount.google.com/signinoptions/twosv' },
      { texto: '2. Abrir Contraseñas de aplicaciones', href: 'https://myaccount.google.com/apppasswords' },
    ],
  },
  {
    nombre: 'iCloud',
    imap: 'imap.mail.me.com',
    smtp: 'smtp.mail.me.com',
    smtpPort: 587,
    dominios: ['icloud.com', 'me.com', 'mac.com'],
    pasos: [
      'Con el botón de abajo, abrí tu cuenta de Apple y entrá con tu Apple ID.',
      'Andá a "Inicio de sesión y seguridad" → "Contraseñas específicas de apps" y tocá el +.',
      `Escribí "${MARCA.nombre}" y tocá Crear. Apple te muestra una contraseña con guiones (como abcd-efgh-ijkl-mnop): copiala y pegala abajo, en "Contraseña de aplicación".`,
      'En "Tu mail de iCloud" va tu dirección que termina en @icloud.com (también sirve @me.com o @mac.com), aunque tu Apple ID sea otro mail. La ves en el iPhone: Ajustes → tu nombre → iCloud → Mail de iCloud.',
      'Si usás un dominio propio con iCloud+ (por ejemplo info@tunegocio.com), ponelo en "Dirección que ven tus clientes": entran solo los mails que llegan a esa dirección (no todos los de tu iCloud) y los que mandes salen con ella.',
    ],
    links: [{ texto: 'Abrir la cuenta de Apple', href: 'https://account.apple.com' }],
  },
  {
    nombre: 'Hostinger',
    imap: 'imap.hostinger.com',
    smtp: 'smtp.hostinger.com',
    smtpPort: 465,
    pasos: [
      'Usá el mail completo de la casilla (por ejemplo, hola@tunegocio.com).',
      'La contraseña es la de esa casilla, no la de tu cuenta de Hostinger. Si no la sabés, cambiala en Hostinger → Correos → la casilla → Cambiar contraseña.',
    ],
    links: [{ texto: 'Abrir Hostinger', href: 'https://hpanel.hostinger.com/emails' }],
  },
  {
    nombre: 'Otra',
    imap: '',
    smtp: '',
    smtpPort: 465,
    pasos: [
      'Pedile a quien te da el mail (tu hosting o el que te armó el sitio) dos datos: el servidor "IMAP" (para recibir) y el "SMTP" (para mandar).',
      'Suelen ser parecidos a mail.tunegocio.com o imap.tunegocio.com y smtp.tunegocio.com.',
      'Escribí abajo el mail completo, la contraseña de la casilla y esos dos servidores.',
    ],
  },
];

/** El proveedor según el mail (gmail.com → Gmail…). */
export const tipoDeMail = (mail: string) => {
  const dominio = mail.trim().toLowerCase().split('@')[1] ?? '';
  return CASILLAS.find((c) => c.dominios?.includes(dominio)) ?? null;
};

/** El proveedor de una casilla ya guardada: por su servidor, por su mail o "Otra". */
export const tipoGuardado = (estado: ApiEmailImapStatus) =>
  CASILLAS.find((c) => c.imap && c.imap === estado.imap_host) ??
  tipoDeMail(estado.user ?? '') ??
  (estado.imap_host ? CASILLAS.find((c) => c.nombre === 'Otra')! : CASILLAS[0]!);

/**
 * Los servidores con los que se prueba y se guarda la casilla. Con un proveedor
 * conocido van siempre los suyos: antes quedaban los de la casilla guardada y una
 * clave de Gmail se probaba contra Hostinger. Los escritos a mano, solo en "Otra".
 */
export function servidoresDe(tipo: TipoCasilla, manual: { imap: string; smtp: string; smtpPort: number }) {
  const otra = tipo.nombre === 'Otra';
  return {
    imap_host: (otra ? manual.imap : tipo.imap).trim(),
    imap_port: 993,
    smtp_host: (otra ? manual.smtp : tipo.smtp).trim(),
    smtp_port: otra ? manual.smtpPort : tipo.smtpPort,
  };
}

/** Outlook personal necesita una conexión de Microsoft que todavía no ofrecemos. */
export const esOutlookPersonal = (mail: string) => /^(outlook|hotmail|live|msn)\.[a-z]{2,}(?:\.[a-z]{2,})?$/.test(mail.trim().toLowerCase().split('@')[1] ?? '');
export const AVISO_OUTLOOK = 'Por ahora no se pueden conectar casillas Outlook, Hotmail o Live. Podés seguir usando ese mail para entrar al CRM y recibir códigos y avisos.';
