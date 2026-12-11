/**
 * Días cerrados (T10, Bloque 15): los feriados del país vienen cargados
 * (cada negocio elige el país, CV-66, y si abre cada uno) y se suman cierres
 * puntuales y vacaciones.
 * Esos días no se ofrecen en la página, ni por el agente, ni al cargar a mano
 * (salvo que se fuerce un sobreturno a propósito).
 */
import { useState } from 'react';
import { CalendarOff, Plus, X } from '@/components/iconos';
import type { Cierre, ConfigTurnos, Feriado } from '@/lib/crm-api';
import { ElegirFecha } from '@/components/halyon/fecha';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { pastilla, selectNativo } from './estilos';
import { diaISO } from '../turnos/util';

const dfDia = new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', month: 'long' });
const dfCorto = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'short' });
const fecha = (iso: string) => new Date(`${iso}T12:00:00`);

/** "Del 10 al 20 de ene." o "El lunes 12 de octubre" (pura, para las pruebas). */
export function textoCierre(c: Pick<Cierre, 'desde' | 'hasta'>): string {
  if (c.desde === c.hasta) return `El ${dfDia.format(fecha(c.desde)).replace(',', '')}`;
  return `Del ${dfCorto.format(fecha(c.desde)).replace('.', '')} al ${dfCorto.format(fecha(c.hasta)).replace('.', '')}`;
}

const MOTIVOS = ['Vacaciones', 'Cerrado por reformas', 'Capacitación', 'Día libre'];

export function DiasCerrados({ config, feriados, paises = [], guardar }: { config: ConfigTurnos; feriados: Feriado[]; paises?: { id: string; nombre: string }[]; guardar: (c: Partial<ConfigTurnos>, aviso?: string) => Promise<void> }) {
  const hoy = diaISO(new Date());
  const cierres = (config.cierres ?? []).filter((c) => c.hasta >= hoy);
  const abiertos = new Set(config.feriados_abiertos ?? []);
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [motivo, setMotivo] = useState('');
  const [verTodos, setVerTodos] = useState(false);
  const lista = verTodos ? feriados : feriados.slice(0, 6);

  async function agregar(e: React.FormEvent) {
    e.preventDefault();
    if (!desde) return;
    const nuevo = { desde, hasta: hasta && hasta >= desde ? hasta : desde, motivo: motivo.trim() || 'Cerrado' };
    await guardar({ cierres: [...(config.cierres ?? []), nuevo] }, 'Cierre agregado: esos días no se ofrecen');
    setDesde('');
    setHasta('');
    setMotivo('');
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2" data-cierres>
        <p className="text-sm font-medium">Cierres y vacaciones</p>
        {cierres.length ? (
          <ul className="flex flex-col gap-1.5">
            {cierres.map((c, i) => (
              <li key={`${c.desde}-${i}`} className="flex items-center gap-3 rounded-md bg-paper-2 px-3 py-2" data-cierre={c.desde}>
                <CalendarOff className="size-4 shrink-0 text-ink-soft" />
                <span className="min-w-0 flex-1 text-sm">
                  <span className="first-letter:uppercase">{textoCierre(c)}</span>
                  <span className="text-ink-soft"> · {c.motivo}</span>
                </span>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="text-ink-faint hover:bg-sheet"
                  aria-label={`Sacar el cierre: ${textoCierre(c)}`}
                  onClick={() => guardar({ cierres: (config.cierres ?? []).filter((x) => x !== c) }, 'Cierre sacado: esos días vuelven a ofrecerse')}
                >
                  <X className="size-4" />
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-2sm text-ink-soft">No hay cierres cargados.</p>
        )}
        <form onSubmit={agregar} className="flex flex-col gap-2 border-t border-line-soft pt-3" data-nuevo-cierre>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-2xs font-medium text-ink-soft">Desde</span>
              <ElegirFecha value={desde} desde={hoy} onChange={setDesde} aria-label="Desde" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-2xs font-medium text-ink-soft">Hasta (si es un solo día, dejalo vacío)</span>
              <ElegirFecha value={hasta} desde={desde || hoy} onChange={setHasta} borrable aria-label="Hasta" />
            </label>
          </div>
          <Input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Motivo (ej: Vacaciones)" maxLength={80} aria-label="Motivo" data-motivo-cierre />
          <div className="flex flex-wrap items-center gap-1.5">
            {MOTIVOS.map((m) => (
              <button key={m} type="button" onClick={() => setMotivo(m)} className={pastilla(motivo === m)}>
                {m}
              </button>
            ))}
            <Button type="submit" size="sm" className="ms-auto" disabled={!desde} data-agregar-cierre>
              <Plus /> Agregar cierre
            </Button>
          </div>
        </form>
      </div>

      <div className="flex flex-col gap-2" data-feriados>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium">Feriados</p>
          {paises.length > 0 && (
            <label className="flex items-center gap-2 text-2sm text-ink-soft">
              De
              <select
                value={config.pais ?? 'AR'}
                onChange={(e) => {
                  const p = paises.find((x) => x.id === e.target.value);
                  guardar({ pais: e.target.value, feriados_abiertos: [] }, e.target.value === 'ninguno' ? 'Sin feriados automáticos: cargá tus cierres a mano' : `Feriados de ${p?.nombre ?? 'ese país'}`);
                }}
                className={selectNativo}
                aria-label="País de los feriados"
                data-pais-feriados
              >
                {paises.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nombre}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <p className="text-2sm text-ink-soft">
          {config.pais === 'ninguno'
            ? 'No hay feriados automáticos: los días que no abrís, cargalos arriba como cierre.'
            : 'Vienen cargados los nacionales. Esos días no se toman turnos online, salvo los que marques que abrís.'}
        </p>
        <ul className="flex flex-col divide-y divide-line-soft">
          {lista.map((f) => (
            <li key={f.fecha} className="flex items-center gap-3 py-2" data-feriado={f.fecha}>
              <span className="min-w-0 flex-1">
                <span className="block text-sm first-letter:uppercase">{dfDia.format(fecha(f.fecha)).replace(',', '')}</span>
                <span className="block text-2xs text-ink-soft">
                  {f.nombre}
                  {f.provisorio ? ' · la fecha puede moverse' : ''}
                </span>
              </span>
              <span className={cn('text-2xs', abiertos.has(f.fecha) ? 'text-verde' : 'text-ink-soft')}>{abiertos.has(f.fecha) ? 'Abro' : 'Cerrado'}</span>
              <Switch
                checked={abiertos.has(f.fecha)}
                aria-label={`Abro el ${dfDia.format(fecha(f.fecha))}`}
                onCheckedChange={(v) =>
                  guardar(
                    { feriados_abiertos: v ? [...abiertos, f.fecha] : [...abiertos].filter((x) => x !== f.fecha) },
                    v ? `Ese feriado abrís: se ofrecen turnos` : 'Ese feriado queda cerrado',
                  )
                }
              />
            </li>
          ))}
        </ul>
        {feriados.length > 6 && (
          <button type="button" onClick={() => setVerTodos((v) => !v)} className="self-start text-2sm text-ink-soft underline underline-offset-4 hover:text-ink">
            {verTodos ? 'Ver menos' : `Ver los ${feriados.length} que vienen`}
          </button>
        )}
      </div>
    </div>
  );
}
