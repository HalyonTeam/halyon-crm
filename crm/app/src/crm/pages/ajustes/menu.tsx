/**
 * CV-219 (Maxi, 12/10 noche): "Tu menú". Cada empresa elige qué secciones
 * van en el menú (el del costado y "Más" en el celular) y cuáles dos van en la
 * barra de abajo del celular, al lado de Hoy. Vienen prendidas las que incluye
 * el plan; las que no, se ven apagadas con "No está en tu plan". Lo que se
 * saca del menú no se borra: se vuelve a prender cuando quieras.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Switch } from '@/components/ui/switch';
import { NAV, navCelular, navPara, type NavItem, type Rol } from '@/crm/config/nav';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { useWorkspaceFeatures } from '@/crm/hooks/use-workspace-features';
import { useTextos } from '@/crm/lib/rubro';
import { useTipoNegocio } from '@/crm/lib/turnos-tipo';
import { workspaceApi } from '@/lib/crm-api';
import { cn } from '@/lib/utils';
import { Bloque } from './piezas';
import { LINK_PLAN } from './secciones';

/** Hoy va siempre (es la entrada). */
const FIJAS = new Set(['hoy']);

export function TuMenu() {
  const { role, refresh } = useWorkspace();
  const f = useWorkspaceFeatures();
  const t = useTextos();
  const { textos: turnos } = useTipoNegocio();
  const [ocultos, setOcultos] = useState<string[]>(f.ocultos ?? []);
  const [barra, setBarra] = useState<string[] | null>(f.barra ?? null);
  const [guardando, setGuardando] = useState(false);

  // Todas las que corresponden a esta empresa (sin mirar lo oculto ni el plan), con los nombres del rubro
  const posibles = useMemo(() => {
    const todas = navPara({ ...f, ocultos: [], planIncluye: undefined, menuElegido: true }, (role as Rol) ?? 'owner', t, undefined, undefined, { label: turnos.seccion, icon: turnos.icono });
    return todas.filter((i) => !FIJAS.has(i.id));
  }, [f, role, t, turnos]);
  const fueraDelPlan = (i: NavItem) => !!i.plan && f.planIncluye?.[i.plan] === false;
  const prendidas = posibles.filter((i) => !ocultos.includes(i.id) && !fueraDelPlan(i));
  // La barra de ahora (la elegida o la de siempre), para mostrarla
  const barraActual = navCelular([NAV[0], ...prendidas], true, barra).principales.filter((i) => i.id !== 'hoy');

  async function guardar(nuevosOcultos: string[], nuevaBarra: string[] | null, aviso: string) {
    const antes = { ocultos, barra };
    setOcultos(nuevosOcultos);
    setBarra(nuevaBarra);
    setGuardando(true);
    try {
      await workspaceApi.guardarMenu({ ocultos: nuevosOcultos, barra: nuevaBarra });
      refresh();
      toast.success(aviso);
    } catch (e) {
      setOcultos(antes.ocultos);
      setBarra(antes.barra);
      toast.error((e as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  function alternar(i: NavItem, v: boolean) {
    const nuevos = v ? ocultos.filter((x) => x !== i.id) : [...ocultos, i.id];
    // Si sale del menú, sale también de la barra
    const nuevaBarra = !v && barra?.includes(i.id) ? barra.filter((x) => x !== i.id) : barra;
    void guardar(nuevos, nuevaBarra?.length ? nuevaBarra : null, v ? `${i.label} volvió al menú` : `${i.label} salió del menú`);
  }

  function elegirLugar(lugar: 0 | 1, id: string) {
    const base = barra ?? barraActual.map((i) => i.id).slice(0, 2);
    const nueva = [...base];
    nueva[lugar] = id;
    // Si ya estaba en el otro lugar, se cambian de lugar
    if (nueva[lugar === 0 ? 1 : 0] === id) nueva[lugar === 0 ? 1 : 0] = base[lugar];
    void guardar(ocultos, nueva.filter(Boolean), 'Listo: la barra del celular quedó así');
  }

  const select = 'h-10 w-full rounded-lg border border-line-strong bg-sheet px-3 text-sm sm:w-56';

  return (
    <div className="flex flex-col gap-5" data-tu-menu>
      <Bloque titulo="Qué secciones ves" ayuda="Lo que apagás sale del menú para todo el equipo; no se borra nada y lo prendés cuando quieras. Hoy y Configuración están siempre.">
        <ul className="flex flex-col divide-y divide-line-soft">
          {posibles.map((i) => {
            const plan = fueraDelPlan(i);
            const Icono = i.icon;
            return (
              <li key={i.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0" data-seccion-menu={i.id}>
                <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-lg bg-paper-2', plan ? 'text-ink-faint' : 'text-ink-soft')}>
                  <Icono className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className={cn('text-sm font-medium', plan && 'text-ink-soft')}>{i.label}</p>
                  {plan && (
                    <p className="text-2xs text-ink-soft">
                      No está en tu plan.{' '}
                      <Link to={LINK_PLAN} className="font-medium text-ink underline decoration-line-strong underline-offset-2">
                        Ver planes
                      </Link>
                    </p>
                  )}
                </div>
                <Switch checked={!plan && !ocultos.includes(i.id)} disabled={plan || guardando} onCheckedChange={(v) => alternar(i, v)} aria-label={`${i.label} en el menú`} />
              </li>
            );
          })}
        </ul>
      </Bloque>

      <Bloque titulo="La barra del celular" ayuda="Abajo, en el celular: Hoy, las dos que elijas, Pipo y Más (en Más está todo lo demás).">
        <div className="flex flex-col gap-3 sm:flex-row" data-barra-celular>
          {([0, 1] as const).map((lugar) => (
            <label key={lugar} className="flex flex-col gap-1.5">
              <span className="text-2sm text-ink-soft">{lugar === 0 ? 'Segundo lugar' : 'Tercer lugar'}</span>
              <select value={barraActual[lugar]?.id ?? ''} onChange={(e) => elegirLugar(lugar, e.target.value)} disabled={guardando} className={select} aria-label={lugar === 0 ? 'Segundo lugar de la barra' : 'Tercer lugar de la barra'}>
                {prendidas.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.label}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
        {barra && (
          <button type="button" onClick={() => void guardar(ocultos, null, 'La barra volvió a la de siempre')} className="w-fit text-2sm text-ink-soft underline decoration-line-strong underline-offset-2 hover:text-ink">
            Volver a la de siempre
          </button>
        )}
      </Bloque>
    </div>
  );
}
