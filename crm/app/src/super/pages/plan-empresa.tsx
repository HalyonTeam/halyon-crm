/**
 * Ficha de una empresa → Plan (SA-5, CV-71). Todo lo del plan en un lugar:
 * la prueba, el plan elegido (con un solo Guardar), el Personalizado armado a
 * medida para esta empresa y la IA del mes (lo incluido y "sumar este mes").
 * Siempre hay un plan: como mínimo, Gratis.
 */
import { useEffect, useState } from 'react';
import { Check } from '@/components/iconos';
import { Link } from 'react-router-dom';
import { PLAN_A_MEDIDA, precioDePlan, superApi, type EmpresaSuper, type FichaEmpresaSuper, type PlanCatalogo } from '@/lib/crm-api';
import { leerNumero, usd } from '@/lib/formato';
import { preguntar } from '@/lib/preguntar';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { EditorPlan, incluyeDe, type ValoresPlan } from './editor-plan';
import { valoresDe } from './planes';

type Hacer = (fn: () => Promise<FichaEmpresaSuper>, aviso: string) => Promise<boolean>;

function Prueba({ e, trabajando, hacer }: { e: EmpresaSuper; trabajando: boolean; hacer: Hacer }) {
  const enPrueba = !!e.prueba_hasta;
  const dias = enPrueba ? Math.max(0, Math.ceil((new Date(e.prueba_hasta!).getTime() - Date.now()) / 86_400_000)) : 0;
  const fecha = (f: string) => new Date(f).toLocaleDateString('es-AR', { day: 'numeric', month: 'long' });
  return (
    <div className="flex flex-col gap-2 rounded-md bg-paper-2 px-4 py-3 sm:flex-row sm:items-center" data-prueba-super>
      <p className="min-w-0 flex-1 text-2sm">
        <span className="font-medium">Prueba de 14 días. </span>
        <span className="text-ink-soft">
          {enPrueba
            ? `Probando ${e.plan?.nombre ?? 'el plan completo'} hasta el ${fecha(e.prueba_hasta!)} (${dias === 0 ? 'hoy es el último día' : dias === 1 ? 'queda 1 día' : `quedan ${dias} días`}). Al vencer pasa a Gratis sin borrar nada.`
            : e.prueba_vencida_at
              ? `Terminó el ${fecha(e.prueba_vencida_at)}. Se puede volver a abrir.`
              : 'No está en prueba. Se le puede dar una del plan completo.'}
        </span>
      </p>
      <div className="flex shrink-0 flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={trabajando} onClick={() => hacer(() => superApi.prueba(e.id, 'extender', enPrueba ? 7 : 14), enPrueba ? 'Prueba extendida 7 días' : 'Prueba de 14 días abierta')}>
          {enPrueba ? 'Extender 7 días' : e.prueba_vencida_at ? 'Volver a abrir' : 'Dar 14 días'}
        </Button>
        {enPrueba && (
          <Button size="sm" variant="ghost" disabled={trabajando} onClick={async () => (await preguntar('¿Terminar la prueba ahora? La empresa pasa a Gratis; no se borra nada.')) && hacer(() => superApi.prueba(e.id, 'terminar'), 'Prueba terminada: pasó a Gratis')}>
            Terminarla
          </Button>
        )}
      </div>
    </div>
  );
}

/** La IA del mes: lo incluido, cuánto lleva y sumar algo solo para este mes. */
function IADelMes({ e, gastado, trabajando, hacer }: { e: EmpresaSuper; gastado: number; trabajando: boolean; hacer: Hacer }) {
  const [extra, setExtra] = useState('');
  if (e.empresa_dueno) {
    return <p className="text-2sm text-ink-soft" data-plan-dueno>IA sin tope por empresa (plan Dueño): lleva {usd(gastado)} este mes. Vale el tope general de todas las empresas.</p>;
  }
  if (e.plan?.funciones?.ia === false) return <p className="text-2sm text-ink-soft">Su plan no incluye IA: el agente y Pipo están apagados.</p>;
  const tope = (e.tope_ia_usd ?? e.tope_ia_por_defecto) + e.ia_extra_usd_mes;
  const n = leerNumero(extra);
  const pct = tope > 0 ? Math.min(100, (gastado / tope) * 100) : 0;
  return (
    <div className="flex flex-col gap-3">
      <div>
        <div className="flex items-baseline justify-between gap-3 text-2sm">
          <span>
            Lleva <span className="font-semibold tabular-nums">{usd(gastado)}</span> de <span className="tabular-nums">{usd(tope)}</span>
          </span>
          <span className="text-2xs text-ink-soft">{e.ia_extra_usd_mes ? `incluye ${usd(e.ia_extra_usd_mes)} sumados este mes` : 'lo del plan'}</span>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-paper-3" aria-hidden="true">
          <div className={cn('h-full rounded-full', pct >= 100 ? 'bg-rojo-punto' : pct >= 80 ? 'bg-amarillo' : 'bg-violeta')} style={{ width: `${pct}%` }} />
        </div>
        <p className="mt-1.5 text-2xs text-ink-soft">Al 80 % le avisa a la empresa; al llegar, la IA se pausa y el CRM sigue. El mes que viene vuelve a lo del plan.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-2sm">Sumar solo este mes</span>
        <span className="relative">
          <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-2sm text-ink-soft">US$</span>
          <Input inputMode="decimal" value={extra} onChange={(ev) => setExtra(ev.target.value)} placeholder="10" className="w-28 ps-11" aria-label="IA extra de este mes en dólares" />
        </span>
        <Button
          variant="outline"
          disabled={trabajando || n === null || !Number.isFinite(n) || n < 0}
          onClick={() => hacer(() => superApi.cambiar(e.id, { ia_extra_usd_mes: n ?? 0 }), 'IA sumada para este mes').then((ok) => ok && setExtra(''))}
        >
          Sumar
        </Button>
      </div>
    </div>
  );
}

export function PlanEmpresaBloque({ empresa: e, gastado, trabajando, hacer }: { empresa: EmpresaSuper; gastado: number; trabajando: boolean; hacer: Hacer }) {
  const p = e.plan;
  const [planes, setPlanes] = useState<PlanCatalogo[] | null>(null);
  const [elegido, setElegido] = useState<string>(p?.id ?? 'prueba');
  const [extraUsuarios, setExtraUsuarios] = useState(String(p?.extras?.usuarios ?? 0));
  const [extraCuentas, setExtraCuentas] = useState(String(p?.extras?.cuentas ?? 0));
  // CV-193: el POS sumado como extra (en un plan que no lo trae)
  const [extraPos, setExtraPos] = useState(!!p?.extras?.pos);

  useEffect(() => {
    superApi
      .planes()
      .then(setPlanes)
      .catch(() => setPlanes([]));
  }, []);

  const plan = (planes ?? []).find((x) => x.id === elegido);
  const aMedida = elegido === PLAN_A_MEDIDA;
  const extras = { usuarios: Number(extraUsuarios) || 0, cuentas: Number(extraCuentas) || 0, pos: extraPos };
  const cambioExtras = extras.usuarios !== (p?.extras?.usuarios ?? 0) || extras.cuentas !== (p?.extras?.cuentas ?? 0) || extraPos !== !!p?.extras?.pos;
  const cambioPlan = elegido !== (p?.id ?? '');
  const varios = e.plantillas.length > 1;
  // El Personalizado arranca con lo que ya tiene la empresa (si ya lo tenía) o con la base del catálogo
  const baseAMedida: ValoresPlan | null = aMedida ? (p?.id === PLAN_A_MEDIDA ? valoresDe({ ...p, cuentas_por_canal: p.cuentas_por_canal ?? null, contactos_max: p.contactos_max ?? null }) : plan ? valoresDe({ ...plan, ...(p ? { usuarios: p.usuarios, cuentas_por_canal: p.cuentas_por_canal ?? null, canales: p.canales ?? plan.canales ?? null, canal_extra_usd: p.canal_extra_usd ?? plan.canal_extra_usd ?? null, ia_usd_mes: p.ia_usd_mes, contactos_max: p.contactos_max ?? null, funciones: p.funciones ?? {} } : {}) }) : null) : null;

  return (
    <div className="flex flex-col gap-6 text-sm">
      <Prueba e={e} trabajando={trabajando} hacer={hacer} />

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-base font-semibold">Elegí el plan</h3>
          <Link to="/super/planes" className="text-2sm text-ink-soft underline-offset-4 hover:text-ink hover:underline">
            Ver todos los planes
          </Link>
        </div>
        {p && !p.id && <p className="rounded-md bg-ambar-bg px-3 py-2 text-2sm text-ambar">Tiene un plan cargado a mano ({p.nombre}). Elegí uno de la lista para que tome sus topes y funciones.</p>}
        {varios && !aMedida && <p className="rounded-md bg-ambar-bg px-3 py-2 text-2sm text-ambar">Tiene más de un rubro: solo puede tener el plan Personalizado (o dejale un rubro solo en Resumen).</p>}
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-3" role="radiogroup" aria-label="Plan de la empresa">
          {(planes ?? [])
            .filter((x) => x.activo || x.id === p?.id)
            .map((x) => {
              const on = elegido === x.id;
              return (
                <button
                  key={x.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  data-elegir-plan={x.id}
                  onClick={() => setElegido(x.id)}
                  className={cn('relative flex flex-col items-start gap-0.5 rounded-xl border px-3.5 py-3 text-left transition-colors', on ? 'opcion-elegida' : 'border-line-strong hover:bg-paper-2')}
                >
                  <span className="flex w-full items-center gap-2 font-semibold">
                    {x.nombre}
                    {p?.id === x.id && <span className="text-2xs font-normal text-ink-soft">actual</span>}
                    {on && <Check className="ms-auto size-4 text-violeta" strokeWidth={2.6} />}
                  </span>
                  <span className="text-2xs text-ink-soft">{x.id === PLAN_A_MEDIDA ? 'Armado para esta empresa' : precioDePlan(x)}</span>
                </button>
              );
            })}
        </div>
      </section>

      {aMedida && baseAMedida ? (
        <section className="flex flex-col gap-3 border-t border-line-soft pt-4">
          <div>
            <h3 className="text-base font-semibold">Personalizado para {e.nombre}</h3>
            <p className="text-2xs text-ink-soft">Lo que paga esta empresa. Los rubros se suman en Resumen (con este plan puede tener más de uno).</p>
          </div>
          <EditorPlan
            key={JSON.stringify(baseAMedida)}
            inicial={baseAMedida}
            textoGuardar={cambioPlan ? 'Pasar al Personalizado' : 'Guardar'}
            sinCambiosVale={cambioPlan}
            onGuardar={(cambios) =>
              hacer(
                () => superApi.cambiar(e.id, cambioPlan ? { plan_id: PLAN_A_MEDIDA, a_medida: { ...baseAMedida, ...cambios } } : { a_medida: cambios }),
                cambioPlan ? 'Pasó al plan Personalizado' : 'Plan Personalizado guardado',
              )
            }
          />
        </section>
      ) : (
        <section className="flex flex-col gap-4">
          {plan && (
            <ul className="grid gap-x-6 gap-y-1 rounded-md bg-paper-2 px-4 py-3 sm:grid-cols-2">
              {incluyeDe(valoresDe(plan)).map((l) => (
                <li key={l} className="flex items-start gap-1.5 text-2sm">
                  <Check className="mt-0.5 size-3.5 shrink-0 text-verde" strokeWidth={2.6} />
                  {l}
                </li>
              ))}
            </ul>
          )}
          {!e.empresa_dueno && (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-2sm">Agregados de esta empresa:</span>
              <label className="flex items-center gap-2 text-2sm text-ink-soft">
                + personas
                <Input inputMode="numeric" value={extraUsuarios} onChange={(ev) => setExtraUsuarios(ev.target.value.replace(/\D/g, ''))} className="w-16" aria-label="Personas extra" />
              </label>
              <label className="flex items-center gap-2 text-2sm text-ink-soft">
                + canales extra
                <Input inputMode="numeric" value={extraCuentas} onChange={(ev) => setExtraCuentas(ev.target.value.replace(/\D/g, ''))} className="w-16" aria-label="Canales extra" />
              </label>
              {/* 05/10: cada canal extra sirve para cualquier tipo (WhatsApp, Instagram o Facebook) y se cobra aparte */}
              <span className="text-2xs text-ink-faint">
                {typeof (plan?.canal_extra_usd ?? p?.canal_extra_usd) === 'number' ? `US$ ${plan?.canal_extra_usd ?? p?.canal_extra_usd} por mes cada uno, de cualquier tipo` : 'De cualquier tipo (este plan no los vende: cobralos a mano)'}
              </span>
              {/* CV-193: el POS como extra, si el plan no lo trae */}
              {(plan ?? p)?.funciones?.pos === false && (
                <label className="flex items-center gap-2 text-2sm text-ink-soft" data-extra-pos>
                  <Switch checked={extraPos} onCheckedChange={setExtraPos} aria-label="POS como extra" />
                  POS{typeof (plan?.pos_extra_usd ?? p?.pos_extra_usd) === 'number' ? ` (US$ ${plan?.pos_extra_usd ?? p?.pos_extra_usd} por mes)` : ''}
                </label>
              )}
            </div>
          )}
          <Button
            className="self-start"
            disabled={(!cambioPlan && !cambioExtras) || trabajando}
            onClick={() => hacer(() => superApi.cambiar(e.id, cambioPlan ? { plan_id: elegido, extras } : { extras }), cambioPlan ? `Pasó al plan ${plan?.nombre ?? ''}` : 'Agregados guardados')}
          >
            Guardar
          </Button>
        </section>
      )}

      <section className="flex flex-col gap-3 border-t border-line-soft pt-5">
        <h3 className="text-base font-semibold">IA del mes</h3>
        <IADelMes e={e} gastado={gastado} trabajando={trabajando} hacer={hacer} />
      </section>

    </div>
  );
}
