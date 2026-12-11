/** Bloque de una sección de Configuración: título, ayuda y contenido. */
export function Bloque({
  titulo,
  ayuda,
  children,
  accion,
}: {
  titulo: string;
  ayuda?: React.ReactNode;
  children: React.ReactNode;
  accion?: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-borde-suave bg-panel shadow-apoyado p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">{titulo}</h2>
          {ayuda && (
            <p className="mt-1 max-w-prose text-2sm text-ink-soft">{ayuda}</p>
          )}
        </div>
        {accion}
      </div>
      {children}
    </section>
  );
}

/** Fila de un ajuste: explicación a la izquierda, control a la derecha. */
export function Fila({
  titulo,
  ayuda,
  children,
}: {
  titulo: string;
  ayuda?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    // Un interruptor va siempre a la derecha, también en el celular (Maxi, 04/10); los campos anchos, debajo en el celular
    <div className="flex flex-col gap-2 border-t border-line-soft pt-4 first:border-0 first:pt-0 has-[>div:last-child>[role=switch]]:flex-row has-[>div:last-child>[role=switch]]:items-center has-[>div:last-child>[role=switch]]:justify-between has-[>div:last-child>[role=switch]]:gap-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <p className="text-sm font-medium">{titulo}</p>
        {ayuda && <p className="text-2sm text-ink-soft">{ayuda}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}
