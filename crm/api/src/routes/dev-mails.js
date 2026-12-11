// Local: ver los mails del sistema sin mandarlos (ON3, Bloque 18 A). Solo con
// EMAIL_MODE=simulado y fuera de producción; si no, 404.
//  GET /dev/mails                    índice: cada plantilla y los últimos mails "mandados"
//  GET /dev/mails/plantilla/:id      la plantilla con sus datos de ejemplo (?texto=1: la versión en texto)
//  GET /dev/mails/enviado/:n         el mail simulado número n (?texto=1: en texto)
//  GET /dev/mails/enviados           lo mismo en JSON (para los recorridos y las pruebas)
import { _mailsSimulados, proveedorDeMail } from '../lib/email.js';
import { ejemploDe, escapar, IDS_PLANTILLAS_MAIL, PLANTILLAS_MAIL } from '../lib/mail-plantillas.js';

export const vistaDeMailsActiva = () => process.env.EMAIL_MODE === 'simulado' && process.env.NODE_ENV !== 'production';

function responder(res, status, cuerpo, tipo = 'text/html; charset=utf-8') {
  // Esta vista muestra HTML de mails: estilos en línea e imágenes publicadas (el resto de la API no deja nada de eso)
  res.setHeader('content-security-policy', "default-src 'none'; img-src * data:; style-src 'unsafe-inline'; frame-ancestors 'none'");
  res.writeHead(status, { 'content-type': tipo });
  res.end(cuerpo);
}

const comoTexto = (t) => `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#fff"><pre style="white-space:pre-wrap;font:14px/1.5 Menlo,monospace;padding:24px;max-width:640px">${escapar(t)}</pre>`;

export function handleVistaMails(req, res, url) {
  if (!vistaDeMailsActiva()) {
    res.writeHead(404);
    return res.end();
  }
  const texto = url.searchParams.get('texto') === '1';
  const ruta = url.pathname.replace(/\/$/, '');
  if (ruta === '/dev/mails/enviados') return responder(res, 200, JSON.stringify({ ok: true, mails: _mailsSimulados }), 'application/json; charset=utf-8');
  let m = ruta.match(/^\/dev\/mails\/plantilla\/([a-z_]+)$/);
  if (m) {
    if (!PLANTILLAS_MAIL[m[1]]) return responder(res, 404, 'No existe esa plantilla');
    const mail = ejemploDe(m[1]);
    return responder(res, 200, texto ? comoTexto(`Asunto: ${mail.subject}\n\n${mail.text}`) : mail.html);
  }
  m = ruta.match(/^\/dev\/mails\/enviado\/(\d+)$/);
  if (m) {
    const mail = _mailsSimulados[Number(m[1])];
    if (!mail) return responder(res, 404, 'No hay un mail con ese número');
    return responder(res, 200, texto || !mail.html ? comoTexto(`De: ${mail.fromNombre ?? ''} <${mail.from ?? ''}>\nPara: ${mail.to}\nAsunto: ${mail.subject}\n\n${mail.text ?? ''}`) : mail.html);
  }
  if (ruta !== '/dev/mails') return responder(res, 404, 'No encontrado');
  const p = proveedorDeMail({ ...process.env, EMAIL_MODE: undefined });
  const fila = (a, b) => `<tr><td style="padding:6px 12px 6px 0">${a}</td><td style="padding:6px 0;color:#676157">${b}</td></tr>`;
  const html = `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Mails del sistema (simulados)</title>
<body style="margin:0;background:#faf7f2;font:15px/1.5 -apple-system,Segoe UI,Roboto,sans-serif;color:#1a1712">
<main style="max-width:760px;margin:0 auto;padding:32px 16px">
<h1 style="font-size:24px;margin:0 0 4px">Mails del sistema</h1>
<p style="margin:0 0 24px;color:#676157">Modo simulado: no sale ningún mail. Proveedor elegido para cuando salgan: <strong>${escapar(p.tipo)}${p.formato ? ` (${escapar(p.formato)})` : ''}</strong>${p.listo ? '' : ` · falta ${escapar(p.falta.join(', '))}`}.</p>
<h2 style="font-size:18px;margin:24px 0 8px">Plantillas (${IDS_PLANTILLAS_MAIL.length})</h2>
<table data-plantillas style="border-collapse:collapse">${IDS_PLANTILLAS_MAIL.map((id) => fila(`<a data-plantilla="${id}" href="/dev/mails/plantilla/${id}">${escapar(PLANTILLAS_MAIL[id].nombre)}</a>`, `<a href="/dev/mails/plantilla/${id}?texto=1">en texto</a> · ${escapar(ejemploDe(id).subject)}`)).join('')}</table>
<h2 style="font-size:18px;margin:24px 0 8px">Últimos mails "mandados" (${_mailsSimulados.length})</h2>
${_mailsSimulados.length ? `<table data-enviados style="border-collapse:collapse">${_mailsSimulados.map((x, i) => ({ x, i })).reverse().map(({ x, i }) => fila(`<a data-enviado="${i}" href="/dev/mails/enviado/${i}">${escapar(x.subject)}</a>`, `a ${escapar(x.to)}${x.plantilla ? ` · ${escapar(x.plantilla)}` : ''} · <a href="/dev/mails/enviado/${i}?texto=1">texto</a>`)).join('')}</table>` : '<p style="color:#676157">Todavía no se mandó ninguno.</p>'}
</main></body></html>`;
  return responder(res, 200, html);
}
