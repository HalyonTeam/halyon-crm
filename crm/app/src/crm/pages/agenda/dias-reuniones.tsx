/**
 * Días para reuniones (05/10, pedido de Maxi): los días sueltos en que el
 * agente puede ofrecer reuniones. Si no hay ninguno, el agente no propone
 * horarios: avisa que alguien le escribe para coordinar.
 */
import { useEffect, useMemo, useState } from 'react';
import { CalendarCheck, Trash2, TriangleAlert } from '@/components/iconos';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { reunionesApi, type DiaReunion, type DisponibilidadReuniones } from '@/lib/crm-api';
import { aTextoFecha, deTextoFecha } from '@/lib/fechas';
import { Calendario } from '@/components/halyon/fecha';
import { Eleccion } from '@/components/halyon/eleccion';
import { Segmentado } from '@/components/halyon/pestanas';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';

const HORAS = Array.from({ length: 33 }, (_, i) => {
  const m = 7 * 60 + i * 30; // de 07:00 a 23:00
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}).map((h) => ({ valor: h, nombre: h }));

const diaLargo = (fecha: string) => {
  const d = deTextoFecha(fecha);
  return d ? new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', month: 'long' }).format(d).replace(/^\w/, (c) => c.toUpperCase()) : fecha;
};

/** El botón de Agenda que abre los días para reuniones. */
export function BotonDiasReuniones() {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      {/* 12/10 (Maxi, celular): solo el ícono, para que la fila entre */}
      <Button variant="outline" onClick={() => setAbierto(true)} className="max-sm:size-9 max-sm:px-0" aria-label="Días para reuniones" title="Días para reuniones" data-dias-reuniones>
        <CalendarCheck /> <span className="max-sm:sr-only">Días para reuniones</span>
      </Button>
      <Sheet open={abierto} onOpenChange={setAbierto}>
        <SheetContent side="right" className="w-full gap-0 overflow-y-auto p-0 sm:max-w-[480px]">
          <SheetTitle className="border-b border-line-soft px-5 pt-5 pb-4 text-lg font-semibold sm:px-6">Días para reuniones</SheetTitle>
          {abierto && <DiasReuniones onListo={() => setAbierto(false)} />}
        </SheetContent>
      </Sheet>
    </>
  );
}

function DiasReuniones({ onListo }: { onListo: () => void }) {
  const [d, setD] = useState<DisponibilidadReuniones | null>(null);
  const [modo, setModo] = useState<'atencion' | 'dias'>('dias');
  const [dias, setDias] = useState<DiaReunion[]>([]);
  const [elegido, setElegido] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  useEffect(() => {
    reunionesApi
      .disponibilidad()
      .then((x) => {
        setD(x);
        setModo(x.modo);
        setDias(x.dias);
      })
      .catch((e) => toast.error((e as Error).message));
  }, []);
  const marcados = useMemo(() => new Set(dias.map((x) => x.fecha)), [dias]);
  const hoy = aTextoFecha(new Date());
  if (!d)
    return (
      <div className="flex flex-col gap-3 p-6">
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );

  const cambio = modo !== d.modo || JSON.stringify(dias) !== JSON.stringify(d.dias);
  function tocar(fecha: string) {
    setElegido(fecha);
    if (marcados.has(fecha)) return;
    // La franja del último día que cargó (o de 15 a 18)
    const ultimo = dias[dias.length - 1];
    setDias((v) => [...v, { fecha, desde: ultimo?.desde ?? '15:00', hasta: ultimo?.hasta ?? '18:00' }].sort((a, b) => a.fecha.localeCompare(b.fecha)));
  }
  async function guardar() {
    if (dias.some((x) => x.desde >= x.hasta)) return toast.error('En cada día, la hora de inicio tiene que ser antes que la de fin.');
    setGuardando(true);
    try {
      const x = await reunionesApi.guardarDisponibilidad({ modo, dias });
      setD(x);
      setDias(x.dias);
      toast.success(x.modo === 'dias' ? (x.dias.length ? 'Listo: el agente ofrece reuniones solo en esos días' : 'Listo: sin días, el agente no ofrece horarios') : 'Listo: el agente usa tu horario de atención');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="flex flex-col gap-5 px-5 py-5 sm:px-6">
      <p className="text-2sm text-ink-soft">El agente ofrece reuniones de 30 minutos solo cuando vos podés, sin pisar lo que ya tenés en la agenda.</p>
      <Segmentado
        etiqueta="Cuándo ofrece reuniones"
        opciones={[
          { id: 'dias', nombre: 'Solo los días que marco' },
          { id: 'atencion', nombre: 'Mi horario de atención' },
        ]}
        actual={modo}
        onCambio={setModo}
        ancho
      />

      {!d.google && (
        <p className="flex items-start gap-2 rounded-md bg-ambar-bg px-3 py-2.5 text-2sm text-ink">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-ambar" />
          <span>
            {d.google_vencida ? 'Google Calendar se desconectó.' : 'Sin Google Calendar, las reuniones no llevan link de Meet ni quedan en tu calendario.'}{' '}
            <Link to="/crm/ajustes?seccion=conexiones" className="font-medium underline underline-offset-2" onClick={onListo}>
              {d.google_vencida ? 'Volver a conectarlo' : 'Conectalo'}
            </Link>
          </span>
        </p>
      )}

      {modo === 'dias' ? (
        <>
          <div className="flex flex-col gap-2">
            <span className="text-2sm font-medium">Tocá los días en que podés</span>
            <Calendario valor={elegido} onElegir={tocar} conAlgo={marcados} desde={hoy} className="rounded-xl border border-line-soft p-3" />
          </div>
          {dias.length ? (
            <ul className="flex flex-col" data-lista-dias>
              {dias.map((x, i) => (
                <li key={x.fecha} className={`flex flex-wrap items-center gap-2 py-2.5 ${i ? 'border-t border-line-soft' : ''}`}>
                  <span className={`w-full min-w-0 text-sm sm:w-auto sm:flex-1 ${elegido === x.fecha ? 'font-semibold' : 'font-medium'}`}>{diaLargo(x.fecha)}</span>
                  <Eleccion valor={x.desde} opciones={HORAS} etiqueta={`Desde, ${diaLargo(x.fecha)}`} className="w-[92px]" onCambio={(v) => v && setDias((l) => l.map((y) => (y.fecha === x.fecha ? { ...y, desde: v } : y)))} />
                  <span className="text-2sm text-ink-soft">a</span>
                  <Eleccion valor={x.hasta} opciones={HORAS} etiqueta={`Hasta, ${diaLargo(x.fecha)}`} className="w-[92px]" onCambio={(v) => v && setDias((l) => l.map((y) => (y.fecha === x.fecha ? { ...y, hasta: v } : y)))} />
                  <Button variant="ghost" size="icon" aria-label={`Sacar ${diaLargo(x.fecha)}`} onClick={() => setDias((l) => l.filter((y) => y.fecha !== x.fecha))}>
                    <Trash2 className="size-4" />
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-md bg-paper-2 px-3 py-2.5 text-2sm text-ink-soft">Sin días marcados, el agente no propone horarios: le dice al cliente que le escribís a la brevedad para coordinar, y te avisa.</p>
          )}
        </>
      ) : (
        <p className="rounded-md bg-paper-2 px-3 py-2.5 text-2sm text-ink-soft">
          Ofrece reuniones en tu horario de atención de los próximos días hábiles (se cambia en{' '}
          <Link to="/crm/ajustes?seccion=empresa" className="font-medium text-ink underline underline-offset-2" onClick={onListo}>
            Configuración → Empresa
          </Link>
          ).
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={!cambio || guardando} onClick={guardar} data-guardar-dias>
          {guardando ? 'Guardando…' : cambio ? 'Guardar' : 'Guardado'}
        </Button>
      </div>

      {!cambio && (
        <div className="flex flex-col gap-1.5 border-t border-line-soft pt-4">
          <span className="text-2sm font-medium">Lo que el agente ofrecería ahora</span>
          {d.proximos.length ? (
            <ul className="text-2sm text-ink-soft">
              {d.proximos.map((p) => (
                <li key={p.inicio} className="first-letter:uppercase">
                  {p.texto}
                </li>
              ))}
              {/* Visitas (09/10): el agente ve más, repartidos en los próximos días hábiles */}
              {(d.total_proximos ?? 0) > d.proximos.length && (
                <li>y {(d.total_proximos ?? 0) - d.proximos.length} más en los próximos días.</li>
              )}
            </ul>
          ) : (
            <p className="text-2sm text-ink-soft">Ningún horario: avisa que le escriben para coordinar.</p>
          )}
        </div>
      )}
    </div>
  );
}

