/**
 * Texto de la IA con negritas y viñetas, sin HTML (Pipo y el Laboratorio de
 * Pipo). Sale de asistente.tsx (Bloque 16) para usarlo en los dos lados.
 */
// ─── Texto con negritas y viñetas (sin HTML) ─────────────────────────────────

/** CV-59: links de Pipo ([texto](https://…) o una dirección suelta), solo https o de la app. */
// 10/10: "//otro-sitio" no cuenta como pantalla de la app (sería otro sitio)
const LINK = /(\[[^\]]+\]\((?:https:\/\/|\/(?![\/\\]))[^)\s]+\)|https:\/\/[^\s)]+)/g;

function ConLinks({ texto }: { texto: string }) {
  return (
    <>
      {texto.split(LINK).map((p, i) => {
        const md = p.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
        const href = md ? md[2] : /^https:\/\//.test(p) ? p.replace(/[.,;:]+$/, '') : null;
        if (!href) return <span key={i}>{p}</span>;
        const externo = href.startsWith('https://');
        return (
          <a key={i} href={href} {...(externo ? { target: '_blank', rel: 'noopener noreferrer' } : {})} className="font-medium text-violeta underline decoration-violeta/40 underline-offset-2 hover:decoration-violeta" data-link-pipo>
            {md ? md[1] : 'Ver la guía'}
          </a>
        );
      })}
    </>
  );
}

function Negritas({ texto }: { texto: string }) {
  const partes = texto.split(/(\*\*[^*]+\*\*)/g);
  return (
    <>
      {partes.map((p, i) =>
        p.startsWith('**') && p.endsWith('**') ? (
          <strong key={i} className="font-semibold">
            {p.slice(2, -2)}
          </strong>
        ) : (
          <ConLinks key={i} texto={p} />
        ),
      )}
    </>
  );
}

export function TextoIA({ texto }: { texto: string }) {
  const lineas = texto.split('\n');
  const bloques: React.ReactNode[] = [];
  let lista: string[] = [];
  const cerrarLista = () => {
    if (!lista.length) return;
    bloques.push(
      <ul
        key={`l${bloques.length}`}
        className="my-1 flex list-disc flex-col gap-1 ps-5"
      >
        {lista.map((l, i) => (
          <li key={i}>
            <Negritas texto={l} />
          </li>
        ))}
      </ul>,
    );
    lista = [];
  };
  for (const l of lineas) {
    const m = /^\s*(?:[-•*]|\d+\.)\s+(.*)$/.exec(l);
    if (m) {
      lista.push(m[1]!);
      continue;
    }
    cerrarLista();
    if (l.trim())
      bloques.push(
        <p key={`p${bloques.length}`}>
          <Negritas texto={l.trim()} />
        </p>,
      );
  }
  cerrarLista();
  return <div className="flex flex-col gap-1.5">{bloques}</div>;
}
