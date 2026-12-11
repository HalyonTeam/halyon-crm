/**
 * Super Admin → Sistema (CV-71): lo técnico, aparte de lo comercial. Cuatro
 * pestañas: Salud (backup, tareas de fondo, avisos, cuentas), Canales de
 * todas las empresas, la Actividad del equipo y los Intentos sospechosos
 * contra la API (08/10).
 */
import { useCallback, useEffect, useState } from 'react';
import { Activity, HeartPulse, Radio, ShieldAlert } from '@/components/iconos';
import { toast } from 'sonner';
import { superApi } from '@/lib/crm-api';
import { hace } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { BarraDePestanas, usePestana, type Pestana } from '@/components/halyon/pestanas';
import { AjusteFeedbackBeta } from './feedback-beta';
import { AjusteIAPrincipal } from './ia-principal';
import { Actividad } from './actividad';
import { CanalesSuper } from './canales';
import { Intentos } from './intentos';
import { Bloque, Titulo } from './comun';

type Datos = Awaited<ReturnType<typeof superApi.resumen>>;
type Trabajos = Awaited<ReturnType<typeof superApi.trabajos>>;
type Estado = 'bien' | 'mirar' | 'mal' | 'nada';

const PESTANAS: readonly Pestana<'salud' | 'canales' | 'actividad' | 'intentos'>[] = [
  { id: 'salud', nombre: 'Salud', icono: HeartPulse },
  { id: 'canales', nombre: 'Canales', icono: Radio },
  { id: 'actividad', nombre: 'Actividad', icono: Activity },
  { id: 'intentos', nombre: 'Intentos', icono: ShieldAlert },
];

/** Una fila de salud: bien (verde), a mirar (ámbar) o mal (rojo). */
function Fila({ titulo, estado, texto }: { titulo: string; estado: Estado; texto: string }) {
  return (
    <li className="flex items-start gap-3 py-3">
      <span
        className={cn(
          'mt-1.5 size-2.5 shrink-0 rounded-full',
          estado === 'bien' ? 'bg-verde' : estado === 'mirar' ? 'bg-ambar' : estado === 'mal' ? 'bg-rojo-punto' : 'bg-line-strong',
        )}
        aria-hidden
      />
      <span className="min-w-0">
        <span className="block text-sm font-medium">{titulo}</span>
        <span className="block text-2sm text-ink-soft">{texto}</span>
      </span>
    </li>
  );
}

const NOMBRE_TRABAJO: Record<string, string> = {
  zernio_mensaje: 'Mensaje de un canal (archivo, contacto o bot)',
  zernio_evento: 'Aviso de Zernio (cuenta conectada o cortada)',
  recordatorio_turno: 'Recordatorio de turno',
};

/** Tareas de fondo que se agotaron: se ven y se vuelven a intentar. */
function TareasFallidas() {
  const [t, setT] = useState<Trabajos | null>(null);
  const cargar = useCallback(() => {
    superApi
      .trabajos()
      .then(setT)
      .catch(() => setT(null));
  }, []);
  useEffect(cargar, [cargar]);
  if (!t || !t.fallidos.length) return null;
  return (
    <Bloque titulo="Tareas de fondo que fallaron" ayuda={`${t.fallidos.length} no se pudieron hacer después de varios intentos.`}>
      <ul className="flex flex-col divide-y divide-line-soft">
        {t.fallidos.map((f) => (
          <li key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">
                {NOMBRE_TRABAJO[f.tipo] ?? f.tipo}
                {f.workspace && <span className="font-normal text-ink-soft"> · {f.workspace.commercial_name || f.workspace.name}</span>}
              </p>
              <p className="truncate text-2xs text-ink-soft">
                {f.ultimo_error ?? 'Sin detalle'} · {hace(f.updated_at)}
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                try {
                  await superApi.reintentarTrabajo(f.id);
                  toast.success('Vuelve a intentarse ahora');
                  cargar();
                } catch (e) {
                  toast.error((e as Error).message);
                }
              }}
            >
              Reintentar
            </Button>
          </li>
        ))}
      </ul>
    </Bloque>
  );
}

function textoBackup(b: Datos['salud']['backup']): { estado: Estado; texto: string } {
  if (b.estado === 'al_dia') return { estado: 'bien', texto: `Al día: el último salió bien ${b.ultimo ? hace(b.ultimo) : ''}.` };
  if (b.estado === 'atrasado') return { estado: 'mal', texto: `Atrasado: el último bueno fue hace ${b.horas ?? '?'} horas.` };
  if (b.estado === 'sin_marca') return { estado: 'mirar', texto: 'Todavía no hay ningún backup registrado.' };
  return { estado: 'nada', texto: 'No se puede leer desde este servidor (en local es normal).' };
}

function Salud() {
  const [d, setD] = useState<Datos | null>(null);
  useEffect(() => {
    document.title = 'Sistema · Super Admin';
    superApi
      .resumen()
      .then(setD)
      .catch((e) => toast.error((e as Error).message));
  }, []);
  if (!d) return <Skeleton className="h-72 w-full rounded-xl" />;
  const s = d.salud;
  const backup = textoBackup(s.backup);
  return (
    <div className="flex flex-col gap-5">
      <Bloque titulo="Cómo anda todo">
        <ul className="flex flex-col divide-y divide-line-soft">
          <Fila titulo="Backup de la base" estado={backup.estado} texto={backup.texto} />
          <Fila
            titulo="Tareas de fondo"
            estado={!s.trabajos ? 'nada' : s.trabajos.fallidos ? 'mal' : s.trabajos.pendientes > 20 ? 'mirar' : 'bien'}
            texto={
              !s.trabajos
                ? 'No se pudieron leer.'
                : `${s.trabajos.fallidos ? `${s.trabajos.fallidos} fallaron. ` : 'Ninguna falló. '}${s.trabajos.pendientes} esperando su turno (mensajes con archivos, avisos y recordatorios).`
            }
          />
          <Fila
            titulo="Último aviso recibido"
            estado={!s.ultimo_webhook ? 'mirar' : Date.now() - new Date(s.ultimo_webhook).getTime() > 36 * 3_600_000 ? 'mirar' : 'bien'}
            texto={s.ultimo_webhook ? `Llegó ${hace(s.ultimo_webhook)} (un mensaje o un aviso de un canal).` : 'Todavía no llegó ninguno.'}
          />
          <Fila
            titulo="Cuentas de canal"
            // A23: la misma regla que Canales: "conectada", "para revisar" o "con problemas"
            estado={s.cuentas.con_problemas ? 'mal' : s.cuentas.para_revisar ? 'mirar' : 'bien'}
            texto={textoCuentas(s.cuentas)}
          />
          <Fila
            titulo="Zernio (el proveedor de los canales)"
            estado={s.zernio.configurado ? (s.zernio.simulado ? 'mirar' : 'bien') : 'mal'}
            texto={!s.zernio.configurado ? 'Falta la clave en este servidor.' : s.zernio.simulado ? 'Simulado (entorno local): no sale nada de verdad.' : 'Conectado.'}
          />
        </ul>
      </Bloque>
      <TareasFallidas />
    </div>
  );
}

export function Sistema() {
  const [pestana, irA] = usePestana(PESTANAS);
  return (
    <div className="flex flex-col gap-5">
      <Titulo bajada="Lo técnico: si todo anda, los canales de todas las empresas, lo que hizo el equipo y los intentos sospechosos.">Sistema</Titulo>
      <BarraDePestanas pestanas={PESTANAS} actual={pestana} onCambio={irA} etiqueta="Partes del sistema" />
      {pestana === 'salud' && <><AjusteIAPrincipal /><AjusteFeedbackBeta /><Salud /></>}
      {pestana === 'canales' && <CanalesSuper />}
      {pestana === 'actividad' && <Actividad />}
      {pestana === 'intentos' && <Intentos />}
    </div>
  );
}

/** A23: "8 de 10 conectadas, 2 para revisar" (con la misma regla que Canales). */
export function textoCuentas(c: { total: number; conectadas: number; con_problemas: number; para_revisar?: number }): string {
  const partes = [c.para_revisar ? `${c.para_revisar} para revisar` : null, c.con_problemas ? `${c.con_problemas} con problemas` : null].filter(Boolean);
  return `${c.conectadas} de ${c.total} conectadas${partes.length ? `, ${partes.join(' y ')}` : ''}.`;
}
