// Solo local (ZERNIO_MODE=simulado): hace de "ventana oficial de Meta" para
// probar el alta de canales de punta a punta sin Zernio ni Meta. Conecta una
// cuenta de mentira al perfil y vuelve al CRM. En producción no existe: el
// modo simulado está prohibido ahí y esta ruta responde 404.
import { APP_URL } from '../config.js';
import { _conectarSimulada, zernioConfig } from '../lib/zernio.js';

const RED = { whatsapp: 'WhatsApp', instagram: 'Instagram', facebook: 'Facebook' };
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Solo se vuelve al CRM (nada de redirigir a cualquier lado). */
function volverA(redirect) {
  try {
    const u = new URL(redirect);
    return u.origin === new URL(APP_URL).origin ? u : null;
  } catch {
    return null;
  }
}

export async function handleConectarSimulado(req, res, url) {
  if (!zernioConfig.simulado) {
    res.writeHead(404);
    return res.end();
  }
  const plataforma = url.searchParams.get('plataforma');
  const perfil = url.searchParams.get('profileId');
  const vuelta = volverA(url.searchParams.get('redirect_url') || '');
  if (!RED[plataforma] || !perfil || !vuelta) {
    res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
    return res.end('Faltan datos para la conexión simulada.');
  }
  if (req.method === 'POST') {
    const cuerpo = await new Promise((r) => {
      let b = '';
      req.on('data', (c) => (b += c));
      req.on('end', () => r(new URLSearchParams(b)));
    });
    if (cuerpo.get('resultado') === 'conectar') {
      const c = _conectarSimulada({ plataforma, perfilId: perfil });
      vuelta.searchParams.set('connected', plataforma);
      vuelta.searchParams.set('accountId', c._id);
    } else {
      vuelta.searchParams.set('error', 'cancelado');
    }
    res.writeHead(302, { location: vuelta.toString() });
    return res.end();
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Conexión simulada · ${esc(RED[plataforma])}</title>
<style>body{font-family:system-ui,sans-serif;background:#f4f2ee;color:#1d1b18;display:grid;place-items:center;min-height:100dvh;margin:0;padding:16px}
main{background:#fff;border-radius:16px;padding:28px;max-width:420px;box-shadow:0 1px 3px #0002}
h1{font-size:20px;margin:0 0 8px}p{color:#5c5850;font-size:15px;line-height:1.5}
.aviso{background:#fff4dc;color:#7a5200;border-radius:8px;padding:8px 12px;font-size:13px}
button{font:inherit;border-radius:10px;padding:10px 16px;border:1px solid #ccc;background:#fff;cursor:pointer;margin:4px 8px 0 0}
button.si{background:#1d1b18;color:#fff;border-color:#1d1b18}</style></head>
<body><main><p class="aviso">Entorno local: acá iría la ventana oficial de Meta. No se conecta nada de verdad.</p>
<h1>Conectar ${esc(RED[plataforma])}</h1>
<p>Elegí qué pasa, como si la persona hubiera entrado con su Facebook.</p>
<form method="post"><button class="si" name="resultado" value="conectar">Conectar la cuenta de prueba</button><button name="resultado" value="cancelar">Cancelar (como si fallara)</button></form>
</main></body></html>`);
}
