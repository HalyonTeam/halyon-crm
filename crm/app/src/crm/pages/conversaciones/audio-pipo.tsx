/**
 * Audios inteligentes (PR-3, Bloque 10): en una nota de voz del cliente,
 * "Qué dijo" le pide a Pipo un resumen, los datos que detectó y acciones
 * sugeridas (actualizar la oportunidad, agendar, crear una tarea). Cada botón
 * hace una sola cosa y queda marcado como hecho; nada se aplica solo.
 */
import { useState } from 'react';
import { ReunionForm } from '@/crm/components/reunion-form';
import { CalendarPlus, CheckSquare, Kanban } from '@/components/iconos';
import { toast } from 'sonner';
import {
  ApiError,
  iaTodosApi,
  leadsApi,
  tasksApi,
  type AccionAudio,
  type AudioPipo as Datos,
} from '@/lib/crm-api';
import { Button } from '@/components/ui/button';
import { MarcaIA, PIPO, PipoCara, TarjetaIA } from '@/components/halyon/pipo';

const ICONO = {
  actualizar_oportunidad: Kanban,
  agendar: CalendarPlus,
  crear_tarea: CheckSquare,
} as const;

export function AudioPipo({
  convId,
  mensajeId,
}: {
  convId: string;
  mensajeId: string;
}) {
  const [d, setD] = useState<Datos | null>(null);
  const [pensando, setPensando] = useState(false);
  const [hechas, setHechas] = useState<Record<number, string>>({});
  const [fallo, setFallo] = useState<string | null>(null);
  const [agendar, setAgendar] = useState<AccionAudio | null>(null);

  async function pedir() {
    setPensando(true);
    try {
      setD(await iaTodosApi.audio(convId, mensajeId));
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'Pipo no pudo leer el audio.',
      );
    } finally {
      setPensando(false);
    }
  }

  async function hacer(a: AccionAudio, i: number) {
    if (!d) return;
    try {
      if (a.tipo === 'agendar') {
        setAgendar(a);
        return;
      }
      if (a.tipo === 'crear_tarea') {
        const cuando = new Date();
        cuando.setHours(cuando.getHours() + 3, 0, 0, 0);
        await tasksApi.create({
          title: a.titulo,
          status: 'pendiente',
          priority: 'media',
          due_date: cuando.toISOString(),
          contact_id: d.contacto_id,
          lead_id: d.oportunidad_id,
        });
      } else if (a.tipo === 'actualizar_oportunidad') {
        if (!d.oportunidad_id) {
          setFallo('No hay una oportunidad abierta para actualizar.');
          return;
        }
        const campos = Object.fromEntries(
          Object.entries(d.datos).filter(
            ([k]) => !['ciudad', 'rubro', 'cuando'].includes(k),
          ),
        );
        await leadsApi.update(d.oportunidad_id, {
          problema: a.detalle ?? a.titulo,
          ...(Object.keys(campos).length ? { campos } : {}),
        });
      }
      setHechas((h) => ({ ...h, [i]: new Date().toISOString() }));
      setFallo(null);
      toast.success('Listo');
    } catch (err) {
      setFallo((err as Error).message);
    }
  }

  if (!d) {
    return (
      <button
        type="button"
        onClick={pedir}
        disabled={pensando}
        className="mt-1 inline-flex items-center gap-1.5 text-2xs font-medium text-violeta underline-offset-2 hover:underline disabled:opacity-60"
        data-audio-pipo
      >
        <PipoCara tamano="xs" />{' '}
        {pensando ? `${PIPO} está escuchando…` : 'Qué dijo, con acciones'}
      </button>
    );
  }
  return (
    <div data-audio-pipo-resultado>
      <TarjetaIA className="mt-1 max-w-[320px]">
        <MarcaIA estado="sugerencia" />
        <p className="text-2sm">{d.resumen}</p>
        {Object.keys(d.datos).length > 0 && (
          <ul className="flex flex-wrap gap-x-3 gap-y-0.5 text-2xs text-ink-soft">
            {Object.entries(d.datos).map(([k, v]) => (
              <li key={k}>
                {k}: <span className="font-medium text-ink">{v}</span>
              </li>
            ))}
          </ul>
        )}
        {d.acciones.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {d.acciones.map((a, i) => {
              const Icono = ICONO[a.tipo];
              return hechas[i] ? (
                <MarcaIA
                  key={i}
                  estado="aplicado"
                  cuando={hechas[i]}
                  className="me-2"
                />
              ) : (
                <Button
                  key={i}
                  size="sm"
                  variant="outline"
                  onClick={() => hacer(a, i)}
                >
                  <Icono className="size-3.5" /> {a.titulo}
                </Button>
              );
            })}
          </div>
        )}
        {fallo && <MarcaIA estado="fallo" motivo={fallo} />}
        {agendar && (
          <ReunionForm
            open
            onOpenChange={(v) => !v && setAgendar(null)}
            contactId={d.contacto_id}
            leadId={d.oportunidad_id}
            origen="charla"
            onCreada={() => {
              const i = d.acciones.indexOf(agendar);
              setHechas((h) => ({ ...h, [i]: new Date().toISOString() }));
              setAgendar(null);
            }}
          />
        )}
      </TarjetaIA>
    </div>
  );
}
