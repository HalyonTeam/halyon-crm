/**
 * 14/10 (Maxi): el mail como un mail de verdad. Si vino con diseño (HTML), se
 * muestra tal cual con sus imágenes y links, adentro de un cuadro aislado: sin
 * programas (scripts), sin formularios y con los links en otra pestaña. Si vino
 * solo texto, con sus renglones y los links que se pueden tocar.
 */
import { useEffect, useRef, useState } from 'react';
import type { DireccionMail, MailCompleto } from '@/lib/crm-api';
import { cn } from '@/lib/utils';

/** Lo que el mail no puede traer: programas, marcos, formularios ni redirecciones. */
const ETIQUETAS_FUERA = 'script, iframe, frame, frameset, object, embed, applet, form, base, link[rel="import"], meta[http-equiv], noscript, portal';

/** Deja el HTML del mail listo para mostrar (DOMParser no ejecuta nada). */
export function limpiarHtmlDeMail(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll(ETIQUETAS_FUERA).forEach((n) => n.remove());
  doc.querySelectorAll('*').forEach((el) => {
    for (const { name, value } of [...el.attributes]) {
      const n = name.toLowerCase();
      if (n.startsWith('on') || n === 'srcdoc' || n === 'formaction') el.removeAttribute(name);
      else if (['href', 'src', 'action', 'xlink:href', 'background', 'poster'].includes(n) && /^\s*(javascript|vbscript|data:text\/html)/i.test(value)) el.removeAttribute(name);
    }
    if (el.tagName === 'A') {
      el.setAttribute('target', '_blank');
      el.setAttribute('rel', 'noopener noreferrer');
    }
  });
  return doc.documentElement.outerHTML;
}

/** El documento del cuadro: solo imágenes, estilos y fuentes de afuera; nada más se carga. */
function documentoDelMail(html: string): string {
  const cabeza =
    '<meta charset="utf-8">' +
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: http: data: cid:; style-src 'unsafe-inline' https:; font-src https: data:; media-src https:">` +
    '<meta name="referrer" content="no-referrer">' +
    '<base target="_blank">' +
    '<style>html{overflow-y:hidden}body{overflow-x:auto}html,body{margin:0;padding:0;background:#fff;color:#1f1f1f;font:15px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;overflow-wrap:anywhere}' +
    'body{padding:2px}img{max-width:100%;height:auto}table{max-width:100%}a{color:#1a5fd0}pre{white-space:pre-wrap}blockquote{margin:0 0 0 .8em;padding-left:.8em;border-left:2px solid #ddd;color:#555}</style>';
  const limpio = limpiarHtmlDeMail(html);
  return limpio.replace(/<head[^>]*>/i, (h) => `${h}${cabeza}`);
}

/** El mail con diseño, alto según su contenido (crece cuando cargan las imágenes). */
function MailConDiseno({ html }: { html: string }) {
  const marco = useRef<HTMLIFrameElement>(null);
  const [alto, setAlto] = useState(160);
  const [doc] = useState(() => documentoDelMail(html));

  useEffect(() => {
    const f = marco.current;
    if (!f) return;
    let obs: ResizeObserver | null = null;
    const medir = () => {
      const d = f.contentDocument;
      if (!d?.documentElement) return;
      setAlto(Math.max(60, Math.ceil(d.documentElement.scrollHeight)));
    };
    const alCargar = () => {
      medir();
      const d = f.contentDocument;
      if (!d) return;
      d.querySelectorAll('img').forEach((img) => img.addEventListener('load', medir, { once: true }));
      obs?.disconnect();
      obs = new ResizeObserver(medir);
      if (d.body) obs.observe(d.body);
    };
    f.addEventListener('load', alCargar);
    return () => {
      f.removeEventListener('load', alCargar);
      obs?.disconnect();
    };
  }, []);

  return (
    <iframe
      ref={marco}
      title="Contenido del mail"
      // Sin "allow-scripts": nada del mail se ejecuta. "allow-same-origin" solo para medir el alto.
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      srcDoc={doc}
      style={{ height: alto }}
      className="block w-full rounded-lg border-0 bg-white"
      data-mail-diseno
    />
  );
}

const LINK = /(https?:\/\/[^\s<>"')\]]+|www\.[^\s<>"')\]]+|[\w.+-]+@[\w-]+\.[\w.-]+)/gi;

/** Texto con renglones y links que se pueden tocar. */
export function TextoConLinks({ texto, className }: { texto: string; className?: string }) {
  const partes = texto.split(LINK);
  return (
    <div className={cn('text-base leading-6 whitespace-pre-line [overflow-wrap:anywhere]', className)}>
      {partes.map((p, i) => {
        if (i % 2 === 0) return p;
        const esMail = !/^https?:|^www\./i.test(p) && p.includes('@');
        const href = esMail ? `mailto:${p}` : /^www\./i.test(p) ? `https://${p}` : p;
        return (
          <a key={i} href={href} target="_blank" rel="noopener noreferrer" className="text-azul underline decoration-1 underline-offset-2 hover:opacity-80">
            {p}
          </a>
        );
      })}
    </div>
  );
}

/** Los renglones que citan el mail anterior ("> …" y "El … escribió:") quedan plegados. */
function separarCita(texto: string): { propio: string; cita: string } {
  const lineas = texto.replace(/\r\n/g, '\n').split('\n');
  const i = lineas.findIndex((l, n) => /^\s*>/.test(l) || (/^(El|On) .{6,200}(escribió|wrote):\s*$/i.test(l.trim()) && n > 0) || /^-{2,} ?(Mail reenviado|Forwarded message|Mensaje original|Original Message)/i.test(l.trim()));
  if (i <= 0) return { propio: texto.trim(), cita: '' };
  return { propio: lineas.slice(0, i).join('\n').trim(), cita: lineas.slice(i).join('\n').trim() };
}

export function CuerpoDelMail({ mail, resumen }: { mail: MailCompleto | null; resumen: string | null }) {
  const [verCita, setVerCita] = useState(false);
  if (!mail) return <TextoConLinks texto={resumen || ''} />;
  if (mail.html) return <MailConDiseno html={mail.html} />;
  const { propio, cita } = separarCita(mail.texto || resumen || '');
  return (
    <>
      <TextoConLinks texto={propio || '(sin texto)'} />
      {cita && (
        <>
          <button type="button" onClick={() => setVerCita((v) => !v)} className="mt-2 inline-flex h-6 items-center rounded-full bg-caja px-2.5 text-2xs font-medium text-ink-soft hover:text-ink" aria-expanded={verCita}>
            {verCita ? 'Ocultar lo anterior' : '··· Ver lo anterior'}
          </button>
          {verCita && <TextoConLinks texto={cita} className="mt-2 border-s-2 border-line-soft ps-3 text-sm text-ink-soft" />}
        </>
      )}
    </>
  );
}

/** "Ana <ana@x.com>, Beto" para las líneas de Para y CC. */
export function listaDeDirecciones(lista: DireccionMail[]): string {
  return lista.map((d) => (d.name && d.name !== d.address ? `${d.name} <${d.address}>` : d.address)).join(', ');
}
