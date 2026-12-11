/**
 * CV-135 (HeyBrisa, capturas 2, 9 y 14): en el alta, mientras elige a qué se
 * dedica, se ve lo que Pipo le arma: en ventas e inmobiliaria, el embudo con
 * sus etapas, lo que se guarda de cada cliente y la sección de entregas; en
 * turnos y clases, la agenda, lo que ofrece, la página para reservar y los
 * recordatorios (Maxi, 11/10). Todo se puede cambiar después.
 */
import { useEffect, useState } from 'react';
import { BellRing, CalendarDays, Globe, Tag } from '@/components/iconos';
import { registroApi, type PlantillaId, type TipoNegocio, type VistaDelAlta } from '@/lib/crm-api';
import { cn } from '@/lib/utils';
import { PAGINAS_CON_SUBDOMINIO, direccionVisible } from '@/lib/pagina-propia';

type Armado = { plantilla: PlantillaId; tipo_negocio: TipoNegocio | null; vende?: 'productos' | 'servicios' };

function Punto({ tipo }: { tipo: 'abierta' | 'ganada' | 'perdida' }) {
  return <span className={cn('size-2 shrink-0 rounded-full', tipo === 'ganada' ? 'bg-verde' : tipo === 'perdida' ? 'bg-rojo' : 'bg-ink-soft')} aria-hidden="true" />;
}

function Fila({ icono: Icono, titulo, texto }: { icono: typeof Globe; titulo: string; texto: string }) {
  return (
    <li className="flex items-start gap-2.5">
      <Icono className="mt-0.5 size-4 shrink-0 text-ink-soft" />
      <span className="min-w-0">
        <span className="block text-sm font-medium">{titulo}</span>
        <span className="block text-[13px] text-ink-soft">{texto}</span>
      </span>
    </li>
  );
}

/**
 * `lateral` (CV-194): en la columna de la derecha de la ventana ancha, sin
 * caja propia y, mientras no eligió el rubro, con el lugar de espera.
 */
export function VistaDelAltaArmada({ armado, lateral = false }: { armado: Armado | null; lateral?: boolean }) {
  const [vista, setVista] = useState<VistaDelAlta | null>(null);
  const clave = armado ? `${armado.plantilla}|${armado.tipo_negocio ?? ''}|${armado.vende ?? ''}` : '';
  useEffect(() => {
    if (!armado) return setVista(null);
    let vivo = true;
    void registroApi.vista({ plantilla: armado.plantilla, vende: armado.vende, tipo: armado.tipo_negocio }).then((v) => vivo && setVista(v));
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave]);

  if (!armado || !vista) {
    if (!lateral) return null;
    return (
      <section aria-label="Lo que te armo" data-vista-alta="espera">
        <p className="mb-4 text-[13px] font-medium text-ink-faint">Lo que te armo</p>
        <ul className="flex flex-col gap-3" aria-hidden="true">
          {[72, 56, 80, 48, 64].map((w, i) => (
            <li key={i} className="flex items-center gap-2.5">
              <span className="size-2 rounded-full bg-(--borde-fuerte)" />
              <span className="h-2.5 rounded-full bg-(--borde-fuerte)" style={{ width: `${w}%` }} />
            </li>
          ))}
        </ul>
        <p className="mt-6 text-sm font-semibold">Acá aparece tu CRM</p>
        <p className="mt-1 text-[13px] text-ink-soft">Elegí a qué te dedicás y te muestro cómo queda: tus etapas, lo que ofrecés y lo que guardás de cada cliente.</p>
      </section>
    );
  }
  return (
    <section className={cn(!lateral && 'rounded-2xl border border-(--borde-suave) bg-(--caja) p-4')} aria-label="Lo que te armo" data-vista-alta={vista.tipo}>
      <p className={cn('text-[13px] font-medium text-ink-faint', lateral ? 'mb-4' : 'mb-3')}>Lo que te armo</p>
      {vista.tipo === 'ventas' ? (
        <div className={cn('flex flex-col', lateral ? 'gap-6' : 'gap-3.5')}>
          <div>
            <p className={cn('font-semibold', lateral ? 'text-base' : 'text-sm')}>Tu {vista.nombre_embudo.toLowerCase()}</p>
            {lateral ? (
              // En la columna de la derecha, una debajo de la otra y unidas (como en HeyBrisa)
              <ol className="relative mt-3 flex flex-col gap-2.5 before:absolute before:top-2 before:bottom-2 before:left-[3.5px] before:w-px before:bg-(--borde-fuerte)">
                {vista.embudo.map((e) => (
                  <li key={e.nombre} className="relative flex items-center gap-3 text-sm">
                    <Punto tipo={e.tipo} /> {e.nombre}
                  </li>
                ))}
              </ol>
            ) : (
              <ol className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1.5">
                {vista.embudo.map((e) => (
                  <li key={e.nombre} className="flex items-center gap-1.5 text-[13px]">
                    <Punto tipo={e.tipo} /> {e.nombre}
                  </li>
                ))}
              </ol>
            )}
          </div>
          {vista.datos.length > 0 && (
            <div>
              <p className="text-sm font-semibold">Lo que guardás de cada cliente</p>
              <p className="mt-0.5 text-[13px] text-ink-soft">{vista.datos.join(' · ')}</p>
            </div>
          )}
          <div>
            <p className="text-sm font-semibold">{vista.seccion.nombre}</p>
            {lateral ? (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {vista.seccion.etapas.map((x) => (
                  <span key={x} className="rounded-full border border-(--borde) bg-(--elegido) px-2.5 py-1 text-[12.5px]">
                    {x}
                  </span>
                ))}
              </div>
            ) : (
              <p className="mt-0.5 text-[13px] text-ink-soft">{vista.seccion.etapas.join(' → ')}</p>
            )}
          </div>
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          <Fila icono={CalendarDays} titulo={vista.tipo === 'clases' ? 'Tus clases con cupo' : 'Tu agenda de turnos'} texto={vista.tipo === 'clases' ? 'Cada clase con su horario, su cupo y quién la da.' : 'Turnos de a uno, con tu horario y quién atiende.'} />
          <Fila icono={Tag} titulo={vista.tipo === 'clases' ? 'Lo que ofrecés' : 'Tus servicios'} texto="Con su duración y su precio. Los cargás en un minuto." />
          <Fila icono={Globe} titulo="Tu página para reservar" texto={`${PAGINAS_CON_SUBDOMINIO ? `tunegocio.${vista.dominio}` : direccionVisible('tunegocio')}, para compartir en Instagram y WhatsApp.`} />
          <Fila icono={BellRing} titulo="Recordatorios" texto={vista.tipo === 'clases' ? 'Para que nadie se olvide de su clase.' : 'Para que tus clientes no se olviden del turno.'} />
        </ul>
      )}
      <p className="mt-3.5 text-[12.5px] text-ink-faint">Todo se cambia cuando quieras.</p>
    </section>
  );
}
