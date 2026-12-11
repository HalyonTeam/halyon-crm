// Casilla de mail (05/10): con Gmail se probaba contra los servidores de la casilla
// que ya estaba guardada (Hostinger) y la clave buena daba "incorrecta".
import { describe, expect, it } from 'vitest';
import { CASILLAS, esOutlookPersonal, servidoresDe, tipoDeMail, tipoGuardado } from './casillas';

const tipo = (nombre: string) => CASILLAS.find((c) => c.nombre === nombre)!;

it('no ofrece Outlook con contraseña ni confunde otros proveedores', () => {
  expect(CASILLAS.some((c) => c.nombre === 'Outlook')).toBe(false);
  for (const mail of ['Uno@Outlook.com ', 'a@hotmail.com.ar', 'a@live.com', 'a@msn.com', 'a@outlook.es']) expect(esOutlookPersonal(mail)).toBe(true);
  for (const mail of ['a@gmail.com', 'a@icloud.com', 'a@empresa.com', 'a@outlook.com.ejemplo.com']) expect(esOutlookPersonal(mail)).toBe(false);
});
const hostinger = { imap: 'imap.hostinger.com', smtp: 'smtp.hostinger.com', smtpPort: 465 };

describe('servidores de la casilla', () => {
  it('Gmail usa los de Gmail aunque hubiera otra casilla cargada', () => {
    expect(servidoresDe(tipo('Gmail'), hostinger)).toEqual({
      imap_host: 'imap.gmail.com', imap_port: 993, smtp_host: 'smtp.gmail.com', smtp_port: 465,
    });
  });

  it('iCloud usa los de Apple, con 587 para mandar', () => {
    expect(servidoresDe(tipo('iCloud'), hostinger)).toEqual({
      imap_host: 'imap.mail.me.com', imap_port: 993, smtp_host: 'smtp.mail.me.com', smtp_port: 587,
    });
  });

  it('"Otra" usa los escritos a mano', () => {
    expect(servidoresDe(tipo('Otra'), { imap: ' mail.negocio.com ', smtp: 'mail.negocio.com', smtpPort: 587 })).toEqual({
      imap_host: 'mail.negocio.com', imap_port: 993, smtp_host: 'mail.negocio.com', smtp_port: 587,
    });
  });
});

describe('proveedor de la casilla', () => {
  it('por el mail', () => {
    expect(tipoDeMail('yo@gmail.com')?.nombre).toBe('Gmail');
    expect(tipoDeMail('yo@icloud.com')?.nombre).toBe('iCloud');
    expect(tipoDeMail('yo@me.com')?.nombre).toBe('iCloud');
    expect(tipoDeMail('yo@negocio.com')).toBeNull();
  });

  it('el de la casilla guardada: por su servidor, si no por el mail, si no "Otra"', () => {
    expect(tipoGuardado({ configured: true, user: 'info@example.com', imap_host: 'imap.hostinger.com' } as never).nombre).toBe('Hostinger');
    expect(tipoGuardado({ configured: false } as never).nombre).toBe('Gmail');
    expect(tipoGuardado({ configured: true, user: 'yo@negocio.com', imap_host: 'mail.negocio.com' } as never).nombre).toBe('Otra');
  });
});
