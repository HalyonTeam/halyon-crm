/**
 * Página pública de un producto (V1, Bloque 11): /producto/<token>. Es lo que
 * abre el cliente cuando le mandan el link desde el chat: foto, precio,
 * descripción, si hay stock y un botón para consultar por WhatsApp. Sin login.
 */
import { useEffect, useState } from 'react';
import { MessageCircle } from '@/components/iconos';
import { useParams } from 'react-router-dom';
import { productoPublicoApi, type ProductoPublico } from '@/lib/crm-api';
import { colores } from '@/lib/color-marca';
import { Skeleton } from '@/components/ui/skeleton';
import { HalyonFirma } from '@/components/brand';
import { usarIconoDelNegocio } from '@/lib/icono-del-negocio';

function precio(p: ProductoPublico) {
  if (p.precio === null || p.precio <= 0) return 'Precio a consultar';
  const n = p.precio.toLocaleString('es-AR', { maximumFractionDigits: 2 });
  // CV-162: en pesos argentinos "$"; en las demás, el código
  return !p.moneda || p.moneda === 'ARS' ? `$\u00a0${n}` : `${p.moneda}\u00a0${n}`;
}

export function ProductoPublicoPage() {
  const { token = '' } = useParams();
  const [p, setP] = useState<ProductoPublico | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    productoPublicoApi(token, new URLSearchParams(window.location.search).get('e'))
      .then((x) => {
        setP(x);
        document.title = `${x.nombre} · ${x.empresa.nombre}`;
        usarIconoDelNegocio(x.empresa.logo);
      })
      .catch((e) => setError((e as Error).message));
  }, [token]);
  const marca = colores(p?.empresa.color ?? null);
  const consulta = p?.empresa.whatsapp ? `https://wa.me/${p.empresa.whatsapp}?text=${encodeURIComponent(`Hola! Te consulto por ${p.nombre}`)}` : null;

  return (
    <div className="min-h-dvh bg-paper">
      <div className="mx-auto flex max-w-[520px] flex-col px-5 pt-8 pb-10">
        {error ? (
          <div className="rounded-2xl border border-line-soft bg-sheet p-6 text-center">
            <p className="text-lg font-semibold">Este producto ya no está disponible</p>
            <p className="mt-2 text-2sm text-ink-soft">{error}</p>
          </div>
        ) : !p ? (
          <Skeleton className="h-96 w-full rounded-2xl" />
        ) : (
          <article className="overflow-hidden rounded-2xl border border-line-soft bg-sheet" data-producto-publico>
            <header className="flex items-center gap-3 border-b border-line-soft px-5 py-3">
              {p.empresa.logo ? (
                <img src={p.empresa.logo} alt="" className="size-9 rounded-lg border border-line-soft object-contain" />
              ) : (
                <span className="flex size-9 items-center justify-center rounded-lg text-base font-semibold" style={{ background: marca.fondo, color: marca.texto }}>
                  {p.empresa.nombre.charAt(0)}
                </span>
              )}
              <span className="text-base font-semibold">{p.empresa.nombre}</span>
            </header>
            {p.foto && <img src={p.foto} alt={p.nombre} className="aspect-square w-full bg-paper-2 object-cover" />}
            <div className="flex flex-col gap-3 px-5 py-5">
              <h1 className="text-2xl leading-tight font-semibold tracking-[-0.02em]">{p.nombre}</h1>
              <p className="text-xl font-semibold tabular-nums">{precio(p)}</p>
              {p.hay_stock === false && <p className="text-2sm font-medium text-ambar">Por ahora no hay disponibles: consultá y te avisamos.</p>}
              {p.descripcion && <p className="text-base leading-relaxed whitespace-pre-wrap text-ink-soft">{p.descripcion}</p>}
              {consulta && (
                <a href={consulta} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex h-12 items-center justify-center gap-2 rounded-xl text-base font-semibold text-white" style={{ background: p.empresa.color ?? '#1a1712' }}>
                  <MessageCircle className="size-5" /> Consultar por WhatsApp
                </a>
              )}
            </div>
          </article>
        )}
        <HalyonFirma className="mt-8 text-center" />
      </div>
    </div>
  );
}
