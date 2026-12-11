import { useEffect, useState } from 'react';
import { sufijoDelPeriodo } from '@/crm/lib/precio-propiedad';
import { Check } from '@/components/iconos';
import { useParams } from 'react-router-dom';
import { publicProjectApi, type ProyectoPublico } from '@/lib/crm-api';
import { diaLargo, hace, monto } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { HalyonFirma } from '@/components/brand';
import { colores } from '@/lib/color-marca';
import { usarIconoDelNegocio } from '@/lib/icono-del-negocio';

/**
 * Página pública del proyecto (/p/:token): el cliente ve en qué etapa está su
 * proyecto, qué falta y la fecha de entrega. Sin login y sin datos internos.
 */
export function SharedProjectPage() {
  const { token } = useParams<{ token: string }>();
  const [d, setD] = useState<ProyectoPublico | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    publicProjectApi
      .get(token, new URLSearchParams(window.location.search).get('e'))
      .then((r) => {
        setD(r);
        document.title = `${r.project.name} · ${r.workspace.nombre}`;
        usarIconoDelNegocio(r.workspace.logo_url);
      })
      .catch(() =>
        setError(
          'Este link no está activo. Pedile uno nuevo a quien te lo mandó.',
        ),
      );
  }, [token]);

  if (error) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-paper px-6 text-center">
        <p className="max-w-sm text-base text-ink-soft">{error}</p>
        <HalyonFirma className="text-center" />
      </main>
    );
  }
  if (!d) {
    return <main className="min-h-dvh bg-paper" aria-busy="true" />;
  }

  const { project: p, etapas, workspace: w } = d;
  const actual = Math.max(
    0,
    etapas.findIndex((e) => e.id === p.stage),
  );
  const conEtapas = etapas.length > 0 && !!p.stage;
  const terminado = etapas[actual]?.tipo === 'terminada';
  const hechos = p.entregables.filter((e) => e.hecho).length;

  return (
    <main className="min-h-dvh bg-paper">
      <div className="mx-auto flex max-w-[640px] flex-col gap-8 px-5 pt-10 pb-12 sm:pt-16">
        <header className="flex items-center gap-3">
          {w.logo_url ? (
            <img
              src={w.logo_url}
              alt=""
              className="size-11 rounded-xl border border-line-soft bg-sheet object-contain"
            />
          ) : (
            <span
              className="flex size-11 items-center justify-center rounded-xl text-lg font-semibold"
              style={{
                background: colores(w.brand_color).fondo,
                color: colores(w.brand_color).texto,
              }}
            >
              {w.nombre.charAt(0)}
            </span>
          )}
          <p className="text-base font-semibold">{w.nombre}</p>
        </header>

        <section>
          {p.client_name && (
            <p className="text-2sm text-ink-soft">Para {p.client_name}</p>
          )}
          <h1 className="mt-1 text-2xl leading-tight font-semibold tracking-[-0.02em]">
            {p.name}
          </h1>
          {/* Una propiedad no muestra sus estados: son internos (PP4) */}
          {conEtapas && (
          <p className="mt-3 text-base text-ink-soft">
            {terminado ? (
              <span className="font-medium text-verde">¡Terminado!</span>
            ) : (
              <>
                Ahora:{' '}
                <span className="font-semibold text-ink">
                  {etapas[actual]?.nombre}
                </span>
              </>
            )}
            {p.delivery_date && !terminado && (
              <>
                {' '}
                · Entrega estimada: {diaLargo(`${p.delivery_date}T12:00:00`)}
              </>
            )}
          </p>
          )}
        </section>

        {conEtapas && (
        <ol className="flex flex-col" aria-label="Etapas del proyecto">
          {etapas.map((e, i) => {
            const hecha = i < actual || (terminado && i === actual);
            const ahora = i === actual && !terminado;
            return (
              <li key={e.id} className="relative flex gap-4 pb-6 last:pb-0">
                {i < etapas.length - 1 && (
                  <span
                    className={cn(
                      'absolute top-7 bottom-0 left-[13px] w-0.5',
                      i < actual ? 'bg-ink' : 'bg-line',
                    )}
                    aria-hidden="true"
                  />
                )}
                <span
                  className={cn(
                    'relative flex size-7 shrink-0 items-center justify-center rounded-full border-2 text-2xs font-semibold',
                    hecha
                      ? 'opcion-elegida'
                      : ahora
                        ? 'border-ink bg-sheet text-ink'
                        : 'border-line-strong bg-sheet text-ink-faint',
                  )}
                >
                  {hecha ? <Check className="size-4" strokeWidth={3} /> : i + 1}
                </span>
                <span className="pt-0.5">
                  <span
                    className={cn(
                      'block text-base',
                      ahora
                        ? 'font-semibold'
                        : hecha
                          ? 'text-ink'
                          : 'text-ink-soft',
                    )}
                  >
                    {e.nombre}
                  </span>
                  {ahora && (
                    <span className="block text-2sm font-medium text-ink">
                      En esto estamos
                    </span>
                  )}
                </span>
              </li>
            );
          })}
        </ol>
        )}

        {p.propiedad && (
          <section className="grid grid-cols-2 gap-3 rounded-2xl border border-line-soft bg-sheet p-5 text-base">
            {[
              ['Dirección', p.propiedad.direccion],
              ['Operación', p.propiedad.operacion?.replace('_', ' ')],
              ['Ambientes', p.propiedad.ambientes],
              [
                'Superficie',
                p.propiedad.m2_cubiertos
                  ? `${p.propiedad.m2_cubiertos} m²`
                  : null,
              ],
              [
                'Precio',
                p.propiedad.precio
                  ? [monto(Number(p.propiedad.precio), p.propiedad.moneda || 'USD'), sufijoDelPeriodo(p.propiedad.periodo)].filter(Boolean).join(' ')
                  : null,
              ],
            ]
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <div key={k as string} className="flex flex-col">
                  <span className="text-2xs text-ink-soft">{k}</span>
                  <span className="font-medium first-letter:uppercase">
                    {v}
                  </span>
                </div>
              ))}
            {/* La descripción del aviso (Bloque 17) */}
            {p.propiedad.descripcion && <p className="col-span-2 text-base leading-6 whitespace-pre-line text-ink-soft">{p.propiedad.descripcion}</p>}
          </section>
        )}

        {p.entregables.length > 0 && (
          <section className="rounded-2xl border border-line-soft bg-sheet p-5">
            <div className="mb-3 flex items-baseline justify-between">
              <h2 className="text-base font-semibold">Lo que incluye</h2>
              <span className="text-2sm text-ink-soft tabular-nums">
                {hechos} de {p.entregables.length} listo
                {p.entregables.length === 1 ? '' : 's'}
              </span>
            </div>
            <ul className="flex flex-col gap-2.5">
              {p.entregables.map((e, i) => (
                <li key={i} className="flex items-start gap-3 text-base">
                  <span
                    className={cn(
                      'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md border',
                      e.hecho
                        ? 'border-verde bg-verde text-white'
                        : 'border-line-strong',
                    )}
                  >
                    {e.hecho && <Check className="size-3.5" strokeWidth={3} />}
                  </span>
                  <span className={cn(e.hecho && 'text-ink-soft')}>
                    {e.texto}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <footer className="flex flex-col gap-6 border-t border-line-soft pt-6">
          <p className="text-2xs text-ink-soft">
            Actualizado {hace(p.updated_at)}. Si tenés dudas, escribile a{' '}
            {w.nombre}.
          </p>
          <HalyonFirma />
        </footer>
      </div>
    </main>
  );
}
