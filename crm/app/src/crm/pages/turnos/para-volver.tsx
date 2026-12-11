/**
 * "Hace rato que no vienen" (T5, Bloque 12): los clientes que suelen venir
 * cada tanto y ya se pasaron de su tiempo, sin nada agendado. Sale del
 * historial de visitas (no gasta IA).
 */
import { useEffect, useState } from 'react';
import { ChevronDown } from '@/components/iconos';
import { Link } from 'react-router-dom';
import { turnosApi, type ClienteParaVolver } from '@/lib/crm-api';
import { MarcaIA } from '@/components/halyon/pipo';

export function ParaVolver({ className }: { className?: string }) {
  const [clientes, setClientes] = useState<ClienteParaVolver[] | null>(null);
  const [total, setTotal] = useState(0);
  const [todos, setTodos] = useState(false);

  useEffect(() => {
    turnosApi
      .paraVolver()
      .then((r) => {
        setClientes(r.clientes);
        setTotal(r.total);
      })
      .catch(() => setClientes([]));
  }, []);

  if (!clientes?.length) return null;
  return (
    <section className={className ?? 'rounded-2xl border border-borde-suave bg-panel shadow-apoyado p-4 sm:p-5'} data-para-volver>
      <h2 className="text-base font-semibold">
        Hace rato que no vienen
        <span className="ms-1.5 text-ink-soft tabular-nums">{total}</span>
      </h2>
      <MarcaIA estado="sugerencia" className="mt-0.5" />
      <ul className="mt-2 flex flex-col">
        {(todos ? clientes : clientes.slice(0, 6)).map((c) => (
          <li key={c.id}>
            <Link to={`/crm/contactos/${c.id}`} className="-mx-2 flex flex-col rounded-md px-2 py-1.5 hover:bg-paper-2">
              <span className="truncate text-sm font-medium">{c.nombre}</span>
              <span className="text-2xs text-ink-soft">{c.aviso}</span>
            </Link>
          </li>
        ))}
      </ul>
      {/* 10/10 (Maxi): con más de 6, "Ver todos". 14/10: se abren acá, con la misma regla; antes llevaba a
          Clientes, que filtra distinto (más de 60 días sin venir) y no coincidía con el número */}
      {total > 6 && !todos && (
        <button
          type="button"
          onClick={() => {
            setTodos(true);
            if (total > clientes.length) turnosApi.paraVolver(true).then((r) => setClientes(r.clientes)).catch(() => {});
          }}
          className="mt-1 inline-flex items-center gap-1 text-2sm font-medium text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink"
          data-ver-todos-para-volver
        >
          Ver todos ({total}) <ChevronDown className="size-3.5" />
        </button>
      )}
      {todos && total > clientes.length && <p className="mt-1 text-2xs text-ink-soft">Y {total - clientes.length} más.</p>}
    </section>
  );
}

/** Si se muestra la entrada a Fidelización: con la tarjeta prendida, a todos; apagada, solo a quien administra (para prenderla o ver las gift cards que quedaron). */
/** En el celular no hay columna del costado: estos atajos van al final de la pantalla. */
// Fidelización ya no va acá (CV-82, decisión del 04/10): vive en Configuración y, prendida, en el menú
export function AtajosDelCelular() {
  return (
    <div className="flex flex-col gap-3 lg:hidden">
      <ParaVolver />
    </div>
  );
}
