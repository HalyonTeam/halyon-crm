/**
 * Super Admin → Sistema → Canales (SA-8, CV-71): todas las cuentas de canal de todas las
 * empresas con su salud (último mensaje recibido y enviado), las cuentas de
 * Zernio que no están asignadas y el webhook.
 */
import { useEffect, useMemo, useState } from 'react';
import { Radio } from '@/components/iconos';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { superApi, type CuentaCanalSuper } from '@/lib/crm-api';
import { hace } from '@/lib/formato';
import { Skeleton } from '@/components/ui/skeleton';
import { Chip, Vacio } from '@/components/halyon/piezas';
import { Segmentado } from '@/components/halyon/pestanas';
import { Bloque, ESTADO_CUENTA, PROVEEDOR, RED } from './comun';

type Datos = Awaited<ReturnType<typeof superApi.canales>>;
/** A23: ¿hay que revisarla? Lo dice la API con la misma regla que Canales de la empresa (antes se calculaba acá con otra). */
const callada = (c: CuentaCanalSuper) => c.estado === 'conectada' && !!c.salud?.aviso;
/** Horas enteras desde una fecha ("37"), para no mezclar "ayer" con "más de 36 h". */
const horasDesde = (f: string | null | undefined) => (f ? Math.floor((Date.now() - new Date(f).getTime()) / 3_600_000) : 0);

export function CanalesSuper() {
  const [d, setD] = useState<Datos | null>(null);
  const [filtro, setFiltro] = useState<'todas' | 'problemas'>('todas');
  useEffect(() => {
    document.title = 'Canales · Sistema · Super Admin';
    superApi
      .canales()
      .then(setD)
      .catch((e) => toast.error((e as Error).message));
  }, []);

  const lista = useMemo(() => {
    const l = d?.cuentas ?? [];
    const orden = (c: CuentaCanalSuper) => (['error', 'vencida'].includes(c.estado) ? 0 : c.estado === 'conectando' ? 1 : callada(c) ? 2 : 3);
    return l.filter((c) => filtro === 'todas' || orden(c) < 3).sort((a, b) => orden(a) - orden(b) || a.empresa!.nombre.localeCompare(b.empresa!.nombre, 'es'));
  }, [d, filtro]);

  if (!d) return <Skeleton className="h-96 w-full rounded-xl" />;
  const z = d.zernio;
  // CV-150: "Para mirar" cuenta lo mismo que muestra: las que tienen error y las que no reciben nada hace rato
  const problemas = d.cuentas.filter((c) => ['error', 'vencida', 'conectando'].includes(c.estado) || callada(c)).length;

  return (
    <div className="flex flex-col gap-5">
      <p className="text-2sm text-ink-soft">{`${d.cuentas.length} cuentas en todas las empresas · último aviso recibido ${d.ultimo_webhook ? hace(d.ultimo_webhook) : 'nunca'}`}</p>

      <Bloque
        titulo="Cuentas de las empresas"
        accion={
          <Segmentado
            etiqueta="Qué cuentas ver"
            actual={filtro}
            onCambio={setFiltro}
            opciones={[
              { id: 'todas', nombre: 'Todas' },
              { id: 'problemas', nombre: 'Para mirar', cantidad: problemas },
            ]}
          />
        }
      >
        {!lista.length ? (
          <Vacio icon={Radio} titulo={filtro === 'problemas' ? 'Todas las cuentas andan bien' : 'Todavía no hay cuentas conectadas'} />
        ) : (
          <ul className="flex flex-col divide-y divide-line-soft">
            {lista.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-medium">
                    <Link to={`/super/empresas/${c.empresa!.id}?pestana=canales`} className="hover:underline">
                      {c.empresa!.nombre}
                    </Link>
                    <span className="font-normal text-ink-soft"> · {c.nombre}</span>
                  </span>
                  <span className="truncate text-2xs text-ink-soft">
                    {[RED[c.canal], c.detalle, PROVEEDOR[c.proveedor] ?? c.proveedor].filter(Boolean).join(' · ')}
                    {c.ultimo_error ? ` · ${c.ultimo_error}` : ''}
                  </span>
                  {callada(c) ? (
                    // CV-150: dice de qué red es y cuántas horas, y que puede ser que nadie haya escrito
                    <span className="text-2xs text-ambar" title="Puede ser que simplemente nadie haya escrito. Para estar seguro, mandá un mensaje de prueba a esa cuenta.">
                      {RED[c.canal] ?? 'Esta cuenta'}: no entra nada hace {horasDesde(c.ultimo_recibido)} h · puede ser que nadie haya escrito
                    </span>
                  ) : (
                    <span className="text-2xs text-ink-soft">
                      Recibió {c.ultimo_recibido ? hace(c.ultimo_recibido) : 'nunca'} · mandó {c.ultimo_enviado ? hace(c.ultimo_enviado) : 'nunca'}
                    </span>
                  )}
                </span>
                <Chip tono={ESTADO_CUENTA[c.estado].tono}>{ESTADO_CUENTA[c.estado].texto}</Chip>
              </li>
            ))}
          </ul>
        )}
      </Bloque>

      <div className="grid gap-5 lg:grid-cols-2">
        <Bloque titulo="Zernio" ayuda={!z.configurado ? 'Sin clave de API en este servidor.' : z.simulado ? 'Simulado (entorno local): no se ven las cuentas reales.' : undefined}>
          {z.error ? (
            <p className="text-2sm text-rojo">{z.error}</p>
          ) : (
            <>
              <p className="text-2sm font-medium">Cuentas sin empresa</p>
              {z.libres.length ? (
                <ul className="flex flex-col gap-1 text-2sm">
                  {z.libres.map((a) => (
                    <li key={a.id}>
                      {RED[a.plataforma] ?? a.plataforma} · {a.usuario ?? a.nombre_visible ?? a.id}
                      {!a.activa && <span className="text-ambar"> · inactiva</span>}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-2sm text-ink-soft">Ninguna: todas están asignadas. Se asignan desde la ficha de cada empresa → Canales.</p>
              )}
            </>
          )}
        </Bloque>
        <Bloque titulo="Webhook" ayuda="Por dónde entran los mensajes y avisos de Zernio.">
          {z.webhooks.length ? (
            <ul className="flex flex-col gap-2 text-2sm">
              {z.webhooks.map((w) => (
                <li key={w.url} className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1 truncate">{w.url}</span>
                  <Chip tono={w.activo ? 'verde' : 'rojo'}>{w.activo ? 'Activo' : 'Apagado'}</Chip>
                  <span className="text-2xs text-ink-soft">{w.eventos} eventos</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-2sm text-ink-soft">Sin webhook registrado. En local es normal: la API no tiene dirección pública.</p>
          )}
        </Bloque>
      </div>
    </div>
  );
}
