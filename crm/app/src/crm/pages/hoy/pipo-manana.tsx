/**
 * P6 · Pipo a la mañana (Maxi, 10/10): arriba de Hoy, dos o tres líneas con lo más
 * importante del día. La API lo arma una vez por día y por persona (sin IA si no hay
 * nada que contar). Sin IA en el plan o apagada, no se muestra.
 */
import { useEffect, useState } from 'react';
import { PIPO, PipoCara } from '@/components/halyon/pipo';
import { setAsistenteAbierto } from '@/crm/lib/asistente-store';
import { iaTodosApi } from '@/lib/crm-api';

export function PipoManana({ equipo = false }: { equipo?: boolean }) {
  const [texto, setTexto] = useState<string | null>(null);
  const [hora, setHora] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    iaTodosApi
      .pipoManana()
      .then((r) => {
        if (!vivo) return;
        setTexto(r.texto);
        setHora(r.hora ?? null);
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, []);
  // 14/10: es de lo tuyo y de cuando se armó; con "Todo el equipo" no coincidía con los números de al lado
  if (!texto || equipo) return null;
  return (
    <section className="flex items-start gap-3.5 rounded-2xl bg-acento-suave/45 p-4 sm:items-center sm:p-5" aria-label={`${PIPO}: tu día`} data-pipo-manana>
      <PipoCara tamano="md" className="shrink-0" />
      <p className="min-w-0 flex-1 text-[15px] leading-relaxed text-ink">
        {hora && <span className="me-1.5 text-2sm text-ink-soft tabular-nums">A las {hora}:</span>}
        {texto}
      </p>
      <button type="button" onClick={() => setAsistenteAbierto(true)} className="hidden shrink-0 text-2sm font-semibold text-violeta underline decoration-violeta/30 underline-offset-4 hover:decoration-violeta sm:inline" data-pipo-manana-hablar>
        Hablar con {PIPO}
      </button>
    </section>
  );
}
