// Mails con la marca (ON3, Bloque 18 A). Una plantilla por ocasión, todas con
// el mismo armado: logo y nombre arriba, una tarjeta blanca con el contenido
// y la firma de Halyon Team con el mail de soporte abajo. Cada una sale en
// HTML y en texto plano (los dos se mandan juntos).
//
// El HTML está pensado para los programas de mail, que no son navegadores:
// tablas en vez de cajas, estilos escritos en cada elemento, un ancho máximo
// de 520 px que se achica en el celular, el botón con su versión para Outlook
// (VML) y el logo como imagen publicada con su texto alternativo (Gmail y
// Outlook no muestran imágenes metidas adentro del mail). Probado a ojo en la
// vista de /dev/mails; la prueba de verdad en Gmail, Outlook e iCloud se hace
// con el proveedor real (ver docs/crm-mails-dns.md).
//
// El nombre, el soporte y el logo salen de MARCA (config.js, ON6): nada de la
// marca queda escrito acá.
import { APP_URL, ATRIBUCION, MARCA } from '../config.js';

// 08/10: la paleta de la landing y del CRM (gris, tinta y violeta), sin el papel crema viejo
const FONDO = '#f6f6f8';
const TINTA = '#15121f';
const TINTA_SUAVE = '#5b5868';
const TINTA_TENUE = '#8a8794';
const BORDE = '#e6e5ec';
const VIOLETA = '#7d54fd';
const VIOLETA_SUAVE = '#f1ecff';
// 08/10: el sello de arriba del título (etiqueta de color, con su marca)
const TONOS = {
  bien: { fondo: '#e6f5ec', texto: '#1f7a50', marca: '✓' },
  info: { fondo: VIOLETA_SUAVE, texto: '#5b35d6', marca: '●' },
  neutro: { fondo: '#efeef3', texto: TINTA_SUAVE, marca: '●' },
  alerta: { fondo: '#fdecea', texto: '#b3261e', marca: '!' },
};
const FUENTE = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export const escapar = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Solo links http(s): un dato raro nunca se vuelve un javascript: en el botón. */
const urlSegura = (u) => {
  try {
    const x = new URL(String(u));
    return x.protocol === 'https:' || x.protocol === 'http:' ? x.toString() : null;
  } catch {
    return null;
  }
};

const mayuscula = (t) => (t ? String(t).charAt(0).toUpperCase() + String(t).slice(1) : '');
const pilaDe = (nombre) => String(nombre ?? '').trim().split(/\s+/)[0] || '';
/** "Maxi" → "M"; "Lucía Fernández" → "LF". */
const inicialesDe = (nombre) =>
  String(nombre ?? '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((x) => x.charAt(0).toUpperCase())
    .join('') || '·';
const hola = (nombre) => (pilaDe(nombre) ? `¡Hola, ${pilaDe(nombre)}!` : '¡Hola!');

// ─── Armado común ────────────────────────────────────────────────────────────

/**
 * Arma el mail a partir de su contenido:
 * { asunto, previa, titulo, parrafos: [], codigo?, boton?: { texto, url }, lista?: [], nota?, marca?, recibo?, sello? }
 * `recibo` (08/10, pagos): { total: 'US$ 45', filas: [[etiqueta, valor], …] }, un recuadro tipo comprobante.
 * `sello`: una etiqueta arriba del título ({ texto: 'Pago recibido', tono: 'bien' | 'info' | 'neutro' | 'alerta' }).
 * `incluye`: { titulo, items: [] }, una lista con tildes violetas (lo que tiene el plan).
 * `marca`: para los mails que un negocio le manda a su cliente (el
 * recordatorio de turno): arriba va el nombre del negocio y Halyon queda chico abajo.
 */
export function armar(c) {
  const marcaNegocio = c.marca?.nombre ? c.marca : null;
  const color = marcaNegocio?.color && /^#[0-9a-f]{6}$/i.test(marcaNegocio.color) ? marcaNegocio.color : VIOLETA;
  const recibo = c.recibo && (c.recibo.filas ?? []).length ? c.recibo : null;
  const incluye = c.incluye && (c.incluye.items ?? []).filter(Boolean).length ? { titulo: c.incluye.titulo, items: c.incluye.items.filter(Boolean) } : null;
  const sello = c.sello?.texto ? c.sello : null;
  const boton = c.boton && urlSegura(c.boton.url) ? { texto: c.boton.texto, url: urlSegura(c.boton.url) } : null;
  // CV-77: el link largo a la vista ("copiá este link") es opcional: en el mail
  // del código sobra (el código es el camino principal) y un link largo con
  // claves en el texto visible suma puntos de spam.
  const linkVisible = c.linkVisible !== false;
  const parrafos = (c.parrafos ?? []).filter(Boolean);
  const lista = (c.lista ?? []).filter(Boolean);
  // CV-174: los primeros pasos con su avance ({ titulo, etiqueta, hechos, ayuda, items: [{ titulo, texto }] })
  const pasos = c.pasos && (c.pasos.items ?? []).length ? { hechos: 0, ...c.pasos } : null;

  // CV-173 (11/10, referencia HeyBrisa): el logo centrado arriba, la tarjeta, la etiqueta con su punto,
  // el título grande, el botón grande al medio, el código en una caja ancha y el pie centrado
  const cabecera = marcaNegocio
    ? `<td align="center" style="padding:0 4px 22px;font-family:${FUENTE};font-size:20px;line-height:26px;font-weight:700;color:${TINTA}">${escapar(marcaNegocio.nombre)}</td>`
    : `<td align="center" style="padding:0 4px 22px"><a href="${escapar(MARCA.sitio)}" style="text-decoration:none"><img src="${escapar(MARCA.logoMail)}" width="177" height="24" alt="${escapar(MARCA.nombreCorto)}" style="display:block;margin:0 auto;border:0;width:177px;height:24px;font-family:${FUENTE};font-size:18px;font-weight:700;color:${TINTA}"></a></td>`;
  // 06/10 (Maxi): al pie, los términos, la privacidad y por qué le llega (también suma contra el spam)
  // 08/10 (Maxi): en los mails de pagos no va el "por qué te llega" (porQue: false)
  const porQue = c.porQue === false ? null : c.porQue || `Te llega este mail porque tenés una cuenta en ${MARCA.nombre} o lo pediste desde la app.`;
  const terminos = `${MARCA.sitio}/terminos`;
  const privacidad = `${MARCA.sitio}/privacidad`;
  const tono = TONOS[sello?.tono ?? 'bien'] ?? TONOS.bien;
  // Los botones de Halyon, negros como en la app; los de un negocio, de su color
  const colorBoton = marcaNegocio ? color : TINTA;
  const linea = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px"><tr><td style="border-top:1px solid ${BORDE};font-size:0;line-height:0">&nbsp;</td></tr></table>`;
  const redes = (MARCA.redes ?? []).filter((r) => r && r.url);
  const año = new Date().getFullYear();

  const htmlBoton = 
  boton
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:10px 0 18px"><tr><td align="center">
<!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${escapar(boton.url)}" style="height:52px;v-text-anchor:middle;width:300px" arcsize="24%" stroke="f" fillcolor="${colorBoton}"><w:anchorlock/><center style="color:#ffffff;font-family:Arial,sans-serif;font-size:16px;font-weight:bold">${escapar(boton.texto)}</center></v:roundrect><![endif]-->
<!--[if !mso]><!-- --><a href="${escapar(boton.url)}" target="_blank" style="display:inline-block;background:${colorBoton};color:#ffffff;text-decoration:none;font-family:${FUENTE};font-size:16px;line-height:22px;font-weight:600;padding:15px 32px;border-radius:14px;mso-hide:all">${escapar(boton.texto)}</a><!--<![endif]-->
</td></tr></table>
${linkVisible ? `<p style="margin:0 0 22px;font-family:${FUENTE};font-size:13px;line-height:19px;color:${TINTA_TENUE};text-align:center">¿El botón no anda? Copiá esta dirección en tu navegador:<br><a href="${escapar(boton.url)}" style="color:${VIOLETA};word-break:break-all;font-family:'SF Mono',Menlo,Consolas,'Courier New',monospace;font-size:12px">${escapar(boton.url)}</a></p>` : ''}`
    : ''
;
  const htmlCodigo = 
  c.codigo
    ? `${boton && !c.codigoPrimero ? linea : ''}${c.codigoTitulo ? `<p style="margin:0 0 8px;font-family:${FUENTE};font-size:16px;line-height:22px;font-weight:700;color:${TINTA}">${escapar(c.codigoTitulo)}</p>` : ''}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${FONDO}" style="margin:6px 0 22px;background:${FONDO};border:1px solid ${BORDE};border-radius:14px"><tr><td align="center" style="padding:22px 16px ${c.codigoNota ? 8 : 22}px;font-family:'SF Mono',Menlo,Consolas,'Courier New',monospace;font-size:36px;line-height:42px;font-weight:700;letter-spacing:10px;color:${TINTA}">${escapar(c.codigo)}</td></tr>${c.codigoNota ? `<tr><td align="center" style="padding:0 16px 20px;font-family:${FUENTE};font-size:13px;line-height:18px;color:${TINTA_SUAVE}">${escapar(c.codigoNota)}</td></tr>` : ''}</table>`
    : ''
;

  const html = `<!doctype html>
<html lang="es" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no,date=no,address=no,email=no">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapar(c.asunto)}</title>
<!--[if mso]><style>table,td,p,a,h1{font-family:Arial,sans-serif !important}</style><![endif]-->
</head>
<body style="margin:0;padding:0;width:100%;background:${FONDO};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all">${escapar(c.previa ?? '')}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${FONDO}" style="background:${FONDO}">
<tr><td align="center" style="padding:36px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:540px;width:100%">
<tr>${cabecera}</tr>
<tr><td bgcolor="#ffffff" style="background:#ffffff;border:1px solid ${BORDE};border-radius:20px;padding:40px 36px">
${sello ? `<p style="margin:0 0 10px;font-family:${FUENTE};font-size:12px;line-height:16px;font-weight:700;letter-spacing:1.6px;text-transform:uppercase;color:${tono.texto}"><span style="color:${tono.texto}">&#9679;</span>&nbsp; ${escapar(sello.texto)}</p>` : ''}
<h1 style="margin:0 0 18px;font-family:${FUENTE};font-size:28px;line-height:34px;font-weight:700;letter-spacing:-0.6px;color:${TINTA}">${escapar(c.titulo)}</h1>
${parrafos.map((p) => `<p style="margin:0 0 16px;font-family:${FUENTE};font-size:16px;line-height:25px;color:${TINTA_SUAVE}">${escapar(p)}</p>`).join('\n')}
${lista.length ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 18px">${lista.map((x, i) => `<tr><td style="vertical-align:top;padding:0 14px 12px 0"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="26" height="26" align="center" style="width:26px;height:26px;border:1px solid ${BORDE};border-radius:999px;font-family:${FUENTE};font-size:12px;line-height:26px;font-weight:700;color:${VIOLETA}">${c.listaConPuntos ? '&#9679;' : i + 1}</td></tr></table></td><td style="padding:3px 0 12px;font-family:${FUENTE};font-size:15px;line-height:22px;color:${TINTA}">${escapar(x)}</td></tr>`).join('')}</table>` : ''}
${c.destacado ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${FONDO}" style="margin:4px 0 24px;background:${FONDO};border:1px solid ${BORDE};border-radius:14px"><tr><td style="padding:18px 20px;font-family:${FUENTE};font-size:15px;line-height:23px;color:${TINTA}">${escapar(c.destacado.texto)}${c.destacado.fuerte ? ` <strong>${escapar(c.destacado.fuerte)}</strong>` : ''}</td></tr></table>` : ''}
${pasos ? `<p style="margin:6px 0 14px;font-family:${FUENTE};font-size:17px;line-height:24px;font-weight:700;color:${TINTA}">${escapar(pasos.titulo)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 8px"><tr><td style="font-family:${FUENTE};font-size:14px;line-height:20px;font-weight:600;color:${TINTA}">${escapar(pasos.etiqueta)}</td><td align="right" style="font-family:${FUENTE};font-size:14px;line-height:20px;font-weight:700;color:${VIOLETA}">${pasos.hechos} de ${pasos.items.length}</td></tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${BORDE}" style="background:${BORDE};border-radius:999px;margin:0 0 10px"><tr><td height="8" style="height:8px;font-size:0;line-height:0">${pasos.hechos ? `<table role="presentation" width="${Math.round((pasos.hechos / pasos.items.length) * 100)}%" cellpadding="0" cellspacing="0" border="0" bgcolor="${VIOLETA}" style="background:${VIOLETA};border-radius:999px"><tr><td height="8" style="height:8px;font-size:0;line-height:0">&nbsp;</td></tr></table>` : '&nbsp;'}</td></tr></table>
${pasos.ayuda ? `<p style="margin:0 0 18px;font-family:${FUENTE};font-size:13px;line-height:19px;color:${TINTA_TENUE}">${escapar(pasos.ayuda)}</p>` : ''}
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 14px">${pasos.items.map((x, i) => `<tr><td style="vertical-align:top;padding:0 14px 16px 0"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="30" height="30" align="center" style="width:30px;height:30px;border:1px solid ${BORDE};border-radius:999px;font-family:${FUENTE};font-size:13px;line-height:30px;font-weight:700;color:${VIOLETA}">${i + 1}</td></tr></table></td><td style="padding:4px 0 16px;font-family:${FUENTE};font-size:15px;line-height:22px;color:${TINTA_SUAVE}"><strong style="color:${TINTA}">${escapar(x.titulo)}</strong> — ${escapar(x.texto)}</td></tr>`).join('')}</table>` : ''}
${
  recibo
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${FONDO}" style="margin:4px 0 24px;background:${FONDO};border:1px solid ${BORDE};border-radius:14px">
${recibo.total ? `<tr><td colspan="2" style="padding:18px 20px 14px;border-bottom:1px solid ${BORDE}"><p style="margin:0;font-family:${FUENTE};font-size:12px;line-height:16px;color:${TINTA_SUAVE}">${escapar(recibo.etiqueta ?? 'Total')}</p><p style="margin:4px 0 0;font-family:${FUENTE};font-size:28px;line-height:34px;font-weight:700;letter-spacing:-0.5px;color:${TINTA}">${escapar(recibo.total)}</p></td></tr>` : ''}
${recibo.filas
  .filter((f) => f && f[1])
  .map((f, i) => `<tr><td style="padding:${i === 0 ? 14 : 6}px 8px ${i === recibo.filas.length - 1 ? 16 : 6}px 20px;font-family:${FUENTE};font-size:14px;line-height:20px;color:${TINTA_SUAVE};vertical-align:top">${escapar(f[0])}</td><td align="right" style="padding:${i === 0 ? 14 : 6}px 20px ${i === recibo.filas.length - 1 ? 16 : 6}px 8px;font-family:${FUENTE};font-size:14px;line-height:20px;font-weight:600;color:${TINTA};text-align:right">${escapar(f[1])}</td></tr>`)
  .join('\n')}
</table>`
    : ''
}
${
  incluye
    ? `${incluye.titulo ? `<p style="margin:4px 0 12px;font-family:${FUENTE};font-size:15px;line-height:20px;font-weight:700;color:${TINTA}">${escapar(incluye.titulo)}</p>` : ''}<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 22px">${incluye.items
        .map(
          (x) =>
            `<tr><td style="vertical-align:top;padding:0 12px 10px 0"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="20" height="20" align="center" bgcolor="${VIOLETA_SUAVE}" style="width:20px;height:20px;background:${VIOLETA_SUAVE};border-radius:999px;font-family:${FUENTE};font-size:12px;line-height:20px;font-weight:700;color:${VIOLETA}">✓</td></tr></table></td><td style="padding:0 0 10px;font-family:${FUENTE};font-size:15px;line-height:20px;color:${TINTA}">${escapar(x)}</td></tr>`,
        )
        .join('')}</table>`
    : ''
}
${c.codigoPrimero ? `${htmlCodigo}${htmlBoton}` : `${htmlBoton}${htmlCodigo}`}
${c.nota ? `${linea}<p style="margin:0;font-family:${FUENTE};font-size:14px;line-height:21px;color:${TINTA_SUAVE}">${escapar(c.nota)}</p>` : ''}
${c.firma ? `${linea}<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="vertical-align:top;padding:0 16px 0 0"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>${c.firma.foto && urlSegura(c.firma.foto) ? `<td width="56" height="56" style="width:56px;height:56px"><img src="${escapar(urlSegura(c.firma.foto))}" width="56" height="56" alt="${escapar(c.firma.nombre)}" style="display:block;width:56px;height:56px;border:0;border-radius:999px;font-family:${FUENTE};font-size:12px;color:${TINTA_SUAVE}"></td>` : `<td width="52" height="52" align="center" bgcolor="${VIOLETA_SUAVE}" style="width:52px;height:52px;background:${VIOLETA_SUAVE};border-radius:999px;font-family:${FUENTE};font-size:17px;line-height:52px;font-weight:700;color:${VIOLETA}">${escapar(c.firma.iniciales)}</td>`}</tr></table></td><td style="vertical-align:top;font-family:${FUENTE}"><p style="margin:2px 0 2px;font-size:16px;line-height:22px;font-weight:700;color:${TINTA}">${escapar(c.firma.nombre)}</p><p style="margin:0 0 4px;font-size:14px;line-height:20px;color:${TINTA_SUAVE}">${escapar(c.firma.cargo)}${(c.firma.redes ?? []).filter((r) => urlSegura(r.url)).map((r) => ` &nbsp;·&nbsp; <a href="${escapar(urlSegura(r.url))}" style="color:${VIOLETA};text-decoration:none">${escapar(r.nombre)}</a>`).join('')}</p>${c.firma.mail ? `<p style="margin:0;font-size:14px;line-height:20px;color:${TINTA_SUAVE}">Escribime directo: <a href="mailto:${escapar(c.firma.mail)}" style="color:${VIOLETA};text-decoration:none">${escapar(c.firma.mail)}</a></p>` : ''}</td></tr></table>` : ''}
</td></tr>
<tr><td align="center" style="padding:24px 8px 0;font-family:${FUENTE};font-size:13px;line-height:21px;color:${TINTA_TENUE};text-align:center">
${
  marcaNegocio
    ? `Enviado por ${escapar(marcaNegocio.nombre)} con ${escapar(MARCA.nombre)}.<br>Hecho en Argentina.`
    : `¿Algo no cuadra? <a href="mailto:${escapar(MARCA.soporte)}" style="color:${VIOLETA};text-decoration:none;font-weight:600">Escribinos</a>${MARCA.whatsapp ? ` o <a href="https://wa.me/${escapar(MARCA.whatsapp)}" style="color:${VIOLETA};text-decoration:none;font-weight:600">por WhatsApp</a>` : ''}.<br>
${redes.length ? `${redes.map((r) => `<a href="${escapar(r.url)}" style="color:${TINTA_SUAVE};text-decoration:none">${escapar(r.nombre)}</a>`).join(' &nbsp;·&nbsp; ')}<br>` : ''}<a href="${escapar(terminos)}" style="color:${TINTA_TENUE}">Términos</a> &nbsp;·&nbsp; <a href="${escapar(privacidad)}" style="color:${TINTA_TENUE}">Privacidad</a> &nbsp;·&nbsp; <a href="${escapar(MARCA.ayuda)}" style="color:${TINTA_TENUE}">Ayuda</a><br>
${porQue ? `${escapar(porQue)}<br>` : ''}© ${año} ${escapar(MARCA.nombre)} &nbsp;·&nbsp; <a href="${escapar(MARCA.sitio)}" style="color:${TINTA_TENUE}">${escapar(new URL(MARCA.sitio).hostname)}</a><br>
Desarrollado por <a href="${escapar(ATRIBUCION.url)}" style="color:${TINTA_SUAVE};font-weight:600">${escapar(ATRIBUCION.nombre)}</a> · Hecho en Argentina 🇦🇷`
}
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  const texto = [
    marcaNegocio ? marcaNegocio.nombre : MARCA.nombre,
    '',
    c.titulo,
    '',
    ...parrafos.flatMap((p) => [p, '']),
    ...(lista.length ? [...lista.map((x) => `- ${x}`), ''] : []),
    ...(c.destacado ? [`${c.destacado.texto}${c.destacado.fuerte ? ` ${c.destacado.fuerte}` : ''}`, ''] : []),
    ...(pasos ? [`${pasos.titulo} (${pasos.hechos} de ${pasos.items.length})`, ...pasos.items.map((x, i) => `${i + 1}. ${x.titulo}: ${x.texto}`), ''] : []),
    ...(incluye ? [...(incluye.titulo ? [incluye.titulo] : []), ...incluye.items.map((x) => `- ${x}`), ''] : []),
    ...(recibo ? [...(recibo.total ? [`${recibo.etiqueta ?? 'Total'}: ${recibo.total}`] : []), ...recibo.filas.filter((f) => f && f[1]).map((f) => `${f[0]}: ${f[1]}`), ''] : []),
    ...(c.codigo ? [`${c.codigoTitulo ?? 'Tu código'}: ${c.codigo}`, ...(c.codigoNota ? [c.codigoNota] : []), ''] : []),
    ...(boton ? [`${boton.texto}: ${boton.url}`, ''] : []),
    ...(c.nota ? [c.nota, ''] : []),
    ...(c.firma ? [c.firma.nombre, c.firma.cargo, ...(c.firma.mail ? [`Escribime directo: ${c.firma.mail}`] : []), ''] : []),
    '--',
    marcaNegocio ? `Enviado por ${marcaNegocio.nombre} con ${MARCA.nombre}.` : `${MARCA.nombre} · ${MARCA.sitio}`,
    ...(marcaNegocio ? ['Hecho en Argentina.'] : [`¿Algo no cuadra? Escribinos a ${MARCA.soporte}${MARCA.whatsapp ? ` o por WhatsApp: https://wa.me/${MARCA.whatsapp}` : ''}. Ayuda: ${MARCA.ayuda}`, `Términos: ${terminos} · Privacidad: ${privacidad}`, ...(porQue ? [porQue] : []), `Desarrollado por ${ATRIBUCION.nombre} (${ATRIBUCION.url}) · Hecho en Argentina`]),
  ].join('\n');

  return { subject: c.asunto, html, text: texto };
}

// ─── Una plantilla por ocasión ──────────────────────────────────────────────

const ROL_TEXTO = { owner: 'dueño', admin: 'administración', vendedor: 'ventas', viewer: 'solo lectura' };

/** CV-174: los mails que firma una persona (MARCA_FIRMA_*): con su nombre y las respuestas le llegan a ella. Sin firma, salen del sistema. */
const deMaxi = () => (MARCA.firma.nombre ? { nombre: `${pilaDe(MARCA.firma.nombre)} de ${MARCA.nombre}`, responder: MARCA.firma.mail || null, desde: MARCA.firma.desde || null } : null);

/** La firma de quien escribe (foto, cargo, su mail y sus redes). Sin MARCA_FIRMA_NOMBRE, no va. */
const firmaDeMaxi = () => (!MARCA.firma.nombre ? null : {
  nombre: MARCA.firma.nombre,
  cargo: MARCA.firma.cargo,
  mail: MARCA.firma.mail,
  iniciales: inicialesDe(MARCA.firma.nombre),
  foto: MARCA.firma.foto,
  redes: [
    ['Instagram', MARCA.firma.instagram],
    ['LinkedIn', MARCA.firma.linkedin],
  ].map(([nombre, url]) => ({ nombre, url })),
});

export const PLANTILLAS_MAIL = {
  /** Después de crear la empresa (registro propio). */
  bienvenida: {
    nombre: 'Bienvenida',
    ejemplo: { nombre: 'Lucía Fernández', negocio: 'Estudio Sol', diasPrueba: 14, beta: true, link: `${APP_URL}/crm/hoy` },
    /** CV-174: sale con el nombre de Maxi y las respuestas le llegan a él. */
    remitente: deMaxi,
    armar: (d) =>
      armar({
        // CV-174 (11/10, referencia HeyBrisa): "Tu CRM ya está listo", los primeros pasos con su avance,
        // el botón para entrar y la firma de Maxi (con su mail para responder)
        asunto: `Tu ${MARCA.nombre} de ${d.negocio} ya está listo`,
        // 06/10: en la beta, todo abierto y gratis mientras dure (sin prueba de 14 días)
        previa: d.beta ? 'Estás en la beta: tenés todo abierto y gratis mientras dure. Te dejo los primeros pasos.' : `Tenés ${d.diasPrueba} días con todo. Te dejo los primeros pasos.`,
        sello: { texto: 'Bienvenida', tono: 'info' },
        titulo: `Tu ${MARCA.nombre} ya está listo`,
        parrafos: [
          `${hola(d.nombre).replace('!', '').replace('¡', '')},`,
          `Gracias por sumar a ${d.negocio}. Armamos ${MARCA.nombre} porque los negocios pierden mucho tiempo contestando lo mismo y anotando a mano. Acá el agente atiende tus charlas, Pipo te deja listo lo que necesita tu OK y vos te enfocás en atender.`,
          d.beta
            ? `Entraste en la beta: mientras dure, tenés todo abierto y gratis, sin tarjeta. Cuando termine pasás al plan gratis sin perder nada, y si contratás un plan tenés el beneficio de la beta.`
            : `Arrancás con ${d.diasPrueba} días del plan completo, sin tarjeta. Después seguís gratis con lo básico y no perdés nada de lo que cargues.`,
        ],
        destacado: { texto: 'Queremos que te enfoques en lo que importa:', fuerte: 'atender a tus clientes.' },
        pasos: {
          titulo: 'Por dónde empezar',
          etiqueta: 'Tu puesta a punto',
          hechos: 0,
          ayuda: `Cuatro pasos y ${MARCA.nombre} empieza a trabajar solo.`,
          items: [
            { titulo: 'Conectá tu WhatsApp o Instagram', texto: 'las charlas entran solas y el agente contesta por vos.' },
            { titulo: 'Cargá tus horarios y lo que ofrecés', texto: 'el agente ofrece turnos o reuniones solo dentro de ellos.' },
            { titulo: 'Probá tu agente', texto: 'escribile como si fueras un cliente y ajustá lo que no te guste.' },
            { titulo: 'Sumá a tu equipo', texto: 'cada uno ve lo suyo y vos ves todo.' },
          ],
        },
        boton: { texto: `Abrir ${MARCA.nombre}`, url: d.link },
        linkVisible: false,
        nota: MARCA.firma.nombre ? 'Si tenés cualquier duda, respondé este mail: lo leo yo.' : `Si tenés cualquier duda, escribinos a ${MARCA.soporte}.`,
        firma: firmaDeMaxi(),
        porQue: `Te escribimos porque acabás de crear tu cuenta en ${MARCA.nombre}.`,
      }),
  },

  /**
   * 15/10 (Maxi): al día siguiente del alta, Maxi pregunta cómo le fue. Si
   * todavía no conectó ningún canal, le ofrece una mano con eso (es el paso
   * que más traba). Sale una sola vez (services/seguimiento.js).
   */
  seguimiento: {
    nombre: 'Seguimiento a las 24 h',
    ejemplo: { nombre: 'Lucía Fernández', negocio: 'Estudio Sol', conectado: false, link: `${APP_URL}/crm/ajustes?seccion=canales` },
    remitente: deMaxi,
    armar: (d) =>
      armar({
        asunto: d.conectado ? `¿Cómo te va con ${MARCA.nombre}?` : '¿Te doy una mano con las conexiones?',
        previa: d.conectado ? `Soy ${pilaDe(MARCA.firma.nombre)}. Quería saber cómo te fue el primer día con ${MARCA.nombre}.` : `Soy ${pilaDe(MARCA.firma.nombre)}. Vi que todavía no conectaste tu WhatsApp o Instagram.`,
        sello: { texto: 'Seguimiento', tono: 'info' },
        titulo: d.conectado ? `¿Cómo te va con ${MARCA.nombre}?` : '¿Te doy una mano?',
        parrafos: [
          `${hola(d.nombre).replace('!', '').replace('¡', '')},`,
          `Soy ${pilaDe(MARCA.firma.nombre)}, de ${MARCA.nombre}. Ayer creaste la cuenta de ${d.negocio} y quería saber cómo te fue.`,
          d.conectado
            ? 'Si algo no te cierra, te trabaste en algún paso o te gustaría que funcione distinto, respondé este mail y lo vemos juntos.'
            : 'Vi que todavía no conectaste tu WhatsApp o Instagram. Es el paso que hace que las charlas entren solas y el agente conteste por vos. Si te trabaste en algún paso, respondé este mail y te doy una mano: lo hacemos juntos en unos minutos.',
        ],
        boton: d.conectado ? { texto: `Abrir ${MARCA.nombre}`, url: d.link } : { texto: 'Conectar mi canal', url: d.link },
        linkVisible: false,
        nota: 'Estamos para ayudarte en lo que necesites. Respondé este mail: lo leo yo.',
        firma: firmaDeMaxi(),
        porQue: `Te escribimos porque ayer creaste tu cuenta en ${MARCA.nombre}.`,
      }),
  },

  /**
   * CV-78: el alta quedó pedida (modo beta, REGISTRO_PROPIO=aprobacion). Le
   * dice a la persona que la recibimos y que le avisamos al habilitarla (ahí
   * le llega la bienvenida). Antes salía con la plantilla de avisos del equipo.
   */
  alta_recibida: {
    nombre: 'Alta recibida (beta)',
    ejemplo: { nombre: 'Lucía Fernández', negocio: 'Estudio Sol', diasPrueba: 14, link: `${APP_URL}/login` },
    armar: (d) =>
      armar({
        asunto: `Recibimos el alta de ${d.negocio}`,
        previa: 'Estamos en beta: te avisamos por mail apenas tu cuenta esté lista.',
        sello: { texto: 'Alta recibida', tono: 'info' },
        titulo: `${hola(d.nombre)} Recibimos el alta de ${d.negocio}`,
        parrafos: [
          `Gracias por sumarte a ${MARCA.nombre}. Estamos en beta y habilitamos cada cuenta a mano: te escribimos apenas esté lista (suele ser en el día).`,
          `Tus ${d.diasPrueba} días de prueba arrancan el día que la habilitamos, así no perdés ninguno.`,
        ],
        nota: 'No tenés que hacer nada más. Si tenés alguna duda, respondé este mail.',
      }),
  },

  /** Confirmar el mail del registro: el código de 6 números y el link (ON2). */
  codigo: {
    nombre: 'Código de confirmación',
    ejemplo: { nombre: 'Lucía Fernández', negocio: 'Estudio Sol', codigo: '482913', minutos: 10, link: `${APP_URL}/login?registro=1` },
    armar: (d) =>
      armar({
        asunto: d.adentro ? `${d.codigo} es tu código para confirmar tu mail en ${MARCA.nombre}` : `${d.codigo} es tu código para crear tu cuenta en ${MARCA.nombre}`,
        // CV-108: con la cuenta ya creada, el código se escribe adentro, en el aviso "Confirmá tu mail"
        previa: d.adentro ? `Escribilo en ${MARCA.nombre}, en el aviso "Confirmá tu mail". Vence en ${d.minutos} minutos.` : `Escribilo en la pantalla del registro. Vence en ${d.minutos} minutos.`,
        sello: { texto: d.adentro ? 'Confirmá tu mail' : 'Alta de cuenta', tono: 'info' },
        titulo: `${hola(d.nombre)} Confirmá tu mail`,
        parrafos: [
          d.adentro
            ? `Gracias por crear tu cuenta en ${MARCA.nombre}. Para confirmar que este mail es tuyo, escribí este código adentro, en el aviso "Confirmá tu mail":`
            : `Estás creando tu cuenta en ${MARCA.nombre}. Escribí este código en la pantalla donde te registraste:`,
        ],
        codigo: d.codigo,
        codigoPrimero: true,
        codigoNota: `Vence en ${d.minutos} minutos y sirve una sola vez.`,
        // CV-77: el botón queda como alternativa, sin el link largo a la vista
        boton: d.link ? { texto: 'O seguí desde acá', url: d.link } : null,
        linkVisible: false,
        nota: d.adentro
          ? `El código vence en ${d.minutos} minutos. Si se venció, pedí otro desde el mismo aviso. Si no fuiste vos, ignorá este mail: sin el código nadie puede confirmar tu mail.`
          : `El código vence en ${d.minutos} minutos y el botón sirve una sola vez. Si no fuiste vos, ignorá este mail: sin el código nadie puede usar tu mail.`,
        porQue: `Te llega este mail porque alguien escribió esta dirección para crear una cuenta en ${MARCA.nombre}.`,
      }),
  },

  /** El link para entrar (respaldo: lo normal es entrar con la contraseña). */
  link_entrar: {
    nombre: 'Link para entrar',
    ejemplo: { link: `${APP_URL}/login?mode=signIn&oobCode=EJEMPLO&lang=es` },
    armar: (d) =>
      armar({
        asunto: `Tu link para entrar a ${MARCA.nombre}`,
        previa: 'Tocá el botón y entrás directo.',
        sello: { texto: 'Entrar', tono: 'info' },
        titulo: `Tu link para entrar a ${MARCA.nombre}`,
        parrafos: ['Tocá el botón y entrás directo. Adentro, en Mi cuenta → Seguridad, podés crear una contraseña para no depender del mail.'],
        boton: { texto: `Entrar a ${MARCA.nombre}`, url: d.link },
        nota: 'Sirve una sola vez y por poco tiempo. Si no pediste entrar, ignorá este mail: sin el link nadie puede entrar con tu cuenta.',
      }),
  },

  /**
   * Crear la contraseña (login nuevo): `motivo` 'crear' (es la primera vez, o
   * entraba solo con el link o con Google) u 'olvido' (¿Olvidaste tu
   * contraseña?). El botón entra y pide la contraseña nueva.
   */
  crear_contrasena: {
    nombre: 'Crear o cambiar la contraseña',
    ejemplo: { motivo: 'olvido', link: `${APP_URL}/login?mode=signIn&oobCode=EJEMPLO&contrasena=1&lang=es` },
    armar: (d) =>
      armar({
        asunto: d.motivo === 'olvido' ? `Creá una contraseña nueva para ${MARCA.nombre}` : `Creá tu contraseña de ${MARCA.nombre}`,
        previa: 'Tocá el botón, elegí tu contraseña y listo.',
        sello: { texto: 'Tu contraseña', tono: 'info' },
        titulo: d.motivo === 'olvido' ? 'Creá una contraseña nueva' : 'Creá tu contraseña',
        parrafos: [
          d.motivo === 'olvido' ? 'Nos pediste cambiar tu contraseña. Tocá el botón, elegí una nueva y entrás.' : 'Tocá el botón, elegí tu contraseña y entrás. Desde ahí, entrás siempre con tu mail y tu contraseña.',
          'Tiene que tener 8 caracteres o más. Mejor si es una frase que solo vos sepas.',
        ],
        boton: { texto: d.motivo === 'olvido' ? 'Crear contraseña nueva' : 'Crear mi contraseña', url: d.link },
        nota: 'El botón sirve una sola vez y vence en unas horas. Si no lo pediste, ignorá este mail: tu contraseña sigue igual y sin el botón nadie puede cambiarla.',
      }),
  },

  /** El código de 6 números para entrar desde un dispositivo nuevo (verificación en dos pasos). */
  codigo_entrar: {
    nombre: 'Código para entrar (dos pasos)',
    ejemplo: { codigo: '305174', minutos: 10, dispositivo: 'Chrome en Mac', motivo: 'entrar' },
    armar: (d) =>
      armar({
        asunto: `${d.codigo} es tu código para entrar a ${MARCA.nombre}`,
        previa: `Vence en ${d.minutos} minutos.`,
        sello: { texto: d.motivo === 'prender' ? 'Seguridad' : 'Entrar', tono: 'info' },
        titulo: d.motivo === 'prender' ? 'Tu código para prender la verificación en dos pasos' : 'Tu código para entrar',
        parrafos: [d.motivo === 'prender' ? 'Escribí este código en Mi cuenta → Seguridad para prender la verificación en dos pasos:' : `Escribí este código en la pantalla para entrar${d.dispositivo ? ` desde ${d.dispositivo}` : ''}:`],
        codigo: d.codigo,
        codigoNota: `Vence en ${d.minutos} minutos y sirve una sola vez.`,
        nota: `El código vence en ${d.minutos} minutos. Si no fuiste vos, alguien sabe tu contraseña: cambiala desde "¿Olvidaste tu contraseña?" y no compartas este código con nadie, ni con quien diga ser de ${MARCA.nombreCorto}.`,
      }),
  },

  /**
   * Invitación: `motivo` 'equipo' (lo invitó alguien del equipo), 'alta' (Halyon
   * le armó la empresa) o 'aprobado' (le habilitaron el acceso que pidió).
   */
  invitacion_equipo: {
    nombre: 'Invitación al equipo',
    ejemplo: { motivo: 'equipo', nombre: 'Martín', quien: 'Lucía', empresa: 'Estudio Sol', rol: 'vendedor', email: 'martin@ejemplo.com', link: `${APP_URL}/login` },
    armar: (d) => {
      const rol = ROL_TEXTO[d.rol] ?? null;
      const titulo =
        d.motivo === 'alta' ? `${hola(d.nombre)} ${d.empresa} ya está en ${MARCA.nombre}` : d.motivo === 'aprobado' ? `${hola(d.nombre)} Ya tenés acceso` : `${d.quien || 'Tu equipo'} te invitó a ${d.empresa} en ${MARCA.nombre}`;
      return armar({
        asunto: d.motivo === 'alta' ? `${d.empresa} ya está en ${MARCA.nombre}` : d.motivo === 'aprobado' ? `Ya tenés acceso a ${MARCA.nombre}` : `Te invitaron a ${MARCA.nombre} (${d.empresa})`,
        previa: 'Creá tu contraseña y entrá.',
        sello: { texto: d.motivo === 'alta' ? 'Bienvenida' : d.motivo === 'aprobado' ? 'Acceso habilitado' : 'Invitación', tono: 'info' },
        titulo,
        parrafos: [
          d.motivo === 'equipo' && rol ? `Vas a entrar con el rol de ${rol}.` : d.motivo === 'aprobado' && rol ? `Te habilitaron con el rol de ${rol}.` : null,
          `Tocá el botón, creá tu contraseña y entrás. Después entrás siempre con tu mail (${d.email}) y esa contraseña. Si ese mail es de Google, también podés tocar "Continuar con Google".`,
          d.motivo === 'alta' ? 'La primera vez te guía para dejarlo a punto: tu negocio, horarios, equipo y WhatsApp.' : null,
        ],
        boton: { texto: 'Crear mi contraseña y entrar', url: d.link },
        nota: 'El botón vence en unas horas. Si venció, en la pantalla de entrar tocá "Es la primera vez" y te mandamos otro.',
      });
    },
  },

  /**
   * Recordatorio de turno: lo manda un negocio a su cliente (por la casilla
   * del negocio). Va con el nombre del negocio arriba, no con el de Halyon.
   */
  recordatorio_turno: {
    nombre: 'Recordatorio de turno',
    ejemplo: { nombre: 'Sofía', servicio: 'corte de pelo', cuando: 'martes 14 a las 10:00', empresa: 'Estudio Sol', color: '#b0613f', link: `${APP_URL}/turno/abc123`, pendiente: false, clase: false },
    armar: (d) => {
      // CV-67: a un alumno le habla de su clase y de su lugar, no de un turno
      const que = d.clase ? 'tu clase' : 'tu turno';
      const Que = d.clase ? 'Tu clase' : 'Tu turno';
      return armar({
        marca: { nombre: d.empresa, color: d.color },
        asunto: d.pendiente ? `${Que} en ${d.empresa} está por confirmarse: ${d.cuando}` : `${Que} en ${d.empresa}: ${d.cuando}`,
        previa: `${d.servicio} · ${d.cuando}`,
        sello: { texto: d.pendiente ? 'Por confirmar' : 'Recordatorio', tono: d.pendiente ? 'neutro' : 'info' },
        titulo: d.pendiente ? `${hola(d.nombre)} ${Que} todavía está por confirmarse` : `${hola(d.nombre)} Te recordamos ${que}`,
        parrafos: [`${mayuscula(d.servicio)}, el ${d.cuando}, en ${d.empresa}.`, d.pendiente ? 'Te avisamos apenas quede confirmado.' : 'Si no podés venir, avisanos desde el link así le damos el lugar a otra persona.'],
        boton: { texto: d.clase ? 'Ver o liberar mi lugar' : 'Ver o cancelar mi turno', url: d.link },
      });
    },
  },

  /** La prueba terminó: pasa al plan gratis sin perder nada. */
  fin_prueba: {
    nombre: 'Fin de la prueba',
    ejemplo: { nombre: 'Lucía', plan: 'Negocio', planGratis: 'Gratis', link: `${APP_URL}/crm/ajustes?seccion=cuenta&pestana=plan` },
    armar: (d) =>
      armar({
        asunto: `Tu prueba de ${d.plan} terminó`,
        previa: `Seguís en el plan ${d.planGratis}, con todo lo que cargaste.`,
        sello: { texto: 'Plan gratis', tono: 'neutro' },
        titulo: `${hola(d.nombre)} Tu prueba de ${d.plan} terminó`,
        parrafos: [`Pasaste al plan ${d.planGratis}. Todo lo que cargaste sigue ahí: contactos, charlas, turnos y equipo.`, `Si querés seguir con ${d.plan}, escribinos y lo dejamos andando.`],
        boton: { texto: 'Ver mi plan', url: d.link },
      }),
  },

  /** Plan, pago o prueba por terminar (los avisos de tipo "plan" y del cupo de IA). */
  aviso_plan: {
    nombre: 'Aviso de plan o pago',
    ejemplo: { titulo: 'Tu prueba de Negocio termina mañana', cuerpo: 'Después seguís en el plan gratis, con tus datos intactos. Si querés quedarte con Negocio, escribinos.', link: `${APP_URL}/crm/ajustes?seccion=cuenta&pestana=plan` },
    armar: (d) =>
      armar({
        asunto: d.titulo,
        previa: d.cuerpo ?? '',
        sello: { texto: 'Tu plan', tono: 'info' },
        titulo: d.titulo,
        parrafos: [d.cuerpo],
        boton: d.link ? { texto: 'Ver mi plan', url: d.link } : null,
      }),
  },

  /** CV-159: el dueño pidió borrar la empresa; se borra en 30 días y se puede cancelar. */
  borrado_programado: {
    nombre: 'Borrado de la empresa programado',
    ejemplo: { nombre: 'Lucía Fernández', empresa: 'Estudio Sol', fecha: '10 de noviembre de 2026', dias: 30, link: `${APP_URL}/crm/ajustes?seccion=empresa` },
    armar: (d) =>
      armar({
        asunto: `${d.empresa} se borra el ${d.fecha}`,
        previa: `Tenés ${d.dias} días para arrepentirte.`,
        sello: { texto: 'Borrado programado', tono: 'alerta' },
        titulo: `${hola(d.nombre)} ${d.empresa} se borra el ${d.fecha}`,
        parrafos: [
          `Pediste borrar ${d.empresa} de ${MARCA.nombre}. El ${d.fecha} se borra todo para siempre: contactos, charlas, turnos, archivos y el equipo.`,
          `Hasta ese día podés seguir usándola y, si te arrepentís, lo cancelás desde Configuración → Empresa.`,
        ],
        boton: { texto: 'Cancelar el borrado', url: d.link },
        linkVisible: false,
        nota: 'Si no fuiste vos, entrá ya y cancelalo, y cambiá tu contraseña.',
        porQue: `Te llega porque sos el dueño de ${d.empresa} en ${MARCA.nombre}.`,
      }),
  },

  /** CV-160: el resumen del día, a la hora que eligió la persona (Mi cuenta → Notificaciones). */
  resumen_diario: {
    nombre: 'Resumen del día',
    ejemplo: { nombre: 'Lucía Fernández', empresa: 'Estudio Sol', filas: ['3 charlas esperan tu respuesta.', '1 tarea quedó vencida: Llamar a Martín.', '2 turnos hoy, el primero a las 10:00.'], link: `${APP_URL}/crm/hoy` },
    armar: (d) =>
      armar({
        asunto: `Tu día en ${d.empresa}`,
        previa: (d.filas ?? [])[0] ?? 'Lo que tenés para hoy.',
        sello: { texto: 'Tu día', tono: 'info' },
        titulo: `${hola(d.nombre)} Esto es lo de hoy`,
        parrafos: [`Lo que tenés para hoy en ${d.empresa}:`],
        lista: d.filas ?? [],
        listaConPuntos: true,
        boton: { texto: 'Abrir Hoy', url: d.link },
        linkVisible: false,
        porQue: `Te llega porque prendiste el resumen del día en ${MARCA.nombre} (Mi cuenta → Notificaciones). Lo apagás desde ahí.`,
      }),
  },

  /** CV-160: el resumen de la semana, el día y la hora que eligió la persona. */
  resumen_semanal: {
    nombre: 'Resumen de la semana',
    ejemplo: { nombre: 'Lucía Fernández', empresa: 'Estudio Sol', filas: ['18 charlas nuevas en los últimos 7 días.', '6 oportunidades abiertas y 2 ganadas en el mes.', '4 reuniones agendadas en la semana.'], link: `${APP_URL}/crm/reportes` },
    armar: (d) =>
      armar({
        asunto: `Tu semana en ${d.empresa}`,
        previa: (d.filas ?? [])[0] ?? 'Cómo viene la semana.',
        sello: { texto: 'Tu semana', tono: 'info' },
        titulo: `${hola(d.nombre)} Así viene la semana`,
        parrafos: [`Un resumen de ${d.empresa}:`],
        lista: d.filas ?? [],
        listaConPuntos: true,
        boton: { texto: 'Ver los reportes', url: d.link },
        linkVisible: false,
        porQue: `Te llega porque prendiste el resumen de la semana en ${MARCA.nombre} (Mi cuenta → Notificaciones). Lo apagás desde ahí.`,
      }),
  },

  /** Avisos importantes del CRM (por ejemplo, un WhatsApp que se desconectó). */
  aviso: {
    nombre: 'Aviso importante',
    ejemplo: { titulo: 'WhatsApp Recepción se desconectó', cuerpo: 'Ya no entran ni salen mensajes por ahí. Si fue sin querer, conectala de nuevo en Configuración → Canales.', link: `${APP_URL}/crm/ajustes?seccion=canales`, importante: true },
    armar: (d) =>
      armar({
        asunto: d.importante ? `Importante: ${d.titulo}` : `${MARCA.nombre}: ${d.titulo}`,
        previa: d.cuerpo ?? '',
        sello: { texto: d.importante ? 'Importante' : 'Aviso', tono: d.importante ? 'alerta' : 'info' },
        titulo: d.titulo,
        parrafos: [d.cuerpo],
        boton: d.link ? { texto: `Ver en ${MARCA.nombre}`, url: d.link } : null,
        nota: d.nota ?? `Te llega porque sos parte del equipo de tu empresa en ${MARCA.nombre}.`,
      }),
  },
};

export const IDS_PLANTILLAS_MAIL = Object.keys(PLANTILLAS_MAIL);

/** Arma una plantilla por su id con sus datos. Tira si no existe. */
export function armarMail(id, datos = {}) {
  const p = PLANTILLAS_MAIL[id];
  if (!p) throw new Error(`No existe la plantilla de mail "${id}"`);
  // CV-174: algunas salen con otro nombre y otras respuestas (la bienvenida, de Maxi)
  const r = p.remitente?.();
  return { ...p.armar(datos), ...(r ? { fromName: r.nombre, replyTo: r.responder, ...(r.desde ? { fromEmail: r.desde } : {}) } : {}) };
}

/** La plantilla con sus datos de ejemplo (para la vista de /dev/mails y las pruebas). */
export const ejemploDe = (id) => armarMail(id, PLANTILLAS_MAIL[id].ejemplo);
